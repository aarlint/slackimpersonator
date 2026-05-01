<script setup>
import { ref, computed, watch } from 'vue'
import { useStore } from '../store'
import { fmtAgo } from '../store/utils'
import Icon from '../components/Icon.vue'

const store = useStore()
const selectedId = ref(null)
const creating = ref(false)
const editName = ref('')
const editPrompt = ref('')

watch(() => store.personas.length, () => {
  if (!selectedId.value && store.personas.length) selectedId.value = store.personas[0].id
}, { immediate: true })

const persona = computed(() => store.personas.find(p => p.id === selectedId.value))

watch(persona, (p) => {
  if (p && !creating.value) { editName.value = p.name; editPrompt.value = p.prompt }
}, { immediate: true })

watch(creating, (c) => {
  if (c) { editName.value = ''; editPrompt.value = '' }
})

async function save() {
  if (!editName.value || !editPrompt.value) return
  if (creating.value) {
    await store.createPersona(editName.value, editPrompt.value)
    creating.value = false
  } else if (persona.value) {
    await store.updatePersona(persona.value.id, { name: editName.value, prompt: editPrompt.value })
  }
}

async function del() {
  if (persona.value && confirm(`Delete persona "${persona.value.name}"?`)) {
    await store.deletePersona(persona.value.id)
    selectedId.value = store.personas[0]?.id
  }
}

function setGlobal() {
  if (persona.value) store.saveSettings({ globalStyle: persona.value.prompt })
}

const previews = ref([
  { inbound: 'hey are we still on for dinner?', reply: '', loading: false },
  { inbound: "how's the new gig going?", reply: '', loading: false },
])
async function regenPreviews() {
  if (!editPrompt.value.trim()) return
  for (const p of previews.value) {
    p.loading = true
    try {
      const r = await store.previewPersona(editPrompt.value, p.inbound)
      p.reply = r.text || '(empty)'
    } catch { p.reply = '(error)' }
    p.loading = false
  }
}
</script>

<template>
  <div style="display: grid; grid-template-columns: 320px 1fr; height: 100%; overflow: hidden; width: 100%">
    <div style="border-right: 1px solid var(--border); display: flex; flex-direction: column; background: var(--surface)">
      <div style="padding: 12px 14px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 8px">
        <div class="card-title" style="flex: 1">Personas <span class="text-dim mono" style="font-size: 11px; margin-left: 4px">{{ store.personas.length }}</span></div>
        <button class="btn btn-sm btn-primary" @click="creating = true; selectedId = null"><Icon name="plus" :size="11"/> New</button>
      </div>
      <div class="scroll" style="flex: 1">
        <div v-for="p in store.personas" :key="p.id" @click="creating = false; selectedId = p.id" :style="{
          padding: '11px 14px',
          borderBottom: '1px solid var(--border)',
          cursor: 'pointer',
          background: !creating && p.id === selectedId ? 'var(--surface-2)' : 'transparent',
          borderLeft: !creating && p.id === selectedId ? '2px solid var(--accent)' : '2px solid transparent',
        }">
          <div class="flex items-center gap-2">
            <span style="font-size: 12.5px; font-weight: 500">{{ p.name }}</span>
            <span class="mono text-dim" style="font-size: 10px; margin-left: auto">#{{ p.id }}</span>
          </div>
          <div class="text-dim" style="font-size: 11.5px; margin-top: 4px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden">
            {{ p.prompt }}
          </div>
        </div>
      </div>
    </div>

    <div class="scroll" style="padding: 24px 28px 40px">
      <div v-if="creating || persona">
        <div class="flex items-center gap-2" style="margin-bottom: 6px">
          <div class="section-label">{{ creating ? 'New persona' : 'Edit persona' }}</div>
          <span v-if="!creating && persona" class="mono text-dim" style="font-size: 10.5px">created {{ fmtAgo(persona.created_at) }}</span>
        </div>
        <h2 style="font-size: 20px; font-weight: 600; letter-spacing: -0.01em; margin-bottom: 18px">{{ editName || 'Untitled persona' }}</h2>

        <div class="field" style="margin-bottom: 16px">
          <div class="field-label">Name</div>
          <input class="input" v-model="editName" placeholder="e.g. Joe Rogan"/>
        </div>

        <div class="field" style="margin-bottom: 16px">
          <div class="field-label">Prompt <span class="text-dim mono" style="font-size: 10px; margin-left: auto">{{ editPrompt.length }} chars</span></div>
          <textarea class="textarea mono" style="min-height: 220px; line-height: 1.6" v-model="editPrompt"/>
          <div class="field-hint">Appended to the global voice. Be specific about cadence, vocabulary, and what NOT to do.</div>
        </div>

        <div class="card" style="padding: 14px; background: var(--surface); margin-bottom: 16px">
          <div class="flex items-center gap-2" style="margin-bottom: 10px">
            <div class="card-title">Preview</div>
            <span class="text-dim" style="font-size: 11px">sample replies generated with this persona</span>
            <button class="btn btn-sm btn-ghost" style="margin-left: auto" @click="regenPreviews" :disabled="!editPrompt.trim()"><Icon name="refresh" :size="11"/> Generate</button>
          </div>
          <div v-for="(p, i) in previews" :key="i" style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 8px">
            <div style="padding: 8px 11px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r); font-size: 12px">
              <div class="mono text-dim" style="font-size: 9.5px; margin-bottom: 4px; letter-spacing: 0.05em; text-transform: uppercase">Inbound</div>
              <input v-model="p.inbound" style="width: 100%; background: transparent; border: none; padding: 0; font-size: 12px; color: var(--fg)"/>
            </div>
            <div style="padding: 8px 11px; background: var(--accent-bg); border: 1px solid var(--accent-border); border-radius: var(--r); font-size: 12px">
              <div class="mono" style="font-size: 9.5px; margin-bottom: 4px; letter-spacing: 0.05em; text-transform: uppercase; color: var(--accent-fg)">AI reply</div>
              <span :style="{ color: 'var(--accent-fg)' }">{{ p.loading ? 'generating…' : (p.reply || '— click Generate —') }}</span>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <template v-if="creating">
            <button class="btn" @click="creating = false">Cancel</button>
            <div style="flex: 1"/>
            <button class="btn btn-primary" :disabled="!editName || !editPrompt" @click="save">Create persona</button>
          </template>
          <template v-else>
            <button class="btn" @click="del"><Icon name="trash" :size="12"/> Delete</button>
            <button class="btn" @click="setGlobal">Set as global</button>
            <div style="flex: 1"/>
            <button class="btn btn-primary" @click="save"><Icon name="check" :size="12"/> Save changes</button>
          </template>
        </div>
      </div>
      <div v-else class="empty" style="height: 100%">select or create a persona</div>
    </div>
  </div>
</template>
