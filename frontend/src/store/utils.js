export function nowSec() { return Math.floor(Date.now() / 1000) }

export function fmtAgo(ts) {
  if (!ts) return '—'
  const diff = nowSec() - ts
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function fmtIn(ts) {
  if (!ts) return '—'
  const diff = ts - nowSec()
  if (diff <= 0) return 'expired'
  if (diff < 60) return `${diff}s`
  if (diff < 3600) return `${Math.floor(diff / 60)}m`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`
  return `${Math.floor(diff / 86400)}d`
}

export function fmtNum(n) {
  if (n == null) return '—'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}

export function channelKind(id) {
  if (!id) return 'unknown'
  const p = id[0]
  if (p === 'D') return 'dm'
  if (p === 'C') return 'channel'
  if (p === 'G') return 'group'
  return 'unknown'
}

export function avatarLetters(name) {
  if (!name) return '·'
  if (name.startsWith('#')) return name[1]?.toUpperCase() || '#'
  if (name.startsWith('@')) return name[1]?.toUpperCase() || '@'
  const parts = name.split(/[\s,]+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return name.slice(0, 2).toUpperCase()
}

export function avatarColor(name) {
  if (!name) return 'oklch(0.30 0.04 280)'
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  const hue = h % 360
  return `oklch(0.32 0.06 ${hue})`
}

export function parseTriggers(trig) {
  if (!trig) return null
  try { return typeof trig === 'string' ? JSON.parse(trig) : trig } catch { return null }
}

// Word-level diff (LCS based) — same as design
export function diffWords(a, b) {
  const aw = (a || '').split(/(\s+)/)
  const bw = (b || '').split(/(\s+)/)
  const m = aw.length, n = bw.length
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = aw[i-1] === bw[j-1] ? dp[i-1][j-1] + 1 : Math.max(dp[i-1][j], dp[i][j-1])
  const res = []
  let i = m, j = n
  while (i > 0 && j > 0) {
    if (aw[i-1] === bw[j-1]) { res.unshift({ t: 'eq', v: aw[i-1] }); i--; j-- }
    else if (dp[i-1][j] >= dp[i][j-1]) { res.unshift({ t: 'del', v: aw[i-1] }); i-- }
    else { res.unshift({ t: 'add', v: bw[j-1] }); j-- }
  }
  while (i > 0) { res.unshift({ t: 'del', v: aw[i-1] }); i-- }
  while (j > 0) { res.unshift({ t: 'add', v: bw[j-1] }); j-- }
  return res
}
