<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useStore } from '../store'
import { fmtAgo } from '../store/utils'
import Icon from '../components/Icon.vue'
import MemoryItem from '../components/MemoryItem.vue'

const MEMORY_CATEGORIES = ['identity','work','family','relationship','interests','preferences','health','places','inside-joke','context','other']

const store = useStore()
const owner = computed(() => store.owner)
const messages = computed(() => store.ownerMessages)

const styleDraft = ref('')
const styleDirty = ref(false)
const newMemory = ref({ content: '', category: '', tags: '' })
const useAsGlobal = ref(false)

watch(() => owner.value.style, (s) => { if (!styleDirty.value) styleDraft.value = s || '' }, { immediate: true })

onMounted(async () => {
  await store.fetchOwner()
  await store.fetchOwnerMessages()
})

async function syncNow() {
  await store.syncOwner()
}
async function saveStyle() {
  await store.saveOwnerStyle(styleDraft.value)
  styleDirty.value = false
  if (useAsGlobal.value) {
    await store.saveSettings({ globalStyle: styleDraft.value })
  }
}
function resetStyle() {
  styleDraft.value = owner.value.style || ''
  styleDirty.value = false
}
async function applyAsGlobal() {
  await store.saveSettings({ globalStyle: styleDraft.value })
}
async function addMemory() {
  if (!newMemory.value.content.trim()) return
  await store.addOwnerMemory({
    content: newMemory.value.content.trim(),
    category: newMemory.value.category || null,
    tags: newMemory.value.tags.split(',').map(t => t.trim()).filter(Boolean),
  })
  newMemory.value = { content: '', category: '', tags: '' }
}
async function updateMem(payload) {
  await fetch(`/api/owner/memories/${payload.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  await store.fetchOwner()
}
async function delMem(id) {
  if (confirm('Delete memory?')) await store.deleteOwnerMemory(id)
}
</script>

<template>
  <div class="scroll" style="padding: 24px 28px 40px; width: 100%">
    <div style="display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 18px">
      <div>
        <div class="section-label" style="margin-bottom: 4px">You · self-learning</div>
        <h2 style="font-size: 20px; font-weight: 600; letter-spacing: -0.01em">Learn from how I actually write</h2>
        <div class="text-dim" style="font-size: 12.5px; margin-top: 4px; max-width: 640px">
          Every message you send in any channel the bot can see is captured, then periodically distilled into a style descriptor + facts about you. Apply the result as your global voice so the AI mimics how you actually talk, not how you think you talk.
        </div>
      </div>
      <div class="flex items-center gap-2">
        <span class="badge"><Icon name="brain" :size="9"/> {{ owner.messageCount }} captured</span>
        <button class="btn btn-sm btn-primary" @click="syncNow" :disabled="store.ownerSyncing || owner.messageCount < 5">
          <Icon name="refresh" :size="11"/> {{ store.ownerSyncing ? 'Syncing…' : 'Sync now' }}
        </button>
      </div>
    </div>

    <div style="display: grid; grid-template-columns: 1.6fr 1fr; gap: 16px">
      <!-- LEFT: style editor -->
      <div class="card" style="padding: 18px">
        <div class="flex items-center gap-2" style="margin-bottom: 6px">
          <div class="card-title">Distilled style</div>
          <span v-if="owner.styleUpdatedAt" class="mono text-dim" style="font-size: 10.5px">updated {{ fmtAgo(owner.styleUpdatedAt) }}</span>
          <span v-else class="mono text-dim" style="font-size: 10.5px">never synced</span>
        </div>
        <div class="text-dim" style="font-size: 11.5px; margin-bottom: 12px">Edit freely — you have the final say. Sync regenerates from your latest messages but keeps refining what's there.</div>
        <textarea class="textarea" style="min-height: 320px; line-height: 1.6; font-family: var(--font-mono); font-size: 12px"
          v-model="styleDraft" @input="styleDirty = true"
          placeholder="No style learned yet. Send a few messages, then click Sync."/>
        <div class="flex items-center gap-2" style="margin-top: 12px">
          <span class="text-dim mono" style="font-size: 10.5px">{{ styleDraft.length }} chars · ~{{ Math.ceil(styleDraft.length / 4) }} tokens</span>
          <div style="flex: 1"/>
          <button class="btn btn-sm" @click="resetStyle" :disabled="!styleDirty">Reset</button>
          <button class="btn btn-sm btn-primary" @click="saveStyle" :disabled="!styleDirty">Save</button>
        </div>
        <div style="margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border); display: flex; align-items: center; gap: 10px">
          <button class="btn btn-sm" @click="applyAsGlobal"><Icon name="check" :size="11"/> Apply as global voice</button>
          <span class="text-dim" style="font-size: 11.5px">copies this into Settings → Global voice</span>
        </div>
      </div>

      <!-- RIGHT: memories -->
      <div class="card" style="padding: 0; display: flex; flex-direction: column">
        <div class="card-header">
          <div class="card-title">Memories about you</div>
          <div class="card-subtitle">extracted on sync · always editable</div>
          <div class="card-actions">
            <span class="mono text-dim" style="font-size: 10.5px">{{ owner.memories.length }}</span>
          </div>
        </div>
        <div style="padding: 12px 14px; border-bottom: 1px solid var(--border)">
          <input class="input" v-model="newMemory.content" placeholder="Add a fact about yourself…" style="margin-bottom: 6px" @keyup.enter="addMemory"/>
          <div style="display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px">
            <select class="select" v-model="newMemory.category">
              <option value="">— category —</option>
              <option v-for="c in MEMORY_CATEGORIES" :key="c">{{ c }}</option>
            </select>
            <input class="input" v-model="newMemory.tags" placeholder="tags, comma-sep"/>
            <button class="btn btn-sm btn-primary" :disabled="!newMemory.content.trim()" @click="addMemory"><Icon name="plus" :size="11"/> Add</button>
          </div>
        </div>
        <div v-if="!owner.memories.length" class="empty">no memories yet — sync to extract some</div>
        <div v-else style="overflow-y: auto; max-height: 540px">
          <MemoryItem v-for="m in owner.memories" :key="m.id" :memory="m" :categories="MEMORY_CATEGORIES"
            @update="updateMem" @delete="delMem"/>
        </div>
      </div>
    </div>

    <!-- Captured messages -->
    <div class="card" style="margin-top: 16px">
      <div class="card-header">
        <div class="card-title">Recent captures</div>
        <div class="card-subtitle">your last messages, used as training signal</div>
        <div class="card-actions">
          <button class="btn btn-ghost btn-sm" @click="store.fetchOwnerMessages()"><Icon name="refresh" :size="11"/> Refresh</button>
        </div>
      </div>
      <div v-if="!messages.length" class="empty">no captured messages yet — send a few in any channel the bot can see</div>
      <div v-else>
        <div v-for="m in messages.slice(0, 30)" :key="m.id" style="padding: 9px 16px; border-bottom: 1px solid var(--border); display: flex; gap: 12px; align-items: flex-start">
          <span class="mono text-dim" style="font-size: 10px; min-width: 110px">{{ m.channel_id }}</span>
          <span style="flex: 1; font-size: 12.5px; line-height: 1.5">{{ m.text }}</span>
          <span class="mono text-dim" style="font-size: 10px">{{ fmtAgo(m.ts) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
