<script setup>
import { ref, computed } from 'vue'
import { useStore } from '../store'
import { fmtAgo } from '../store/utils'
import ChanIcon from '../components/ChanIcon.vue'

const store = useStore()
const filter = ref('all')

const filtered = computed(() => store.activity.filter(a => {
  if (filter.value === 'sent') return a.sent === 1 && !a.shadow
  if (filter.value === 'draft') return a.draft_mode
  if (filter.value === 'shadow') return a.shadow
  if (filter.value === 'silenced') return a.preview && a.preview.startsWith('[silence]')
  return true
}))

const counts = computed(() => ({
  all: store.activity.length,
  sent: store.activity.filter(a => a.sent === 1 && !a.shadow).length,
  draft: store.activity.filter(a => a.draft_mode).length,
  shadow: store.activity.filter(a => a.shadow).length,
  silenced: store.activity.filter(a => a.preview && a.preview.startsWith('[silence]')).length,
}))
</script>

<template>
  <div style="display: flex; flex-direction: column; height: 100%; overflow: hidden; width: 100%">
    <div style="padding: 16px 24px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
      <div>
        <div class="section-label" style="margin-bottom: 2px">Live activity</div>
        <h2 style="font-size: 16px; font-weight: 600">Every AI generation, sent or not</h2>
      </div>
      <div style="flex: 1"/>
      <div :class="['refresh-pill', { off: !store.sseConnected }]"><span class="pulse"/> {{ store.sseConnected ? 'live · sse' : 'reconnecting…' }}</div>
      <button v-for="[k, l] in [['all','All'],['sent','Sent'],['draft','Drafts'],['shadow','Shadow'],['silenced','Silenced']]" :key="k" @click="filter = k" :class="['btn','btn-sm', filter === k ? 'btn-primary' : '']">
        {{ l }} <span class="mono text-dim" style="font-size: 10px; margin-left: 2px">{{ counts[k] }}</span>
      </button>
    </div>
    <div class="scroll" style="flex: 1">
      <table class="table">
        <thead>
          <tr>
            <th style="width: 60px">ID</th>
            <th style="width: 220px">Channel</th>
            <th>Preview</th>
            <th style="width: 80px; text-align: right">Conf</th>
            <th style="width: 130px">Status</th>
            <th style="width: 90px; text-align: right">When</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in filtered" :key="a.id">
            <td class="id-col">#{{ a.id }}</td>
            <td>
              <div class="flex items-center gap-2">
                <ChanIcon :id="a.channel_id" :name="a.user_name" :size="20"/>
                <div style="display: flex; flex-direction: column; min-width: 0">
                  <span style="font-size: 12px">{{ a.user_name }}</span>
                  <span class="mono text-dim" style="font-size: 10px">{{ a.channel_id }}</span>
                </div>
              </div>
            </td>
            <td :style="{ color: a.preview && a.preview.startsWith('[silence]') ? 'var(--fg-dim)' : 'var(--fg-muted)', fontStyle: a.preview && a.preview.startsWith('[silence]') ? 'italic' : 'normal', maxWidth: 0 }">
              <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ a.preview }}</div>
            </td>
            <td class="meta-col" style="text-align: right">{{ a.confidence ?? '—' }}</td>
            <td>
              <span v-if="a.draft_mode" class="badge badge-amber">DRAFT</span>
              <span v-if="a.shadow" class="badge badge-sky">SHADOW</span>
              <span v-if="a.preview && a.preview.startsWith('[silence]')" class="badge badge-rose">SILENCED</span>
              <span v-if="a.sent === 1 && !a.shadow && !a.draft_mode" class="badge badge-on">SENT</span>
            </td>
            <td class="meta-col" style="text-align: right">{{ fmtAgo(a.ts) }}</td>
          </tr>
          <tr v-if="!filtered.length">
            <td colspan="6" class="empty">no activity</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
