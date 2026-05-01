<script setup>
import { onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useStore } from './store'
import Icon from './components/Icon.vue'
import { nowSec } from './store/utils'

const store = useStore()
const route = useRoute()
const router = useRouter()

const NAV = [
  { key: 'dashboard', icon: 'dashboard', label: 'Dashboard' },
  { key: 'you', icon: 'brain', label: 'You', countKey: 'ownerMessages' },
  { key: 'conversations', icon: 'convos', label: 'Conversations', countKey: 'conversations' },
  { key: 'personas', icon: 'personas', label: 'Personas', countKey: 'personas' },
  { key: 'activity', icon: 'activity', label: 'Activity', live: true },
  { key: 'audit', icon: 'audit', label: 'Audit log', countKey: 'audit' },
  { key: 'tools', icon: 'tools', label: 'Tools' },
  { key: 'settings', icon: 'settings', label: 'Settings' },
]

const CRUMBS = {
  dashboard: ['Overview'],
  you: ['You', 'Self-learning'],
  conversations: ['Conversations'],
  personas: ['Personas'],
  activity: ['Activity feed'],
  audit: ['Audit log'],
  tools: ['Tools', 'Behavior'],
  settings: ['Settings'],
  experiments: ['Experiments'],
  pending: ['Pipeline', 'Pending drafts'],
}

const screen = computed(() => (route.name || 'dashboard'))
const crumbs = computed(() => CRUMBS[screen.value] || [])

function navCount(k) {
  if (k === 'conversations') return store.conversations.length
  if (k === 'personas') return store.personas.length
  if (k === 'audit') return store.audit.length
  if (k === 'ownerMessages') return store.owner?.messageCount || null
  return null
}

const livePending = computed(() => store.pendingDrafts.filter(d => d.status === 'pending' && (!d.expires_at || d.expires_at > nowSec())).length)

onMounted(async () => {
  await store.fetchAll()
  store.connectSSE()
})

function go(key) { router.push('/' + key) }
</script>

<template>
  <div class="app">
    <aside class="sidebar">
      <div class="sidebar-header">
        <div class="brand-mark"></div>
        <div class="brand-name">slack<span class="dim">·</span>ai</div>
        <span class="brand-badge">v0.5</span>
      </div>
      <nav class="nav">
        <div class="nav-section-label">Workspace</div>
        <div v-for="n in NAV" :key="n.key" :class="['nav-item', { active: screen === n.key }]" @click="go(n.key)">
          <Icon :name="n.icon" :size="14"/>
          <span>{{ n.label }}</span>
          <span v-if="navCount(n.countKey) != null" class="count">{{ navCount(n.countKey) }}</span>
          <span v-if="n.live" class="live-dot"/>
        </div>

        <div class="nav-section-label">Pipeline</div>
        <div :class="['nav-item', { active: screen === 'pending' }]" @click="go('pending')">
          <Icon name="pending" :size="14"/>
          <span>Pending drafts</span>
          <span v-if="livePending > 0" class="count" style="color: var(--accent-fg)">{{ livePending }}</span>
        </div>
        <div :class="['nav-item', { active: screen === 'vacation' }]" @click="go('settings')">
          <Icon name="flame" :size="14"/>
          <span>Vacation mode</span>
          <span v-if="store.settings?.isOnVacation" class="count" style="color: oklch(0.82 0.14 295)">on</span>
        </div>
        <div :class="['nav-item', { active: screen === 'experiments' }]" @click="go('experiments')">
          <Icon name="sliders" :size="14"/>
          <span>Experiments</span>
          <span class="count" v-if="store.experiments?.length">{{ store.experiments.length }}</span>
        </div>
      </nav>
      <div class="sidebar-footer">
        <span :class="['status-dot', { off: !store.sseConnected }]"></span>
        <span>{{ store.sseConnected ? 'Bot online' : 'Reconnecting…' }}</span>
        <span class="meta">{{ store.settings.model || '—' }}</span>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="crumbs">
          <span>slack-ai</span>
          <template v-for="(c, i) in crumbs" :key="i">
            <span class="sep">/</span>
            <span :class="i === crumbs.length - 1 ? 'leaf' : ''">{{ c }}</span>
          </template>
        </div>
        <div class="right">
          <div class="search-input">
            <Icon name="search" :size="12"/>
            <input placeholder="Search anything…"/>
            <span class="kbd">⌘K</span>
          </div>
          <div :class="['refresh-pill', { off: !store.sseConnected }]">
            <span class="pulse"/> {{ store.sseConnected ? 'live · sse' : 'reconnecting…' }}
          </div>
        </div>
      </header>

      <div class="content">
        <router-view/>
      </div>
    </main>
  </div>
</template>
