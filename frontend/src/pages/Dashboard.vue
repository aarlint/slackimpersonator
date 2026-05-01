<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useStore } from '../store'
import { fmtAgo, fmtIn, fmtNum, nowSec } from '../store/utils'
import Icon from '../components/Icon.vue'
import ChanIcon from '../components/ChanIcon.vue'

const store = useStore()
const router = useRouter()
const stats = computed(() => store.stats)

const sentPct = computed(() => stats.value ? Math.round((stats.value.activity.sent / Math.max(stats.value.activity.last7d, 1)) * 100) : 0)
const skippedPct = computed(() => stats.value ? Math.round((stats.value.activity.skipped / Math.max(stats.value.activity.last7d, 1)) * 100) : 0)
const editedPct = computed(() => stats.value ? Math.round((stats.value.activity.edited / Math.max(stats.value.activity.last7d, 1)) * 100) : 0)
const silencedPct = computed(() => stats.value ? Math.round(((stats.value.activity.silenced || 0) / Math.max(stats.value.activity.last7d, 1)) * 100) : 0)

const livePending = computed(() => store.pendingDrafts.filter(d => d.status === 'pending' && (!d.expires_at || d.expires_at > nowSec())))
const expiringSoon = computed(() => livePending.value.filter(d => (d.expires_at - nowSec()) < 600).length)

const hourlyMax = computed(() => stats.value ? Math.max(1, ...stats.value.hourly.map(d => d.c)) : 1)
const fullHourly = computed(() => {
  if (!stats.value) return []
  // Backend returns sparse; expand to full 24 hours so chart aligns
  const map = new Map(stats.value.hourly.map(h => [h.hr, h.c]))
  return Array.from({ length: 24 }, (_, i) => {
    const hr = String(i).padStart(2, '0')
    return { hr, c: map.get(hr) || 0 }
  })
})

function nav(s) { router.push('/' + s) }

const showHeatmap = ref(false)
</script>

<template>
  <div class="scroll" style="padding: 20px 24px 40px" v-if="stats">
    <!-- header -->
    <div style="display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 18px;">
      <div>
        <div class="section-label" style="margin-bottom: 4px">Overview · last 7 days</div>
        <h1 style="font-size: 22px; font-weight: 600; letter-spacing: -0.02em">
          {{ stats.totals.enabled }} of {{ stats.totals.total }} conversations active
        </h1>
      </div>
      <div class="flex items-center gap-2">
        <span v-if="stats.isQuietHours" class="badge badge-violet"><Icon name="moon" :size="10"/> QUIET HOURS</span>
        <button class="btn btn-sm" @click="store.fetchAll()"><Icon name="refresh" :size="11"/> Refresh</button>
        <button class="btn btn-sm btn-primary" @click="nav('personas')"><Icon name="plus" :size="11"/> New persona</button>
      </div>
    </div>

    <!-- top metrics -->
    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 12px">
      <div class="card" style="padding: 14px 16px">
        <div class="metric-label">Replies sent</div>
        <div style="margin: 8px 0 4px"><span class="metric-value">{{ fmtNum(stats.activity.sent) }}</span></div>
        <div class="metric-delta up"><Icon name="arrowUp" :size="10"/> +{{ stats.activity.last24h }} last 24h</div>
      </div>
      <div class="card" style="padding: 14px 16px">
        <div class="metric-label">Skipped</div>
        <div style="margin: 8px 0 4px"><span class="metric-value">{{ fmtNum(stats.activity.skipped) }}</span></div>
        <div class="text-dim mono" style="font-size: 10.5px">{{ skippedPct }}% of total</div>
      </div>
      <div class="card" style="padding: 14px 16px">
        <div class="metric-label">Edited before send</div>
        <div style="margin: 8px 0 4px"><span class="metric-value">{{ fmtNum(stats.activity.edited) }}</span></div>
        <div class="text-dim mono" style="font-size: 10.5px">{{ editedPct }}% needed touch</div>
      </div>
      <div class="card" style="padding: 14px 16px">
        <div class="metric-label">Silenced</div>
        <div style="margin: 8px 0 4px"><span class="metric-value">{{ fmtNum(stats.activity.silenced || 0) }}</span></div>
        <div class="text-dim mono" style="font-size: 10.5px">{{ silencedPct }}% gated</div>
      </div>
    </div>

    <!-- outcome bar + hourly -->
    <div style="display: grid; grid-template-columns: 1.4fr 1fr; gap: 12px; margin-bottom: 12px">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Outcome distribution</div>
          <div class="card-subtitle">last 7d · {{ stats.activity.last7d }} events</div>
          <div class="card-actions">
            <button class="btn btn-ghost btn-sm" @click="showHeatmap = !showHeatmap">{{ showHeatmap ? 'Hide' : 'Show' }} per-channel</button>
          </div>
        </div>
        <div style="padding: 18px">
          <div style="display: flex; height: 32px; border-radius: 4px; overflow: hidden; border: 1px solid var(--border)">
            <div v-if="sentPct > 0" :title="`Sent ${stats.activity.sent}`" :style="{ width: sentPct + '%', background: 'oklch(0.78 0.16 145)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#0A0A0B', fontWeight: 600 }">{{ sentPct >= 8 ? sentPct + '%' : '' }}</div>
            <div v-if="editedPct > 0" :title="`Edited ${stats.activity.edited}`" :style="{ width: editedPct + '%', background: 'oklch(0.78 0.14 75)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#0A0A0B', fontWeight: 600 }">{{ editedPct >= 8 ? editedPct + '%' : '' }}</div>
            <div v-if="skippedPct > 0" :title="`Skipped ${stats.activity.skipped}`" :style="{ width: skippedPct + '%', background: 'oklch(0.70 0.16 18)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#0A0A0B', fontWeight: 600 }">{{ skippedPct >= 8 ? skippedPct + '%' : '' }}</div>
            <div v-if="silencedPct > 0" :title="`Silenced ${stats.activity.silenced}`" :style="{ width: silencedPct + '%', background: 'oklch(0.55 0.04 280)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#E8E8EC', fontWeight: 600 }">{{ silencedPct >= 8 ? silencedPct + '%' : '' }}</div>
          </div>
          <div style="display: flex; gap: 18px; margin-top: 14px; font-size: 11.5px; flex-wrap: wrap">
            <div class="flex items-center gap-2"><span :style="{ width: '8px', height: '8px', background: 'oklch(0.78 0.16 145)', borderRadius: '2px' }"/><span class="text-muted">Sent</span><span class="mono tabular">{{ stats.activity.sent }}</span><span class="mono tabular text-dim">{{ sentPct }}%</span></div>
            <div class="flex items-center gap-2"><span :style="{ width: '8px', height: '8px', background: 'oklch(0.78 0.14 75)', borderRadius: '2px' }"/><span class="text-muted">Edited</span><span class="mono tabular">{{ stats.activity.edited }}</span><span class="mono tabular text-dim">{{ editedPct }}%</span></div>
            <div class="flex items-center gap-2"><span :style="{ width: '8px', height: '8px', background: 'oklch(0.70 0.16 18)', borderRadius: '2px' }"/><span class="text-muted">Skipped</span><span class="mono tabular">{{ stats.activity.skipped }}</span><span class="mono tabular text-dim">{{ skippedPct }}%</span></div>
            <div class="flex items-center gap-2"><span :style="{ width: '8px', height: '8px', background: 'oklch(0.55 0.04 280)', borderRadius: '2px' }"/><span class="text-muted">Silenced</span><span class="mono tabular">{{ stats.activity.silenced || 0 }}</span><span class="mono tabular text-dim">{{ silencedPct }}%</span></div>
          </div>

          <div v-if="showHeatmap" style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border)">
            <div class="mono text-dim" style="font-size: 10px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 8px">per-channel · last 7d</div>
            <div v-if="!store.heatmap.length" class="empty">no data yet</div>
            <div v-else>
              <div v-for="row in store.heatmap" :key="row.channel_id" :style="{ display: 'grid', gridTemplateColumns: '160px 1fr 80px', gap: '10px', alignItems: 'center', padding: '6px 0' }">
                <span class="truncate" style="font-size: 12px">{{ row.user_name || row.channel_id }}</span>
                <div :style="{ display: 'flex', height: '14px', borderRadius: '2px', overflow: 'hidden', background: 'var(--surface-2)' }">
                  <div v-if="row.sent" :title="`sent ${row.sent}`" :style="{ flex: row.sent, background: 'oklch(0.78 0.16 145)' }"/>
                  <div v-if="row.draft" :title="`drafts ${row.draft}`" :style="{ flex: row.draft, background: 'oklch(0.78 0.14 75)' }"/>
                  <div v-if="row.shadow" :title="`shadow ${row.shadow}`" :style="{ flex: row.shadow, background: 'oklch(0.74 0.12 235)' }"/>
                  <div v-if="row.silenced" :title="`silenced ${row.silenced}`" :style="{ flex: row.silenced, background: 'oklch(0.55 0.04 280)' }"/>
                </div>
                <span class="mono tabular text-dim" style="font-size: 11px; text-align: right">{{ row.total }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Hourly volume</div>
          <div class="card-subtitle">last 24h · local time</div>
          <div class="card-actions"><span class="text-dim mono" style="font-size: 10.5px">{{ stats.activity.last24h }} events</span></div>
        </div>
        <div style="padding: 16px 18px 12px">
          <div :style="{ display: 'grid', gridTemplateColumns: 'repeat(24, 1fr)', gap: '2px', alignItems: 'flex-end', height: '86px', padding: '0 4px' }">
            <div v-for="(d, i) in fullHourly" :key="i" :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%', justifyContent: 'flex-end' }">
              <div :title="`${d.hr}:00 — ${d.c}`" :style="{
                width: '100%',
                height: Math.max((d.c / hourlyMax) * 100, d.c > 0 ? 4 : 0) + '%',
                background: parseInt(d.hr) === new Date().getHours() ? 'var(--accent)' : (d.c > 0 ? 'var(--border-strong)' : 'var(--border)'),
                borderRadius: '2px',
                transition: 'background 120ms',
              }"/>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 8px; font-family: var(--font-mono); font-size: 9.5px; color: var(--fg-faint)">
            <span>00</span><span>06</span><span>12</span><span>18</span><span>23</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Confidence + Pacing + Inventory -->
    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 12px">
      <div class="card" style="padding: 16px">
        <div class="metric-label"><Icon name="brain" :size="11"/> Avg confidence</div>
        <div style="display: flex; align-items: baseline; gap: 4px; margin: 10px 0 12px">
          <span class="metric-value">{{ stats.avgConfidence != null ? stats.avgConfidence.toFixed(1) : '—' }}</span>
          <span class="text-dim mono" style="font-size: 12px">/ 10</span>
        </div>
        <div style="display: flex; gap: 2px; height: 24px">
          <div v-for="b in 10" :key="b" :style="{
            flex: 1,
            background: b <= Math.floor(stats.avgConfidence || 0)
              ? 'var(--accent)'
              : (b - 1 < (stats.avgConfidence || 0) && b > Math.floor(stats.avgConfidence || 0)
                  ? `linear-gradient(to right, var(--accent) ${((stats.avgConfidence || 0) % 1) * 100}%, var(--surface-2) ${((stats.avgConfidence || 0) % 1) * 100}%)`
                  : 'var(--surface-2)'),
            border: '1px solid var(--border)',
            borderRadius: '2px',
          }"/>
        </div>
      </div>

      <div class="card" style="padding: 16px">
        <div class="metric-label"><Icon name="threads" :size="11"/> Pacing</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px">
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">avg parts</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ (stats.pacing?.avgParts || 0).toFixed(1) }}</div>
            <div class="text-dim mono" style="font-size: 10px; margin-top: 1px">max {{ stats.pacing?.maxParts || 0 }}</div>
          </div>
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">avg delay</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ ((stats.pacing?.avgDelayMs || 0) / 1000).toFixed(1) }}s</div>
            <div class="text-dim mono" style="font-size: 10px; margin-top: 1px">max {{ ((stats.pacing?.maxDelayMs || 0) / 1000).toFixed(1) }}s</div>
          </div>
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">multi-part</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ stats.pacing?.multiReplies || 0 }}</div>
            <div class="text-dim mono" style="font-size: 10px; margin-top: 1px">of {{ stats.pacing?.totalReplies || 0 }}</div>
          </div>
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">single</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ (stats.pacing?.totalReplies || 0) - (stats.pacing?.multiReplies || 0) }}</div>
            <div class="text-dim mono" style="font-size: 10px; margin-top: 1px" v-if="stats.pacing?.totalReplies">{{ Math.round((1 - stats.pacing.multiReplies / stats.pacing.totalReplies) * 100) }}%</div>
          </div>
        </div>
      </div>

      <div class="card" style="padding: 16px">
        <div class="metric-label"><Icon name="bot" :size="11"/> Inventory</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px">
          <div @click="nav('personas')" style="padding: 6px 0; cursor: pointer">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">personas</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ stats.counts.personas }}</div>
          </div>
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">memories</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ stats.counts.memories }}</div>
          </div>
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">pending</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px" :style="{ color: stats.counts.pending > 0 ? 'var(--accent-fg)' : 'var(--fg)' }">{{ stats.counts.pending }}</div>
          </div>
          <div style="padding: 6px 0">
            <div class="text-dim mono" style="font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase">threaded</div>
            <div class="mono tabular" style="font-size: 18px; font-weight: 500; margin-top: 3px">{{ stats.totals.threads }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Pending drafts card -->
    <div class="card" style="margin-bottom: 12px">
      <div class="card-header">
        <div class="card-title flex items-center gap-2">
          <Icon name="pending" :size="13"/> Pending drafts
          <span v-if="livePending.length" class="badge badge-amber">{{ livePending.length }}</span>
        </div>
        <div class="card-subtitle">awaiting your approval in Slack DM · auto-expire after timeout</div>
        <div class="card-actions">
          <span v-if="expiringSoon > 0" class="badge badge-rose"><Icon name="pending" :size="9"/> {{ expiringSoon }} EXPIRING</span>
          <button class="btn btn-ghost btn-sm" @click="nav('pending')">Open all <Icon name="chevron" :size="11"/></button>
        </div>
      </div>
      <div v-if="livePending.length === 0" class="empty">no pending drafts — all caught up</div>
      <div v-else>
        <div v-for="d in livePending" :key="d.id" style="padding: 11px 16px; border-bottom: 1px solid var(--border); display: flex; gap: 12px">
          <ChanIcon :id="d.channel_id" :name="d.user_name" :size="22"/>
          <div style="flex: 1; min-width: 0">
            <div class="flex items-center gap-2" style="margin-bottom: 4px">
              <span style="font-size: 12.5px; font-weight: 500">{{ d.user_name }}</span>
              <span class="badge badge-amber">PENDING</span>
              <span class="mono text-dim" style="font-size: 10.5px" v-if="d.confidence != null">conf {{ d.confidence }}</span>
              <span class="mono text-dim" style="font-size: 10.5px; margin-left: auto">{{ fmtAgo(d.created_at) }}</span>
              <span class="mono" :style="{ fontSize: '10.5px', color: (d.expires_at - nowSec()) < 600 ? 'oklch(0.80 0.16 18)' : 'var(--fg-dim)' }">
                <Icon name="pending" :size="9"/> expires in {{ fmtIn(d.expires_at) }}
              </span>
            </div>
            <div style="font-size: 11.5px; color: var(--fg-dim); font-style: italic; margin-bottom: 5px" v-if="d.trigger_text">↳ "{{ d.trigger_text }}"</div>
            <div style="font-size: 12.5px; line-height: 1.5; color: var(--fg); margin-bottom: 7px; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical">
              {{ d.draft }}
            </div>
            <div style="height: 3px; background: var(--surface-2); border-radius: 2px; overflow: hidden" v-if="d.expires_at">
              <div :style="{
                width: Math.max(0, Math.min(100, ((d.expires_at - nowSec()) / Math.max(1, d.expires_at - d.created_at)) * 100)) + '%',
                height: '100%',
                background: (d.expires_at - nowSec()) < 600 ? 'oklch(0.70 0.16 18)' : 'var(--accent)',
                transition: 'width 1s linear',
              }"/>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Top conversations + Recent activity -->
    <div style="display: grid; grid-template-columns: 1fr 1.2fr; gap: 12px">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Top conversations</div>
          <div class="card-subtitle">by activity · 7d</div>
        </div>
        <div>
          <div v-for="(c, i) in stats.topConvos" :key="c.channel_id" :style="{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px', borderBottom: i === stats.topConvos.length - 1 ? 'none' : '1px solid var(--border)' }">
            <span class="mono text-dim" style="width: 18px; font-size: 10.5px">{{ String(i + 1).padStart(2, '0') }}</span>
            <ChanIcon :id="c.channel_id" :name="c.user_name" :size="20"/>
            <span style="font-size: 12.5px">{{ c.user_name || c.channel_id }}</span>
            <span class="mono text-dim" style="font-size: 10.5px; margin-left: auto">{{ c.channel_id }}</span>
            <div :style="{ width: '60px', height: '4px', background: 'var(--surface-2)', borderRadius: '2px', overflow: 'hidden' }">
              <div :style="{ width: `${(c.c / stats.topConvos[0].c) * 100}%`, height: '100%', background: 'var(--accent)' }"/>
            </div>
            <span class="mono tabular" style="font-size: 12px; width: 24px; text-align: right">{{ c.c }}</span>
          </div>
          <div v-if="!stats.topConvos.length" class="empty">no recent activity</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Recent activity</div>
          <div class="card-subtitle">live · push via SSE</div>
          <div class="card-actions">
            <button class="btn btn-ghost btn-sm" @click="nav('activity')">View all <Icon name="chevron" :size="11"/></button>
          </div>
        </div>
        <div>
          <div v-for="a in (stats.recent || []).slice(0, 6)" :key="a.id" style="padding: 8px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: flex-start; gap: 10px">
            <ChanIcon :id="a.channel_id" :name="a.user_name" :size="18"/>
            <div style="flex: 1; min-width: 0">
              <div class="flex items-center gap-2" style="margin-bottom: 2px">
                <span style="font-size: 12px; font-weight: 500">{{ a.user_name }}</span>
                <span v-if="a.draft_mode" class="badge badge-amber">DRAFT</span>
                <span v-if="a.shadow" class="badge badge-sky">SHADOW</span>
                <span v-if="a.preview && a.preview.startsWith('[silence]')" class="badge badge-rose">SILENCED</span>
                <span v-if="a.sent === 1 && !a.shadow && !a.draft_mode" class="badge badge-on">SENT</span>
                <span v-if="a.confidence != null" class="mono text-dim" style="font-size: 10.5px; margin-left: auto">conf {{ a.confidence }}</span>
                <span class="mono text-dim" :style="{ fontSize: '10.5px', marginLeft: a.confidence != null ? '0' : 'auto' }">{{ fmtAgo(a.ts) }}</span>
              </div>
              <div :style="{ fontSize: '12px', color: a.preview && a.preview.startsWith('[silence]') ? 'var(--fg-dim)' : 'var(--fg-muted)', fontStyle: a.preview && a.preview.startsWith('[silence]') ? 'italic' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }">
                {{ a.preview }}
              </div>
            </div>
          </div>
          <div v-if="!stats.recent?.length" class="empty">no activity yet</div>
        </div>
      </div>
    </div>

    <div style="margin-top: 18px; padding: 10px 14px; border: 1px dashed var(--border); border-radius: var(--r-lg); display: flex; align-items: center; gap: 10px; font-size: 11.5px; color: var(--fg-dim)">
      <span class="badge badge-new">NEW</span>
      <span>Suggested: per-channel outcome heatmap, weekly digest export, confidence histogram. Tagged for backend buildout.</span>
    </div>
  </div>

  <div v-else class="empty" style="height: 100%">loading dashboard…</div>
</template>
