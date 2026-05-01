<script setup>
import { ref, computed, watch } from 'vue'
import { useStore } from '../store'
import { fmtAgo, parseTriggers, channelKind } from '../store/utils'
import Icon from '../components/Icon.vue'
import ChanIcon from '../components/ChanIcon.vue'
import Toggle from '../components/Toggle.vue'
import Diff from '../components/Diff.vue'
import MemoryItem from '../components/MemoryItem.vue'

const MEMORY_CATEGORIES = ['identity','work','family','relationship','interests','preferences','health','places','inside-joke','context','other']

const store = useStore()
const filter = ref('all')
const query = ref('')
const selectedId = ref(null)
const tab = ref('settings')

const filtered = computed(() => store.conversations.filter(c => {
  if (filter.value === 'on' && !c.ai_enabled) return false
  if (filter.value === 'off' && c.ai_enabled) return false
  if (filter.value === 'draft' && !c.draft_mode) return false
  if (filter.value === 'shadow' && !c.shadow_mode) return false
  if (query.value && !(c.user_name || '').toLowerCase().includes(query.value.toLowerCase())) return false
  return true
}))

watch(() => store.conversations.length, () => {
  if (!selectedId.value && store.conversations.length) selectedId.value = store.conversations[0].channel_id
}, { immediate: true })

const selected = computed(() => store.conversations.find(c => c.channel_id === selectedId.value))
const memories = computed(() => selected.value ? (store.memoriesByChannel[selected.value.channel_id] || []) : [])
const audit = computed(() => selected.value ? store.audit.filter(a => a.channel_id === selected.value.channel_id) : [])
const triggers = computed(() => parseTriggers(selected.value?.triggers) || { enabled: false })

watch(selected, (c) => {
  if (c && !store.memoriesByChannel[c.channel_id]) store.fetchMemories(c.channel_id)
})

const filterCounts = computed(() => ({
  all: store.conversations.length,
  on: store.conversations.filter(c => c.ai_enabled).length,
  off: store.conversations.filter(c => !c.ai_enabled).length,
  draft: store.conversations.filter(c => c.draft_mode).length,
  shadow: store.conversations.filter(c => c.shadow_mode).length,
}))

function update(patch) {
  if (!selected.value) return
  store.updateConvo(selected.value.channel_id, patch)
}

const memoryAdding = ref(false)
const newMemory = ref({ content: '', subject: '', category: '', tags: '' })
async function saveMemory() {
  if (!newMemory.value.content.trim() || !selected.value) return
  await store.addMemory(selected.value.channel_id, {
    content: newMemory.value.content.trim(),
    subject: newMemory.value.subject || selected.value.user_name,
    category: newMemory.value.category || null,
    tags: newMemory.value.tags.split(',').map(t => t.trim()).filter(Boolean),
  })
  newMemory.value = { content: '', subject: '', category: '', tags: '' }
  memoryAdding.value = false
}
async function updateMemory(payload) {
  await fetch(`/api/memories/${payload.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  await store.fetchMemories(selected.value.channel_id)
}

const composeIn = ref('hey are we still on for 7?')
const composing = ref(false)
const composeResult = ref(null)
const composePersonaId = ref('')

async function runCompose() {
  if (!selected.value || !composeIn.value.trim()) return
  composing.value = true
  composeResult.value = null
  try {
    composeResult.value = await store.testCompose(selected.value.channel_id, composeIn.value, composePersonaId.value || null)
  } finally {
    composing.value = false
  }
}
</script>

<template>
  <div style="display: grid; grid-template-columns: 380px 1fr; height: 100%; overflow: hidden; width: 100%">
    <!-- LIST -->
    <div style="border-right: 1px solid var(--border); display: flex; flex-direction: column; overflow: hidden; background: var(--surface)">
      <div style="padding: 12px 14px 10px; border-bottom: 1px solid var(--border)">
        <div class="search-input" style="width: 100%; margin-bottom: 8px">
          <Icon name="search" :size="12"/>
          <input placeholder="Search conversations…" v-model="query"/>
          <span class="kbd">⌘K</span>
        </div>
        <div class="flex items-center gap-1" style="flex-wrap: wrap">
          <button v-for="k in ['all','on','off','draft','shadow']" :key="k" @click="filter = k" :class="['btn','btn-sm', filter === k ? 'btn-primary' : 'btn-ghost']" style="font-size: 11px; text-transform: capitalize">
            {{ k }} <span class="mono text-dim" style="font-size: 10px">{{ filterCounts[k] }}</span>
          </button>
          <button class="btn btn-sm btn-ghost" style="margin-left: auto" title="Refresh names" @click="store.refreshNames()" :disabled="store.refreshingNames">
            <Icon name="refresh" :size="11"/>
          </button>
        </div>
      </div>
      <div class="scroll" style="flex: 1">
        <div v-for="c in filtered" :key="c.channel_id" @click="selectedId = c.channel_id" :style="{
          padding: '11px 14px',
          borderBottom: '1px solid var(--border)',
          cursor: 'pointer',
          background: c.channel_id === selectedId ? 'var(--surface-2)' : 'transparent',
          borderLeft: c.channel_id === selectedId ? '2px solid var(--accent)' : '2px solid transparent',
          display: 'flex',
          gap: '10px',
        }">
          <ChanIcon :id="c.channel_id" :name="c.user_name" :size="28"/>
          <div style="flex: 1; min-width: 0">
            <div class="flex items-center gap-2">
              <span style="font-size: 12.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ c.user_name || c.channel_id }}</span>
              <span class="mono text-dim" style="font-size: 10px; margin-left: auto">{{ fmtAgo(c.last_message_at) }}</span>
            </div>
            <div class="mono text-dim" style="font-size: 10.5px; margin-top: 1px; margin-bottom: 5px">{{ c.channel_id }}</div>
            <div class="flex items-center gap-1" style="flex-wrap: wrap">
              <span v-if="c.ai_enabled" class="badge badge-on badge-dot">ON</span>
              <span v-else class="badge badge-dot" style="color: var(--fg-dim)">OFF</span>
              <span v-if="c.draft_mode" class="badge badge-amber">DRAFT</span>
              <span v-if="c.shadow_mode" class="badge badge-sky">SHADOW</span>
              <span v-if="c.use_threads" class="badge badge-violet">THREAD</span>
              <span v-if="c.polling && c.ai_enabled" class="badge badge-amber" title="Polled via user token (bot is not in this channel)"><Icon name="refresh" :size="9"/> POLLING</span>
              <span v-if="c.memory_count > 0" class="badge"><Icon name="brain" :size="9"/> {{ c.memory_count }}</span>
            </div>
          </div>
        </div>
        <div v-if="!filtered.length" class="empty">no conversations match</div>
      </div>
      <div style="padding: 10px 14px; border-top: 1px solid var(--border); display: flex; gap: 6px">
        <button class="btn btn-sm" style="flex: 1" @click="store.enableAll()">Enable all</button>
        <button class="btn btn-sm" style="flex: 1" @click="store.disableAll()">Disable all</button>
      </div>
    </div>

    <!-- DETAIL -->
    <div class="scroll" v-if="selected" style="overflow-y: auto">
      <div style="padding: 20px 24px 0">
        <div class="flex items-center gap-3" style="margin-bottom: 12px">
          <ChanIcon :id="selected.channel_id" :name="selected.user_name" :size="44"/>
          <div style="flex: 1">
            <div class="flex items-center gap-2">
              <h2 style="font-size: 18px; font-weight: 600; letter-spacing: -0.01em">{{ selected.user_name || selected.channel_id }}</h2>
              <span v-if="selected.ai_enabled" class="badge badge-on badge-dot">ON</span>
              <span v-else class="badge badge-dot" style="color: var(--fg-dim)">OFF</span>
              <span v-if="selected.draft_mode" class="badge badge-amber">DRAFT</span>
              <span v-if="selected.shadow_mode" class="badge badge-sky">SHADOW</span>
              <span v-if="selected.use_threads" class="badge badge-violet">THREAD</span>
              <span v-if="selected.polling && selected.ai_enabled" class="badge badge-amber" title="Polled via user token (bot is not in this channel)"><Icon name="refresh" :size="9"/> POLLING</span>
            </div>
            <div class="mono text-dim" style="font-size: 11px; margin-top: 3px">
              {{ selected.channel_id }} · {{ channelKind(selected.channel_id) }} · {{ selected.polling && selected.ai_enabled ? 'polled · ' : '' }}last msg {{ fmtAgo(selected.last_message_at) }} · {{ selected.memory_count }} memories
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-dim" style="font-size: 11.5px">AI</span>
            <Toggle :on="!!selected.ai_enabled" @change="v => update({ ai_enabled: v })"/>
          </div>
        </div>

        <div v-if="selected.summary" style="padding: 10px 14px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); font-size: 12px; color: var(--fg-muted); line-height: 1.55; margin-bottom: 16px">
          <div class="mono text-dim" style="font-size: 10px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 4px">Rolling summary · updated {{ fmtAgo(selected.summary_updated_at) }}</div>
          {{ selected.summary }}
        </div>
      </div>

      <div class="tabs" style="padding: 0 24px">
        <div :class="['tab', { active: tab === 'settings' }]" @click="tab = 'settings'"><Icon name="settings" :size="12"/> Settings</div>
        <div :class="['tab', { active: tab === 'memories' }]" @click="tab = 'memories'"><Icon name="brain" :size="12"/> Memories <span class="count">{{ memories.length }}</span></div>
        <div :class="['tab', { active: tab === 'history' }]" @click="tab = 'history'"><Icon name="audit" :size="12"/> History <span class="count">{{ audit.length }}</span></div>
        <div :class="['tab', { active: tab === 'triggers' }]" @click="tab = 'triggers'"><Icon name="zap" :size="12"/> Triggers</div>
        <div :class="['tab', { active: tab === 'compose' }]" @click="tab = 'compose'"><Icon name="edit" :size="12"/> Test compose <span class="badge badge-new">NEW</span></div>
      </div>

      <div style="padding: 20px 24px 40px">
        <!-- Settings -->
        <div v-if="tab === 'settings'" style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px">
          <div class="card" style="padding: 16px">
            <div class="card-title" style="margin-bottom: 12px">Behavior</div>
            <div class="row"><div class="row-label"><div class="name">AI enabled</div><div class="desc">Generate replies for incoming messages.</div></div><Toggle :on="!!selected.ai_enabled" @change="v => update({ ai_enabled: v })"/></div>
            <div class="row"><div class="row-label"><div class="name">Draft mode</div><div class="desc">Queue drafts in your DM for approval before sending.</div></div><Toggle :on="!!selected.draft_mode" @change="v => update({ draft_mode: v })"/></div>
            <div class="row"><div class="row-label"><div class="name">Shadow mode</div><div class="desc">Generate silently for tuning. Replies are logged but never sent.</div></div><Toggle :on="!!selected.shadow_mode" @change="v => update({ shadow_mode: v })"/></div>
            <div class="row"><div class="row-label"><div class="name">Use threads</div><div class="desc">Reply in thread instead of main channel.</div></div><Toggle :on="!!selected.use_threads" @change="v => update({ use_threads: v })"/></div>
            <div class="row">
              <div class="row-label">
                <div class="name">Auto-off after idle</div>
                <div class="desc">Disable AI after N hours with no incoming messages.</div>
              </div>
              <select class="select" style="width: 110px" :value="selected.auto_off_idle_hours || 0" @change="e => update({ auto_off_idle_hours: parseInt(e.target.value) || 0 })">
                <option value="0">Never</option>
                <option value="1">1 hour</option>
                <option value="4">4 hours</option>
                <option value="24">24 hours</option>
                <option value="168">7 days</option>
              </select>
            </div>
          </div>

          <div class="card" style="padding: 16px">
            <div class="card-title" style="margin-bottom: 12px">Voice & gating</div>
            <div class="field" style="margin-bottom: 14px">
              <div class="field-label">Per-conversation style <span class="text-dim mono" style="font-size: 10px">overrides global</span></div>
              <textarea class="textarea" :value="selected.style || ''" @blur="e => update({ style: e.target.value || null })" placeholder="e.g. casual, lots of slang, short replies"/>
              <div class="field-hint">Append to the global voice for this channel only. Empty = use global.</div>
            </div>
            <div class="field" style="margin-bottom: 14px">
              <div class="field-label">Persona override</div>
              <select class="select" :value="selected.persona_id || ''" @change="e => update({ persona_id: parseInt(e.target.value) || null })">
                <option value="">— use global voice —</option>
                <option v-for="p in store.personas" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
              <div class="field-hint">Replaces the global voice for this channel only. Experiments override this if assigned.</div>
            </div>
            <div class="field" style="margin-bottom: 14px" v-if="store.experiments.length">
              <div class="field-label">A/B experiment</div>
              <select class="select" :value="selected.experiment_id || ''" @change="e => update({ experiment_id: parseInt(e.target.value) || null })">
                <option value="">— none —</option>
                <option v-for="x in store.experiments" :key="x.id" :value="x.id">{{ x.name }} ({{ x.split_pct }}/{{ 100 - x.split_pct }})</option>
              </select>
            </div>
            <div class="field" style="margin-bottom: 14px">
              <div class="field-label">Confidence threshold <span class="mono tabular text-dim" style="font-size: 11px; margin-left: auto">{{ selected.confidence_threshold || 0 }} / 10</span></div>
              <input type="range" min="0" max="10" :value="selected.confidence_threshold || 0" @change="e => update({ confidence_threshold: parseInt(e.target.value) })" style="width: 100%; accent-color: oklch(0.78 0.16 145)"/>
              <div class="field-hint">Below threshold = silence (or queue for approval if draft mode is on).</div>
            </div>
            <div class="field">
              <div class="field-label">Model override</div>
              <select class="select" :value="selected.model || ''" @change="e => update({ model: e.target.value || null })">
                <option value="">— global default ({{ store.settings.model }}) —</option>
                <option>claude-sonnet-4-6</option>
                <option>claude-opus-4-1</option>
                <option>claude-haiku-4-5</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Memories -->
        <div v-if="tab === 'memories'" class="card">
          <div class="card-header">
            <div class="card-title">Memories</div>
            <div class="card-subtitle">extracted every ~5 messages</div>
            <div class="card-actions"><button class="btn btn-sm btn-primary" @click="memoryAdding = true"><Icon name="plus" :size="11"/> Add</button></div>
          </div>
          <div>
            <div v-if="memoryAdding" style="padding: 12px 16px; border-bottom: 1px solid var(--border); background: var(--surface-2)">
              <input class="input" placeholder="e.g. Their kid started kindergarten in Sept" v-model="newMemory.content" style="margin-bottom: 8px" autofocus/>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px">
                <input class="input" v-model="newMemory.subject" :placeholder="`Subject (default: ${selected.user_name || 'them'})`"/>
                <select class="select" v-model="newMemory.category">
                  <option value="">— pick category —</option>
                  <option v-for="c in MEMORY_CATEGORIES" :key="c">{{ c }}</option>
                </select>
              </div>
              <input class="input" v-model="newMemory.tags" placeholder="tags, comma-separated (e.g. spouse, dog, github)" style="margin-bottom: 8px"/>
              <div class="flex gap-2" style="justify-content: flex-end">
                <button class="btn btn-sm btn-ghost" @click="memoryAdding = false">Cancel</button>
                <button class="btn btn-sm btn-primary" @click="saveMemory">Save memory</button>
              </div>
            </div>
            <div v-if="!memories.length && !memoryAdding" class="empty">No memories yet — they'll appear automatically.</div>
            <MemoryItem v-for="m in memories" :key="m.id" :memory="m" :show-subject="true" :categories="MEMORY_CATEGORIES"
              @update="updateMemory" @delete="id => store.deleteMemory(selected.channel_id, id)"/>
          </div>
        </div>

        <!-- History -->
        <div v-if="tab === 'history'" class="card">
          <div class="card-header">
            <div class="card-title">Reply history</div>
            <div class="card-subtitle">last 50 · scoped to this channel</div>
          </div>
          <div v-if="!audit.length" class="empty">No history yet.</div>
          <div v-for="a in audit" :key="a.id" style="padding: 12px 16px; border-bottom: 1px solid var(--border)">
            <div class="flex items-center gap-2" style="margin-bottom: 8px">
              <span class="mono text-dim" style="font-size: 10.5px">#{{ a.id }}</span>
              <span v-if="a.edited" class="badge badge-amber">EDITED</span>
              <span v-if="!a.sent" class="badge badge-rose">SKIPPED</span>
              <span v-if="a.sent === 1 && !a.edited" class="badge badge-on">SENT AS-IS</span>
              <span class="mono text-dim" style="font-size: 10.5px">{{ a.parts || 1 }}p · {{ ((a.total_delay_ms || 0)/1000).toFixed(1) }}s</span>
              <span class="mono text-dim" style="font-size: 10.5px; margin-left: auto">{{ fmtAgo(a.ts) }}</span>
            </div>
            <div style="font-size: 12.5px; line-height: 1.55; padding: 10px 12px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r)">
              <Diff :original="a.original" :edited="a.edited"/>
            </div>
          </div>
        </div>

        <!-- Triggers -->
        <div v-if="tab === 'triggers'" class="card" style="padding: 18px">
          <div class="card-title" style="margin-bottom: 4px">Trigger rules</div>
          <div class="text-dim" style="font-size: 11.5px; margin-bottom: 16px">Decide when the AI should fire. JSON stored in <span class="mono">conversations.triggers</span>.</div>
          <div class="row"><div class="row-label"><div class="name">Triggers enabled</div><div class="desc">Master switch.</div></div><Toggle :on="!!triggers.enabled" @change="v => update({ triggers: { ...triggers, enabled: v } })"/></div>
          <div class="row"><div class="row-label"><div class="name">Reply to questions</div><div class="desc">Fire when message ends with "?"</div></div><Toggle :on="!!triggers.questions" @change="v => update({ triggers: { ...triggers, questions: v } })"/></div>
          <div class="row"><div class="row-label"><div class="name">Idle minutes</div><div class="desc">Wait this long before replying.</div></div><input class="input mono" style="width: 80px; text-align: right" :value="triggers.idleMinutes ?? 0" @blur="e => update({ triggers: { ...triggers, idleMinutes: parseInt(e.target.value) || 0 } })"/></div>
          <div class="row"><div class="row-label"><div class="name">Keywords</div><div class="desc">Comma-separated. Mode: {{ triggers.mode || 'any' }}.</div></div><input class="input mono" style="width: 280px" :value="(triggers.keywords || []).join(', ')" @blur="e => update({ triggers: { ...triggers, keywords: e.target.value.split(',').map(s => s.trim()).filter(Boolean) } })"/></div>
          <div class="row"><div class="row-label"><div class="name">Regex</div><div class="desc">Matched against message text.</div></div><input class="input mono" style="width: 280px" :value="triggers.regex || ''" placeholder="^hey " @blur="e => update({ triggers: { ...triggers, regex: e.target.value } })"/></div>
          <div class="row"><div class="row-label"><div class="name">Mode</div><div class="desc">Combine signals with ANY or ALL.</div></div><select class="select" style="width: 110px" :value="triggers.mode || 'any'" @change="e => update({ triggers: { ...triggers, mode: e.target.value } })"><option value="any">any</option><option value="all">all</option></select></div>
        </div>

        <!-- Compose -->
        <div v-if="tab === 'compose'" class="card" style="padding: 18px">
          <div class="flex items-center gap-2" style="margin-bottom: 8px">
            <div class="card-title">Test compose</div>
            <span class="text-dim" style="font-size: 11.5px">generate a reply without sending — for tuning</span>
          </div>
          <div class="field" style="margin-bottom: 12px">
            <div class="field-label">Inbound message</div>
            <textarea class="textarea" placeholder="Paste or type a message you want the AI to respond to…" v-model="composeIn"/>
          </div>
          <div class="field" style="margin-bottom: 12px">
            <div class="field-label">Persona (optional override for this preview)</div>
            <select class="select" v-model="composePersonaId">
              <option value="">— use this conversation's settings —</option>
              <option v-for="p in store.personas" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </div>
          <div class="flex items-center gap-2" style="margin-bottom: 12px">
            <button class="btn btn-primary" :disabled="composing || !composeIn.trim()" @click="runCompose">
              <Icon name="zap" :size="11"/> {{ composing ? 'Generating…' : 'Generate' }}
            </button>
          </div>
          <div v-if="composeResult" style="padding: 14px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r); font-size: 12.5px; line-height: 1.6; font-family: var(--font-mono)">
            <div class="text-dim" style="font-size: 10.5px; margin-bottom: 6px">
              generated · confidence {{ composeResult.confidence ?? '—' }}/10 · {{ composeResult.parts?.length || 1 }} part{{ (composeResult.parts?.length || 1) > 1 ? 's' : '' }} · {{ ((composeResult.total_delay_ms || 0) / 1000).toFixed(1) }}s simulated delay
            </div>
            <div v-for="(p, i) in composeResult.parts" :key="i" style="margin-bottom: 8px">
              <div class="text-dim" style="font-size: 10px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 3px" v-if="composeResult.parts.length > 1">part {{ i + 1 }} · {{ ((composeResult.delays?.[i] || 0) / 1000).toFixed(1) }}s</div>
              {{ p }}
            </div>
          </div>
          <div v-else style="padding: 14px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r); font-size: 12.5px; font-family: var(--font-mono); color: var(--fg-dim)">
            click Generate to see a preview reply
          </div>
        </div>
      </div>
    </div>
    <div v-else class="empty" style="width: 100%">select a conversation</div>
  </div>
</template>
