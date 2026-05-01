import { defineStore } from 'pinia'

const J = (r) => r.json()

export const useStore = defineStore('main', {
  state: () => ({
    stats: null,
    conversations: [],
    personas: [],
    activity: [],
    audit: [],
    pendingDrafts: [],
    settings: { globalStyle: '', model: '', quietHours: [], isQuietHours: false, ownerConfigured: true, vacation: { enabled: false, until: null, message: '' }, isOnVacation: false },
    tools: null,
    memoriesByChannel: {},
    experiments: [],
    heatmap: [],
    owner: { style: '', memories: [], messageCount: 0, styleUpdatedAt: null },
    ownerMessages: [],
    ownerSyncing: false,
    sseConnected: false,
    lastEventTs: null,
    refreshingNames: false,
  }),
  actions: {
    async fetchStats() { this.stats = await fetch('/api/stats').then(J) },
    async fetchConversations() { this.conversations = await fetch('/api/conversations').then(J) },
    async fetchPersonas() { this.personas = await fetch('/api/personas').then(J) },
    async fetchActivity() { this.activity = await fetch('/api/activity').then(J) },
    async fetchAudit() { this.audit = await fetch('/api/audit').then(J) },
    async fetchPending() { this.pendingDrafts = await fetch('/api/pending-drafts').then(J) },
    async fetchSettings() { this.settings = await fetch('/api/settings').then(J) },
    async fetchTools() { this.tools = await fetch('/api/tools').then(J) },
    async fetchExperiments() { this.experiments = await fetch('/api/experiments').then(J) },
    async fetchHeatmap() { this.heatmap = await fetch('/api/stats/heatmap').then(J) },
    async fetchOwner() { this.owner = await fetch('/api/owner').then(J) },
    async fetchOwnerMessages(limit = 100) { this.ownerMessages = await fetch(`/api/owner/messages?limit=${limit}`).then(J) },

    async saveOwnerStyle(style) {
      this.owner = { ...this.owner, style }
      await fetch('/api/owner/style', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ style }) })
      await this.fetchOwner()
    },
    async syncOwner() {
      this.ownerSyncing = true
      try { await fetch('/api/owner/sync', { method: 'POST' }); await this.fetchOwner() }
      finally { this.ownerSyncing = false }
    },
    async addOwnerMemory(payload) {
      const body = typeof payload === 'string' ? { content: payload } : payload
      await fetch('/api/owner/memories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      await this.fetchOwner()
    },
    async updateOwnerMemory(id, payload) {
      const body = typeof payload === 'string' ? { content: payload } : payload
      await fetch(`/api/owner/memories/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      await this.fetchOwner()
    },
    async deleteOwnerMemory(id) {
      await fetch(`/api/owner/memories/${id}`, { method: 'DELETE' })
      await this.fetchOwner()
    },
    async fetchMemories(channelId) {
      this.memoriesByChannel[channelId] = await fetch(`/api/conversations/${channelId}/memories`).then(J)
    },

    async fetchAll() {
      await Promise.all([
        this.fetchStats(),
        this.fetchConversations(),
        this.fetchPersonas(),
        this.fetchActivity(),
        this.fetchAudit(),
        this.fetchPending(),
        this.fetchSettings(),
        this.fetchTools(),
        this.fetchExperiments(),
        this.fetchHeatmap(),
        this.fetchOwner(),
      ])
    },

    async testCompose(channelId, inbound, persona_id = null) {
      const res = await fetch(`/api/conversations/${channelId}/compose`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inbound, persona_id }),
      })
      return res.json()
    },
    async previewPersona(prompt, inbound) {
      const res = await fetch('/api/personas/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, inbound }),
      })
      return res.json()
    },
    auditExportUrl() { return '/api/audit/export' },

    async createExperiment(payload) {
      await fetch('/api/experiments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      await this.fetchExperiments()
    },
    async updateExperiment(id, patch) {
      await fetch(`/api/experiments/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      await this.fetchExperiments()
    },
    async deleteExperiment(id) {
      await fetch(`/api/experiments/${id}`, { method: 'DELETE' })
      await this.fetchExperiments()
    },

    async updateConvo(channelId, patch) {
      const idx = this.conversations.findIndex(c => c.channel_id === channelId)
      if (idx >= 0) this.conversations[idx] = { ...this.conversations[idx], ...patch }
      await fetch(`/api/conversations/${channelId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      })
    },
    async clearConvoStyle(channelId) {
      const idx = this.conversations.findIndex(c => c.channel_id === channelId)
      if (idx >= 0) this.conversations[idx].style = ''
      await fetch(`/api/conversations/${channelId}/style`, { method: 'DELETE' })
    },
    async enableAll() { await fetch('/api/conversations/enable-all', { method: 'POST' }); await this.fetchConversations() },
    async disableAll() { await fetch('/api/conversations/disable-all', { method: 'POST' }); await this.fetchConversations() },
    async refreshNames() {
      this.refreshingNames = true
      try {
        await fetch('/api/conversations/refresh-names', { method: 'POST' })
        await this.fetchConversations()
      } finally { this.refreshingNames = false }
    },

    async addMemory(channelId, payload) {
      // payload may be a plain string (legacy) or an object { content, subject, category, tags }
      const body = typeof payload === 'string' ? { content: payload } : payload
      await fetch(`/api/conversations/${channelId}/memories`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      await this.fetchMemories(channelId)
      await this.fetchConversations()
    },
    async deleteMemory(channelId, id) {
      await fetch(`/api/memories/${id}`, { method: 'DELETE' })
      await this.fetchMemories(channelId)
      await this.fetchConversations()
    },

    async createPersona(name, prompt) {
      await fetch('/api/personas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, prompt }) })
      await this.fetchPersonas()
    },
    async updatePersona(id, patch) {
      await fetch(`/api/personas/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      await this.fetchPersonas()
    },
    async deletePersona(id) {
      await fetch(`/api/personas/${id}`, { method: 'DELETE' })
      await this.fetchPersonas()
    },

    async saveSettings(patch) {
      this.settings = { ...this.settings, ...patch }
      await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      await this.fetchSettings()
    },
    async saveTools(patch) {
      this.tools = { ...this.tools, ...patch }
      await fetch('/api/tools', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
    },

    connectSSE() {
      if (this._sse) return
      const sse = new EventSource('/api/events')
      this._sse = sse
      const bump = () => { this.lastEventTs = Date.now() }
      sse.addEventListener('hello', () => { this.sseConnected = true; bump() })
      sse.addEventListener('ping', bump)
      sse.addEventListener('tools.updated', () => { bump(); this.fetchTools() })
      sse.addEventListener('settings.updated', () => { bump(); this.fetchSettings() })
      sse.addEventListener('conversation.updated', () => { bump(); this.fetchConversations() })
      sse.addEventListener('conversations.bulk', () => { bump(); this.fetchConversations(); this.fetchStats() })
      sse.addEventListener('memory.added', (e) => { bump(); try { const d = JSON.parse(e.data); this.fetchMemories(d.channel_id) } catch {} this.fetchConversations() })
      sse.addEventListener('memory.deleted', () => { bump(); this.fetchConversations() })
      sse.addEventListener('persona.added', () => { bump(); this.fetchPersonas() })
      sse.addEventListener('persona.updated', () => { bump(); this.fetchPersonas() })
      sse.addEventListener('persona.deleted', () => { bump(); this.fetchPersonas() })
      sse.addEventListener('activity.added', () => { bump(); this.fetchActivity(); this.fetchStats() })
      sse.addEventListener('audit.added', () => { bump(); this.fetchAudit() })
      sse.addEventListener('pending.created', () => { bump(); this.fetchPending(); this.fetchStats() })
      sse.addEventListener('pending.resolved', () => { bump(); this.fetchPending(); this.fetchStats() })
      sse.addEventListener('pending.expired', () => { bump(); this.fetchPending(); this.fetchStats() })
      sse.addEventListener('experiment.added', () => { bump(); this.fetchExperiments() })
      sse.addEventListener('experiment.updated', () => { bump(); this.fetchExperiments() })
      sse.addEventListener('experiment.deleted', () => { bump(); this.fetchExperiments() })
      sse.addEventListener('owner.message', () => { bump(); this.fetchOwner() })
      sse.addEventListener('owner.synced', () => { bump(); this.fetchOwner() })
      sse.addEventListener('owner.updated', () => { bump(); this.fetchOwner() })
      sse.onerror = () => {
        this.sseConnected = false
        // EventSource auto-reconnects; we just track state
      }
      sse.onopen = () => { this.sseConnected = true; bump() }
    },
  },
})
