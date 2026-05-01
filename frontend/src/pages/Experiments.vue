<script setup>
import { ref } from 'vue'
import { useStore } from '../store'
import { fmtAgo } from '../store/utils'
import Icon from '../components/Icon.vue'
import Toggle from '../components/Toggle.vue'

const store = useStore()
const creating = ref(false)
const draft = ref({ name: '', description: '', persona_a_id: null, persona_b_id: null, split_pct: 50, enabled: 0 })

function startNew() {
  creating.value = true
  draft.value = { name: '', description: '', persona_a_id: null, persona_b_id: null, split_pct: 50, enabled: 0 }
}
async function saveNew() {
  if (!draft.value.name) return
  await store.createExperiment(draft.value)
  creating.value = false
}
function update(x, patch) { store.updateExperiment(x.id, patch) }
async function del(x) { if (confirm(`Delete experiment "${x.name}"?`)) await store.deleteExperiment(x.id) }
</script>

<template>
  <div class="scroll" style="padding: 24px 28px 40px; width: 100%">
    <div style="display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 18px">
      <div>
        <div class="section-label" style="margin-bottom: 4px">Experiments</div>
        <h2 style="font-size: 20px; font-weight: 600; letter-spacing: -0.01em">A/B persona testing</h2>
        <div class="text-dim" style="font-size: 12.5px; margin-top: 4px">Assign an experiment to a conversation; each generated reply randomly picks variant A or B by the configured split.</div>
      </div>
      <button class="btn btn-primary" @click="startNew"><Icon name="plus" :size="11"/> New experiment</button>
    </div>

    <div v-if="creating" class="card" style="padding: 18px; margin-bottom: 16px; border-color: var(--accent-border)">
      <div class="card-title" style="margin-bottom: 12px">New experiment</div>
      <div class="field" style="margin-bottom: 12px">
        <div class="field-label">Name</div>
        <input class="input" v-model="draft.name" placeholder="e.g. terse-vs-warm"/>
      </div>
      <div class="field" style="margin-bottom: 12px">
        <div class="field-label">Description</div>
        <input class="input" v-model="draft.description" placeholder="What you're testing"/>
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px">
        <div class="field">
          <div class="field-label">Variant A persona</div>
          <select class="select" v-model="draft.persona_a_id">
            <option :value="null">— pick one —</option>
            <option v-for="p in store.personas" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="field">
          <div class="field-label">Variant B persona</div>
          <select class="select" v-model="draft.persona_b_id">
            <option :value="null">— pick one —</option>
            <option v-for="p in store.personas" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
      </div>
      <div class="field" style="margin-bottom: 12px">
        <div class="field-label">Split — A : B <span class="mono tabular text-dim" style="margin-left: auto">{{ draft.split_pct }} : {{ 100 - draft.split_pct }}</span></div>
        <input type="range" min="10" max="90" v-model.number="draft.split_pct" style="width: 100%; accent-color: oklch(0.78 0.16 145)"/>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn" @click="creating = false">Cancel</button>
        <div style="flex: 1"/>
        <button class="btn btn-primary" :disabled="!draft.name || !draft.persona_a_id || !draft.persona_b_id" @click="saveNew">Create</button>
      </div>
    </div>

    <div v-if="!store.experiments.length && !creating" class="empty" style="height: 200px">no experiments yet</div>

    <div v-for="x in store.experiments" :key="x.id" class="card" style="padding: 18px; margin-bottom: 12px">
      <div class="flex items-center gap-3" style="margin-bottom: 10px">
        <div style="flex: 1">
          <div class="flex items-center gap-2">
            <h3 style="font-size: 16px; font-weight: 600; letter-spacing: -0.01em">{{ x.name }}</h3>
            <span v-if="x.enabled" class="badge badge-on">RUNNING</span>
            <span v-else class="badge">PAUSED</span>
            <span class="mono text-dim" style="font-size: 10.5px; margin-left: auto">created {{ fmtAgo(x.created_at) }}</span>
          </div>
          <div class="text-dim" style="font-size: 12px; margin-top: 4px">{{ x.description || '—' }}</div>
        </div>
        <Toggle :on="!!x.enabled" @change="v => update(x, { enabled: v ? 1 : 0 })"/>
        <button class="btn btn-ghost btn-sm" @click="del(x)"><Icon name="trash" :size="11"/></button>
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
        <div style="padding: 10px 12px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r)">
          <div class="mono text-dim" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">Variant A · {{ x.split_pct }}%</div>
          <div style="font-size: 13px; margin-top: 4px">{{ store.personas.find(p => p.id === x.persona_a_id)?.name || '—' }}</div>
        </div>
        <div style="padding: 10px 12px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r)">
          <div class="mono text-dim" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">Variant B · {{ 100 - x.split_pct }}%</div>
          <div style="font-size: 13px; margin-top: 4px">{{ store.personas.find(p => p.id === x.persona_b_id)?.name || '—' }}</div>
        </div>
      </div>

      <div style="height: 6px; background: var(--surface-2); border-radius: 3px; margin-top: 12px; display: flex; overflow: hidden">
        <div :style="{ width: x.split_pct + '%', background: 'oklch(0.78 0.16 145)' }"/>
        <div :style="{ flex: 1, background: 'oklch(0.74 0.12 235)' }"/>
      </div>
    </div>
  </div>
</template>
