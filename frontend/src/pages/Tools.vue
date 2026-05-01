<script setup>
import { computed } from 'vue'
import { useStore } from '../store'
import Toggle from '../components/Toggle.vue'

const store = useStore()
const tools = computed(() => store.tools || {})

function set(k, v) { store.saveTools({ [k]: v }) }

// Typing speed: 1 word ≈ 5 chars (standard WPM convention)
// wpm × 5 chars/word ÷ 60 sec = chars/sec → 1000 ÷ chars/sec = ms/char
const CHARS_PER_WORD = 5
function msToWpm(ms) {
  if (!ms || ms <= 0) return 80
  return Math.round(60_000 / (ms * CHARS_PER_WORD))
}
function wpmToMs(wpm) {
  if (!wpm || wpm <= 0) return 35
  return Math.round(60_000 / (wpm * CHARS_PER_WORD))
}

const sim = computed(() => {
  const t = tools.value
  const chars = 120
  const baseMs = Math.max(t.minMessageDelay || 0, Math.min(t.maxMessageDelay || 0, chars * (t.typingMsPerChar || 0)))
  const parts = t.multiMessage ? Math.min(2, t.multiMessageMaxParts || 1) : 1
  const totalMs = parts === 1 ? baseMs : baseMs / 2 + (t.interMessageJitter || 0) + baseMs / 2
  return { parts, totalMs, baseMs }
})
</script>

<template>
  <div class="scroll" style="padding: 24px 28px 40px; width: 100%" v-if="tools">
    <div style="margin-bottom: 18px">
      <div class="section-label" style="margin-bottom: 4px">Tools · response decision</div>
      <h2 style="font-size: 20px; font-weight: 600; letter-spacing: -0.01em">When the AI replies, when it stays silent</h2>
      <div class="text-dim" style="font-size: 12.5px; margin-top: 4px">Global behavior knobs. Per-channel overrides live in the Conversations panel.</div>
    </div>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px">
      <!-- Silence gate -->
      <div class="card" style="padding: 18px">
        <div class="card-title" style="margin-bottom: 4px">Silence gate</div>
        <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">AI pre-checks each message and decides whether to even bother generating.</div>

        <div class="row"><div class="row-label"><div class="name">Silence gate enabled</div><div class="desc">Run the pre-filter on every inbound message.</div></div><Toggle :on="!!tools.silenceGate" @change="v => set('silenceGate', v)"/></div>
        <div class="row"><div class="row-label"><div class="name">Skip short acks</div><div class="desc">"k", "ok", "ty", "lol", etc.</div></div><Toggle :on="!!tools.skipShortAcks" @change="v => set('skipShortAcks', v)"/></div>
        <div class="row"><div class="row-label"><div class="name">Skip emoji-only</div><div class="desc">Messages that are nothing but emoji.</div></div><Toggle :on="!!tools.skipEmojiOnly" @change="v => set('skipEmojiOnly', v)"/></div>
        <div class="row"><div class="row-label"><div class="name">Min message length</div><div class="desc">Don't generate for messages shorter than N chars. 0 = off.</div></div><input class="input mono tabular" style="width: 80px; text-align: right" :value="tools.minLength" @change="e => set('minLength', +e.target.value)"/></div>

        <div class="field" style="margin-top: 14px">
          <div class="field-label">Silence gate instructions</div>
          <textarea class="textarea" style="min-height: 100px" :value="tools.silenceGateInstructions" @blur="e => set('silenceGateInstructions', e.target.value)"/>
          <div class="field-hint">Sent to the gate model along with the message + recent context.</div>
        </div>
      </div>

      <!-- Pacing -->
      <div class="card" style="padding: 18px">
        <div class="card-title" style="margin-bottom: 4px">Pacing</div>
        <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">Make replies feel typed, not pasted.</div>

        <div class="row"><div class="row-label"><div class="name">Multi-message replies</div><div class="desc">Allow the AI to split a reply into multiple Slack messages.</div></div><Toggle :on="!!tools.multiMessage" @change="v => set('multiMessage', v)"/></div>
        <div class="row"><div class="row-label"><div class="name">Max parts</div><div class="desc">Hard ceiling on parts per reply.</div></div><input class="input mono tabular" style="width: 80px; text-align: right" :value="tools.multiMessageMaxParts" @change="e => set('multiMessageMaxParts', +e.target.value)"/></div>

        <div class="row">
          <div class="row-label"><div class="name">Typing speed</div><div class="desc">words per minute — emulated typing</div></div>
          <div class="flex items-center gap-2" style="width: 220px">
            <input type="range" min="20" max="200" :value="msToWpm(tools.typingMsPerChar)" @input="e => set('typingMsPerChar', wpmToMs(+e.target.value))" style="flex: 1; accent-color: oklch(0.78 0.16 145)"/>
            <span class="mono tabular" style="font-size: 11.5px; width: 70px; text-align: right">{{ msToWpm(tools.typingMsPerChar) }}<span class="text-dim"> wpm</span></span>
          </div>
        </div>
        <div class="row">
          <div class="row-label"><div class="name">Min message delay</div><div class="desc">floor before any message goes out</div></div>
          <div class="flex items-center gap-2" style="width: 220px">
            <input type="range" min="0" max="5000" :value="tools.minMessageDelay" @input="e => set('minMessageDelay', +e.target.value)" style="flex: 1; accent-color: oklch(0.78 0.16 145)"/>
            <span class="mono tabular" style="font-size: 11.5px; width: 70px; text-align: right">{{ tools.minMessageDelay }}<span class="text-dim"> ms</span></span>
          </div>
        </div>
        <div class="row">
          <div class="row-label"><div class="name">Max message delay</div><div class="desc">ceiling on simulated typing</div></div>
          <div class="flex items-center gap-2" style="width: 220px">
            <input type="range" min="1000" max="15000" :value="tools.maxMessageDelay" @input="e => set('maxMessageDelay', +e.target.value)" style="flex: 1; accent-color: oklch(0.78 0.16 145)"/>
            <span class="mono tabular" style="font-size: 11.5px; width: 70px; text-align: right">{{ tools.maxMessageDelay }}<span class="text-dim"> ms</span></span>
          </div>
        </div>
        <div class="row">
          <div class="row-label"><div class="name">Inter-message jitter</div><div class="desc">random extra gap between consecutive parts</div></div>
          <div class="flex items-center gap-2" style="width: 220px">
            <input type="range" min="0" max="5000" :value="tools.interMessageJitter" @input="e => set('interMessageJitter', +e.target.value)" style="flex: 1; accent-color: oklch(0.78 0.16 145)"/>
            <span class="mono tabular" style="font-size: 11.5px; width: 70px; text-align: right">{{ tools.interMessageJitter }}<span class="text-dim"> ms</span></span>
          </div>
        </div>
      </div>

      <!-- Approval flow -->
      <div class="card" style="padding: 18px">
        <div class="flex items-center gap-2" style="margin-bottom: 4px">
          <div class="card-title">Approval flow</div>
          <span class="badge badge-new">NEW</span>
        </div>
        <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">How long pending drafts wait in your DM before auto-expiring.</div>

        <div class="row">
          <div class="row-label"><div class="name">Draft timeout</div><div class="desc">auto-expire after this long if you don't act. expired drafts vanish from views.</div></div>
          <div class="flex items-center gap-2" style="width: 220px">
            <input type="range" min="5" max="240" :value="tools.draftTimeoutMinutes ?? 30" @input="e => set('draftTimeoutMinutes', +e.target.value)" style="flex: 1; accent-color: oklch(0.78 0.16 145)"/>
            <span class="mono tabular" style="font-size: 11.5px; width: 70px; text-align: right">{{ tools.draftTimeoutMinutes ?? 30 }}<span class="text-dim"> min</span></span>
          </div>
        </div>
      </div>

      <!-- Rate limits -->
      <div class="card" style="padding: 18px">
        <div class="card-title" style="margin-bottom: 4px">Rate limits</div>
        <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">Per-channel cooldowns to keep the AI from getting chatty.</div>
        <div class="row"><div class="row-label"><div class="name">Max replies / hour</div><div class="desc">0 = no limit, per-channel.</div></div><input class="input mono tabular" style="width: 80px; text-align: right" :value="tools.maxRepliesPerHour" @change="e => set('maxRepliesPerHour', +e.target.value)"/></div>
        <div class="row"><div class="row-label"><div class="name">Min delay between replies</div><div class="desc">Seconds. Per-channel cooldown.</div></div><input class="input mono tabular" style="width: 80px; text-align: right" :value="tools.minDelayBetweenReplies" @change="e => set('minDelayBetweenReplies', +e.target.value)"/></div>
      </div>

      <!-- Pacing preview -->
      <div class="card" style="padding: 18px">
        <div class="flex items-center gap-2" style="margin-bottom: 4px">
          <div class="card-title">Pacing preview</div>
          <span class="badge badge-new">NEW</span>
        </div>
        <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">Simulated typing for a 120-char reply with current settings.</div>
        <div>
          <div class="mono text-dim" style="font-size: 10.5px; margin-bottom: 8px; letter-spacing: 0.05em; text-transform: uppercase">simulated · {{ sim.parts }} part{{ sim.parts > 1 ? 's' : '' }} · {{ (sim.totalMs/1000).toFixed(1) }}s total</div>
          <div style="position: relative; height: 36px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r); overflow: hidden">
            <div style="position: absolute; inset: 0; padding: 8px 10px; display: flex; gap: 4px">
              <div :style="{ width: ((tools.minMessageDelay || 0) / sim.totalMs * 100) + '%', background: 'oklch(0.55 0.04 280 / 0.5)', borderRadius: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '9.5px', fontFamily: 'var(--font-mono)', color: 'var(--fg-dim)' }">floor</div>
              <div style="flex: 1; background: oklch(0.78 0.16 145 / 0.4); border-radius: 2px; display: flex; align-items: center; justify-content: center; font-size: 9.5px; font-family: var(--font-mono); color: var(--accent-fg)">typing</div>
              <template v-if="sim.parts > 1">
                <div :style="{ width: ((tools.interMessageJitter || 0) / sim.totalMs * 100) + '%', background: 'oklch(0.78 0.14 75 / 0.4)', borderRadius: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '9.5px', fontFamily: 'var(--font-mono)', color: 'oklch(0.85 0.14 75)' }">jitter</div>
                <div style="flex: 0.7; background: oklch(0.78 0.16 145 / 0.4); border-radius: 2px"/>
              </template>
            </div>
          </div>
          <div class="mono text-dim" style="font-size: 10.5px; margin-top: 8px">each block scaled to share of total time. tweak the sliders to see it shift.</div>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="empty" style="height: 100%">loading tools…</div>
</template>
