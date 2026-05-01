<script setup>
import { computed, ref, watch } from 'vue'
import { useStore } from '../store'
import Icon from '../components/Icon.vue'
import Toggle from '../components/Toggle.vue'

const store = useStore()
const settings = computed(() => store.settings)
const localStyle = ref(settings.value.globalStyle || '')
const dirty = ref(false)

watch(() => settings.value.globalStyle, (s) => {
  if (!dirty.value) localStyle.value = s || ''
})

function addWindow() {
  const next = [...(settings.value.quietHours || []), { label: 'New window', start: '22:00', end: '08:00', enabled: false }]
  store.saveSettings({ quietHours: next })
}
function updateWindow(i, patch) {
  const next = (settings.value.quietHours || []).map((q, idx) => idx === i ? { ...q, ...patch } : q)
  store.saveSettings({ quietHours: next })
}
function deleteWindow(i) {
  const next = (settings.value.quietHours || []).filter((_, idx) => idx !== i)
  store.saveSettings({ quietHours: next })
}
function saveStyle() {
  store.saveSettings({ globalStyle: localStyle.value })
  dirty.value = false
}
function resetStyle() {
  localStyle.value = settings.value.globalStyle || ''
  dirty.value = false
}
</script>

<template>
  <div class="scroll" style="padding: 24px 28px 40px; max-width: 880px; width: 100%">
    <div style="margin-bottom: 18px">
      <div class="section-label" style="margin-bottom: 4px">Global settings</div>
      <h2 style="font-size: 20px; font-weight: 600; letter-spacing: -0.01em">Voice, model, and quiet hours</h2>
    </div>

    <div class="card" style="padding: 20px; margin-bottom: 16px">
      <div class="card-title" style="margin-bottom: 4px">Global voice</div>
      <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">The base prompt applied to every conversation. Per-conversation styles are appended.</div>
      <textarea class="textarea" style="min-height: 140px; line-height: 1.6; font-size: 13px" v-model="localStyle" @input="dirty = true"/>
      <div class="flex items-center gap-2" style="margin-top: 10px">
        <span class="text-dim mono" style="font-size: 10.5px">{{ localStyle.length }} chars · ~{{ Math.ceil(localStyle.length / 4) }} tokens</span>
        <div style="flex: 1"/>
        <button class="btn btn-sm" @click="resetStyle" :disabled="!dirty">Reset</button>
        <button class="btn btn-sm btn-primary" @click="saveStyle" :disabled="!dirty">Save voice</button>
      </div>
    </div>

    <div class="card" style="padding: 20px; margin-bottom: 16px">
      <div class="flex items-center gap-3" style="margin-bottom: 16px">
        <div>
          <div class="card-title">Model</div>
          <div class="text-dim" style="font-size: 11.5px">Default model for all conversations.</div>
        </div>
        <div style="flex: 1"/>
        <select class="select" style="width: 220px" :value="settings.model" @change="e => store.saveSettings({ model: e.target.value })">
          <option>claude-sonnet-4-6</option>
          <option>claude-opus-4-1</option>
          <option>claude-haiku-4-5</option>
          <option>gemma4:26b</option>
        </select>
      </div>
      <div class="flex items-center gap-3">
        <div>
          <div class="card-title">Owner ID</div>
          <div class="text-dim" style="font-size: 11.5px">Slack user receiving approval DMs.</div>
        </div>
        <div style="flex: 1"/>
        <span v-if="settings.ownerConfigured" class="badge badge-on"><Icon name="check" :size="9"/> CONFIGURED</span>
        <span v-else class="badge badge-rose">NOT CONFIGURED</span>
      </div>
    </div>

    <div class="card" style="padding: 20px; margin-bottom: 16px">
      <div class="flex items-center gap-2" style="margin-bottom: 14px">
        <div class="card-title">Vacation mode</div>
        <span v-if="settings.isOnVacation" class="badge badge-violet"><Icon name="flame" :size="9"/> ACTIVE</span>
      </div>
      <div class="text-dim" style="font-size: 11.5px; margin-bottom: 14px">When enabled, the AI stops normal replies. If a vacation message is set, it's sent once per channel (per 24h) as an auto-reply.</div>
      <div class="row">
        <div class="row-label"><div class="name">Enabled</div><div class="desc">Master switch for vacation mode.</div></div>
        <Toggle :on="!!settings.vacation?.enabled" @change="v => store.saveSettings({ vacation: { ...(settings.vacation || {}), enabled: v } })"/>
      </div>
      <div class="row">
        <div class="row-label"><div class="name">Until</div><div class="desc">Auto-disable at this time. Leave blank for indefinite.</div></div>
        <input class="input mono tabular" style="width: 220px"
          :value="settings.vacation?.until ? new Date(settings.vacation.until * 1000).toISOString().slice(0, 16) : ''"
          @change="e => store.saveSettings({ vacation: { ...(settings.vacation || {}), until: e.target.value ? Math.floor(new Date(e.target.value).getTime() / 1000) : null } })"
          type="datetime-local"/>
      </div>
      <div class="field" style="margin-top: 10px">
        <div class="field-label">Auto-reply message <span class="text-dim mono" style="font-size: 10px; margin-left: auto">empty = stay silent</span></div>
        <textarea class="textarea" :value="settings.vacation?.message || ''" placeholder="e.g. Hey! I'm OOO until Tuesday. For urgent stuff message Brandon."
          @blur="e => store.saveSettings({ vacation: { ...(settings.vacation || {}), message: e.target.value } })"/>
      </div>
    </div>

    <div class="card" style="padding: 20px; margin-bottom: 16px">
      <div class="flex items-center gap-2" style="margin-bottom: 14px">
        <div class="card-title">Quiet hours</div>
        <span v-if="settings.isQuietHours" class="badge badge-violet"><Icon name="moon" :size="9"/> ACTIVE NOW</span>
        <div style="flex: 1"/>
        <button class="btn btn-sm" @click="addWindow"><Icon name="plus" :size="11"/> Add window</button>
      </div>
      <div>
        <div v-for="(q, i) in (settings.quietHours || [])" :key="i" :style="{
          display: 'grid', gridTemplateColumns: '1fr 100px 100px auto auto', gap: '10px', alignItems: 'center', padding: '10px 0',
          borderTop: i === 0 ? 'none' : '1px solid var(--border)'
        }">
          <input class="input" :value="q.label" @blur="e => updateWindow(i, { label: e.target.value })"/>
          <input class="input mono tabular" :value="q.start" @blur="e => updateWindow(i, { start: e.target.value })"/>
          <input class="input mono tabular" :value="q.end" @blur="e => updateWindow(i, { end: e.target.value })"/>
          <Toggle :on="!!q.enabled" @change="v => updateWindow(i, { enabled: v })"/>
          <button class="btn btn-ghost btn-sm" style="padding: 0 6px" @click="deleteWindow(i)"><Icon name="trash" :size="11"/></button>
        </div>
        <div v-if="!(settings.quietHours || []).length" class="empty">No quiet windows yet.</div>
      </div>
    </div>

<div style="padding: 10px 14px; border: 1px dashed var(--border); border-radius: var(--r-lg); display: flex; align-items: center; gap: 10px; font-size: 11.5px; color: var(--fg-dim)">
      <span class="badge badge-new">NEW</span>
      <span>Suggested: per-day-of-week quiet schedules, calendar-aware DnD, "vacation mode" preset. Tagged for backend.</span>
    </div>
  </div>
</template>
