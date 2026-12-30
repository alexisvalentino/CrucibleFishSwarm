import type { EnsembleResult } from './types'
import { quotedAction } from './actions'
import { VERDICT_PLAIN } from './advice'

const p = (v: number) => `${(v * 100).toFixed(1)}%`

/**
 * Deterministic Run Guide. Answers questions about a day, profile, or segment
 * from the saved run itself. No model calls; an AI-backed guide can replace this later.
 */
export function askRunGuide(q: string, r: EnsembleResult): string {
  const text = q.trim().toLowerCase()
  if (!text) return 'Ask about a day ("day 12"), a profile ("P-014"), a segment ("budget"), or "why this verdict".'

  const prof = text.match(/p-?(\d{1,3})/)
  if (prof) {
    const id = `P-${prof[1].padStart(3, '0')}`
    const rec = r.profiles.find((x) => x.id === id)
    if (!rec) return `${id} is not in the inspected seed (profiles P-001 to P-${String(r.profiles.length).padStart(3, '0')}).`
    const moves = rec.log.map((l) => `D${String(l.day).padStart(2, '0')} ${l.from}→${l.to}${l.peers.positive >= 2 ? ` (${l.peers.positive} active peers)` : l.peers.friction >= 2 && l.to === 'stopped' ? ` (${l.peers.friction} churned peers)` : ''}`)
    return `${id} · ${rec.segment}. Started ${rec.initial}, ended ${rec.final}. Need ${p(rec.need)}, price sensitivity ${p(rec.priceSensitivity)}, trust need ${p(rec.trustNeed)}. ${moves.length ? `Moves: ${moves.join('; ')}.` : 'No state changes in 30 days.'}`
  }

  const d = text.match(/day\s*(\d{1,2})|\bd(\d{1,2})\b/)
  if (d) {
    const n = Number(d[1] ?? d[2])
    const pt = r.series.find((x) => x.day === n)
    if (!pt) return `Day ${n} is outside this ${r.series.length - 1}-day run.`
    const prev = r.series[Math.max(0, n - 1)]
    const marker = r.markers.filter((m) => m.day === n).map((m) => m.label)
    const ev = r.events.filter((e) => e.day === n)
    return `Day ${String(n).padStart(2, '0')}: P50 active ${p(pt.p50)} (${pt.p50 >= prev.p50 ? '+' : ''}${((pt.p50 - prev.p50) * 100).toFixed(1)} pts), band ${p(pt.p10)}–${p(pt.p90)}. Mean ${pt.conversions.toFixed(1)} new active vs ${pt.churn.toFixed(1)} stopped. ${ev.length ? `${ev.filter((e) => e.kind === 'positive').length} word-of-mouth moves and ${ev.filter((e) => e.kind === 'friction').length} friction-spread stops in the inspected seed.` : ''}${marker.length ? ` Marker: ${marker.join(', ')}.` : ''}`
  }

  const seg = r.cohorts.find((c) => text.includes(c.segment.toLowerCase().split(' ')[0]))
  if (seg) {
    const rank = [...r.cohorts].sort((a, b) => b.activeShare - a.activeShare).findIndex((c) => c.segment === seg.segment) + 1
    return `${seg.segment}: about ${seg.profiles} profiles per seed, ${p(seg.activeShare)} active by day 30 (rank ${rank} of ${r.cohorts.length}). Segment traits are fictional and drawn from the run's assumptions, not inferred from demographics.`
  }

  if (/why|verdict|action|recommend/.test(text)) {
    const top = [...r.drivers].sort((a, b) => b.impact - a.impact)[0]
    const worst = [...r.drivers].sort((a, b) => a.impact - b.impact)[0]
    return `${quotedAction(r.verdict.action)}: ${VERDICT_PLAIN[r.verdict.action].headline} ${r.verdict.reason} Largest lift: ${top?.label} (${(top?.impact * 100).toFixed(1)} pts). Largest drag: ${worst?.label} (${(worst?.impact * 100).toFixed(1)} pts). This is a scenario test, not evidence of real demand.`
  }

  if (/word|mouth|contagion|social|peer/.test(text)) {
    const pos = r.events.filter((e) => e.kind === 'positive').length
    const fr = r.events.filter((e) => e.kind === 'friction').length
    const w = r.markers.find((m) => m.kind === 'W')
    return `Inspected seed: ${pos} moves happened with 2+ active neighbours and ${fr} stops with 2+ churned neighbours.${w ? ` Peer-driven moves peaked on day ${w.day}.` : ''}`
  }

  return 'I can explain a day ("day 12"), a profile ("P-014"), a segment ("power users"), word of mouth, or "why this verdict".'
}
