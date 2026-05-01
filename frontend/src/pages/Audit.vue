<script setup>
import { computed } from 'vue'
import { useStore } from '../store'
import { fmtAgo } from '../store/utils'
import Icon from '../components/Icon.vue'
import ChanIcon from '../components/ChanIcon.vue'
import Diff from '../components/Diff.vue'

const store = useStore()
const totals = computed(() => {
  const a = store.audit
  return {
    total: a.length,
    edited: a.filter(x => x.edited).length,
    skipped: a.filter(x => !x.sent).length,
    avgDelay: a.length ? (a.reduce((s, x) => s + (x.total_delay_ms || 0), 0) / a.length / 1000).toFixed(1) : '0.0',
  }
})
</script>

<template>
  <div style="display: flex; flex-direction: column; height: 100%; overflow: hidden; width: 100%">
    <div style="padding: 16px 24px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 12px">
      <div>
        <div class="section-label" style="margin-bottom: 2px">Audit log</div>
        <h2 style="font-size: 16px; font-weight: 600">Edit history · AI vs you</h2>
      </div>
      <div style="flex: 1"/>
      <div class="flex items-center gap-2 mono text-dim" style="font-size: 11px">
        <span style="width: 8px; height: 8px; background: oklch(0.78 0.16 145 / 0.3); border-radius: 2px"/> added
        <span style="width: 8px; height: 8px; background: oklch(0.70 0.16 18 / 0.3); border-radius: 2px"/> removed
      </div>
      <a class="btn btn-sm" :href="store.auditExportUrl()" download><Icon name="x" :size="11"/> Export CSV</a>
    </div>

    <div style="padding: 12px 24px; border-bottom: 1px solid var(--border); display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px">
      <div style="padding: 6px 0">
        <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">total replies</div>
        <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ totals.total }}</div>
        <div class="text-dim mono" style="font-size: 10px; margin-top: 1px">last 100</div>
      </div>
      <div style="padding: 6px 0">
        <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">edited</div>
        <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ totals.edited }}</div>
        <div class="text-dim mono" style="font-size: 10px; margin-top: 1px" v-if="totals.total">{{ Math.round(totals.edited / totals.total * 100) }}% needed touch</div>
      </div>
      <div style="padding: 6px 0">
        <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">skipped</div>
        <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ totals.skipped }}</div>
        <div class="text-dim mono" style="font-size: 10px; margin-top: 1px">approval flow</div>
      </div>
      <div style="padding: 6px 0">
        <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">avg delay</div>
        <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ totals.avgDelay }}s</div>
        <div class="text-dim mono" style="font-size: 10px; margin-top: 1px">time-to-send</div>
      </div>
    </div>

    <div class="scroll" style="flex: 1">
      <div v-for="a in store.audit" :key="a.id" style="padding: 14px 18px; border-bottom: 1px solid var(--border)">
        <div class="flex items-center gap-2" style="margin-bottom: 8px">
          <span class="mono text-dim" style="font-size: 10.5px">#{{ a.id }}</span>
          <ChanIcon :id="a.channel_id" :name="a.user_name || a.channel_id" :size="18"/>
          <span style="font-size: 12px; font-weight: 500">{{ a.user_name || a.channel_id }}</span>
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
      <div v-if="!store.audit.length" class="empty">no audit entries yet</div>
    </div>
  </div>
</template>
