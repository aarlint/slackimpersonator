<script setup>
import { ref, computed } from 'vue'
import Icon from './Icon.vue'
import { fmtAgo } from '../store/utils'

const props = defineProps({
  memory: { type: Object, required: true },
  showSubject: { type: Boolean, default: false },
  categories: { type: Array, required: true },
})
const emit = defineEmits(['update', 'delete'])

const editing = ref(false)
const draft = ref({ content: '', subject: '', category: '', tags: '' })

const tagsList = computed(() => {
  if (!props.memory.tags) return []
  try { return JSON.parse(props.memory.tags) } catch { return [] }
})

const CATEGORY_COLORS = {
  identity: 'badge-violet',
  work: 'badge-sky',
  family: 'badge-violet',
  relationship: 'badge-amber',
  interests: 'badge-on',
  preferences: 'badge-on',
  health: 'badge-rose',
  places: 'badge-sky',
  'inside-joke': 'badge-amber',
  context: 'badge',
  other: 'badge',
}

function startEdit() {
  draft.value = {
    content: props.memory.content,
    subject: props.memory.subject || '',
    category: props.memory.category || '',
    tags: tagsList.value.join(', '),
  }
  editing.value = true
}
function save() {
  emit('update', {
    id: props.memory.id,
    content: draft.value.content,
    subject: draft.value.subject || null,
    category: draft.value.category || null,
    tags: draft.value.tags.split(',').map(t => t.trim()).filter(Boolean),
  })
  editing.value = false
}
</script>

<template>
  <div style="padding: 11px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: flex-start; gap: 10px">
    <span :class="['badge', memory.source === 'ai' ? 'badge-sky' : 'badge-violet']" style="margin-top: 2px; flex-shrink: 0">{{ memory.source }}</span>
    <div style="flex: 1; min-width: 0">
      <div v-if="editing">
        <input class="input" v-model="draft.content" placeholder="Memory content" style="margin-bottom: 6px"/>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 6px">
          <input v-if="showSubject" class="input" v-model="draft.subject" placeholder="Subject (who is this about)"/>
          <select class="select" v-model="draft.category">
            <option value="">— pick category —</option>
            <option v-for="c in categories" :key="c">{{ c }}</option>
          </select>
        </div>
        <input class="input" v-model="draft.tags" placeholder="tags, comma-separated" style="margin-bottom: 6px"/>
        <div class="flex gap-2" style="justify-content: flex-end">
          <button class="btn btn-sm btn-ghost" @click="editing = false">Cancel</button>
          <button class="btn btn-sm btn-primary" @click="save"><Icon name="check" :size="11"/> Save</button>
        </div>
      </div>
      <div v-else>
        <div class="flex items-center gap-2" style="flex-wrap: wrap; margin-bottom: 4px">
          <span v-if="showSubject && memory.subject" class="badge badge-violet">{{ memory.subject }}</span>
          <span v-if="memory.category" :class="['badge', CATEGORY_COLORS[memory.category] || 'badge']">{{ memory.category }}</span>
          <span v-for="t in tagsList" :key="t" class="badge" style="text-transform: lowercase; letter-spacing: 0">#{{ t }}</span>
        </div>
        <div style="font-size: 12.5px; line-height: 1.45">{{ memory.content }}</div>
      </div>
    </div>
    <span class="mono text-dim" style="font-size: 10px; flex-shrink: 0">{{ fmtAgo(memory.created_at) }}</span>
    <button v-if="!editing" class="btn btn-ghost btn-sm" style="padding: 0 6px" @click="startEdit"><Icon name="edit" :size="11"/></button>
    <button v-if="!editing" class="btn btn-ghost btn-sm" style="padding: 0 6px" @click="$emit('delete', memory.id)"><Icon name="trash" :size="11"/></button>
  </div>
</template>
