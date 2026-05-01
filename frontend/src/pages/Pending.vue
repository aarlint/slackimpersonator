<script setup>
import { computed } from 'vue'
import { useStore } from '../store'
import { fmtAgo, fmtIn, nowSec } from '../store/utils'
import Icon from '../components/Icon.vue'
import ChanIcon from '../components/ChanIcon.vue'

const store = useStore()
const liveDrafts = computed(() => store.pendingDrafts.filter(d => d.status === 'pending' && (!d.expires_at || d.expires_at > nowSec())))
</script>

<template>
  <div class="scroll" style="padding: 24px 28px 40px; width: 100%">
    <div style="display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 18px">
      <div>
        <div class="section-label" style="margin-bottom: 4px">Pipeline</div>
        <h2 style="font-size: 20px; font-weight: 600; letter-spacing: -0.01em">Pending drafts</h2>
        <div class="text-dim" style="font-size: 12.5px; margin-top: 4px">
          Drafts waiting for your approval in Slack DM. Action on each from the bot's DM with you — Send / Edit / Regenerate / Skip.
        </div>
      </div>
      <div class="flex items-center gap-2">
        <span class="badge"><Icon name="pending" :size="9"/> {{ liveDrafts.length }} live</span>
        <button class="btn btn-sm" @click="store.fetchPending()"><Icon name="refresh" :size="11"/> Refresh</button>
      </div>
    </div>

    <div v-if="!liveDrafts.length" class="empty" style="height: 280px">
      no pending drafts — all caught up
    </div>

    <div v-for="d in liveDrafts" :key="d.id" class="card" style="padding: 16px; margin-bottom: 12px">
      <div class="flex items-center gap-2" style="margin-bottom: 10px; flex-wrap: wrap">
        <ChanIcon :id="d.channel_id" :name="d.user_name" :size="22"/>
        <span style="font-size: 13.5px; font-weight: 500">{{ d.user_name }}</span>
        <span class="badge badge-amber">PENDING</span>
        <span v-if="d.confidence != null" class="mono text-dim" style="font-size: 10.5px">conf {{ d.confidence }}</span>
        <span class="mono text-dim" style="font-size: 10.5px; margin-left: auto">{{ fmtAgo(d.created_at) }}</span>
        <span class="mono" :style="{ fontSize: '10.5px', color: d.expires_at && (d.expires_at - nowSec()) < 600 ? 'oklch(0.80 0.16 18)' : 'var(--fg-dim)' }">
          <Icon name="pending" :size="9"/> {{ fmtIn(d.expires_at) }} left
        </span>
      </div>
      <div v-if="d.trigger_text" style="font-size: 12px; color: var(--fg-dim); font-style: italic; margin-bottom: 8px">↳ they said: "{{ d.trigger_text }}"</div>
      <div style="font-size: 13px; line-height: 1.55; padding: 10px 12px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--r); white-space: pre-wrap">{{ d.draft }}</div>
      <div v-if="d.expires_at" style="height: 3px; background: var(--surface-2); border-radius: 2px; overflow: hidden; margin-top: 10px">
        <div :style="{
          width: Math.max(0, Math.min(100, ((d.expires_at - nowSec()) / Math.max(1, d.expires_at - d.created_at)) * 100)) + '%',
          height: '100%',
          background: (d.expires_at - nowSec()) < 600 ? 'oklch(0.70 0.16 18)' : 'var(--accent)',
        }"/>
      </div>
      <div class="text-dim mono" style="font-size: 10.5px; margin-top: 10px; letter-spacing: 0.05em; text-transform: uppercase">
        action via Slack DM with the bot — buttons render there
      </div>
    </div>
  </div>
</template>
