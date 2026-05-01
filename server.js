const { App } = require('@slack/bolt');
const Anthropic = require('@anthropic-ai/sdk').default;
const Database = require('better-sqlite3');
const express = require('express');
const fs = require('fs');

// DB setup
if (!fs.existsSync('/app/data')) fs.mkdirSync('/app/data', { recursive: true });
const db = new Database('/app/data/slack-ai.db');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversations (
    channel_id TEXT PRIMARY KEY,
    user_id TEXT,
    user_name TEXT,
    style TEXT,
    ai_enabled INTEGER DEFAULT 0,
    draft_mode INTEGER DEFAULT 0,
    auto_off_at INTEGER,
    last_enabled_at INTEGER,
    summary TEXT,
    summary_updated_at INTEGER,
    model TEXT,
    use_threads INTEGER DEFAULT 0,
    triggers TEXT,
    last_message_at INTEGER,
    confidence_threshold INTEGER DEFAULT 0,
    shadow_mode INTEGER DEFAULT 0,
    auto_off_idle_hours INTEGER DEFAULT 0,
    persona_id INTEGER,
    experiment_id INTEGER
  );
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT,
    user_name TEXT,
    preview TEXT,
    draft_mode INTEGER DEFAULT 0,
    confidence INTEGER,
    shadow INTEGER DEFAULT 0,
    sent INTEGER DEFAULT 1,
    ts INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS personas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS processed_messages (
    channel_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    outcome TEXT,
    processed_at INTEGER DEFAULT (strftime('%s','now')),
    PRIMARY KEY (channel_id, ts)
  );
  CREATE TABLE IF NOT EXISTS owner_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT,
    text TEXT NOT NULL,
    ts INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS owner_memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    source TEXT DEFAULT 'ai',
    category TEXT,
    tags TEXT,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS experiments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    persona_a_id INTEGER,
    persona_b_id INTEGER,
    split_pct INTEGER DEFAULT 50,
    enabled INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT NOT NULL,
    content TEXT NOT NULL,
    source TEXT DEFAULT 'ai',
    subject TEXT,
    category TEXT,
    tags TEXT,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS pending_drafts (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    user_id TEXT,
    user_name TEXT,
    draft TEXT NOT NULL,
    trigger_text TEXT,
    confidence INTEGER,
    thread_ts TEXT,
    approval_message_ts TEXT,
    approval_channel TEXT,
    status TEXT DEFAULT 'pending',
    expires_at INTEGER,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT,
    original TEXT,
    edited TEXT,
    sent INTEGER DEFAULT 1,
    parts INTEGER DEFAULT 1,
    delays_json TEXT,
    total_delay_ms INTEGER,
    ts INTEGER DEFAULT (strftime('%s','now'))
  );
`);

// Migrations
const migrations = [
  `ALTER TABLE conversations ADD COLUMN draft_mode INTEGER DEFAULT 0`,
  `ALTER TABLE conversations ADD COLUMN auto_off_at INTEGER`,
  `ALTER TABLE conversations ADD COLUMN last_enabled_at INTEGER`,
  `ALTER TABLE conversations ADD COLUMN summary TEXT`,
  `ALTER TABLE conversations ADD COLUMN summary_updated_at INTEGER`,
  `ALTER TABLE conversations ADD COLUMN model TEXT`,
  `ALTER TABLE conversations ADD COLUMN use_threads INTEGER DEFAULT 0`,
  `ALTER TABLE conversations ADD COLUMN triggers TEXT`,
  `ALTER TABLE conversations ADD COLUMN last_message_at INTEGER`,
  `ALTER TABLE conversations ADD COLUMN confidence_threshold INTEGER DEFAULT 0`,
  `ALTER TABLE conversations ADD COLUMN shadow_mode INTEGER DEFAULT 0`,
  `ALTER TABLE activity ADD COLUMN confidence INTEGER`,
  `ALTER TABLE activity ADD COLUMN shadow INTEGER DEFAULT 0`,
  `ALTER TABLE activity ADD COLUMN sent INTEGER DEFAULT 1`,
  `ALTER TABLE pending_drafts ADD COLUMN trigger_text TEXT`,
  `ALTER TABLE audit ADD COLUMN parts INTEGER DEFAULT 1`,
  `ALTER TABLE audit ADD COLUMN delays_json TEXT`,
  `ALTER TABLE audit ADD COLUMN total_delay_ms INTEGER`,
  `ALTER TABLE pending_drafts ADD COLUMN expires_at INTEGER`,
  `ALTER TABLE conversations ADD COLUMN auto_off_idle_hours INTEGER DEFAULT 0`,
  `ALTER TABLE conversations ADD COLUMN persona_id INTEGER`,
  `ALTER TABLE conversations ADD COLUMN experiment_id INTEGER`,
  `ALTER TABLE memories ADD COLUMN subject TEXT`,
  `ALTER TABLE memories ADD COLUMN category TEXT`,
  `ALTER TABLE memories ADD COLUMN tags TEXT`,
  `ALTER TABLE owner_memories ADD COLUMN category TEXT`,
  `ALTER TABLE owner_memories ADD COLUMN tags TEXT`,
  `ALTER TABLE conversations ADD COLUMN polling INTEGER DEFAULT 0`,
  `ALTER TABLE conversations ADD COLUMN last_polled_ts TEXT`,
];
for (const m of migrations) { try { db.exec(m); } catch {} }

const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
const getConvo = db.prepare('SELECT * FROM conversations WHERE channel_id = ?');
const clearStyle = db.prepare('UPDATE conversations SET style = NULL WHERE channel_id = ?');
const setEnabled = db.prepare(`
  INSERT INTO conversations (channel_id, ai_enabled, last_enabled_at)
  VALUES (?, ?, strftime('%s','now'))
  ON CONFLICT(channel_id) DO UPDATE SET ai_enabled = ?, last_enabled_at = CASE WHEN ? = 1 THEN strftime('%s','now') ELSE last_enabled_at END
`);

const slack = new App({
  token: process.env.SLACK_BOT_TOKEN,
  appToken: process.env.SLACK_APP_TOKEN,
  socketMode: true,
});

const { WebClient } = require('@slack/web-api');
const userClient = new WebClient(process.env.SLACK_USER_TOKEN);
const botClient = new WebClient(process.env.SLACK_BOT_TOKEN);

const anthropic = new Anthropic({
  ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}),
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const DEFAULT_MODEL = process.env.MODEL || 'claude-sonnet-4-6';
const OWNER_USER_ID = process.env.OWNER_USER_ID || process.env.SLACK_OWNER_USER_ID;

function checkWindow(start, end) {
  const now = new Date();
  const h = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const s = sh * 60 + sm, e = eh * 60 + em;
  return s <= e ? (h >= s && h < e) : (h >= s || h < e);
}

function isQuietHours() {
  const raw = getSetting.get('quiet_hours')?.value;
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw);
    const windows = Array.isArray(parsed) ? parsed : [parsed];
    return windows.some(w => w.enabled && checkWindow(w.start, w.end));
  } catch { return false; }
}

async function getUserName(userId) {
  try {
    const result = await userClient.users.info({ user: userId });
    return result.user?.real_name || result.user?.name || userId;
  } catch { return userId; }
}

async function resolveChannelName(channelId) {
  try {
    const info = await userClient.conversations.info({ channel: channelId });
    const ch = info.channel;

    // 1:1 DM
    if (ch?.is_im && ch.user) {
      const name = await getUserName(ch.user);
      return { user_id: ch.user, user_name: name };
    }

    // Group DM (MPIM) — list all members
    if (ch?.is_mpim) {
      const me = await userClient.auth.test().catch(() => null);
      const myId = me?.user_id;
      const mem = await userClient.conversations.members({ channel: channelId, limit: 50 }).catch(() => null);
      const ids = (mem?.members || []).filter(id => id !== myId);
      const names = await Promise.all(ids.slice(0, 8).map(getUserName));
      const display = names.length ? names.join(', ') + (ids.length > names.length ? ` +${ids.length - names.length}` : '') : (ch.name || channelId);
      return { user_id: null, user_name: display };
    }

    // Public/private channel
    if (ch?.name) return { user_id: null, user_name: '#' + ch.name };
  } catch (err) {
    console.error('resolveChannelName error:', channelId, err.message);
  }
  return null;
}

async function backfillConversationNames() {
  const rows = db.prepare(`SELECT channel_id, user_id, user_name FROM conversations`).all();
  let updated = 0;
  for (const row of rows) {
    const needsName = !row.user_name || row.user_name === row.channel_id || row.user_name === row.user_id;
    if (!needsName) continue;
    const resolved = await resolveChannelName(row.channel_id);
    if (resolved && resolved.user_name && resolved.user_name !== row.channel_id) {
      db.prepare('UPDATE conversations SET user_id = COALESCE(?, user_id), user_name = ? WHERE channel_id = ?')
        .run(resolved.user_id, resolved.user_name, row.channel_id);
      updated++;
    }
  }
  return updated;
}

async function getHistory(channelId, limit = 10) {
  const result = await userClient.conversations.history({ channel: channelId, limit });
  return result.messages.reverse();
}

function getMemories(channelId) {
  return db.prepare('SELECT content FROM memories WHERE channel_id = ? ORDER BY created_at ASC').all(channelId);
}

function shouldRespond(convo, message) {
  if (!convo.triggers) return true;
  let triggers;
  try { triggers = JSON.parse(convo.triggers); } catch { return true; }
  if (!triggers || !triggers.enabled) return true;

  const text = (message.text || '').trim();
  const checks = [];

  if (triggers.questions) {
    checks.push(text.endsWith('?') || /\b(what|how|when|where|why|who|which|can|could|would|should|is|are|do|does)\b/i.test(text.split(' ').slice(0, 3).join(' ')));
  }
  if (triggers.idleMinutes && convo.last_message_at) {
    const idleSecs = Math.floor(Date.now() / 1000) - convo.last_message_at;
    checks.push(idleSecs >= triggers.idleMinutes * 60);
  }
  if (triggers.regex) {
    try { checks.push(new RegExp(triggers.regex, 'i').test(text)); } catch {}
  }
  if (triggers.keywords && Array.isArray(triggers.keywords)) {
    const lower = text.toLowerCase();
    checks.push(triggers.keywords.some(k => lower.includes(k.toLowerCase())));
  }

  if (checks.length === 0) return true;
  return triggers.mode === 'all' ? checks.every(Boolean) : checks.some(Boolean);
}

function resolvePersonaPrompt(convo) {
  // Experiment overrides take precedence — flip a coin per channel based on split
  if (convo?.experiment_id) {
    const exp = db.prepare('SELECT * FROM experiments WHERE id = ? AND enabled = 1').get(convo.experiment_id);
    if (exp) {
      const useA = (Math.random() * 100) < (exp.split_pct || 50);
      const personaId = useA ? exp.persona_a_id : exp.persona_b_id;
      const p = personaId ? db.prepare('SELECT prompt FROM personas WHERE id = ?').get(personaId) : null;
      if (p) return { prompt: p.prompt, source: `experiment:${exp.name}:${useA ? 'A' : 'B'}` };
    }
  }
  if (convo?.persona_id) {
    const p = db.prepare('SELECT prompt FROM personas WHERE id = ?').get(convo.persona_id);
    if (p) return { prompt: p.prompt, source: 'persona-override' };
  }
  return null;
}

function describeActiveTriggers(convo, lastMessage) {
  if (!convo?.triggers) return null;
  let t;
  try { t = typeof convo.triggers === 'string' ? JSON.parse(convo.triggers) : convo.triggers; } catch { return null; }
  if (!t || !t.enabled) return null;
  const hits = [];
  const text = (lastMessage?.text || '').trim();
  if (t.questions && (text.endsWith('?') || /\b(what|how|when|where|why|who|which|can|could|would|should|is|are|do|does)\b/i.test(text.split(' ').slice(0, 3).join(' ')))) hits.push('it ended with a question');
  if (t.idleMinutes && convo.last_message_at) {
    const idleMin = Math.floor((Math.floor(Date.now()/1000) - convo.last_message_at) / 60);
    if (idleMin >= t.idleMinutes) hits.push(`they've been silent for ${idleMin}m (idle threshold ${t.idleMinutes}m)`);
  }
  if (t.regex) { try { if (new RegExp(t.regex, 'i').test(text)) hits.push(`it matched the regex /${t.regex}/`); } catch {} }
  if (t.keywords && Array.isArray(t.keywords)) {
    const lower = text.toLowerCase();
    const matched = t.keywords.filter(k => lower.includes(k.toLowerCase()));
    if (matched.length) hits.push(`it contained keyword(s): ${matched.join(', ')}`);
  }
  return hits.length ? hits : null;
}

function getRecentEditExamples(channelId, limit = 3) {
  return db.prepare(`
    SELECT original, edited FROM audit
    WHERE channel_id = ? AND edited IS NOT NULL AND edited != original
    ORDER BY ts DESC LIMIT ?
  `).all(channelId, limit);
}

function describeSender(convo) {
  if (!convo) return null;
  const lines = [];
  if (convo.user_name) lines.push(`Name: ${convo.user_name}`);
  const kind = (convo.channel_id || '')[0];
  if (kind === 'D') lines.push('Channel: 1:1 DM');
  else if (kind === 'G') lines.push('Channel: group DM (multiple people)');
  else if (kind === 'C') lines.push('Channel: public/private channel — others can read this');
  if (convo.last_message_at) {
    const ago = Math.floor(Date.now()/1000) - convo.last_message_at;
    const mins = Math.floor(ago / 60);
    if (mins > 1) lines.push(`Last activity: ${mins}m ago`);
  }
  return lines.length ? lines.join('\n') : null;
}

async function generateResponse(claudeMessages, senderName, channelId, opts = {}) {
  const globalStyle = getSetting.get('global_style')?.value || 'You are Austin Arlint. Be direct, friendly, and concise.';
  const convo = getConvo.get(channelId);
  const convoStyle = convo?.style || '';
  const memories = getMemories(channelId);
  const summary = convo?.summary;
  const personaOverride = resolvePersonaPrompt(convo);
  const baseVoice = personaOverride ? personaOverride.prompt : globalStyle;

  const now = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const day = now.toLocaleDateString('en-US', { weekday: 'long' });
  const date = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const timeContext = `Right now: ${day}, ${date} at ${time} (${tz}).`;

  const senderInfo = describeSender(convo);
  const triggerHits = describeActiveTriggers(convo, opts.message);
  const editExamples = getRecentEditExamples(channelId, 3);
  const ownerStyle = getOwnerStyle();
  const ownerMems = getOwnerMemories();

  const systemParts = [
    baseVoice,
    ownerStyle ? `\n\n--- Your authentic writing style (learned from your own Slack messages) ---\n${ownerStyle}\nMatch this voice unless a persona override above explicitly contradicts it.` : '',
    ownerMems.length ? `\n\n--- About you (Austin) ---\n${ownerMems.map(m => `-${m.category ? ` (${m.category})` : ''} ${m.content}`).join('\n')}` : '',
    `\n\n${timeContext}`,
    senderInfo ? `\n\n--- Who you're talking to ---\n${senderInfo}` : '',
    convoStyle ? `\n\nContext about ${senderName}: ${convoStyle}` : '',
    summary ? `\n\n--- Earlier conversation summary ---\n${summary}` : '',
    memories.length ? `\n\n--- What you remember about ${senderName} ---\n${memories.map(m => {
      const subj = m.subject && m.subject !== senderName ? ` [${m.subject}]` : '';
      const cat = m.category ? ` (${m.category})` : '';
      return `-${subj}${cat} ${m.content}`;
    }).join('\n')}` : '',
    triggerHits ? `\n\n--- Why you're replying now ---\nA trigger rule fired because: ${triggerHits.join('; ')}.` : '',
    editExamples.length ? `\n\n--- How you've edited recent replies (mimic this style) ---\n${editExamples.map(e => `BEFORE: ${e.original}\nAFTER:  ${e.edited}`).join('\n\n')}` : '',
    `\n\nYou are responding to ${senderName} via Slack. Keep responses brief and conversational unless detail is needed. Do not mention that you are an AI.`,
  ];

  if (opts.multiMessage) {
    systemParts.push(`\n\nIMPORTANT — multi-message mode: Real people send 1-${opts.multiMessage} short messages back to back instead of one long message. Split your reply naturally into separate Slack messages by putting "---" on a line by itself between them. Send only one message if a single short response is right. Send multiple short ones if you'd naturally pause/breathe/finish a thought and start another. Keep each message short and conversational. Do NOT split mid-sentence. Do NOT use "---" anywhere except as a message separator.`);
  }
  if (opts.withConfidence) {
    systemParts.push(`\n\nAfter your response, on a new final line, output a confidence score in this exact format: [confidence: N] where N is 1-10. 1=very unsure, 10=highly confident this matches Austin's voice and is appropriate. Be honest. The score line will be stripped before sending.`);
  }
  if (opts.regenerateHint) {
    systemParts.push(`\n\nRegeneration hint: ${opts.regenerateHint}`);
  }

  const model = opts.model || convo?.model || DEFAULT_MODEL;
  const response = await anthropic.messages.create({
    model,
    max_tokens: 8192,
    system: systemParts.join(''),
    messages: claudeMessages,
  });
  let text = response.content.filter(b => b.type === 'text').map(b => b.text).join('') || '';

  let confidence = null;
  if (opts.withConfidence) {
    const match = text.match(/\[confidence:\s*(\d+)\]\s*$/i);
    if (match) {
      confidence = parseInt(match[1]);
      text = text.replace(/\[confidence:\s*\d+\]\s*$/i, '').trim();
    }
  }
  return { text, confidence };
}

function splitIntoMessages(text, maxParts) {
  if (!text) return [];
  // Primary split: lines containing only --- (with optional whitespace)
  let parts = text.split(/\n\s*---\s*\n/g).map(s => s.trim()).filter(Boolean);
  // Fallback: if AI didn't use the separator, split on double newlines
  if (parts.length === 1 && /\n\s*\n/.test(text)) {
    parts = text.split(/\n\s*\n/g).map(s => s.trim()).filter(Boolean);
  }
  if (parts.length > maxParts) {
    // Merge the overflow into the last part
    const head = parts.slice(0, maxParts - 1);
    const tail = parts.slice(maxParts - 1).join('\n\n');
    parts = [...head, tail];
  }
  return parts.length ? parts : [text.trim()];
}

function computeDelay(messageText, tools, isFirst) {
  const charDelay = (messageText?.length || 0) * tools.typingMsPerChar;
  const base = Math.min(Math.max(charDelay, tools.minMessageDelay), tools.maxMessageDelay);
  const jitter = Math.random() * (tools.interMessageJitter || 0);
  return Math.floor(base + (isFirst ? 0 : jitter));
}

async function sendHumanLike(channelId, parts, threadTs, tools) {
  const delays = [];
  for (let i = 0; i < parts.length; i++) {
    const delay = computeDelay(parts[i], tools, i === 0);
    delays.push(delay);
    await new Promise(r => setTimeout(r, delay));
    const opts = { channel: channelId, text: parts[i] };
    if (threadTs) opts.thread_ts = threadTs;
    await userClient.chat.postMessage(opts);
  }
  return delays;
}

function getTools() {
  const raw = getSetting.get('tools')?.value;
  if (!raw) return defaultTools();
  try { return { ...defaultTools(), ...JSON.parse(raw) }; } catch { return defaultTools(); }
}

function defaultTools() {
  return {
    silenceGate: true,
    silenceGateInstructions: 'Stay silent if the message is just an acknowledgment (ok, k, ty, lol), an emoji, a reaction-only message, or part of an active back-and-forth where you already replied recently. Respond if the user asked a question, shared something needing a reaction, or pinged you directly.',
    skipShortAcks: true,
    skipEmojiOnly: true,
    minLength: 0,
    maxRepliesPerHour: 0,
    minDelayBetweenReplies: 0,
    // Multi-message + human-like timing
    multiMessage: true,             // allow AI to send 1-3 messages back-to-back
    multiMessageMaxParts: 3,        // hard cap
    typingMsPerChar: 35,            // simulated typing speed (ms/char)
    minMessageDelay: 600,           // ms — minimum pause before each message
    maxMessageDelay: 6000,          // ms — cap so we never wait forever
    interMessageJitter: 1500,       // ms — random extra delay between consecutive messages
    draftTimeoutMinutes: 30,        // pending drafts auto-expire after this many minutes
  };
}

const SHORT_ACKS = new Set(['k', 'ok', 'okay', 'kk', 'ty', 'thx', 'thanks', 'lol', 'lmao', 'haha', 'yep', 'yes', 'no', 'nope', 'sure', '👍', 'np', 'cool', 'nice', 'gotcha', 'word', 'bet', 'fr', 'omg', 'wtf']);
const EMOJI_REGEX = /^(\s*(\p{Emoji_Presentation}|\p{Extended_Pictographic}|:[\w_+-]+:|\s)+\s*)$/u;

function preFilterMessage(text, tools) {
  const trimmed = (text || '').trim();
  if (!trimmed) return { skip: true, reason: 'empty' };
  if (tools.minLength && trimmed.length < tools.minLength) return { skip: true, reason: `under min length (${tools.minLength})` };
  if (tools.skipEmojiOnly && EMOJI_REGEX.test(trimmed)) return { skip: true, reason: 'emoji-only' };
  if (tools.skipShortAcks) {
    const lower = trimmed.toLowerCase().replace(/[!.?,]+$/g, '');
    if (SHORT_ACKS.has(lower) || (lower.length <= 3 && /^[a-z]+$/i.test(lower))) {
      return { skip: true, reason: `short ack: "${lower}"` };
    }
  }
  return { skip: false };
}

function checkRateLimit(channelId, tools) {
  if (!tools.maxRepliesPerHour && !tools.minDelayBetweenReplies) return { skip: false };
  const now = Math.floor(Date.now() / 1000);
  if (tools.minDelayBetweenReplies) {
    const last = db.prepare(`SELECT ts FROM activity WHERE channel_id = ? AND sent = 1 ORDER BY ts DESC LIMIT 1`).get(channelId);
    if (last && now - last.ts < tools.minDelayBetweenReplies) {
      return { skip: true, reason: `min delay (${tools.minDelayBetweenReplies}s) not met` };
    }
  }
  if (tools.maxRepliesPerHour) {
    const recent = db.prepare(`SELECT COUNT(*) as c FROM activity WHERE channel_id = ? AND sent = 1 AND ts >= ?`).get(channelId, now - 3600).c;
    if (recent >= tools.maxRepliesPerHour) {
      return { skip: true, reason: `max ${tools.maxRepliesPerHour}/hr reached` };
    }
  }
  return { skip: false };
}

async function silenceGate(claudeMessages, senderName, tools) {
  if (!tools.silenceGate) return { respond: true };
  try {
    const last5 = claudeMessages.slice(-5);
    const transcript = last5.map(m => `${m.role === 'user' ? senderName : 'You'}: ${m.content}`).join('\n');
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 80,
      system: `You decide if a reply is appropriate. ${tools.silenceGateInstructions}\n\nOutput exactly one of:\nRESPOND: <one-line reason>\nSILENT: <one-line reason>`,
      messages: [{ role: 'user', content: `Recent conversation:\n${transcript}\n\nShould you reply to ${senderName}'s last message?` }],
    });
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    const m = text.match(/^(RESPOND|SILENT)\s*[:\-]?\s*(.*)$/im);
    if (m) {
      const decision = m[1].toUpperCase();
      return { respond: decision === 'RESPOND', reason: m[2].trim() };
    }
    return { respond: true, reason: 'no clear decision, defaulting to respond' };
  } catch (err) {
    console.error('Silence gate error:', err.message);
    return { respond: true, reason: 'gate error, defaulting to respond' };
  }
}

function getOwnerMemories() {
  return db.prepare('SELECT id, content, source, category, tags, created_at FROM owner_memories ORDER BY created_at DESC').all();
}
function getOwnerStyle() {
  return getSetting.get('owner_style')?.value || '';
}

async function synthesizeOwnerStyle() {
  // Pull the most recent 80 owner messages (capped to avoid huge prompts)
  const recent = db.prepare('SELECT text, ts FROM owner_messages ORDER BY ts DESC LIMIT 80').all();
  if (recent.length < 5) return null; // not enough signal yet

  const sample = recent.map(r => `- ${r.text.replace(/\n/g, ' ').slice(0, 300)}`).join('\n');
  const existing = getOwnerStyle();
  const existingMemories = getOwnerMemories().map(m => m.content);

  const system = `You are analyzing real Slack messages written by Austin to build a style descriptor that another AI will use to mimic him.

Your job:
1. Output a STYLE block: 4-8 bullet points capturing how Austin actually writes — sentence length, capitalization patterns, profanity use, emoji habits, punctuation quirks, recurring phrases, tone shifts. Be specific with concrete examples taken from the messages.
2. Output a MEMORIES block: 0-5 NEW durable facts about Austin you can infer from the messages. Each is { content, category (one of: ${MEMORY_CATEGORIES.join(', ')}), tags: [..] }. NOT ephemeral details. NOT already in his existing memories. Categorize carefully — "relationship" for facts about people in his life, "work" for professional, "family", "interests", "places" for cities/locations, "inside-joke" for recurring bits, "preferences" for stated likes/dislikes.

${existing ? `\nThe current style descriptor (refine, don't blindly replace):\n${existing}\n` : ''}
${existingMemories.length ? `\nExisting memories (don't repeat):\n${existingMemories.map(m => '- ' + m).join('\n')}\n` : ''}

Output JSON ONLY in this shape, no commentary:
{"style": "...multi-line style descriptor...", "memories": [{"content":"...", "category":"work", "tags":["..."]}]}
Memories may also be plain strings for backward compat — but prefer the object form.`;

  try {
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 2048,
      system,
      messages: [{ role: 'user', content: `Recent messages (newest first):\n${sample}` }],
    });
    let text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const parsed = JSON.parse(m[0]);
    if (parsed.style && typeof parsed.style === 'string') {
      setSetting.run('owner_style', parsed.style.trim());
      setSetting.run('owner_style_updated_at', String(Math.floor(Date.now() / 1000)));
    }
    if (Array.isArray(parsed.memories)) {
      const insert = db.prepare('INSERT INTO owner_memories (content, source, category, tags) VALUES (?, ?, ?, ?)');
      for (const fact of parsed.memories) {
        if (typeof fact === 'string' && fact.length > 3 && fact.length < 500) {
          insert.run(fact, 'ai', null, null);
        } else if (fact && typeof fact === 'object') {
          const content = (fact.content || '').trim();
          if (!content || content.length < 3 || content.length > 500) continue;
          const cat = MEMORY_CATEGORIES.includes(fact.category) ? fact.category : 'other';
          const tags = Array.isArray(fact.tags) ? JSON.stringify(fact.tags.filter(t => typeof t === 'string').slice(0, 6)) : null;
          insert.run(content, 'ai', cat, tags);
        }
      }
    }
    emit('owner.synced', { messageCount: recent.length });
    console.log(`[${new Date().toISOString()}] Owner style synthesized from ${recent.length} messages`);
    return parsed;
  } catch (err) {
    console.error('synthesizeOwnerStyle error:', err.message);
    return null;
  }
}

const MEMORY_CATEGORIES = ['identity','work','family','relationship','interests','preferences','health','places','inside-joke','context','other'];

async function extractMemories(claudeMessages, senderName, channelId) {
  const existing = getMemories(channelId).map(m => m.content);
  const prompt = `You are reviewing a recent Slack conversation with ${senderName} to extract durable facts worth remembering for future conversations.

Existing memories:
${existing.length ? existing.map(m => `- ${m}`).join('\n') : '(none yet)'}

Output 0-3 NEW memories as a JSON array. Each memory is an object:
{
  "content": "the fact, written naturally — 'works at SheBash as senior eng' or 'has a dog named Biscuit'",
  "subject": "${senderName}",   // who/what this memory is ABOUT — usually the conversation partner, but can be someone else they mentioned (e.g. their wife, a coworker, a pet)
  "category": "one of: ${MEMORY_CATEGORIES.join(', ')}",
  "tags": ["short", "lowercase", "free-form", "tags"]   // 1-4 tags. Examples: "spouse", "github", "san-francisco", "running-bit", "favorite-food"
}

Rules:
- "subject" defaults to "${senderName}" but use a different name if the fact is about someone they referenced.
- "category" must be from the list above. Pick the closest — use "other" only as last resort.
- "tags" should be specific and reusable (so a future query can find related memories). Lowercase, hyphenated.
- For "inside-joke" category, capture the bit AND tag with "running-bit" or similar.
- "relationship" = facts about how they relate to OTHER people (their wife's name, who their boss is, their kid's name).
- Skip ephemeral details (mood, what they ate today). Capture only durable facts.
- Skip facts already in existing memories.

Output ONLY the JSON array, nothing else. Output [] if nothing worth saving.`;

  try {
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 1024,
      system: prompt,
      messages: claudeMessages.slice(-8),
    });
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return [];
    const items = JSON.parse(match[0]);
    if (!Array.isArray(items)) return [];
    const insert = db.prepare('INSERT INTO memories (channel_id, content, source, subject, category, tags) VALUES (?, ?, ?, ?, ?, ?)');
    const saved = [];
    for (const it of items) {
      // Backward-compat: accept plain strings too
      if (typeof it === 'string' && it.length > 3 && it.length < 500) {
        insert.run(channelId, it, 'ai', senderName, null, null);
        saved.push({ content: it });
        continue;
      }
      if (!it || typeof it !== 'object') continue;
      const content = (it.content || '').trim();
      if (!content || content.length < 3 || content.length > 500) continue;
      const subject = (it.subject || senderName).trim().slice(0, 100);
      const category = MEMORY_CATEGORIES.includes(it.category) ? it.category : 'other';
      const tags = Array.isArray(it.tags) ? JSON.stringify(it.tags.filter(t => typeof t === 'string' && t.length).slice(0, 6)) : null;
      insert.run(channelId, content, 'ai', subject, category, tags);
      saved.push({ content, subject, category, tags: it.tags });
    }
    return saved;
  } catch (err) {
    console.error('Memory extraction error:', err.message);
    return [];
  }
}

async function maybeUpdateSummary(channelId, claudeMessages) {
  if (claudeMessages.length < 12) return;
  const convo = getConvo.get(channelId);
  const ageSecs = convo?.summary_updated_at ? Math.floor(Date.now() / 1000) - convo.summary_updated_at : Infinity;
  if (ageSecs < 3600) return;

  const oldMessages = claudeMessages.slice(0, -6);
  const transcript = oldMessages.map(m => `${m.role}: ${m.content}`).join('\n');
  try {
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 1024,
      system: `Summarize this Slack conversation in 3-5 sentences. Capture topics discussed, decisions made, ongoing threads. Be concise.`,
      messages: [{ role: 'user', content: transcript }],
    });
    const summary = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    db.prepare('UPDATE conversations SET summary = ?, summary_updated_at = strftime(\'%s\',\'now\') WHERE channel_id = ?').run(summary, channelId);
  } catch (err) {
    console.error('Summary update error:', err.message);
  }
}

function buildApprovalBlocks(draft, senderName, confidence, draftId, triggerText) {
  const confidenceStr = confidence ? ` · confidence ${confidence}/10` : '';
  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: `*Draft for ${senderName}*${confidenceStr}` } },
  ];
  if (triggerText) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `*${senderName} said:*` }] });
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '> ' + triggerText.replace(/\n/g, '\n> ').slice(0, 2900) } });
    blocks.push({ type: 'divider' });
  }
  blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '```' + draft + '```' } });
  blocks.push({
    type: 'actions',
    block_id: `approve_${draftId}`,
    elements: [
      { type: 'button', action_id: 'send_draft', text: { type: 'plain_text', text: '✓ Send' }, style: 'primary', value: draftId },
      { type: 'button', action_id: 'edit_draft', text: { type: 'plain_text', text: '✎ Edit' }, value: draftId },
      { type: 'button', action_id: 'regen_draft', text: { type: 'plain_text', text: '↻ Regenerate' }, value: draftId },
      { type: 'button', action_id: 'skip_draft', text: { type: 'plain_text', text: '✕ Skip' }, style: 'danger', value: draftId },
    ],
  });
  return blocks;
}

async function sendApprovalDM(draftId, draft, senderName, confidence, triggerText) {
  if (!OWNER_USER_ID) {
    console.warn('OWNER_USER_ID not set, cannot send approval DM');
    return null;
  }
  try {
    const im = await botClient.conversations.open({ users: OWNER_USER_ID });
    const channel = im.channel.id;
    const result = await botClient.chat.postMessage({
      channel,
      text: `Draft for ${senderName}`,
      blocks: buildApprovalBlocks(draft, senderName, confidence, draftId, triggerText),
    });
    db.prepare('UPDATE pending_drafts SET approval_message_ts = ?, approval_channel = ? WHERE id = ?').run(result.ts, channel, draftId);
    return { channel, ts: result.ts };
  } catch (err) {
    console.error('Approval DM error:', err.message);
    return null;
  }
}

// Auto-off timer
setInterval(() => {
  const now = Math.floor(Date.now() / 1000);
  const expired = db.prepare('SELECT channel_id FROM conversations WHERE auto_off_at IS NOT NULL AND auto_off_at <= ? AND ai_enabled = 1').all(now);
  for (const { channel_id } of expired) {
    db.prepare('UPDATE conversations SET ai_enabled = 0, auto_off_at = NULL WHERE channel_id = ?').run(channel_id);
    emit('conversation.updated', { channel_id });
    console.log(`[${new Date().toISOString()}] Auto-off triggered for ${channel_id}`);
  }
  // Idle-based auto-off (NEW): turn off AI if no messages for N hours
  const idle = db.prepare(`
    SELECT channel_id, auto_off_idle_hours, last_message_at FROM conversations
    WHERE ai_enabled = 1 AND auto_off_idle_hours > 0 AND last_message_at IS NOT NULL
      AND (? - last_message_at) >= (auto_off_idle_hours * 3600)
  `).all(now);
  for (const c of idle) {
    db.prepare('UPDATE conversations SET ai_enabled = 0 WHERE channel_id = ?').run(c.channel_id);
    emit('conversation.updated', { channel_id: c.channel_id });
    console.log(`[${new Date().toISOString()}] Idle auto-off triggered for ${c.channel_id} (${c.auto_off_idle_hours}h)`);
  }
  // Expire pending drafts whose expires_at has passed
  const expiredDrafts = db.prepare(`SELECT id FROM pending_drafts WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?`).all(now);
  if (expiredDrafts.length) {
    db.prepare(`UPDATE pending_drafts SET status = 'expired' WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?`).run(now);
    for (const e of expiredDrafts) emit('pending.expired', { id: e.id });
  }
}, 60000);

// Slash command
slack.command('/ai', async ({ command, ack, respond }) => {
  await ack();
  const channelId = command.channel_id;
  const parts = command.text.trim().split(' ');
  const sub = parts[0].toLowerCase();
  const rest = parts.slice(1).join(' ').trim();

  if (sub === 'on') {
    const hours = rest ? parseInt(rest) : null;
    const autoOffAt = hours ? Math.floor(Date.now() / 1000) + hours * 3600 : null;
    db.prepare(`INSERT INTO conversations (channel_id, ai_enabled, auto_off_at, last_enabled_at) VALUES (?, 1, ?, strftime('%s','now'))
      ON CONFLICT(channel_id) DO UPDATE SET ai_enabled = 1, auto_off_at = ?, last_enabled_at = strftime('%s','now')`).run(channelId, autoOffAt, autoOffAt);
    await respond({ text: hours ? `🤖 AI enabled for ${hours}h` : '🤖 AI responses enabled', response_type: 'ephemeral' });

  } else if (sub === 'off') {
    setEnabled.run(channelId, 0, 0, 0);
    await respond({ text: '⏹️ AI responses disabled', response_type: 'ephemeral' });

  } else if (sub === 'snooze') {
    const m = rest.match(/^(\d+)\s*([mh]?)/i);
    if (!m) { await respond({ text: 'Usage: `/ai snooze 30m` or `/ai snooze 2h`', response_type: 'ephemeral' }); return; }
    const num = parseInt(m[1]);
    const unit = (m[2] || 'm').toLowerCase();
    const secs = unit === 'h' ? num * 3600 : num * 60;
    const until = Math.floor(Date.now() / 1000) + secs;
    db.prepare(`INSERT INTO conversations (channel_id, ai_enabled, auto_off_at) VALUES (?, 0, ?) ON CONFLICT(channel_id) DO UPDATE SET ai_enabled = 0, auto_off_at = ?`).run(channelId, until, until);
    await respond({ text: `😴 Snoozed for ${num}${unit}`, response_type: 'ephemeral' });

  } else if (sub === 'why') {
    const recent = db.prepare('SELECT * FROM activity WHERE channel_id = ? ORDER BY ts DESC LIMIT 1').get(channelId);
    if (!recent) { await respond({ text: 'No recent AI activity here', response_type: 'ephemeral' }); return; }
    const memories = getMemories(channelId);
    const convo = getConvo.get(channelId);
    const lines = [
      `*Last response* (${new Date(recent.ts * 1000).toLocaleString()})`,
      `> ${recent.preview}`,
      recent.confidence ? `Confidence: ${recent.confidence}/10` : '',
      convo?.style ? `Style: _${convo.style.slice(0, 100)}_` : '',
      memories.length ? `Memories used:\n${memories.map(m => `• ${m.content}`).join('\n')}` : 'No memories yet',
    ].filter(Boolean);
    await respond({ text: lines.join('\n'), response_type: 'ephemeral' });

  } else if (sub === 'draft') {
    const convo = getConvo.get(channelId);
    if (rest === 'on') {
      db.prepare('UPDATE conversations SET draft_mode = 1 WHERE channel_id = ?').run(channelId);
      await respond({ text: '📝 Draft mode on', response_type: 'ephemeral' });
    } else if (rest === 'off') {
      db.prepare('UPDATE conversations SET draft_mode = 0 WHERE channel_id = ?').run(channelId);
      await respond({ text: '✅ Draft mode off', response_type: 'ephemeral' });
    } else if (!convo?.user_id) {
      await respond({ text: 'No conversation context yet', response_type: 'ephemeral' });
    } else {
      try {
        const history = await getHistory(channelId, 10);
        const senderName = await getUserName(convo.user_id);
        const claudeMessages = history.filter(m => !m.subtype && m.text).map(m => ({ role: m.user === convo.user_id ? 'user' : 'assistant', content: m.text }));
        const { text } = await generateResponse(claudeMessages, senderName, channelId);
        await respond({ text: `*Draft:*\n${text}`, response_type: 'ephemeral' });
      } catch (err) {
        await respond({ text: `Error: ${err.message}`, response_type: 'ephemeral' });
      }
    }

  } else if (sub === 'shadow') {
    const on = rest === 'on';
    db.prepare('UPDATE conversations SET shadow_mode = ? WHERE channel_id = ?').run(on ? 1 : 0, channelId);
    await respond({ text: on ? '👻 Shadow mode on — generating drafts silently' : 'Shadow mode off', response_type: 'ephemeral' });

  } else if (sub === 'memory' || sub === 'memories') {
    const memories = getMemories(channelId);
    if (rest.startsWith('add ')) {
      const fact = rest.slice(4).trim();
      db.prepare('INSERT INTO memories (channel_id, content, source) VALUES (?, ?, ?)').run(channelId, fact, 'user');
      await respond({ text: `📌 Memory added: ${fact}`, response_type: 'ephemeral' });
    } else if (rest === 'clear') {
      db.prepare('DELETE FROM memories WHERE channel_id = ?').run(channelId);
      await respond({ text: '🗑️ Memories cleared', response_type: 'ephemeral' });
    } else if (memories.length) {
      await respond({ text: `*Memories:*\n${memories.map(m => `• ${m.content}`).join('\n')}`, response_type: 'ephemeral' });
    } else {
      await respond({ text: 'No memories yet. Use `/ai memory add [fact]`', response_type: 'ephemeral' });
    }

  } else if (sub === 'style') {
    if (!rest) { await respond({ text: 'Usage: `/ai style [text]`', response_type: 'ephemeral' }); return; }
    db.prepare('INSERT INTO conversations (channel_id, style, ai_enabled) VALUES (?, ?, 0) ON CONFLICT(channel_id) DO UPDATE SET style = ?').run(channelId, rest, rest);
    await respond({ text: `✅ Style set: _${rest}_`, response_type: 'ephemeral' });

  } else if (sub === 'global') {
    if (!rest) { await respond({ text: 'Usage: `/ai global [text]`', response_type: 'ephemeral' }); return; }
    setSetting.run('global_style', rest);
    await respond({ text: `✅ Global style set`, response_type: 'ephemeral' });

  } else if (sub === 'clear') {
    clearStyle.run(channelId);
    await respond({ text: '🗑️ Conversation style cleared', response_type: 'ephemeral' });

  } else if (sub === 'status') {
    const globalStyle = getSetting.get('global_style')?.value || '_not set_';
    const convo = getConvo.get(channelId);
    const enabled = convo?.ai_enabled ? '🟢 on' : '🔴 off';
    const flags = [
      convo?.draft_mode ? 'draft' : null,
      convo?.shadow_mode ? 'shadow' : null,
      convo?.use_threads ? 'threads' : null,
    ].filter(Boolean).join(' · ');
    const memCount = getMemories(channelId).length;
    const quiet = isQuietHours() ? '\n• ⏸️ Quiet hours active' : '';
    await respond({
      text: `*AI Status*\n• ${enabled}${flags ? ` (${flags})` : ''}${quiet}\n• Memories: ${memCount}\n• Style: ${convo?.style || '_not set_'}\n• Global: ${globalStyle}`,
      response_type: 'ephemeral',
    });

  } else {
    await respond({
      text: '*Commands:* `/ai on [hours]` · `/ai off` · `/ai snooze 30m` · `/ai style [text]` · `/ai global [text]` · `/ai draft [on|off]` · `/ai shadow [on|off]` · `/ai memory [add ...|clear]` · `/ai why` · `/ai clear` · `/ai status`',
      response_type: 'ephemeral',
    });
  }
});

// Approval button handlers
async function loadDraft(draftId) {
  return db.prepare('SELECT * FROM pending_drafts WHERE id = ?').get(draftId);
}

async function updateApprovalMessage(draft, statusText, color) {
  if (!draft.approval_channel || !draft.approval_message_ts) return;
  try {
    const blocks = [
      { type: 'section', text: { type: 'mrkdwn', text: `*${statusText}* — ${draft.user_name}` } },
    ];
    if (draft.trigger_text) {
      blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `*${draft.user_name} said:*` }] });
      blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '> ' + draft.trigger_text.replace(/\n/g, '\n> ').slice(0, 2900) } });
      blocks.push({ type: 'divider' });
    }
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '```' + draft.draft + '```' } });
    await botClient.chat.update({
      channel: draft.approval_channel,
      ts: draft.approval_message_ts,
      text: statusText,
      blocks,
    });
  } catch (err) {
    console.error('Update approval message error:', err.message);
  }
}

slack.action('send_draft', async ({ ack, body, action }) => {
  await ack();
  const draftId = action.value;
  const draft = await loadDraft(draftId);
  if (!draft || draft.status !== 'pending') return;
  try {
    const tools = getTools();
    const parts = tools.multiMessage ? splitIntoMessages(draft.draft, tools.multiMessageMaxParts || 3) : [draft.draft];
    let delays;
    if (parts.length > 1) {
      delays = await sendHumanLike(draft.channel_id, parts, draft.thread_ts, tools);
    } else {
      await userClient.chat.postMessage({
        channel: draft.channel_id,
        text: parts[0],
        ...(draft.thread_ts ? { thread_ts: draft.thread_ts } : {}),
      });
      delays = [0];
    }
    const totalDelay = delays.reduce((a, b) => a + b, 0);
    db.prepare(`UPDATE pending_drafts SET status = 'sent' WHERE id = ?`).run(draftId);
    db.prepare(`INSERT INTO audit (channel_id, original, edited, sent, parts, delays_json, total_delay_ms) VALUES (?, ?, NULL, 1, ?, ?, ?)`)
      .run(draft.channel_id, draft.draft, parts.length, JSON.stringify(delays), totalDelay);
    emit('pending.resolved', { id: draftId, status: 'sent' });
    emit('audit.added', { channel_id: draft.channel_id });
    await updateApprovalMessage(draft, '✓ Sent');
  } catch (err) {
    console.error('Send draft error:', err.message);
  }
});

slack.action('skip_draft', async ({ ack, body, action }) => {
  await ack();
  const draftId = action.value;
  const draft = await loadDraft(draftId);
  if (!draft || draft.status !== 'pending') return;
  db.prepare(`UPDATE pending_drafts SET status = 'skipped' WHERE id = ?`).run(draftId);
  db.prepare(`INSERT INTO audit (channel_id, original, edited, sent) VALUES (?, ?, NULL, 0)`).run(draft.channel_id, draft.draft);
  emit('pending.resolved', { id: draftId, status: 'skipped' });
  emit('audit.added', { channel_id: draft.channel_id });
  await updateApprovalMessage(draft, '✕ Skipped');
});

slack.action('regen_draft', async ({ ack, body, action, client }) => {
  await ack();
  const draftId = action.value;
  const draft = await loadDraft(draftId);
  if (!draft || draft.status !== 'pending') return;
  try {
    const history = await getHistory(draft.channel_id, 10);
    const claudeMessages = history.filter(m => !m.subtype && m.text).map(m => ({ role: m.user === draft.user_id ? 'user' : 'assistant', content: m.text }));
    const { text, confidence } = await generateResponse(claudeMessages, draft.user_name, draft.channel_id, { withConfidence: true, regenerateHint: 'Try a different angle or tone than before.' });
    db.prepare('UPDATE pending_drafts SET draft = ?, confidence = ? WHERE id = ?').run(text, confidence, draftId);
    if (draft.approval_channel && draft.approval_message_ts) {
      await botClient.chat.update({
        channel: draft.approval_channel,
        ts: draft.approval_message_ts,
        text: `Draft for ${draft.user_name}`,
        blocks: buildApprovalBlocks(text, draft.user_name, confidence, draftId, draft.trigger_text),
      });
    }
  } catch (err) {
    console.error('Regen error:', err.message);
  }
});

slack.action('edit_draft', async ({ ack, body, action, client }) => {
  await ack();
  const draftId = action.value;
  const draft = await loadDraft(draftId);
  if (!draft || draft.status !== 'pending') return;
  try {
    await client.views.open({
      trigger_id: body.trigger_id,
      view: {
        type: 'modal',
        callback_id: 'edit_draft_submit',
        private_metadata: draftId,
        title: { type: 'plain_text', text: 'Edit Draft' },
        submit: { type: 'plain_text', text: 'Send' },
        close: { type: 'plain_text', text: 'Cancel' },
        blocks: [
          { type: 'section', text: { type: 'mrkdwn', text: `Editing reply to *${draft.user_name}*` } },
          {
            type: 'input',
            block_id: 'draft_block',
            label: { type: 'plain_text', text: 'Message' },
            element: {
              type: 'plain_text_input',
              action_id: 'draft_text',
              multiline: true,
              initial_value: draft.draft,
            },
          },
        ],
      },
    });
  } catch (err) {
    console.error('Open modal error:', err.message);
  }
});

slack.view('edit_draft_submit', async ({ ack, view, body }) => {
  await ack();
  const draftId = view.private_metadata;
  const edited = view.state.values.draft_block.draft_text.value;
  const draft = await loadDraft(draftId);
  if (!draft || draft.status !== 'pending') return;
  try {
    const tools = getTools();
    const parts = tools.multiMessage ? splitIntoMessages(edited, tools.multiMessageMaxParts || 3) : [edited];
    let delays;
    if (parts.length > 1) {
      delays = await sendHumanLike(draft.channel_id, parts, draft.thread_ts, tools);
    } else {
      await userClient.chat.postMessage({
        channel: draft.channel_id,
        text: parts[0],
        ...(draft.thread_ts ? { thread_ts: draft.thread_ts } : {}),
      });
      delays = [0];
    }
    const totalDelay = delays.reduce((a, b) => a + b, 0);
    db.prepare(`UPDATE pending_drafts SET status = 'edited', draft = ? WHERE id = ?`).run(edited, draftId);
    db.prepare(`INSERT INTO audit (channel_id, original, edited, sent, parts, delays_json, total_delay_ms) VALUES (?, ?, ?, 1, ?, ?, ?)`)
      .run(draft.channel_id, draft.draft, edited, parts.length, JSON.stringify(delays), totalDelay);
    emit('pending.resolved', { id: draftId, status: 'edited' });
    emit('audit.added', { channel_id: draft.channel_id });
    await updateApprovalMessage({ ...draft, draft: edited }, '✎ Edited & Sent');
  } catch (err) {
    console.error('Edit submit error:', err.message);
  }
});

// Message handler
const isProcessed = db.prepare('SELECT 1 FROM processed_messages WHERE channel_id = ? AND ts = ?');
const markProcessedStmt = db.prepare('INSERT OR IGNORE INTO processed_messages (channel_id, ts, outcome) VALUES (?, ?, ?)');
function markProcessed(channelId, ts, outcome) {
  if (!ts) return;
  try { markProcessedStmt.run(channelId, String(ts), outcome || 'noop'); } catch {}
}

async function processInbound(message) {
  if (message.subtype || message.bot_id) return;

  // Hard dedup: any message with a ts we've already processed never runs through the pipeline again
  if (message.ts && message.channel) {
    if (isProcessed.get(message.channel, String(message.ts))) {
      return;
    }
  }

  let outcome = 'noop';
  try {
    outcome = await runProcessInbound(message);
  } finally {
    if (message.ts && message.channel) {
      markProcessed(message.channel, message.ts, outcome);
    }
  }
}

async function runProcessInbound(message) {
  // Capture owner messages for style learning, but don't reply
  if (OWNER_USER_ID && message.user === OWNER_USER_ID) {
    if (message.text && message.text.trim().length > 0) {
      try {
        db.prepare('INSERT INTO owner_messages (channel_id, text) VALUES (?, ?)').run(message.channel, message.text);
        emit('owner.message', { channel_id: message.channel });
        const count = db.prepare('SELECT COUNT(*) as c FROM owner_messages').get().c;
        const lastSynthTs = parseInt(getSetting.get('owner_style_updated_at')?.value || '0');
        const sinceLastMs = Date.now() - lastSynthTs * 1000;
        if (count % 25 === 0 || sinceLastMs > 6 * 3600 * 1000) {
          synthesizeOwnerStyle().catch(err => console.error('owner synth error:', err.message));
        }
      } catch (err) { console.error('owner capture error:', err.message); }
    }
    return 'owner-captured';
  }

  const channelId = message.channel;
  const userId = message.user;
  const userName = await getUserName(userId);

  db.prepare(`INSERT INTO conversations (channel_id, user_id, user_name, ai_enabled, last_message_at) VALUES (?, ?, ?, 0, strftime('%s','now'))
    ON CONFLICT(channel_id) DO UPDATE SET user_id = ?, user_name = ?, last_message_at = strftime('%s','now')`)
    .run(channelId, userId, userName, userId, userName);

  const convo = getConvo.get(channelId);

  // Auto-off expiry
  if (convo.auto_off_at && convo.auto_off_at <= Math.floor(Date.now() / 1000)) {
    db.prepare('UPDATE conversations SET ai_enabled = 0, auto_off_at = NULL WHERE channel_id = ?').run(channelId);
  }

  const refreshed = getConvo.get(channelId);
  const shouldGenerate = refreshed.ai_enabled || refreshed.shadow_mode;
  if (!shouldGenerate) return 'ai-disabled';

  // Quiet hours blocks live sending but NOT shadow generation
  if (refreshed.ai_enabled && isQuietHours()) {
    console.log(`[${new Date().toISOString()}] Quiet hours — skipping ${channelId}`);
    return 'quiet-hours';
  }

  // Vacation mode — send the canned vacation message (once per channel per vacation period)
  if (refreshed.ai_enabled && isOnVacation()) {
    const vac = getVacation();
    if (vac.message) {
      const lastVacReply = db.prepare(`SELECT ts FROM activity WHERE channel_id = ? AND preview LIKE '[vacation]%' ORDER BY ts DESC LIMIT 1`).get(channelId);
      const recently = lastVacReply && (Math.floor(Date.now() / 1000) - lastVacReply.ts) < 86400;
      if (!recently) {
        try {
          await userClient.chat.postMessage({ channel: channelId, text: vac.message });
          db.prepare('INSERT INTO activity (channel_id, user_name, preview, sent) VALUES (?, ?, ?, 1)').run(channelId, userName, '[vacation] ' + vac.message.slice(0, 200));
          emit('activity.added', { channel_id: channelId });
          console.log(`[${new Date().toISOString()}] Vacation auto-reply for ${channelId}`);
        } catch (err) { console.error('Vacation reply error:', err.message); }
      }
    } else {
      console.log(`[${new Date().toISOString()}] Vacation mode — skipping ${channelId}`);
    }
    return 'vacation';
  }

  // Smart triggers
  if (refreshed.ai_enabled && !shouldRespond(refreshed, message)) {
    console.log(`[${new Date().toISOString()}] Trigger filter blocked ${channelId}`);
    return 'trigger-filtered';
  }

  const tools = getTools();

  // Pre-filter: short acks, emoji-only, min length
  if (refreshed.ai_enabled) {
    const pre = preFilterMessage(message.text, tools);
    if (pre.skip) {
      console.log(`[${new Date().toISOString()}] Pre-filter skip (${pre.reason}) ${channelId}`);
      return `pre-filter:${pre.reason}`;
    }
    const rl = checkRateLimit(channelId, tools);
    if (rl.skip) {
      console.log(`[${new Date().toISOString()}] Rate-limit skip (${rl.reason}) ${channelId}`);
      return `rate-limit:${rl.reason}`;
    }
  }

  try {
    const history = await getHistory(channelId, 20);
    const claudeMessages = history
      .filter(m => !m.subtype && m.text)
      .map(m => ({ role: m.user === userId ? 'user' : 'assistant', content: m.text }));

    if (claudeMessages.length === 0) return 'no-history';

    // AI silence gate — let the model decide whether to respond at all
    if (refreshed.ai_enabled && tools.silenceGate) {
      const gate = await silenceGate(claudeMessages, userName, tools);
      if (!gate.respond) {
        console.log(`[${new Date().toISOString()}] Silence gate skip (${gate.reason}) ${channelId}`);
        db.prepare('INSERT INTO activity (channel_id, user_name, preview, draft_mode, confidence, shadow, sent) VALUES (?, ?, ?, 0, NULL, 0, 0)')
          .run(channelId, userName, `[silence] ${gate.reason || 'AI chose not to respond'}`.slice(0, 200));
        return 'silence-gate';
      }
    }

    // Update summary if needed (background, no await)
    maybeUpdateSummary(channelId, claudeMessages).catch(() => {});

    const wantsConfidence = refreshed.confidence_threshold > 0 || refreshed.draft_mode;
    const wantsMulti = tools.multiMessage ? Math.max(1, tools.multiMessageMaxParts || 3) : 0;
    console.log(`[${new Date().toISOString()}] Generating in ${channelId} for ${userName}${refreshed.shadow_mode && !refreshed.ai_enabled ? ' (shadow)' : ''}`);
    const { text: reply, confidence } = await generateResponse(claudeMessages, userName, channelId, { withConfidence: wantsConfidence, multiMessage: wantsMulti, message });
    if (!reply) return 'no-reply';

    const isShadow = refreshed.shadow_mode && !refreshed.ai_enabled;
    const needsApproval = refreshed.draft_mode || (refreshed.confidence_threshold > 0 && (confidence ?? 10) < refreshed.confidence_threshold);

    db.prepare('INSERT INTO activity (channel_id, user_name, preview, draft_mode, confidence, shadow, sent) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(channelId, userName, reply.slice(0, 200), needsApproval ? 1 : 0, confidence, isShadow ? 1 : 0, (isShadow || needsApproval) ? 0 : 1);

    if (isShadow) {
      console.log(`[${new Date().toISOString()}] Shadow for ${userName}: ${reply.slice(0, 80)}`);
      return 'shadow';
    }

    if (needsApproval) {
      const draftId = `d_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const threadTs = refreshed.use_threads ? (message.thread_ts || message.ts) : null;
      const triggerText = message.text || '';
      const timeoutMin = (tools.draftTimeoutMinutes || 30);
      const expiresAt = Math.floor(Date.now() / 1000) + timeoutMin * 60;
      db.prepare('INSERT INTO pending_drafts (id, channel_id, user_id, user_name, draft, trigger_text, confidence, thread_ts, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(draftId, channelId, userId, userName, reply, triggerText, confidence, threadTs, expiresAt);
      await sendApprovalDM(draftId, reply, userName, confidence, triggerText);
      emit('pending.created', { id: draftId, channel_id: channelId, user_name: userName });
      emit('activity.added', {});
      console.log(`[${new Date().toISOString()}] Approval queued for ${userName} (conf ${confidence}, expires in ${timeoutMin}m)`);
      return 'queued-approval';
    }

    // Send — split into parts if multi-message is on, send with human-like pacing
    const threadTs = refreshed.use_threads ? (message.thread_ts || message.ts) : null;
    const parts = tools.multiMessage ? splitIntoMessages(reply, tools.multiMessageMaxParts || 3) : [reply];
    let delays;
    if (parts.length > 1) {
      console.log(`[${new Date().toISOString()}] Sending ${parts.length} parts to ${userName}`);
      delays = await sendHumanLike(channelId, parts, threadTs, tools);
      console.log(`[${new Date().toISOString()}] Replied to ${userName} in ${parts.length} parts (delays: ${delays.map(d => Math.round(d/100)/10 + 's').join(', ')})`);
    } else {
      const delay = computeDelay(parts[0], tools, true);
      if (delay > 0) await new Promise(r => setTimeout(r, delay));
      const postOpts = { channel: channelId, text: parts[0] };
      if (threadTs) postOpts.thread_ts = threadTs;
      await userClient.chat.postMessage(postOpts);
      delays = [delay];
      console.log(`[${new Date().toISOString()}] Replied to ${userName} after ${Math.round(delay/100)/10}s: ${parts[0].slice(0, 80)}`);
    }
    const totalDelay = delays.reduce((a, b) => a + b, 0);
    db.prepare('INSERT INTO audit (channel_id, original, edited, sent, parts, delays_json, total_delay_ms) VALUES (?, ?, NULL, 1, ?, ?, ?)')
      .run(channelId, reply, parts.length, JSON.stringify(delays), totalDelay);
    emit('activity.added', { channel_id: channelId, user_name: userName });
    emit('audit.added', { channel_id: channelId });

    // Background memory extraction (every ~5 messages)
    if (claudeMessages.length % 5 === 0) {
      extractMemories(claudeMessages, userName, channelId).catch(() => {});
    }
    return 'sent';
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Error:`, err.message);
    return 'error';
  }
}

slack.message(async ({ message }) => {
  await processInbound(message);
});

// =====================================================
// MPIM poller — for group DMs the bot isn't a member of
// =====================================================
// Cache MPIM list — refresh every 5 minutes, not every poll
let mpimListCache = { ts: 0, mpims: [] };
async function refreshMpimList() {
  const now = Date.now();
  if (now - mpimListCache.ts < 5 * 60 * 1000 && mpimListCache.mpims.length) return mpimListCache.mpims;
  try {
    const out = [];
    let cursor;
    do {
      const res = await userClient.users.conversations({ types: 'mpim', limit: 100, cursor });
      for (const ch of (res.channels || [])) {
        out.push({ id: ch.id, dormant: !!ch.properties?.is_dormant, updated: ch.updated, purpose: ch.purpose?.value });
      }
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
    mpimListCache = { ts: now, mpims: out };
    // Mark all as polling, plus seed conversations rows for any new ones
    const upd = db.prepare(`UPDATE conversations SET polling = 1 WHERE channel_id = ?`);
    const ins = db.prepare(`INSERT OR IGNORE INTO conversations (channel_id, user_name, polling) VALUES (?, ?, 1)`);
    for (const m of out) {
      const name = m.purpose ? m.purpose.replace(/^Group messaging with: /, '') : m.id;
      ins.run(m.id, name);
      upd.run(m.id);
    }
  } catch (err) {
    console.error('MPIM list error:', err.message);
  }
  return mpimListCache.mpims;
}

async function pollOneChannel(channelId) {
  try {
    const row = db.prepare('SELECT last_polled_ts FROM conversations WHERE channel_id = ?').get(channelId);
    // Slack's `oldest` is inclusive — to avoid re-fetching the boundary message we filter manually after.
    // First-time seed: fetch only the most recent message to set a baseline; don't process anything yet.
    if (!row?.last_polled_ts) {
      const seed = await userClient.conversations.history({ channel: channelId, limit: 1 });
      const seedTs = seed.messages?.[0]?.ts || (Date.now() / 1000).toFixed(6);
      db.prepare('UPDATE conversations SET last_polled_ts = ? WHERE channel_id = ?').run(seedTs, channelId);
      return 0;
    }
    const oldest = row.last_polled_ts;
    const hist = await userClient.conversations.history({ channel: channelId, oldest, limit: 20 });
    const allMsgs = hist.messages || [];

    // Compute the highest ts in the response (regardless of whether we'll process it).
    // This advances the cursor even when all returned messages get filtered or deduped.
    let cursorTs = oldest;
    for (const m of allMsgs) {
      if (m.ts && parseFloat(m.ts) > parseFloat(cursorTs)) cursorTs = m.ts;
    }
    if (cursorTs !== oldest) {
      db.prepare('UPDATE conversations SET last_polled_ts = ?, last_message_at = ? WHERE channel_id = ?')
        .run(cursorTs, Math.floor(parseFloat(cursorTs)), channelId);
    }

    // Now actually process each new, non-bot, non-subtype message
    const messages = allMsgs
      .filter(m => !m.subtype && !m.bot_id && m.ts && parseFloat(m.ts) > parseFloat(oldest));
    messages.reverse(); // oldest first
    for (const m of messages) {
      await processInbound({ ...m, channel: channelId });
    }
    return messages.length;
  } catch (err) {
    if (!String(err.message).includes('ratelimited')) {
      console.error(`Poll error ${channelId}:`, err.message);
    }
    return 0;
  }
}

async function pollMpims() {
  const mpims = await refreshMpimList();
  if (!mpims.length) return;

  // Only poll channels where AI is enabled. Saves rate limit + only fires when relevant.
  const enabledIds = new Set(
    db.prepare('SELECT channel_id FROM conversations WHERE ai_enabled = 1').all().map(r => r.channel_id)
  );

  const tickKey = 'poll_tick';
  const tick = (parseInt(getSetting.get(tickKey)?.value || '0') + 1) % 1000;
  setSetting.run(tickKey, String(tick));

  const toPoll = mpims.filter(m => enabledIds.has(m.id) && (!m.dormant || tick % 6 === 0));
  for (const m of toPoll) {
    await pollOneChannel(m.id);
  }
}

let mpimPollInterval = null;
function startMpimPoller() {
  if (mpimPollInterval) return;
  pollMpims().catch(() => {});
  mpimPollInterval = setInterval(() => pollMpims().catch(() => {}), 10_000);
  console.log(`[${new Date().toISOString()}] MPIM poller started (10s active / ~1min dormant)`);
}

// SSE clients
const sseClients = new Set();
function emit(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch {}
  }
}

// REST API
const api = express();
api.use(express.json({ limit: '10mb' }));
api.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ===== Owner (Austin) self-learning =====
api.get('/api/owner', (req, res) => {
  const messageCount = db.prepare('SELECT COUNT(*) as c FROM owner_messages').get().c;
  const updatedAt = parseInt(getSetting.get('owner_style_updated_at')?.value || '0');
  res.json({
    style: getOwnerStyle(),
    memories: getOwnerMemories(),
    messageCount,
    styleUpdatedAt: updatedAt || null,
  });
});

api.put('/api/owner/style', (req, res) => {
  const { style } = req.body;
  if (style == null) return res.status(400).json({ error: 'style required' });
  setSetting.run('owner_style', style);
  setSetting.run('owner_style_updated_at', String(Math.floor(Date.now() / 1000)));
  emit('owner.updated', {});
  res.json({ ok: true });
});

api.post('/api/owner/sync', async (req, res) => {
  const result = await synthesizeOwnerStyle();
  if (result) emit('owner.updated', {});
  res.json({ ok: true, result });
});

api.get('/api/owner/messages', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 100, 500);
  const rows = db.prepare('SELECT id, channel_id, text, ts FROM owner_messages ORDER BY ts DESC LIMIT ?').all(limit);
  res.json(rows);
});

api.post('/api/owner/memories', (req, res) => {
  const { content, category, tags } = req.body;
  if (!content) return res.status(400).json({ error: 'content required' });
  const cat = MEMORY_CATEGORIES.includes(category) ? category : null;
  const tagsJson = Array.isArray(tags) ? JSON.stringify(tags.slice(0, 6)) : null;
  const r = db.prepare('INSERT INTO owner_memories (content, source, category, tags) VALUES (?, ?, ?, ?)').run(content, 'user', cat, tagsJson);
  emit('owner.updated', {});
  res.json({ ok: true, id: r.lastInsertRowid });
});

api.put('/api/owner/memories/:id', (req, res) => {
  const { content, category, tags } = req.body;
  const cat = category != null ? (MEMORY_CATEGORIES.includes(category) ? category : null) : undefined;
  const tagsJson = tags !== undefined ? (Array.isArray(tags) ? JSON.stringify(tags.slice(0, 6)) : null) : undefined;
  db.prepare(`UPDATE owner_memories SET
    content = COALESCE(?, content),
    category = COALESCE(?, category),
    tags = COALESCE(?, tags)
    WHERE id = ?`).run(content ?? null, cat ?? null, tagsJson ?? null, req.params.id);
  emit('owner.updated', {});
  res.json({ ok: true });
});

api.delete('/api/owner/memories/:id', (req, res) => {
  db.prepare('DELETE FROM owner_memories WHERE id = ?').run(req.params.id);
  emit('owner.updated', {});
  res.json({ ok: true });
});

// Test compose — generate a reply without sending
api.post('/api/conversations/:channelId/compose', async (req, res) => {
  const { channelId } = req.params;
  const { inbound, persona_id } = req.body;
  if (!inbound) return res.status(400).json({ error: 'inbound required' });
  const convo = getConvo.get(channelId);
  if (!convo) return res.status(404).json({ error: 'conversation not found' });
  try {
    // Build minimal claudeMessages: history (last 10) + the test inbound as the latest user msg
    let claudeMessages = [];
    try {
      const history = await getHistory(channelId, 10);
      claudeMessages = history
        .filter(m => !m.subtype && m.text)
        .map(m => ({ role: m.user === convo.user_id ? 'user' : 'assistant', content: m.text }));
    } catch {}
    claudeMessages.push({ role: 'user', content: inbound });

    // Optional one-off persona override for this preview only
    let convoForGen = convo;
    if (persona_id) convoForGen = { ...convo, persona_id, experiment_id: null };
    const origGet = getConvo.get;
    getConvo.get = (id) => id === channelId ? convoForGen : origGet.call(getConvo, id);
    const tools = getTools();
    const wantsMulti = tools.multiMessage ? Math.max(1, tools.multiMessageMaxParts || 3) : 0;
    const { text, confidence } = await generateResponse(claudeMessages, convo.user_name || 'them', channelId, { withConfidence: true, multiMessage: wantsMulti });
    getConvo.get = origGet;

    const parts = tools.multiMessage ? splitIntoMessages(text, tools.multiMessageMaxParts || 3) : [text];
    const delays = parts.map(p => computeDelay(p, tools, false));
    res.json({ text, parts, delays, confidence, total_delay_ms: delays.reduce((a, b) => a + b, 0) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Audit export — CSV
api.get('/api/audit/export', (req, res) => {
  const rows = db.prepare('SELECT * FROM audit ORDER BY ts DESC LIMIT 1000').all();
  const headers = ['id','channel_id','ts','sent','parts','total_delay_ms','original','edited'];
  const esc = (v) => v == null ? '' : `"${String(v).replace(/"/g, '""').replace(/\n/g, '\\n')}"`;
  const csv = [headers.join(','), ...rows.map(r => headers.map(h => esc(r[h])).join(','))].join('\n');
  res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="audit-${Date.now()}.csv"` });
  res.send(csv);
});

// Persona preview — generate a sample for the given prompt
api.post('/api/personas/preview', async (req, res) => {
  const { prompt, inbound } = req.body;
  if (!prompt || !inbound) return res.status(400).json({ error: 'prompt and inbound required' });
  try {
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 512,
      system: prompt + '\n\nReply briefly and conversationally as this persona to the user. Do not mention that you are an AI.',
      messages: [{ role: 'user', content: inbound }],
    });
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    res.json({ text });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Experiments CRUD
api.get('/api/experiments', (req, res) => {
  res.json(db.prepare('SELECT * FROM experiments ORDER BY created_at DESC').all());
});
api.post('/api/experiments', (req, res) => {
  const { name, description, persona_a_id, persona_b_id, split_pct, enabled } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  const r = db.prepare('INSERT INTO experiments (name, description, persona_a_id, persona_b_id, split_pct, enabled) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, description || null, persona_a_id || null, persona_b_id || null, parseInt(split_pct) || 50, enabled ? 1 : 0);
  emit('experiment.added', { id: r.lastInsertRowid });
  res.json({ ok: true, id: r.lastInsertRowid });
});
api.put('/api/experiments/:id', (req, res) => {
  const { name, description, persona_a_id, persona_b_id, split_pct, enabled } = req.body;
  db.prepare(`UPDATE experiments SET
    name = COALESCE(?, name),
    description = COALESCE(?, description),
    persona_a_id = COALESCE(?, persona_a_id),
    persona_b_id = COALESCE(?, persona_b_id),
    split_pct = COALESCE(?, split_pct),
    enabled = COALESCE(?, enabled)
    WHERE id = ?`).run(
      name ?? null, description ?? null,
      persona_a_id ?? null, persona_b_id ?? null,
      split_pct != null ? parseInt(split_pct) : null,
      enabled != null ? (enabled ? 1 : 0) : null,
      req.params.id
    );
  emit('experiment.updated', { id: parseInt(req.params.id) });
  res.json({ ok: true });
});
api.delete('/api/experiments/:id', (req, res) => {
  db.prepare('DELETE FROM experiments WHERE id = ?').run(req.params.id);
  emit('experiment.deleted', { id: parseInt(req.params.id) });
  res.json({ ok: true });
});

// Per-channel outcome heatmap
api.get('/api/stats/heatmap', (req, res) => {
  const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  const rows = db.prepare(`
    SELECT
      channel_id,
      user_name,
      SUM(CASE WHEN sent = 1 AND shadow = 0 AND draft_mode = 0 THEN 1 ELSE 0 END) as sent,
      SUM(CASE WHEN draft_mode = 1 THEN 1 ELSE 0 END) as draft,
      SUM(CASE WHEN shadow = 1 THEN 1 ELSE 0 END) as shadow,
      SUM(CASE WHEN preview LIKE '[silence]%' THEN 1 ELSE 0 END) as silenced,
      COUNT(*) as total
    FROM activity
    WHERE ts >= ? AND user_name IS NOT NULL
    GROUP BY channel_id
    ORDER BY total DESC
    LIMIT 20
  `).all(weekAgo);
  res.json(rows);
});

api.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(`event: hello\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
  sseClients.add(res);
  const heartbeat = setInterval(() => {
    try { res.write(`event: ping\ndata: {}\n\n`); } catch {}
  }, 25000);
  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

api.get('/api/tools', (req, res) => res.json(getTools()));
api.put('/api/tools', (req, res) => {
  const current = getTools();
  const updated = { ...current, ...req.body };
  setSetting.run('tools', JSON.stringify(updated));
  emit('tools.updated', updated);
  res.json({ ok: true, tools: updated });
});

api.get('/api/stats', (req, res) => {
  const now = Math.floor(Date.now() / 1000);
  const dayAgo = now - 86400;
  const weekAgo = now - 7 * 86400;

  const totals = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(ai_enabled) as enabled,
      SUM(draft_mode) as draft,
      SUM(shadow_mode) as shadow,
      SUM(use_threads) as threads
    FROM conversations
  `).get();

  const activity24h = db.prepare(`SELECT COUNT(*) as c FROM activity WHERE ts >= ?`).get(dayAgo).c;
  const activity7d = db.prepare(`SELECT COUNT(*) as c FROM activity WHERE ts >= ?`).get(weekAgo).c;
  const sentCount = db.prepare(`SELECT COUNT(*) as c FROM activity WHERE sent = 1 AND ts >= ?`).get(weekAgo).c;
  const skippedCount = db.prepare(`SELECT COUNT(*) as c FROM audit WHERE sent = 0 AND ts >= ?`).get(weekAgo).c;
  const editedCount = db.prepare(`SELECT COUNT(*) as c FROM audit WHERE edited IS NOT NULL AND ts >= ?`).get(weekAgo).c;

  const personaCount = db.prepare(`SELECT COUNT(*) as c FROM personas`).get().c;
  const memoryCount = db.prepare(`SELECT COUNT(*) as c FROM memories`).get().c;
  const pendingCount = db.prepare(`SELECT COUNT(*) as c FROM pending_drafts WHERE status = 'pending' AND (expires_at IS NULL OR expires_at > ?)`).get(now).c;

  const avgConfidence = db.prepare(`SELECT AVG(confidence) as avg FROM activity WHERE confidence IS NOT NULL AND ts >= ?`).get(weekAgo).avg;

  // Pacing metrics (from audit) — last 7 days
  const pacing = db.prepare(`
    SELECT
      COUNT(*) as total_replies,
      AVG(parts) as avg_parts,
      MAX(parts) as max_parts,
      AVG(total_delay_ms) as avg_delay_ms,
      MAX(total_delay_ms) as max_delay_ms,
      SUM(CASE WHEN parts > 1 THEN 1 ELSE 0 END) as multi_replies
    FROM audit WHERE sent = 1 AND ts >= ?
  `).get(weekAgo);

  // Silence-gate skip count (rows where preview starts with [silence])
  const silenced = db.prepare(`SELECT COUNT(*) as c FROM activity WHERE preview LIKE '[silence]%' AND ts >= ?`).get(weekAgo).c;

  // Hourly activity for the last 24h
  const hourly = db.prepare(`
    SELECT strftime('%H', ts, 'unixepoch') as hr, COUNT(*) as c
    FROM activity WHERE ts >= ?
    GROUP BY hr ORDER BY hr ASC
  `).all(dayAgo);

  // Top conversations by activity in past week
  const topConvos = db.prepare(`
    SELECT user_name, channel_id, COUNT(*) as c
    FROM activity WHERE ts >= ?
    GROUP BY channel_id ORDER BY c DESC LIMIT 5
  `).all(weekAgo);

  // Recent activity preview
  const recent = db.prepare(`SELECT * FROM activity ORDER BY ts DESC LIMIT 8`).all();

  res.json({
    totals,
    activity: { last24h: activity24h, last7d: activity7d, sent: sentCount, skipped: skippedCount, edited: editedCount, silenced },
    counts: { personas: personaCount, memories: memoryCount, pending: pendingCount },
    avgConfidence: avgConfidence ? Math.round(avgConfidence * 10) / 10 : null,
    pacing: {
      totalReplies: pacing.total_replies || 0,
      avgParts: pacing.avg_parts ? Math.round(pacing.avg_parts * 100) / 100 : null,
      maxParts: pacing.max_parts || 0,
      multiReplies: pacing.multi_replies || 0,
      avgDelayMs: pacing.avg_delay_ms ? Math.round(pacing.avg_delay_ms) : null,
      maxDelayMs: pacing.max_delay_ms || 0,
    },
    hourly,
    topConvos,
    recent,
    isQuietHours: isQuietHours(),
  });
});

function getVacation() {
  const raw = getSetting.get('vacation')?.value;
  if (!raw) return { enabled: false, until: null, message: '' };
  try { return JSON.parse(raw); } catch { return { enabled: false, until: null, message: '' }; }
}
function isOnVacation() {
  const v = getVacation();
  if (!v.enabled) return false;
  if (v.until && Math.floor(Date.now() / 1000) > v.until) return false;
  return true;
}

api.get('/api/settings', (req, res) => {
  const globalStyle = getSetting.get('global_style')?.value || '';
  const model = getSetting.get('model')?.value || DEFAULT_MODEL;
  let quietHours = [];
  const raw = getSetting.get('quiet_hours')?.value;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      quietHours = Array.isArray(parsed) ? parsed : [{ ...parsed, label: 'Default' }];
    } catch {}
  }
  res.json({
    globalStyle, model, quietHours,
    isQuietHours: isQuietHours(),
    ownerConfigured: !!OWNER_USER_ID,
    vacation: getVacation(),
    isOnVacation: isOnVacation(),
  });
});

api.put('/api/settings', (req, res) => {
  const { globalStyle, model, quietHours, vacation } = req.body;
  if (globalStyle !== undefined) setSetting.run('global_style', globalStyle);
  if (model !== undefined) setSetting.run('model', model);
  if (quietHours !== undefined) setSetting.run('quiet_hours', JSON.stringify(quietHours));
  if (vacation !== undefined) setSetting.run('vacation', JSON.stringify(vacation));
  emit('settings.updated', { globalStyle, model, quietHours, vacation });
  res.json({ ok: true });
});

api.get('/api/conversations', async (req, res) => {
  // Lazy-backfill any rows missing names (best-effort, doesn't block on errors)
  const missing = db.prepare(`SELECT channel_id FROM conversations WHERE user_name IS NULL OR user_name = '' OR user_name = channel_id OR user_name = user_id`).all();
  for (const m of missing.slice(0, 10)) {
    try {
      const resolved = await resolveChannelName(m.channel_id);
      if (resolved && resolved.user_name && resolved.user_name !== m.channel_id) {
        db.prepare('UPDATE conversations SET user_id = COALESCE(?, user_id), user_name = ? WHERE channel_id = ?')
          .run(resolved.user_id, resolved.user_name, m.channel_id);
      }
    } catch {}
  }
  const rows = db.prepare('SELECT * FROM conversations ORDER BY user_name ASC').all();
  for (const r of rows) {
    r.memory_count = db.prepare('SELECT COUNT(*) as c FROM memories WHERE channel_id = ?').get(r.channel_id).c;
  }
  res.json(rows);
});

api.post('/api/conversations/refresh-names', async (req, res) => {
  const updated = await backfillConversationNames();
  res.json({ ok: true, updated });
});

api.put('/api/conversations/:channelId', (req, res) => {
  const { channelId } = req.params;
  const { style, ai_enabled, draft_mode, auto_off_hours, auto_off_idle_hours, persona_id, experiment_id, model, use_threads, triggers, confidence_threshold, shadow_mode } = req.body;
  const existing = getConvo.get(channelId);
  if (!existing) return res.status(404).json({ error: 'not found' });
  if (style !== undefined) db.prepare('UPDATE conversations SET style = ? WHERE channel_id = ?').run(style || null, channelId);
  if (draft_mode !== undefined) db.prepare('UPDATE conversations SET draft_mode = ? WHERE channel_id = ?').run(draft_mode ? 1 : 0, channelId);
  if (model !== undefined) db.prepare('UPDATE conversations SET model = ? WHERE channel_id = ?').run(model || null, channelId);
  if (use_threads !== undefined) db.prepare('UPDATE conversations SET use_threads = ? WHERE channel_id = ?').run(use_threads ? 1 : 0, channelId);
  if (triggers !== undefined) db.prepare('UPDATE conversations SET triggers = ? WHERE channel_id = ?').run(triggers ? JSON.stringify(triggers) : null, channelId);
  if (shadow_mode !== undefined) db.prepare('UPDATE conversations SET shadow_mode = ? WHERE channel_id = ?').run(shadow_mode ? 1 : 0, channelId);
  if (confidence_threshold !== undefined) db.prepare('UPDATE conversations SET confidence_threshold = ? WHERE channel_id = ?').run(parseInt(confidence_threshold) || 0, channelId);
  if (auto_off_idle_hours !== undefined) db.prepare('UPDATE conversations SET auto_off_idle_hours = ? WHERE channel_id = ?').run(parseInt(auto_off_idle_hours) || 0, channelId);
  if (persona_id !== undefined) db.prepare('UPDATE conversations SET persona_id = ? WHERE channel_id = ?').run(persona_id || null, channelId);
  if (experiment_id !== undefined) db.prepare('UPDATE conversations SET experiment_id = ? WHERE channel_id = ?').run(experiment_id || null, channelId);
  if (ai_enabled !== undefined) {
    const autoOffAt = auto_off_hours ? Math.floor(Date.now() / 1000) + auto_off_hours * 3600 : null;
    db.prepare('UPDATE conversations SET ai_enabled = ?, auto_off_at = ?, last_enabled_at = CASE WHEN ? = 1 THEN strftime(\'%s\',\'now\') ELSE last_enabled_at END WHERE channel_id = ?')
      .run(ai_enabled ? 1 : 0, ai_enabled ? autoOffAt : null, ai_enabled ? 1 : 0, channelId);
  }
  emit('conversation.updated', { channel_id: channelId });
  res.json({ ok: true });
});

api.delete('/api/conversations/:channelId/style', (req, res) => {
  clearStyle.run(req.params.channelId);
  emit('conversation.updated', { channel_id: req.params.channelId });
  res.json({ ok: true });
});

api.post('/api/conversations/enable-all', (req, res) => {
  const result = db.prepare(`UPDATE conversations SET ai_enabled = 1, last_enabled_at = strftime('%s','now') WHERE last_enabled_at IS NOT NULL`).run();
  emit('conversations.bulk', { enabled_count: result.changes });
  res.json({ ok: true, count: result.changes });
});

api.post('/api/conversations/disable-all', (req, res) => {
  db.prepare('UPDATE conversations SET ai_enabled = 0').run();
  emit('conversations.bulk', { disabled_all: true });
  res.json({ ok: true });
});

// Memories
api.get('/api/conversations/:channelId/memories', (req, res) => {
  const rows = db.prepare('SELECT * FROM memories WHERE channel_id = ? ORDER BY created_at DESC').all(req.params.channelId);
  res.json(rows);
});

api.post('/api/conversations/:channelId/memories', (req, res) => {
  const { content, subject, category, tags } = req.body;
  if (!content) return res.status(400).json({ error: 'content required' });
  const cat = MEMORY_CATEGORIES.includes(category) ? category : null;
  const tagsJson = Array.isArray(tags) ? JSON.stringify(tags.slice(0, 6)) : null;
  const result = db.prepare('INSERT INTO memories (channel_id, content, source, subject, category, tags) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.params.channelId, content, 'user', subject || null, cat, tagsJson);
  emit('memory.added', { channel_id: req.params.channelId, id: result.lastInsertRowid });
  res.json({ ok: true, id: result.lastInsertRowid });
});

api.put('/api/memories/:id', (req, res) => {
  const { content, subject, category, tags } = req.body;
  const cat = category != null ? (MEMORY_CATEGORIES.includes(category) ? category : null) : undefined;
  const tagsJson = tags !== undefined ? (Array.isArray(tags) ? JSON.stringify(tags.slice(0, 6)) : null) : undefined;
  db.prepare(`UPDATE memories SET
    content = COALESCE(?, content),
    subject = COALESCE(?, subject),
    category = COALESCE(?, category),
    tags = COALESCE(?, tags)
    WHERE id = ?`).run(
      content ?? null, subject ?? null, cat ?? null, tagsJson ?? null, req.params.id
    );
  // SSE: get the channel for this memory to refresh just that
  const row = db.prepare('SELECT channel_id FROM memories WHERE id = ?').get(req.params.id);
  if (row) emit('memory.added', { channel_id: row.channel_id, id: parseInt(req.params.id) });
  res.json({ ok: true });
});

api.delete('/api/memories/:id', (req, res) => {
  db.prepare('DELETE FROM memories WHERE id = ?').run(req.params.id);
  emit('memory.deleted', { id: parseInt(req.params.id) });
  res.json({ ok: true });
});

api.get('/api/memories/categories', (req, res) => res.json(MEMORY_CATEGORIES));

// Audit
api.get('/api/audit', (req, res) => {
  const rows = db.prepare('SELECT * FROM audit ORDER BY ts DESC LIMIT 100').all();
  res.json(rows);
});

api.get('/api/conversations/:channelId/audit', (req, res) => {
  const rows = db.prepare('SELECT * FROM audit WHERE channel_id = ? ORDER BY ts DESC LIMIT 50').all(req.params.channelId);
  res.json(rows);
});

// Pending drafts (only live, non-expired)
api.get('/api/pending-drafts', (req, res) => {
  const now = Math.floor(Date.now() / 1000);
  const rows = db.prepare(`SELECT * FROM pending_drafts WHERE status = 'pending' AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC`).all(now);
  res.json(rows);
});

// Activity
api.get('/api/activity', (req, res) => {
  const rows = db.prepare('SELECT * FROM activity ORDER BY ts DESC LIMIT 100').all();
  res.json(rows);
});

// Personas
api.get('/api/personas', (req, res) => res.json(db.prepare('SELECT * FROM personas ORDER BY created_at DESC').all()));
api.post('/api/personas', (req, res) => {
  const { name, prompt } = req.body;
  if (!name || !prompt) return res.status(400).json({ error: 'name and prompt required' });
  const result = db.prepare('INSERT INTO personas (name, prompt) VALUES (?, ?)').run(name, prompt);
  emit('persona.added', { id: result.lastInsertRowid, name });
  res.json({ ok: true, id: result.lastInsertRowid });
});
api.put('/api/personas/:id', (req, res) => {
  const { name, prompt } = req.body;
  db.prepare('UPDATE personas SET name = COALESCE(?, name), prompt = COALESCE(?, prompt) WHERE id = ?').run(name ?? null, prompt ?? null, req.params.id);
  emit('persona.updated', { id: parseInt(req.params.id) });
  res.json({ ok: true });
});
api.delete('/api/personas/:id', (req, res) => {
  db.prepare('DELETE FROM personas WHERE id = ?').run(req.params.id);
  emit('persona.deleted', { id: parseInt(req.params.id) });
  res.json({ ok: true });
});

api.use(express.static('/app/public'));
api.get('*', (req, res) => res.sendFile('/app/public/index.html'));
api.listen(3001, () => console.log(`[${new Date().toISOString()}] Web+API on :3001`));

(async () => {
  await slack.start();
  console.log(`[${new Date().toISOString()}] slack-ai running, default-model=${DEFAULT_MODEL}, owner=${OWNER_USER_ID || 'NOT SET'}`);
  backfillConversationNames().then(n => {
    if (n > 0) console.log(`[${new Date().toISOString()}] Backfilled ${n} conversation names`);
  }).catch(err => console.error('Startup backfill error:', err.message));
  startMpimPoller();
})();
