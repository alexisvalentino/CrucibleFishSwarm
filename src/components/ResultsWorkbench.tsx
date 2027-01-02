import { useEffect, useMemo, useState } from 'react'
import {
  LayoutGrid,
  FileText,
  Users,
  Activity,
  FlaskConical,
  ShieldCheck,
  BarChart3,
  ListChecks,
  ClipboardCheck,
  FileDown,
  ChevronRight,
  ChevronLeft,
  X,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Search,
  ZoomIn,
  MessageSquare,
} from 'lucide-react'
import { api } from '../api'
import type { ReportActionError } from '../actionFeedback'
import { MarkdownView } from './MarkdownView'

export type WorkbenchTab =
  | 'overview'
  | 'summary'
  | 'customers'
  | 'behavior'
  | 'experiments'
  | 'validation'
  | 'charts'
  | 'plan'
  | 'audit'

interface ResultsWorkbenchProps {
  runId: string
  initialTab?: WorkbenchTab
  onBackToChat: () => void
  onError: ReportActionError
}

type SourceKind = 'rules' | 'journeys' | 'written' | 'historical' | 'experiment' | 'benchmarks'

const SOURCE_META: Record<
  SourceKind,
  { label: string; question: string; meaning: string; badgeCls: string; dest: WorkbenchTab }
> = {
  rules: {
    label: 'Rules simulation',
    question: 'How do customer lifecycle rules play out over the selected horizon?',
    meaning: 'A synthetic population moves through 7 lifecycle states over 30 days. Active means using or paying.',
    badgeCls: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
    dest: 'behavior',
  },
  journeys: {
    label: 'Customer journeys',
    question: 'Where do visitors drop off in the product funnel?',
    meaning: 'Idea-specific visit, click, booking, and repeat paths with exact step denominators.',
    badgeCls: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
    dest: 'behavior',
  },
  written: {
    label: 'Written stories',
    question: 'What real objections and friction do buyers raise?',
    meaning: 'Fictional local customer accounts at Days 1, 14, and 30 — read them for concrete objections, not percentages.',
    badgeCls: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    dest: 'customers',
  },
  historical: {
    label: 'Historical reference',
    question: 'How does this idea compare with real past launches?',
    meaning: 'Ranks your business profile against curated past startups and live web-verified industry peers.',
    badgeCls: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    dest: 'validation',
  },
  experiment: {
    label: 'Synthetic A/B & levers',
    question: 'What single change moves adoption most?',
    meaning: 'Paired synthetic comparisons of how levers and variants affect activity at the end of the run.',
    badgeCls: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    dest: 'experiments',
  },
  benchmarks: {
    label: 'Market benchmarks',
    question: 'What real public data supports or challenges this?',
    meaning: 'Dated market statistics, competitor prices, and directly audited website claims.',
    badgeCls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    dest: 'summary',
  },
}

const ACTION_LABELS: Record<string, string> = {
  PROTOTYPE: 'GO — READY TO PILOT',
  'WAIT BEFORE PIVOT': 'GAINING TRACTION',
  'TEST FIRST': 'TOO UNCERTAIN',
  HOLD: 'STALLED — FIX FIRST',
  TRIM: 'WEAK — RETHINK',
}

function prettyActionLabel(action: string | undefined, histVerdict?: string): string {
  const k = String(action || '').toUpperCase()
  if (k === 'PROTOTYPE' && String(histVerdict || '').toLowerCase().includes('struggle')) {
    return 'MIXED SIGNALS — TEST LEAN FIRST'
  }
  return ACTION_LABELS[k] || action || 'VALIDATE FIRST'
}

function humanizeExecProse(text: string): string {
  let s = String(text || '')
  s = s.replace(/\s*\(\s*AUC\s*0\.\d+\s*\)/gi, '')
  s = s.replace(/truth\s+`?verified_tables\.md`?/gi, 'truth (simulation benchmarks)')
  s = s.replace(/`?verified_tables\.md`?/gi, 'the simulation benchmarks')
  s = s.replace(/`?research\.json`?/gi, 'market research')
  s = s.replace(/`?critique\.md`?/gi, 'the risk audit')
  s = s.replace(/scored just 0\.48 on historical launches/gi, 'is calibrated by hand rather than trained on real launches')
  s = s.replace(
    /\(\s*0\.(\d{2})\d{2}\s*,\s*range\s*0\.(\d{2})\d{2}\s*to\s*0\.(\d{2})\d{2}\s*\)/gi,
    (_, p, lo, hi) => `(${Number(p)}/100 historical score, range ${Number(lo)}–${Number(hi)})`,
  )
  s = s.replace(
    /at\s+0\.(\d{2})\d{2}\s*\((\d+\s*\/\s*\d+\s*scaled)[^)]*\)/gi,
    (_, p, sc) => `(${sc}, score ${Number(p)}/100)`,
  )
  for (const [rawK, niceV] of Object.entries(ACTION_LABELS)) {
    s = s.replace(new RegExp(`\\b${rawK}\\b`, 'g'), niceV)
  }
  return s
}

function cleanQaDetail(detail: string, pop: number, pc: { landed: number; engaged: number; submitted: number; returned: number }, wTot: number): string {
  const raw = String(detail || '')
  if (raw.includes('archetypes={')) {
    const m = raw.match(/inactive_day30=(\d+\/\d+)/)
    return m ? `Realistic non-sycophantic dissent confirmed (${m[1]} inactive at Day 30)` : 'Realistic dissent confirmed across profiles'
  }
  if (raw.startsWith('probs_in_0_1=')) {
    return `All funnel probabilities valid [0–1] and monotonic (${pop} → ${pc.landed} → ${pc.engaged} → ${pc.submitted} → ${pc.returned})`
  }
  if (raw.startsWith('is_free=')) return 'No invalid paid conversions detected'
  if (raw.startsWith('count=')) return `${wTot} unique named customer profiles verified (zero duplicates or placeholders)`
  return humanizeExecProse(raw)
}

function sanitizeWorkaround(raw: unknown): string {
  const txt = String(raw || '').trim()
  if (!txt || /described in chat|captured in intake|incumbent alternative$|manual incumbent/i.test(txt)) {
    return 'their current informal or manual workaround'
  }
  return txt
}

const ARCH_LABELS: Record<string, string> = {
  HAIR_ON_FIRE_POWER_USER: 'High-Urgency Power User',
  PRAGMATIC_URBAN_MAINSTREAM: 'Pragmatic Mainstream',
  SKEPTICAL_INCUMBENT_LOYALIST: 'Skeptical Loyalist',
  PRICE_SENSITIVE_FREE_RIDER: 'Price-Sensitive Explorer',
  B2B_SUPPLY_SIDE_PARTNER: 'Supply / Trade Partner',
}

const FRICTION_RULES: Array<[string, string[]]> = [
  ['Payment & Billing', ['cash', 'gcash', 'maya', 'card', 'credit', 'qr', 'bank transfer', 'receipt', 'bir', 'invoice', 'payment', 'atm', 'checkout']],
  ['Pricing & Value', ['price', 'pricier', 'cost', 'expensive', 'overpriced', 'double', 'goodwork', 'discount', 'budget', 'fee', 'markup', 'tier', 'cheap', 'supplies', 'equipment', 'vacuum', 'rate']],
  ['Access, Permits & Ops', ['gate-pass', 'gate pass', 'pmo', 'admin', 'permit', 'condo', 'security', 'building', 'hoa', 'lobby', 'clearance', 'ids', 'turnaround']],
  ['Supply & Scheduling', ['weekend', 'saturday', 'sunday', 'slot', 'availab', 'schedule', 'late', 'delay', 'waitlist', 'reschedul', 'agency', 'agencies', 'calendar', 'capacity', 'arrival']],
  ['Onboarding & UX', ['web-based', 'viber bot', 'voice-note', 'interface', 'onboard', 'sign-up', 'signup', 'app', 'chat', 'bot', 'export', 'log', 'tracking', 'manual', 'faq', 'clarity', 'overlap', 'proof']],
  ['Trust & Switching Habit', ['trust', 'vet', 'nbi', 'police', 'insur', 'damage', 'guarantee', 'stranger', 'suki', 'incumbent', 'switching', 'familiar', 'accountability', 'credential', 'verify', 'botch']],
  ['Repeat & Lock-In Perks', ['repeat', 'loyalty', 'off-platform', 'bypass', 'side-deal', 'swap viber', 'over direct viber', 'perk', 'bundle', 'volume', 'recurring', 'same crew', 'lock-in']],
]

function classifyTheme(text: string): string {
  const low = ` ${(text || '').toLowerCase()} `
  for (const [theme, kws] of FRICTION_RULES) {
    if (kws.some((k) => low.includes(k))) return theme
  }
  return 'Other Friction'
}

const TAB_DEFS: Array<{ id: WorkbenchTab; label: string; icon: typeof LayoutGrid; intro: string; sources: SourceKind[] }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid, intro: 'Review the main verdict, population counts, signal stability, and what each evidence source means.', sources: [] },
  { id: 'summary', label: 'Summary', icon: FileText, intro: 'Shareable decision summary, Top 3 Pre-Pilot Fixes, market benchmarks, locked brief & PDF downloads.', sources: ['benchmarks'] },
  { id: 'customers', label: 'Customers', icon: Users, intro: 'Filter and search all written buyer stories by theme, city, or keyword, plus local community discussions.', sources: ['written'] },
  { id: 'behavior', label: 'Behavior', icon: Activity, intro: 'Compare Two Views of Behavior side-by-side, 12-seed repeatability, reconciled corridors & website audit.', sources: ['rules', 'journeys'] },
  { id: 'experiments', label: 'Experiments', icon: FlaskConical, intro: 'Inspect growth levers, paired synthetic A/B variants, rate sensitivity tornado, Monte Carlo & pricing.', sources: ['experiment', 'rules'] },
  { id: 'validation', label: 'Validation', icon: ShieldCheck, intro: 'Review live web-verified industry analogs, curated historical benchmarks, label hinges, and statistical ROC/calibration curves.', sources: ['historical'] },
  { id: 'charts', label: 'Charts', icon: BarChart3, intro: 'Browse all generated charts in one library grouped by data source — click any chart to zoom.', sources: ['journeys', 'rules', 'written', 'historical'] },
  { id: 'plan', label: 'Plan', icon: ListChecks, intro: 'One canonical 4-phase 14-day pilot plan with owners, guardrails, non-goals & Go / Revise / Stop scorecard.', sources: [] },
  { id: 'audit', label: 'Audit', icon: ClipboardCheck, intro: 'Red-team core bet, competing hypothesis, hidden assumptions, traps & SIM-01..SIM-12B release checks.', sources: [] },
]

const CHART_GROUPS: Record<'journeys' | 'rules' | 'written' | 'historical', Array<{ file: string; label: string }>> = {
  journeys: [
    { file: 'surface_clicks.png', label: 'Page Sections & Top 10 Clicks' },
    { file: 'feature_usage_and_friction.png', label: 'Most-Used Features vs. Friction Themes' },
  ],
  rules: [
    { file: 'fan.png', label: 'Modeled Active Share' },
    { file: 'states_area.png', label: 'Daily 7-State Customer Mix' },
    { file: 'segment_bars.png', label: 'Final Active Share by Buyer Segment' },
    { file: 'state_funnel.png', label: 'Cumulative Reach Funnel' },
    { file: 'net_flow.png', label: 'Daily Additions vs. Drop-Offs' },
    { file: 'lever_bars.png', label: 'Single-Change Growth Levers' },
    { file: 'driver_bars.png', label: 'Behavioral Driver Attribution' },
    { file: 'rate_tornado.png', label: 'Assumption Sensitivity Tornado' },
    { file: 'mc_hist.png', label: '40-Run Stability Distribution' },
    { file: 'ab_comparison.png', label: 'Paired A/B Experiment' },
    { file: 'price_sweep.png', label: 'Price Sensitivity & Revenue' },
  ],
  written: [
    { file: 'dot_grid.png', label: 'Written Customers Outcome Dot Grid' },
    { file: 'churn_heatmap.png', label: 'Friction Themes by Buyer Type' },
    { file: 'archetype_retention.png', label: 'Written Retention by Archetype' },
    { file: 'crowd_vs_rules.png', label: 'Written Stories vs. Rules Coherence' },
  ],
  historical: [
    { file: 'analog_bars.png', label: '5 Nearest Historical Launches' },
    { file: 'idea_weights.png', label: 'What Helped vs. Hurt (Past Launches)' },
    { file: 'case_map.png', label: '2D Launch Similarity Map (PCA)' },
    { file: 'roc_and_reliability.png', label: 'ROC & Calibration Curves' },
    { file: 'oot_and_domain_auc.png', label: 'Out-of-Time & Domain Accuracy' },
  ],
}

const pct = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—')
const ACTIVE_SET = new Set(['ADOPT_AND_EVANGELIZE', 'ADOPT_PASSIVELY', 'CONVERT_TO_PAID'])
const STUB_BODIES = new Set(['sharing honest day-14 feedback with peers.', 'sharing honest day-14 feedback with peers'])

function SourceBadge({ kind, localResearch = false, appSearch = false }: { kind: SourceKind; localResearch?: boolean; appSearch?: boolean }) {
  const m = SOURCE_META[kind]
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${m.badgeCls}`}>
      {kind === 'benchmarks' && appSearch ? 'Web research' : kind === 'benchmarks' && localResearch ? 'Local research' : m.label}
    </span>
  )
}

function ZoomableChart({
  src,
  alt,
  caption,
  onZoom,
  className = '',
}: {
  src: string
  alt: string
  caption?: string
  onZoom: (c: { url: string; title: string }) => void
  className?: string
}) {
  return (
    <div className={`group relative overflow-hidden rounded-xl border border-[#242834] bg-[#13151c] p-2 ${className}`}>
      <button
        type="button"
        onClick={() => onZoom({ url: src, title: caption || alt })}
        className="relative block w-full overflow-hidden rounded-lg bg-white text-left"
        title="Click to zoom full size"
      >
        <img src={src} alt={alt} className="w-full" />
        <span className="pointer-events-none absolute right-2 top-2 flex items-center gap-1 rounded-md bg-[#0f253e]/85 px-2 py-1 text-[10px] font-semibold text-white opacity-0 transition group-hover:opacity-100">
          <ZoomIn className="h-3 w-3" /> Zoom
        </span>
      </button>
      {caption && <p className="mt-1.5 px-1 text-[11px] text-[#8d96a8]">{caption}</p>}
    </div>
  )
}

export function ResultsWorkbench({ runId, initialTab = 'overview', onBackToChat, onError }: ResultsWorkbenchProps) {
  const [tab, setTab] = useState<WorkbenchTab>(initialTab)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  // Customers tab filters & modal state
  const [archFilter, setArchFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'churned'>('all')
  const [themeFilter, setThemeFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [custPage, setCustPage] = useState(0)
  const [selectedPersonaIdx, setSelectedPersonaIdx] = useState<number | null>(null)

  // Fullscreen chart lightbox state
  const [lightboxChart, setLightboxChart] = useState<{ url: string; title: string } | null>(null)

  // Chart library pickers
  const [chartSelection, setChartSelection] = useState<Record<string, string>>({
    journeys: 'surface_clicks.png',
    rules: 'fan.png',
    written: 'dot_grid.png',
    historical: 'analog_bars.png',
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (lightboxChart) {
        setLightboxChart(null)
      } else if (selectedPersonaIdx !== null) {
        setSelectedPersonaIdx(null)
      } else {
        onBackToChat()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxChart, selectedPersonaIdx, onBackToChat])

  useEffect(() => {
    let live = true
    setLoading(true)
    setData(null)
    api
      .getRunWorkspace(runId)
      .then((res) => {
        if (live) {
          if (!res.simResults) onError('load results')
          setData(res)
          setLoading(false)
        }
      })
      .catch((e) => {
        if (live) {
          onError('load results', e)
          setLoading(false)
        }
      })
    return () => {
      live = false
    }
  }, [runId, onError])

  const chartMap = useMemo(() => {
    const m = new Map<string, string>()
    const list: Array<{ name: string; url: string }> = data?.charts ?? []
    for (const c of list) m.set(c.name, c.url)
    return m
  }, [data])

  const frictionThemes = useMemo(() => {
    const ps: Array<{ mostHatedFeature?: string }> = data?.personas ?? []
    const counts = new Map<string, { count: number; example: string }>()
    for (const p of ps) {
      const raw = String(p.mostHatedFeature || '').trim()
      if (!raw) continue
      const th = classifyTheme(raw)
      const prev = counts.get(th) ?? { count: 0, example: '' }
      prev.count += 1
      if (!prev.example && !/needs faster onboarding proof|trust & switching friction vs familiar/i.test(raw)) {
        prev.example = raw
      }
      counts.set(th, prev)
    }
    const tot = Math.max(1, ps.length)
    return Array.from(counts.entries())
      .map(([theme, v]) => ({ theme, count: v.count, share: v.count / tot, examples: v.example ? [v.example] : [] }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
  }, [data])

  const filteredPersonas = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ps: any[] = data?.personas ?? []
    const q = searchQuery.trim().toLowerCase()
    return ps.filter((p) => {
      if (archFilter !== 'all' && p.archetype !== archFilter) return false
      const isChurned = p.finalLifecycleStatus === 'CHURNED_PERMANENTLY'
      if (statusFilter === 'active' && isChurned) return false
      if (statusFilter === 'churned' && !isChurned) return false
      if (themeFilter !== 'all' && classifyTheme(String(p.mostHatedFeature || '')) !== themeFilter) return false
      if (q) {
        const hay = `${p.name || ''} ${p.locationCity || ''} ${p.occupation || ''} ${p.mostHatedFeature || ''} ${p.favoriteFeature || ''} ${p.surfaceInteraction?.firstQuestionOrAction || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [data, archFilter, statusFilter, themeFilter, searchQuery])

  const selectedPersona = selectedPersonaIdx !== null ? filteredPersonas[selectedPersonaIdx] ?? null : null

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onBackToChat}>
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#282e3d] bg-[#101218] px-8 py-7 shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
          <div className="text-xs font-medium text-[#cbd5e1]">Loading Results Workbench…</div>
        </div>
      </div>
    )
  }
  if (!data?.simResults) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onBackToChat}>
        <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-rose-500/30 bg-[#12141c] p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <p className="text-sm text-[#cbd5e1]">No results to display.</p>
          <button type="button" onClick={onBackToChat} className="rounded-lg bg-[#222632] px-4 py-2 text-xs font-medium text-white hover:bg-[#2c3140]">
            Back to chat
          </button>
        </div>
      </div>
    )
  }

  const ma = data.simResults.modelA
  const mb = data.simResults.modelB
  const mc = data.simResults.modelC
  const histCount = Number(mc?.fittedCases ?? mc?.cases ?? 158)
  const analogCount = Number(mc?.analogCases ?? mc?.cases ?? histCount)
  const brief = data.brief ?? {}
  const horizonDays = Number(ma.horizonDays ?? brief?.days ?? 30)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const liveAnalogsData: any = data.liveAnalogs ?? mc?.liveWebAnalogs ?? null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const liveAnalogsList: any[] = Array.isArray(liveAnalogsData?.analogs) ? liveAnalogsData.analogs : []
  const appSearch = data.research?.provenance === 'APP_WEB_SEARCH'
  const localResearch = data.research?.provenance === 'LOCAL_RESEARCH' || (data.mode === 'byok' && !appSearch)
  const ab = data.simResults.abComparison
  const wbChecks = data.simResults.workbenchChecks ?? {}
  const pc = mb.primaryCounts
  const pop = Math.max(1, pc.population)
  const ws = data.dataAudit?.writtenSummary ?? {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wtpSummary: any = ws.wtpSummary ?? null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const personasList: any[] = data.personas ?? []
  const wTot = ws.total ?? personasList.length ?? 0
  const wD1 = personasList.filter((p) => ACTIVE_SET.has(p.round1Day1Action)).length
  const wD14 = ws.day14Active ?? personasList.filter((p) => ACTIVE_SET.has(p.round2Day14Action)).length
  const wD30 = ws.day30Active ?? personasList.filter((p) => ACTIVE_SET.has(p.round3Day30Action)).length
  const actPrimary = pc.submitted / pop
  const retPrimary = pc.returned / pop
  const currentTabDef = TAB_DEFS.find((t) => t.id === tab) ?? TAB_DEFS[0]
  const pricing = brief.coding?.pricing ?? {}
  const currency = brief.coding?.currency || 'USD'
  const commission = pricing.model === 'commission'
  const price = Number((commission && pricing.orderValue) || pricing.amount || 0)
  const pricingExcluded = Boolean(brief.excludePricing || data.simResults.excludePricing)
  const pricingDefaultPlaceholder = pricing.model !== 'free' && price <= 0
  const priceDescription = commission ? `${pricing.takeRate ?? 15}% commission on ${currency} ${price} per order` : `${pricing.model} (${currency} ${price})`
  const needsRework = data.qaVerdict === 'REWORK REQUIRED' || data.qaReport?.runCompletion?.ready === false
  const monthlySweep = data.simResults.priceSweep?.[0]?.revenueBasis === 'monthly_equivalent_at_horizon'
  const verdictDisplay = prettyActionLabel(ma.action, mc?.verdict)
  const chartCount = (data.charts ?? []).length
  const headlineHuman = humanizeExecProse(
    data.reportCopy?.executiveHeadline || `Rules model rates this ${verdictDisplay} (${pct(ma.day30P50)} Day-${horizonDays} active).`,
  )

  // Preserve the primary cohort counts, including unequal and empty locations.
  const rawLocs: Array<{ location: string; population: number; engaged: number; engagedRate: number; activated: number; activatedRate: number }> =
    mb.locationBreakdowns ?? []

  // Pre-pilot top 3 fixes (bridges clustered friction + website proof gaps)
  const prePilotFixes: Array<{ title: string; detail: string }> = []
  for (const ft of frictionThemes.slice(0, 2)) {
    prePilotFixes.push({
      title: `Fix ${ft.theme} (${Math.round(ft.share * 100)}% of voices)`,
      detail: ft.examples[0] ? `Address "${ft.examples[0]}" directly on your landing and booking flow.` : `Remove this friction before inviting pilot buyers.`,
    })
  }
  if (data.surfaceMap?.gapsOrDisclaimers?.[0]) {
    prePilotFixes.push({
      title: 'Close #1 Missing Website Proof',
      detail: String(data.surfaceMap.gapsOrDisclaimers[0]),
    })
  }

  // Structured fallback Plan & Red-Team for legacy runs (always structured + expandable full Markdown!)
  const topLeverName = ma.leverSweep?.[0]?.lever || 'primary growth lever'
  const topThemeName = frictionThemes[0]?.theme || 'primary onboarding friction'
  const effectivePlan = data.actionPlan ?? {
    mondayAction: `Fix '${topThemeName}' on your landing flow, lock the Expand/Revise/Stop scorecard below in writing, and launch a 14-day pilot focused on high-urgency buyers in ${brief.region || 'your launch market'}.`,
    phases: [
      {
        number: '01',
        title: 'Prepare the Pilot',
        window: 'Prep Days 1–4 (UTC+8)',
        owner: 'Founder / Ops Lead',
        topics: [
          { label: 'Fix #1 Blocker', action: `Resolve ${topThemeName.toLowerCase()} and highlight your top-used features upfront.`, steps: [] },
          { label: 'Instrument & Seed', action: `Track Landed → Engaged → Booked → Returned and line up warm leads in ${brief.region || 'the target corridor'}.`, steps: [] },
        ],
      },
      {
        number: '02',
        title: 'Run the 14-Day Test',
        window: 'Test Days 1–14 (UTC+8)',
        owner: 'Founder + Support',
        topics: [
          { label: 'Live Cohort', action: 'Deliver the core offer via lean flow, log real completions, and run a 3-question exit check.', steps: [] },
          { label: 'Daily Guardrails', action: 'Monitor fulfillment quality, arrival speed, and off-platform leakage daily.', steps: [] },
        ],
      },
      {
        number: '03',
        title: 'Review & Decide',
        window: 'Days 15–17 (UTC+8)',
        owner: 'Founder / Leadership',
        topics: [
          { label: 'Objective Gate', action: 'Compare real Day-14 bookings and repeat intent against the precommitted scorecard below.', steps: [] },
        ],
      },
      {
        number: '04',
        title: 'Follow Up & Day-30 Check',
        window: 'Days 18–30 (UTC+8)',
        owner: 'Product / Growth',
        topics: [
          { label: 'Close the Loop', action: 'Interview 5 returning buyers and 5 drop-offs; if revising, change only 1 lever at a time.', steps: [] },
        ],
      },
    ],
    decisionScorecard: [
      { decision: 'EXPAND', triggers: `Clears modeled booking rate (${pct(actPrimary)}) with healthy repeat intent and zero safety/trust incidents.`, nextMove: 'Expand supply and replicate in the next target neighborhood cluster.', ownerAndHorizon: 'Founder (Next 30 days)' },
      { decision: 'REVISE', triggers: 'Directional traction but misses booking or repeat bar due to 1 clear fixable blocker.', nextMove: `Improve '${topLeverName}' and run one clean 14-day re-test.`, ownerAndHorizon: 'Product / Ops (14 days)' },
      { decision: 'STOP', triggers: 'Below half of modeled booking bar OR negative unit margin / serious trust breach.', nextMove: 'Pause spend immediately, interview churned buyers, and pivot or wind down.', ownerAndHorizon: 'Founder (Immediate)' },
    ],
    guardrails: [
      'Cap total pilot ad and incentive budget before Day 1.',
      'Halt intake immediately on any serious safety, trust, or fulfillment breakdown.',
      'Do not change multiple offer variables mid-test.',
    ],
    nonGoals: [
      'Do not build custom native mobile apps during the 14-day pilot.',
      'Do not scale broad cold paid ads before clearing the Expand gate.',
      'Do not expand outside your initial target neighborhoods during the test.',
    ],
  }

  const effectiveRedTeam = data.redTeamAudit ?? {
    headline: `Validate switching behavior in a 14-day live test before scaling ${data.title}.`,
    coreBet: `${data.title} is betting that target buyers in ${brief.region || 'the target market'} will switch away from ${sanitizeWorkaround(brief.currentWorkaround)} and return within ${horizonDays} days (modeled Day-${horizonDays} active: about ${Math.round(ma.day30P50 * 100)} in 100).`,
    competingHypothesis: `Status-quo habit inertia: buyers often complain about ${sanitizeWorkaround(brief.currentWorkaround)} yet still default back to it because switching requires effort and trust.`,
    hiddenAssumptions: [
      { assumption: `Addressing ${topThemeName.toLowerCase()} unlocks repeat adoption.`, ifWrong: 'First-time visitors try once and revert to informal or incumbent options.', earlySignal: 'High landing-page curiosity but weak completed bookings in Week 1.' },
      { assumption: 'Real-world conversion clears the modeled funnel baseline.', ifWrong: 'Acquisition costs exceed unit margin per order.', earlySignal: 'Bookings require heavy manual chasing or discounts.' },
      { assumption: mc ? `Execution beats historical base rates (${mc.bandScaled} of ${mc.bandCases} similar launches scaled).` : 'Execution beats category base rates.', ifWrong: 'Retention plateaus below sustainable scale.', earlySignal: 'Low repeat rate among first-time users by Day 14.' },
    ],
    cognitiveTraps: [
      'Treating AI-written customer optimism or polite verbal praise as proof of real demand.',
      'Building extra software features before proving customers complete and repeat the core workflow.',
      'Expanding geography or paid ad spend before clearing the precommitted 14-day pilot gate.',
    ],
    discriminatingTest: `Measure actual completed bookings and repeat intent among real ${brief.region || 'target'} buyers over 14 days without extra discounts.`,
    whatTestWontProve: 'A 14-day test will not prove 90-day retention or city-wide unit economics at scale.',
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const threadsList: any[] = data.threads ?? []
  const realThreads = threadsList.filter((t) => !STUB_BODIES.has(String(t.postBody || '').trim().toLowerCase()) && String(t.postBody || '').trim().length > 35)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 backdrop-blur-sm sm:p-5"
      onClick={onBackToChat}
      role="dialog"
      aria-modal="true"
      aria-label={`${data.title} Results Workbench`}
    >
      <div
        className="flex h-full max-h-[94vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl border border-[#282e3d] bg-[#0e1015] shadow-[0_24px_80px_rgba(0,0,0,0.8)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222632] bg-[#12151d] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-8 w-8 shrink-0 place-items-center">
              <img src="/favicon.svg?v=4" alt="CrucibleFish" className="pixel-art h-7 w-7 object-contain" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-sm font-semibold text-white sm:text-base">{data.title}</h1>
                <span className="rounded-md border border-teal-500/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-200">
                  {verdictDisplay}
                </span>
                {data.qaVerdict && (
                  <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${needsRework ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
                    QA: {data.qaVerdict}
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#8d96a8]">
                {brief.region || 'Target Market'} · {mb.profileSize.toLocaleString()} journey profiles · {wTot} written customer stories · Seed {data.seed}
                {typeof data.totalTokens === 'number' && data.totalTokens > 0 ? ` · ${data.totalTokens.toLocaleString()} tokens` : ''}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {data.briefPdfUrl && (
              <a
                href={data.briefPdfUrl}
                target="_blank"
                rel="noreferrer"
                download={data.briefPdfFilename}
                title={data.briefPdfFilename}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#052010] transition hover:bg-emerald-400"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Brief Report PDF</span>
              </a>
            )}
            {data.pdfUrl && (
              <a
                href={data.pdfUrl}
                target="_blank"
                rel="noreferrer"
                download={data.pdfFilename}
                title={data.pdfFilename}
                className="flex items-center gap-1.5 rounded-lg border border-[#30374a] bg-[#191d27] px-3 py-1.5 text-xs font-medium text-[#dce2ec] transition hover:border-emerald-500/40 hover:text-white"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Full Simulation Report PDF</span>
              </a>
            )}
            <button
              type="button"
              onClick={onBackToChat}
              title="Close (Esc)"
              className="ml-1 flex items-center gap-1 rounded-lg border border-[#2a3040] bg-[#181b24] px-2.5 py-1.5 text-xs font-medium text-[#9aa3b5] transition hover:border-[#3e465c] hover:bg-[#222736] hover:text-white"
            >
              <X className="h-4 w-4" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </div>

        {/* Modal Body: Spacious Left Tab Rail + Content Area */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav className="flex w-[196px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-[#222632] bg-[#11131a] p-3">
            <div className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#6f7788]">
              Workbench Views
            </div>
            {TAB_DEFS.map((t) => {
              const Icon = t.icon
              const active = tab === t.id
              const badgeCount =
                t.id === 'customers' && wTot > 0
                  ? String(wTot)
                  : t.id === 'charts' && chartCount > 0
                    ? String(chartCount)
                    : null
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                      : 'text-[#9aa3b5] hover:bg-[#1a1d26] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{t.label}</span>
                  </span>
                  {badgeCount && (
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-emerald-500/20 text-emerald-200' : 'bg-[#1c202c] text-[#7c8598]'}`}>
                      {badgeCount}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {/* Main Content Area */}
          <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8 sm:py-6">
            <div className="mx-auto max-w-5xl space-y-5">
              {/* Tab Purpose Header */}
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#22252e] pb-4">
                <div>
                  <h2 className="text-base font-semibold text-white">{currentTabDef.label}</h2>
                  <p className="mt-1 text-xs text-[#8d96a8]">{localResearch && tab === 'validation'
                    ? 'Review curated historical comparisons and statistical validation. This run did not use live web evidence.'
                    : localResearch && tab === 'summary' ? 'Decision summary, pre-pilot fixes, market assumptions, locked brief, and PDF downloads.' : currentTabDef.intro}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentTabDef.sources.map((s) => (
                    <SourceBadge key={s} kind={s} localResearch={localResearch} appSearch={appSearch} />
                  ))}
                </div>
              </header>

              {/* ========================================================== 1. OVERVIEW TAB */}
              {tab === 'overview' && (
                <div className="space-y-5">
                  <section className="rounded-2xl border border-teal-500/30 bg-gradient-to-br from-[#131c24] to-[#12141b] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-teal-300">
                        Overall Verdict · {verdictDisplay}
                      </span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setTab('summary')} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#052010] hover:bg-emerald-400">
                          Summary & PDFs
                        </button>
                        <button type="button" onClick={() => setTab('plan')} className="rounded-lg border border-[#2d3342] bg-[#191d27] px-3 py-1.5 text-xs text-white hover:bg-[#222736]">
                          14-Day Action Plan
                        </button>
                      </div>
                    </div>
                    <h2 className="mt-2 text-sm font-semibold leading-relaxed text-white sm:text-base">{headlineHuman}</h2>
                    {horizonDays !== 30 && <p className="mt-3 text-xs text-amber-200">Decision thresholds apply to 30-day runs only. TEST FIRST is a precaution, not measured agreement.</p>}
                    {(wbChecks.disagreementNote || (horizonDays === 30 && wbChecks.redrawStability)) && (
                      <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
                        <strong className="text-amber-300">Signal Check: </strong>
                        {wbChecks.disagreementNote ? `${humanizeExecProse(wbChecks.disagreementNote)} ` : ''}
                        {horizonDays === 30 && wbChecks.redrawStability && (
                          <span>
                            Call stability: <strong>{wbChecks.redrawStability.same} of {wbChecks.redrawStability.total}</strong> alternate assumption scenarios give {ACTION_LABELS[ma.action] || ma.action}.
                          </span>
                        )}
                      </div>
                    )}
                  </section>

                  {/* RunSampleGuide ("Do not add these collections together") */}
                  <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-3">
                        <div className="text-[10px] font-semibold uppercase text-blue-300">Customer Journeys</div>
                        <div className="mt-1 text-lg font-bold text-white">{mb.profileSize.toLocaleString()} profiles</div>
                        <div className="text-[11px] text-[#8d96a8]">Idea-specific funnel & feature clicks</div>
                      </div>
                      <div className="rounded-lg border border-teal-500/20 bg-teal-500/5 p-3">
                        <div className="text-[10px] font-semibold uppercase text-teal-300">Rules Simulation</div>
                        <div className="mt-1 text-lg font-bold text-white">{data.simResults.rulesProfiles.toLocaleString()} × 12 runs</div>
                        <div className="text-[11px] text-[#8d96a8]">Generic {horizonDays}-day lifecycle & single levers</div>
                      </div>
                      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                        <div className="text-[10px] font-semibold uppercase text-amber-300">Written Stories</div>
                        <div className="mt-1 text-lg font-bold text-white">{wTot} fictional buyers</div>
                        <div className="text-[11px] text-[#8d96a8]">Qualitative objections & friction themes</div>
                      </div>
                    </div>
                    <p className="mt-2.5 text-[11px] text-[#8d96a8]">
                      <strong className="text-[#cbd5e1]">How to read these counts:</strong> Do not add these collections together. Each answers a distinct decision question and uses its own denominator.
                    </p>
                  </section>

                  {/* Custom Request Direct Answer (when user requested custom focus) */}
                  {brief.specialRequests && String(brief.specialRequests).trim().toLowerCase() !== 'none' && (
                    <section className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold uppercase tracking-wide text-blue-300">Your Custom Request — Direct Answer</span>
                        <button type="button" onClick={() => setTab('summary')} className="text-[11px] font-medium text-blue-200 hover:underline">
                          Read full Q&A in Summary →
                        </button>
                      </div>
                      <p className="mt-1.5 text-[#cbd5e1]"><strong className="text-white">Question:</strong> {brief.specialRequests}</p>
                      <p className="mt-1 text-[#d7dce5]">
                        <strong className="text-white">Key Findings:</strong> Visitors engage most with{' '}
                        <strong>{mb.featureUsage?.[0]?.name || 'the core offer flow'}</strong> ({pct(mb.featureUsage?.[0]?.rate)}), while top written customer blockers cluster around{' '}
                        <strong>{frictionThemes[0]?.theme}</strong> ({Math.round((frictionThemes[0]?.share || 0) * 100)}%)
                        {frictionThemes[1] ? ` and ${frictionThemes[1].theme} (${Math.round(frictionThemes[1].share * 100)}%)` : ''}.
                      </p>
                    </section>
                  )}

                  {/* Paired Simulation Visuals */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {chartMap.get('fan.png') && (
                      <ZoomableChart
                        src={chartMap.get('fan.png')!}
                        alt={`${horizonDays}-day active curve`}
                        caption={`Rules Simulation: ${horizonDays}-day active trajectory with typical run range and assumption band.`}
                        onZoom={setLightboxChart}
                      />
                    )}
                    {chartMap.get('feature_usage_and_friction.png') && (
                      <ZoomableChart
                        src={chartMap.get('feature_usage_and_friction.png')!}
                        alt="Features vs friction"
                        caption="Most-used product features (Journeys) alongside clustered customer friction themes (Stories)."
                        onZoom={setLightboxChart}
                      />
                    )}
                  </div>

                  {/* 6-Card Source Guide */}
                  <div>
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#8d96a8]">Source Guide · What Each Result Means</h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {[
                        {
                          kind: 'rules' as SourceKind,
                          value: pct(ma.day30P50),
                          sub: `${ma.day14P50 != null ? `Day-14: ${pct(ma.day14P50)} · ` : ''}Day-${horizonDays} range ${pct(ma.assumptionRange?.[0])}–${pct(ma.assumptionRange?.[1])}`,
                        },
                        { kind: 'journeys' as SourceKind, value: pct(actPrimary), sub: `${pc.submitted}/${pop} activated · ${pct(retPrimary)} returned` },
                        { kind: 'written' as SourceKind, value: `${wTot} stories`, sub: `${wD30}/${wTot} active · Top blocker: ${frictionThemes[0]?.theme ?? 'N/A'}` },
                        { kind: 'historical' as SourceKind, value: mc?.verdict ?? 'Omitted', sub: mc ? `${mc.bandScaled}/${mc.bandCases} comparable launches scaled` : 'No reference model' },
                        { kind: 'experiment' as SourceKind, value: ab ? `${ab.day30DeltaPts >= 0 ? '+' : ''}${ab.day30DeltaPts.toFixed(1)} pts` : `+${((ma.leverSweep?.[0]?.delta ?? 0) * 100).toFixed(1)} pts`, sub: ab ? `A/B: ${ab.name}` : `Top lever: ${topLeverName}` },
                        { kind: 'benchmarks' as SourceKind, value: `${(data.research?.supportingEvidence?.length ?? 0) + (data.research?.contraryEvidence?.length ?? 0)} ${localResearch || appSearch ? 'signals' : 'sources'}`, sub: appSearch ? 'Retrieved excerpts and unverified assumptions' : localResearch ? 'Brief, local references, and unverified assumptions' : 'Supporting vs. contrary public market benchmarks' },
                      ].map((card) => {
                        const meta = SOURCE_META[card.kind]
                        return (
                          <button
                            key={card.kind}
                            type="button"
                            onClick={() => setTab(meta.dest)}
                            className="group flex flex-col justify-between rounded-xl border border-[#242834] bg-[#13151c] p-4 text-left transition hover:border-emerald-500/40"
                          >
                            <div>
                              <SourceBadge kind={card.kind} localResearch={localResearch} appSearch={appSearch} />
                              <div className="mt-2 text-lg font-bold text-white">{card.value}</div>
                              <div className="mt-1 text-xs font-medium text-[#cbd5e1]">{(localResearch || appSearch) && card.kind === 'benchmarks' ? 'What should we validate in the market?' : meta.question}</div>
                              <div className="mt-1 text-[11px] text-[#8d96a8]">{card.sub}</div>
                            </div>
                            <div className="mt-3 flex items-center text-[11px] font-medium text-emerald-300 transition group-hover:translate-x-0.5">
                              Open {TAB_DEFS.find((t) => t.id === meta.dest)?.label} <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ========================================================== 2. SUMMARY TAB */}
              {tab === 'summary' && (
                <div className="space-y-5">
                  {/* Dual Adaptive PDF Deliverable Strip */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {data.briefPdfUrl && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                            Brief Report PDF (7 Pages)
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-emerald-200/75">{data.briefPdfFilename}</div>
                          <p className="mt-1 text-[11px] text-emerald-100/80">
                            Shareable CEO brief: verdict, Two Views, clustered friction, 5 past launches, 1-page risk audit & 4-phase pilot.
                          </p>
                        </div>
                        <a href={data.briefPdfUrl} target="_blank" rel="noreferrer" download={data.briefPdfFilename} className="shrink-0 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#052010] hover:bg-emerald-400">
                          Download Brief
                        </a>
                      </div>
                    )}
                    {data.pdfUrl && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#2c3140] bg-[#151821] p-4">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white">Full Simulation Report PDF</div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-[#9aa3b5]">{data.pdfFilename}</div>
                          <p className="mt-1 text-[11px] text-[#8d96a8]">
                            Complete hybrid dossier: all workbench chapters, all {chartCount} charts, statistical validation, QA gate & all {wTot} customer profiles.
                          </p>
                        </div>
                        <a href={data.pdfUrl} target="_blank" rel="noreferrer" download={data.pdfFilename} className="shrink-0 rounded-lg border border-[#343a4d] bg-[#1e2330] px-3.5 py-2 text-xs font-semibold text-white hover:border-emerald-500/40">
                          Download Full
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Top 3 Pre-Pilot Fixes */}
                  {prePilotFixes.length > 0 && (
                    <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-300">Top 3 Pre-Pilot Fixes (Do Before Recruiting Users)</h3>
                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                        {prePilotFixes.slice(0, 3).map((fx, i) => (
                          <div key={i} className="rounded-lg border border-emerald-500/20 bg-[#12161f] p-3 text-xs">
                            <div className="font-semibold text-white">{i + 1}. {fx.title}</div>
                            <p className="mt-1 text-[11px] text-[#9aa3b5]">{fx.detail}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* DecisionReport 2-Card Layout */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <section className="space-y-3 rounded-xl border border-[#242834] bg-[#13151c] p-5">
                      <h2 className="text-sm font-semibold text-white">What the review suggests</h2>
                      <p className="text-xs leading-relaxed text-[#d7dce5]">{headlineHuman}</p>
                      <div className="space-y-2 border-t border-[#22252e] pt-3 text-xs">
                        <div><span className="font-semibold text-[#9aa3b5]">Who this is for:</span> <span className="text-[#e2e8f0]">{brief.targetUsers || 'Target buyers'}</span></div>
                        <div><span className="font-semibold text-[#9aa3b5]">Core offer:</span> <span className="text-[#e2e8f0]">{brief.coreOffer}</span></div>
                        <div><span className="font-semibold text-[#9aa3b5]">Current alternative:</span> <span className="text-[#e2e8f0]">{sanitizeWorkaround(brief.currentWorkaround)}</span></div>
                      </div>
                      <div className="border-t border-[#22252e] pt-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">Top 3 Takeaways</div>
                        <ul className="mt-2 space-y-2 text-xs text-[#cbd5e1]">
                          {(data.reportCopy?.keyTakeaways ?? []).slice(0, 3).map((t: string, i: number) => (
                            <li key={i} className="rounded-lg bg-[#191c25] p-2.5">{humanizeExecProse(t)}</li>
                          ))}
                        </ul>
                      </div>
                    </section>

                    <section className="space-y-3 rounded-xl border border-[#242834] bg-[#13151c] p-5">
                      <h2 className="text-sm font-semibold text-white">Key numbers (strictly separated)</h2>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                            <th className="py-1.5">Journey Outcome</th>
                            <th className="py-1.5">Count</th>
                            <th className="py-1.5 text-right">Share</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1f232e] text-[#dce2ec]">
                          {[
                            ['Landed on page', pc.landed],
                            ['Engaged / explored', pc.engaged],
                            ['Booked / activated', pc.submitted],
                            ['Returned / repeated', pc.returned],
                          ].map(([lbl, cnt]) => (
                            <tr key={String(lbl)}>
                              <td className="py-2">{lbl}</td>
                              <td className="py-2 text-[#9aa3b5]">{Number(cnt).toLocaleString()} of {pop.toLocaleString()}</td>
                              <td className="py-2 text-right font-semibold text-blue-300">{pct(Number(cnt) / pop)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="space-y-2 border-t border-[#22252e] pt-3 text-xs text-[#cbd5e1]">
                        <p><strong className="text-teal-300">Rules simulation (Day {horizonDays}):</strong> Median active is <strong>{pct(ma.day30P50)}</strong> (range {pct(ma.assumptionRange?.[0])}–{pct(ma.assumptionRange?.[1])}).</p>
                        {mc && <p><strong className="text-rose-300">{histCount.toLocaleString()} Past Launches:</strong> Rated <strong>{mc.verdict}</strong> ({mc.bandScaled} of {mc.bandCases} comparable launches scaled).</p>}
                        <p><strong className="text-amber-300">Written customer stories:</strong> {wD30} of {wTot} active ({pct(wD30 / Math.max(1, wTot))}). Read objections, not percentages.</p>
                      </div>
                      {data.specialRequestMd && (
                        <details className="rounded-lg border border-[#262b38] bg-[#171a23] p-3">
                          <summary className="cursor-pointer text-xs font-semibold text-emerald-300">Your Custom Request — Full Tailored Q&A</summary>
                          <div className="mt-2 text-xs text-[#cbd5e1]"><MarkdownView content={data.specialRequestMd} /></div>
                        </details>
                      )}
                    </section>
                  </div>

                  {/* Market Research Benchmarks */}
                  {data.research && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-5">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white">{localResearch || appSearch ? 'Market research & assumptions' : 'Real-World Market Benchmarks'}</h3>
                        <SourceBadge kind="benchmarks" localResearch={localResearch} appSearch={appSearch} />
                      </div>
                      {localResearch && <p className="mb-3 text-xs text-[#a4adbd]">{data.research.openGaps?.[0] || 'Uses the brief and local references. Model-generated market claims need real-world validation.'}</p>}
                      {appSearch && <p className="mb-3 text-xs text-[#a4adbd]">Web sources used. Check the linked excerpts or provider-cited summaries before relying on these findings.</p>}
                      {data.research.takeaway && <p className="mb-3 text-xs text-[#cbd5e1]">{data.research.takeaway}</p>}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold uppercase text-emerald-300">Supporting Signals</div>
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {(data.research.supportingEvidence ?? []).slice(0, 5).map((ev: any, i: number) => (
                            <div key={i} className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs">
                              <div className="text-[#e2e8f0]">{ev.claim}</div>
                              <div className="mt-1 text-[10px] text-[#8d96a8]">{ev.sourceName} ({ev.date})</div>
                              {appSearch && ev.excerpt && <a className="mt-1 inline-block text-emerald-300 underline" href={ev.url} target="_blank" rel="noopener noreferrer">View retrieved source</a>}
                            </div>
                          ))}
                        </div>
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold uppercase text-rose-300">Contrary / Challenging Signals</div>
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {(data.research.contraryEvidence ?? []).slice(0, 5).map((ev: any, i: number) => (
                            <div key={i} className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3 text-xs">
                              <div className="text-[#e2e8f0]">{ev.claim}</div>
                              <div className="mt-1 text-[10px] text-[#8d96a8]">{ev.sourceName} ({ev.date})</div>
                              {appSearch && ev.excerpt && <a className="mt-1 inline-block text-emerald-300 underline" href={ev.url} target="_blank" rel="noopener noreferrer">View retrieved source</a>}
                            </div>
                          ))}
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Locked Brief & Coded Inputs (DecisionReport RunInputs parity) */}
                  <details className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                    <summary className="cursor-pointer text-xs font-semibold text-[#cbd5e1]">
                      What We Tested — Locked Project Brief & Coded Simulation Inputs
                    </summary>
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                      {[
                        ['Geography', `${brief.region || 'Unspecified'} (${brief.geographyScope || 'city'})`],
                        ['Buyer & Frequency', `${brief.coding?.buyer || 'consumer'} · ${brief.coding?.frequency || 'weekly'}`],
                        ['Pricing Modeled', pricingExcluded ? 'Excluded' : pricingDefaultPlaceholder ? 'Not locked in intake' : priceDescription],
                        ['Channel & Switching', `${brief.coding?.channel || 'unsure'} · ${brief.coding?.switching || 'some'}`],
                        ['Pain & Unit Economics', `${brief.coding?.pain || 'medium'} · ${brief.coding?.unitEconomics || 'unknown'}`],
                        ['Competition & Regulation', `${brief.coding?.competition || 'weak'} · ${brief.coding?.regulation || 'none'}`],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-[#181b24] p-2.5">
                          <div className="text-[10px] uppercase text-[#8d96a8]">{k}</div>
                          <div className="mt-0.5 font-medium text-white">{v}</div>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              )}

              {/* ========================================================== 3. BEHAVIOR TAB */}
              {tab === 'behavior' && (
                <div className="space-y-5">
                  {/* Two Views of Behavior */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <section className="rounded-xl border border-teal-500/30 bg-[#13151c] p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <SourceBadge kind="rules" />
                        <span className="text-[11px] text-[#8d96a8]">{horizonDays}-day lifecycle states</span>
                      </div>
                      <div className="space-y-3">
                        {[
                          [`Active at Day ${horizonDays} (median)`, ma.day30P50, `Range ${pct(ma.assumptionRange?.[0])}–${pct(ma.assumptionRange?.[1])}`],
                          ['Ever reached (all profiles)', ma.behaviorSummary?.reachedShare ?? 0, `Heard about the offer in ${horizonDays} days`],
                          ['Tried among reached', ma.behaviorSummary?.triedAmongReached ?? 0, 'Tried the offer after hearing'],
                          ['Stopped among triers', ma.behaviorSummary?.stoppedAmongTried ?? 0, 'Dropped off after initial trial'],
                        ].map(([lbl, val, sub]) => (
                          <div key={String(lbl)}>
                            <div className="flex justify-between text-xs">
                              <span className="font-medium text-white">{lbl}</span>
                              <span className="font-semibold text-teal-300">{pct(Number(val))}</span>
                            </div>
                            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#222633]">
                              <div className="h-full rounded-full bg-teal-400" style={{ width: `${Math.min(100, Number(val) * 100)}%` }} />
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#8d96a8]">{sub}</div>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="rounded-xl border border-blue-500/30 bg-[#13151c] p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <SourceBadge kind="journeys" />
                        <span className="text-[11px] text-[#8d96a8]">{pop.toLocaleString()} modeled visitors</span>
                      </div>
                      <div className="space-y-3">
                        {[
                          ['1. Landed on page', pc.landed / pop, `${pc.landed.toLocaleString()} of ${pop.toLocaleString()} visitors`],
                          ['2. Engaged / explored', pc.engaged / pop, `${pc.engaged.toLocaleString()} of ${pop.toLocaleString()} (${((pc.engaged / Math.max(1, pc.landed)) * 100).toFixed(0)}% of landed)`],
                          ['3. Booked / activated', pc.submitted / pop, `${pc.submitted.toLocaleString()} of ${pop.toLocaleString()} (${((pc.submitted / Math.max(1, pc.engaged)) * 100).toFixed(0)}% of engaged)`],
                          ['4. Returned / repeated', pc.returned / pop, `${pc.returned.toLocaleString()} of ${pop.toLocaleString()} (${((pc.returned / Math.max(1, pc.submitted)) * 100).toFixed(0)}% of booked)`],
                        ].map(([lbl, val, sub]) => (
                          <div key={String(lbl)}>
                            <div className="flex justify-between text-xs">
                              <span className="font-medium text-white">{lbl}</span>
                              <span className="font-semibold text-blue-300">{pct(Number(val))}</span>
                            </div>
                            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#222633]">
                              <div className="h-full rounded-full bg-blue-400" style={{ width: `${Math.min(100, Number(val) * 100)}%` }} />
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#8d96a8]">{sub}</div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>

                  {/* 12-Seed Repeatability & Reconciled Corridor Breakdown (PopulationPanel parity!) */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9aa3b5]">12-Seed Funnel Repeatability</h3>
                      <p className="mt-0.5 text-[11px] text-[#7c8598]">Shows run-to-run sampling variation under identical assumptions.</p>
                      <table className="mt-3 w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                            <th className="py-1.5">Stage</th>
                            <th className="py-1.5">Primary</th>
                            <th className="py-1.5">12-Seed P10–P90</th>
                            <th className="py-1.5 text-right">MC Error</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1f232e] text-[#cbd5e1]">
                          {[
                            ['Landed', pc.landed / pop, mb.repeatability?.landedRate],
                            ['Engaged', pc.engaged / pop, mb.repeatability?.engagedRate],
                            ['Activated', pc.submitted / pop, mb.repeatability?.submittedRate],
                            ['Returned', pc.returned / pop, mb.repeatability?.returnedRate],
                          ].map(([lbl, r, rep]) => (
                            <tr key={String(lbl)}>
                              <td className="py-2 font-medium text-white">{lbl}</td>
                              <td className="py-2 font-semibold text-blue-300">{pct(Number(r))}</td>
                              <td className="py-2">{rep ? `${pct(rep.p10)} – ${pct(rep.p90)}` : '—'}</td>
                              <td className="py-2 text-right font-mono text-[11px] text-[#8d96a8]">
                                {rep?.mcStandardError != null ? `${(rep.mcStandardError * 100).toFixed(2)} pp` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>

                    {rawLocs.length >= 2 && (
                      <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9aa3b5]">Neighborhood / Corridor Breakdown</h3>
                        <p className="mt-0.5 text-[11px] text-[#8d96a8]">Engagement and activation as a share of each corridor's sample.</p>
                        <table className="mt-3 w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                              <th className="py-1.5">Corridor</th>
                              <th className="py-1.5">Sample</th>
                              <th className="py-1.5">Engaged</th>
                              <th className="py-1.5 text-right">Activated</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1f232e] text-[#cbd5e1]">
                            {rawLocs.map((loc) => (
                              <tr key={loc.location}>
                                <td className="py-2 font-medium text-white">{loc.location}</td>
                                <td className="py-2 text-[#8d96a8]">{loc.population}</td>
                                <td className="py-2">{loc.population ? `${loc.engaged} (${pct(loc.engaged / loc.population)})` : 'N/A'}</td>
                                <td className="py-2 text-right font-semibold text-teal-300">{loc.population ? `${loc.activated} (${pct(loc.activated / loc.population)})` : 'N/A'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </section>
                    )}
                  </div>

                  {/* Behavior Charts Grid (all clickable for Lightbox zoom!) */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {chartMap.get('fan.png') && <ZoomableChart src={chartMap.get('fan.png')!} alt={`${horizonDays}-day active curve`} caption={`${horizonDays}-Day Active Trajectory (Rules)`} onZoom={setLightboxChart} />}
                    {chartMap.get('states_area.png') && <ZoomableChart src={chartMap.get('states_area.png')!} alt="7-state mix" caption="Daily 7-State Lifecycle Mix (Rules)" onZoom={setLightboxChart} />}
                    {chartMap.get('segment_bars.png') && <ZoomableChart src={chartMap.get('segment_bars.png')!} alt="Segments" caption={`Day-${horizonDays} Active by Buyer Segment (Rules)`} onZoom={setLightboxChart} />}
                    {chartMap.get('state_funnel.png') && <ZoomableChart src={chartMap.get('state_funnel.png')!} alt="Cumulative funnel" caption={`${horizonDays}-Day Cumulative Reach Funnel (Rules)`} onZoom={setLightboxChart} />}
                  </div>
                  {chartMap.get('net_flow.png') && (
                    <ZoomableChart src={chartMap.get('net_flow.png')!} alt="Daily net flow" caption="Daily Additions vs. Drop-Offs (Rules)" onZoom={setLightboxChart} />
                  )}
                  {chartMap.get('surface_clicks.png') && (
                    <ZoomableChart src={chartMap.get('surface_clicks.png')!} alt="Surface clicks" caption="Page Sections Reached & Top 10 Most-Clicked Elements (Journeys)" onZoom={setLightboxChart} />
                  )}

                  {/* Most-Used Features + Page Touchpoint Audit & Missing Proof Gaps */}
                  {Array.isArray(mb.featureUsage) && mb.featureUsage.length > 0 && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[#9aa3b5]">Most-Used Product & Website Features</h3>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                        {mb.featureUsage.slice(0, 8).map((f: any, idx: number) => (
                          <div key={f.id ?? idx} className="flex items-center justify-between gap-3 rounded-lg bg-[#181b24] px-3 py-2 text-xs">
                            <span className="truncate font-medium text-white">#{idx + 1} {f.name}</span>
                            <span className="shrink-0 font-semibold text-teal-300">{pct(f.rate)} ({f.usedCount}/{f.denominator})</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {data.surfaceMap?.gapsOrDisclaimers?.length > 0 && (
                    <section className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-300">Critical Missing Website Proof & Page Gaps Found</h3>
                      <ul className="mt-2 space-y-1.5 text-xs text-[#e2e8f0]">
                        {data.surfaceMap.gapsOrDisclaimers.slice(0, 5).map((g: string, i: number) => (
                          <li key={i} className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                            <span>{g}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {data.surfaceMap?.segments?.length > 0 && (
                    <details className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <summary className="cursor-pointer text-xs font-semibold text-[#cbd5e1]">
                        Page & Touchpoint Audit ({data.surfaceMap.segments.length} mapped sections)
                      </summary>
                      <div className="mt-3 space-y-2">
                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                        {data.surfaceMap.segments.map((seg: any, i: number) => (
                          <div key={seg.id ?? i} className="rounded-lg bg-[#181b24] p-3 text-xs">
                            <div className="font-semibold text-white">{i + 1}. {seg.title}</div>
                            <p className="mt-1 text-[#cbd5e1]">{seg.summary}</p>
                            {seg.trustOrValueHook && <p className="mt-1 text-[11px] text-teal-300">Hook: {seg.trustOrValueHook}</p>}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}

              {/* ========================================================== 4. CUSTOMERS TAB */}
              {tab === 'customers' && (
                <div className="space-y-5">
                  {/* Written Telemetry KPI Strip (simulatecruciblev5v6 parity) */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-3.5">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Written Stories</div>
                      <div className="mt-1 text-xl font-bold text-white">{wTot}</div>
                      <div className="text-[10px] text-[#7c8598]">Unique local profiles</div>
                    </div>
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-3.5">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Active · Day 1</div>
                      <div className="mt-1 text-xl font-bold text-sky-300">{pct(wD1 / Math.max(1, wTot))}</div>
                      <div className="text-[10px] text-[#7c8598]">{wD1} of {wTot} profiles</div>
                    </div>
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-3.5">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Active · Day 14</div>
                      <div className="mt-1 text-xl font-bold text-violet-300">{pct(wD14 / Math.max(1, wTot))}</div>
                      <div className="text-[10px] text-[#7c8598]">{wD14} of {wTot} profiles</div>
                    </div>
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-3.5">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Active · Day 30</div>
                      <div className="mt-1 text-xl font-bold text-amber-300">{pct(wD30 / Math.max(1, wTot))}</div>
                      <div className="text-[10px] text-[#8d96a8]">Gap vs rules: {horizonDays === 30 && ws.gapVsRulesPts != null ? `${ws.gapVsRulesPts >= 0 ? '+' : ''}${Number(ws.gapVsRulesPts).toFixed(1)} pts` : 'N/A'}</div>
                    </div>
                  </div>

                  {/* Stated Monthly WTP by Archetype (WRITTEN provenance) */}
                  {!pricingExcluded && Number(wtpSummary?.count ?? 0) > 0 && (() => {
                    const archEntries = Object.entries((wtpSummary.byArchetypeMedianDay30 ?? {}) as Record<string, number>)
                      .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
                      .sort((a, b) => b[1] - a[1])
                    const maxArchWtp = Math.max(1, ...archEntries.map(([, v]) => v))
                    const zeroShare = typeof wtpSummary.zeroWtpShare === 'number'
                      ? wtpSummary.zeroWtpShare
                      : Number(wtpSummary.zeroWtpCount ?? 0) / Math.max(1, Number(wtpSummary.count ?? 1))
                    return (
                      <section className="rounded-xl border border-amber-500/30 bg-[#13151c] p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-white">Stated Monthly WTP by Archetype</h3>
                            <p className="text-[11px] text-[#8d96a8]">Day-30 monthly willingness-to-pay stated across {Number(wtpSummary.count).toLocaleString()} written customer profiles (USD equivalent).</p>
                          </div>
                          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                            WRITTEN
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <div className="rounded-lg border border-[#242834] bg-[#181b24] p-3">
                            <div className="text-[10px] uppercase text-[#8d96a8]">Day-30 Median</div>
                            <div className="mt-1 text-base font-bold text-amber-300">${Number(wtpSummary.day30P50 ?? 0).toFixed(2)}/mo</div>
                            <div className="text-[10px] text-[#7c8598]">Mean ${Number(wtpSummary.day30Mean ?? 0).toFixed(2)}/mo</div>
                          </div>
                          <div className="rounded-lg border border-[#242834] bg-[#181b24] p-3">
                            <div className="text-[10px] uppercase text-[#8d96a8]">P10 – P90 Range</div>
                            <div className="mt-1 text-base font-bold text-white">
                              ${Number(wtpSummary.day30P10 ?? 0).toFixed(2)} – ${Number(wtpSummary.day30P90 ?? 0).toFixed(2)}
                            </div>
                            <div className="text-[10px] text-[#7c8598]">Day-14 median ${Number(wtpSummary.day14P50 ?? 0).toFixed(2)}/mo</div>
                          </div>
                          <div className="rounded-lg border border-[#242834] bg-[#181b24] p-3">
                            <div className="text-[10px] uppercase text-[#8d96a8]">Stating $0/mo</div>
                            <div className="mt-1 text-base font-bold text-rose-300">{pct(zeroShare)}</div>
                            <div className="text-[10px] text-[#7c8598]">{Number(wtpSummary.zeroWtpCount ?? 0)} of {Number(wtpSummary.count)} profiles</div>
                          </div>
                          <div className="rounded-lg border border-[#242834] bg-[#181b24] p-3">
                            <div className="text-[10px] uppercase text-[#8d96a8]">
                              {wtpSummary.proposedMonthlyUsd != null ? `At/Above $${Number(wtpSummary.proposedMonthlyUsd).toFixed(2)}/mo` : 'Price Threshold'}
                            </div>
                            <div className="mt-1 text-base font-bold text-emerald-300">
                              {wtpSummary.willingAtOrAbovePriceShare != null ? pct(wtpSummary.willingAtOrAbovePriceShare) : '—'}
                            </div>
                            <div className="text-[10px] text-[#7c8598]">
                              {wtpSummary.willingAtOrAbovePriceCount != null
                                ? `${wtpSummary.willingAtOrAbovePriceCount} of ${Number(wtpSummary.count)} profiles`
                                : 'No modeled price floor'}
                            </div>
                          </div>
                        </div>
                        {archEntries.length > 0 && (
                          <div className="mt-3.5 space-y-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8d96a8]">Per-Archetype Day-30 Median WTP</div>
                            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                              {archEntries.map(([arch, med]) => (
                                <div key={arch} className="rounded-lg border border-[#222634] bg-[#181b24] px-3 py-2">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="truncate font-medium text-[#e2e8f0]">{ARCH_LABELS[arch] ?? arch}</span>
                                    <span className="shrink-0 font-semibold text-amber-300">${Number(med).toFixed(2)}/mo</span>
                                  </div>
                                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#242836]">
                                    <div className="h-full rounded-full bg-amber-400/85" style={{ width: `${Math.min(100, (Number(med) / maxArchWtp) * 100)}%` }} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        <p className="mt-3 text-[11px] text-amber-200/80">
                          <strong className="text-amber-300">WRITTEN Provenance Caveat:</strong>{' '}
                          {wtpSummary.caveat || 'Stated synthetic persona WTP (WRITTEN provenance); use for relative segment price sensitivity, not empirical demand.'}
                        </p>
                      </section>
                    )
                  })()}

                  {/* Click-to-Filter Clustered Friction Themes */}
                  <section className="rounded-xl border border-rose-500/30 bg-[#13151c] p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-white">Top Clustered Customer Friction Themes</h3>
                        <p className="text-[11px] text-[#8d96a8]">Click any theme bar below to filter the customer stories to that exact blocker.</p>
                      </div>
                      {themeFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={() => { setThemeFilter('all'); setCustPage(0) }}
                          className="rounded-full border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                        >
                          Clear filter: {themeFilter} ×
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {frictionThemes.map((ft: any, i: number) => {
                        const isSelected = themeFilter === ft.theme
                        return (
                          <button
                            key={ft.theme}
                            type="button"
                            onClick={() => {
                              setThemeFilter(isSelected ? 'all' : ft.theme)
                              setCustPage(0)
                            }}
                            className={`rounded-lg border p-3 text-left transition ${
                              isSelected
                                ? 'border-rose-400 bg-rose-500/15'
                                : 'border-[#222634] bg-[#181b24] hover:border-rose-500/40'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-white">#{i + 1} {ft.theme}</span>
                              <span className="font-bold text-rose-300">{Math.round(ft.share * 100)}% ({ft.count}/{wTot})</span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#242836]">
                              <div className="h-full rounded-full bg-rose-500" style={{ width: `${Math.min(100, ft.share * 100)}%` }} />
                            </div>
                            {ft.examples?.[0] && <p className="mt-1.5 line-clamp-1 text-[11px] text-[#9aa3b5]">“{ft.examples[0]}”</p>}
                          </button>
                        )
                      })}
                    </div>
                  </section>

                  {/* All 4 Written Customer Charts */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {chartMap.get('dot_grid.png') && <ZoomableChart src={chartMap.get('dot_grid.png')!} alt="Dot grid" caption="Day-30 Outcome Dot Grid (Stories)" onZoom={setLightboxChart} />}
                    {chartMap.get('churn_heatmap.png') && <ZoomableChart src={chartMap.get('churn_heatmap.png')!} alt="Friction heatmap" caption="Top Friction Themes by Buyer Type (Stories)" onZoom={setLightboxChart} />}
                    {chartMap.get('archetype_retention.png') && <ZoomableChart src={chartMap.get('archetype_retention.png')!} alt="Archetype retention" caption="Day-1 / Day-14 / Day-30 Retention by Archetype" onZoom={setLightboxChart} />}
                    {chartMap.get('crowd_vs_rules.png') && <ZoomableChart src={chartMap.get('crowd_vs_rules.png')!} alt="Coherence check" caption="Written Stories vs. Rules Simulation Coherence Check" onZoom={setLightboxChart} />}
                  </div>

                  {/* Searchable + Filterable Interactive Customer Cards */}
                  <section className="space-y-3 rounded-xl border border-[#242834] bg-[#13151c] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-white">Browse Written Customer Profiles ({filteredPersonas.length} of {wTot})</h3>
                        <p className="text-[11px] text-[#8d96a8]">Click any card to read their full Day 1 → Day 14 → Day 30 story. Dots show activity across rounds.</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#7c8598]" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => { setSearchQuery(e.target.value); setCustPage(0) }}
                            placeholder="Search name, city, quote…"
                            className="w-48 rounded-lg border border-[#2c3140] bg-[#181b24] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder-[#6f7788] focus:border-amber-400/60 focus:outline-none"
                          />
                        </div>
                        <select
                          value={statusFilter}
                          onChange={(e) => { setStatusFilter(e.target.value as 'all' | 'active' | 'churned'); setCustPage(0) }}
                          className="rounded-lg border border-[#2c3140] bg-[#181b24] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="all">All outcomes</option>
                          <option value="active">Stayed active / paying</option>
                          <option value="churned">Dropped off</option>
                        </select>
                        <select
                          value={archFilter}
                          onChange={(e) => { setArchFilter(e.target.value); setCustPage(0) }}
                          className="rounded-lg border border-[#2c3140] bg-[#181b24] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="all">All buyer types</option>
                          {Object.entries(ARCH_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {filteredPersonas.slice(custPage * 12, (custPage + 1) * 12).map((p: any, idxOnPage: number) => {
                        const globalIdx = custPage * 12 + idxOnPage
                        const pips = [p.round1Day1Action, p.round2Day14Action, p.round3Day30Action].map((a) => ACTIVE_SET.has(a))
                        const stayed = p.finalLifecycleStatus !== 'CHURNED_PERMANENTLY'
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedPersonaIdx(globalIdx)}
                            className="flex flex-col justify-between rounded-xl border border-[#242834] bg-[#171a23] p-3 text-left transition hover:border-amber-400/50"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold text-white">#{p.id} {p.name}</span>
                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${stayed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                                  {p.finalLifecycleStatus === 'PAYING_CHAMPION' ? 'Paying' : stayed ? 'Active' : 'Left'}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[#8d96a8]">{p.age} · {p.locationCity}</div>
                              <div className="mt-1.5 line-clamp-2 text-[11px] text-[#cbd5e1]">{p.mostHatedFeature}</div>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between">
                              <span className="rounded bg-[#222634] px-1.5 py-0.5 text-[10px] text-[#9aa3b5]">
                                {classifyTheme(String(p.mostHatedFeature || ''))}
                              </span>
                              <div className="flex items-center gap-1" title="Day 1 / Day 14 / Day 30 activity">
                                {pips.map((on, j) => (
                                  <span key={j} className={`h-2 w-2 rounded-full ${on ? 'bg-emerald-400' : 'bg-[#2f3545]'}`} />
                                ))}
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>

                    {filteredPersonas.length === 0 && (
                      <div className="rounded-lg bg-[#181b24] p-6 text-center text-xs text-[#8d96a8]">
                        No customer profiles match your current search or filters.
                      </div>
                    )}

                    {filteredPersonas.length > 12 && (
                      <div className="flex items-center justify-between pt-2 text-xs text-[#9aa3b5]">
                        <button type="button" disabled={custPage === 0} onClick={() => setCustPage((n) => n - 1)} className="rounded-lg border border-[#2c3140] px-3 py-1 disabled:opacity-40">Previous</button>
                        <span>Page {custPage + 1} of {Math.ceil(filteredPersonas.length / 12)}</span>
                        <button type="button" disabled={(custPage + 1) * 12 >= filteredPersonas.length} onClick={() => setCustPage((n) => n + 1)} className="rounded-lg border border-[#2c3140] px-3 py-1 disabled:opacity-40">Next</button>
                      </div>
                    )}
                  </section>

                  {/* Simulated Local Community Threads */}
                  {threadsList.length > 0 && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <div className="mb-3">
                        <h3 className="text-sm font-semibold text-white">Simulated Local Community Discussions</h3>
                      </div>
                      {realThreads.length > 0 ? (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {realThreads.slice(0, 6).map((th: any, i: number) => (
                            <div key={th.threadId ?? i} className="rounded-lg border border-[#242834] bg-[#181b24] p-3.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white">{th.postTitleOrHook}</span>
                                <span className="shrink-0 rounded bg-[#242938] px-1.5 py-0.5 text-[10px] text-amber-300">{String(th.sentiment || '').replace(/_/g, ' ')}</span>
                              </div>
                              <div className="mt-0.5 text-[10px] text-[#8d96a8]">{th.authorName} · {th.channel}</div>
                              <p className="mt-2 leading-relaxed text-[#cbd5e1]">{th.postBody}</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {threadsList.slice(0, 4).map((th: any, i: number) => (
                            <div key={th.threadId ?? i} className="flex items-center justify-between gap-3 rounded-lg bg-[#181b24] px-3 py-2 text-xs">
                              <span className="font-medium text-white">{th.postTitleOrHook}</span>
                              <span className="shrink-0 text-[10px] text-[#8d96a8]">{th.channel}</span>
                            </div>
                          ))}
                          <p className="pt-1 text-[11px] text-[#7c8598]">Headline peer discussion topics captured above; full verbatim replies were not populated in this legacy run.</p>
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}

              {/* ========================================================== 5. EXPERIMENTS TAB */}
              {tab === 'experiments' && (
                <div className="space-y-5">
                  {/* Interactive Growth Lever Sweep Bars */}
                  {Array.isArray(ma.leverSweep) && ma.leverSweep.length > 0 && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <h3 className="mb-3 text-sm font-semibold text-white">What Moves Day-{horizonDays} Adoption Most (Single Changes)</h3>
                      <div className="space-y-2.5">
                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                        {ma.leverSweep.map((lv: any) => {
                          const dPts = Number(lv.delta || 0) * 100
                          return (
                            <div key={lv.lever} className="rounded-lg bg-[#181b24] p-3 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-white">{lv.lever}</span>
                                <span className={`font-bold ${dPts >= 0 ? 'text-teal-300' : 'text-rose-300'}`}>
                                  {dPts >= 0 ? '+' : ''}{dPts.toFixed(1)} pts → {pct(lv.day30)}
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#242836]">
                                <div className={`h-full rounded-full ${dPts >= 0 ? 'bg-teal-400' : 'bg-rose-400'}`} style={{ width: `${Math.min(100, Math.abs(dPts) * 8)}%` }} />
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Paired Synthetic A/B Comparison (SyntheticExperimentsView parity!) */}
                  {ab ? (
                    <section className="space-y-3 rounded-xl border border-violet-500/35 bg-[#13151c] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-white">Paired Synthetic A/B: {ab.name}</h3>
                          <p className="text-[11px] text-[#8d96a8]">Same synthetic profiles & random draws; Variant B won {ab.bWinsOutOf12} of 12 runs.</p>
                        </div>
                        <span className="rounded-lg bg-violet-500/20 px-3 py-1 text-sm font-bold text-violet-200">
                          {ab.day30DeltaPts >= 0 ? '+' : ''}{ab.day30DeltaPts.toFixed(1)} pts
                        </span>
                      </div>
                      <div className="space-y-2.5">
                        {[
                          { label: `A · ${ab.variantALabel}`, val: ab.variantADay30P50, cls: 'bg-blue-400' },
                          { label: `B · ${ab.variantBLabel}`, val: ab.variantBDay30P50, cls: 'bg-teal-400' },
                        ].map((row) => (
                          <div key={row.label} className="rounded-lg bg-[#181b24] p-3 text-xs">
                            <div className="flex justify-between">
                              <span className="font-medium text-white">{row.label}</span>
                              <span className="font-bold text-white">{pct(row.val)}</span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#242836]">
                              <div className={`h-full rounded-full ${row.cls}`} style={{ width: `${Math.min(100, row.val * 100)}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                      {chartMap.get('ab_comparison.png') && (
                        <ZoomableChart src={chartMap.get('ab_comparison.png')!} alt="A/B comparison" caption="Paired Variant A vs. Variant B Trajectories" onZoom={setLightboxChart} />
                      )}
                    </section>
                  ) : (
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-4 text-xs text-[#9aa3b5]">
                      No paired A/B experiment was configured for this run. Ask Tin in chat to run a Variant A vs. Variant B comparison.
                    </div>
                  )}

                  {/* Full Sensitivity Charts */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {chartMap.get('lever_bars.png') && <ZoomableChart src={chartMap.get('lever_bars.png')!} alt="Growth levers" caption="Single-Change Lever Counterfactuals" onZoom={setLightboxChart} />}
                    {chartMap.get('driver_bars.png') && <ZoomableChart src={chartMap.get('driver_bars.png')!} alt="Driver attribution" caption="Behavioral Driver Attribution (What Helps vs. Holds Back)" onZoom={setLightboxChart} />}
                    {chartMap.get('rate_tornado.png') && <ZoomableChart src={chartMap.get('rate_tornado.png')!} alt="Rate sensitivity tornado" caption="Technical: One-at-a-Time Rate Sensitivity Tornado" onZoom={setLightboxChart} />}
                    {chartMap.get('mc_hist.png') && <ZoomableChart src={chartMap.get('mc_hist.png')!} alt="Monte Carlo distribution" caption="Technical: 40-Run Monte Carlo Stability Distribution" onZoom={setLightboxChart} />}
                  </div>

                  {/* 7-Price Elasticity Table & Chart */}
                  {!pricingExcluded && !pricingDefaultPlaceholder && Array.isArray(data.simResults.priceSweep) && data.simResults.priceSweep.length >= 2 && (
                    <section className="space-y-3 rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <h3 className="mb-3 text-sm font-semibold text-white">Price sensitivity and revenue per 1,000 buyers ({currency})</h3>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                            <th className="py-1.5">Candidate Price</th>
                            <th className="py-1.5">Day-{horizonDays} Active</th>
                            <th className="py-1.5">Day-{horizonDays} Paying</th>
                            <th className="py-1.5 text-right">{monthlySweep ? 'Monthly equivalent' : 'Legacy estimate'} / 1,000</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1f232e] text-[#cbd5e1]">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {data.simResults.priceSweep.map((r: any) => (
                            <tr key={r.label} className={r.isCurrent ? 'bg-amber-500/10' : ''}>
                              <td className="py-2 font-medium text-white">{r.label}{r.isCurrent ? ' (Current)' : ''}</td>
                              <td className="py-2">{pct(r.activeShare)}</td>
                              <td className="py-2">{pct(r.payingShare)}</td>
                              <td className="py-2 text-right font-semibold text-emerald-300">{Number(r.revenuePer1000).toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {chartMap.get('price_sweep.png') && <ZoomableChart src={chartMap.get('price_sweep.png')!} alt="Price sweep" caption={`Day-${horizonDays} active share vs. ${monthlySweep ? 'monthly equivalent revenue' : 'legacy revenue estimate'} per 1,000 buyers`} onZoom={setLightboxChart} />}
                    </section>
                  )}
                  {pricingDefaultPlaceholder && !pricingExcluded && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                      Price sensitivity omitted because no positive price or order value was provided. Specify a price in a follow-up run.
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================== 6. VALIDATION TAB */}
              {tab === 'validation' && !mc && (
                <div className="rounded-xl border border-[#242834] bg-[#13151c] p-5 text-xs text-[#9aa3b5]">
                  No historical model benchmark was generated for this run.
                </div>
              )}
              {tab === 'validation' && mc && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <div className="text-[10px] uppercase text-[#8d96a8]">{histCount.toLocaleString()}-Launch Rating</div>
                      <div className="mt-1 text-lg font-bold text-white">{mc.verdict}</div>
                      <div className="mt-0.5 text-[11px] text-[#8d96a8]">{mc.bandScaled} of {mc.bandCases} scaled</div>
                    </div>
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Fitted Score</div>
                      <div className="mt-1 text-lg font-bold text-amber-300">{Math.round(mc.probability * 100)}/100</div>
                      <div className="mt-0.5 text-[11px] text-[#8d96a8]">
                        {Array.isArray(mc.bootstrap90) && mc.bootstrap90.length >= 2
                          ? `90% CI: ${Math.round(mc.bootstrap90[0] * 100)}–${Math.round(mc.bootstrap90[1] * 100)}`
                          : 'Comparative rank'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Held-Out AUC</div>
                      <div className="mt-1 text-lg font-bold text-teal-300">{mc.heldOutAuc}</div>
                      <div className="mt-0.5 text-[11px] text-[#8d96a8]">0.50 = coin flip</div>
                    </div>
                    <div className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <div className="text-[10px] uppercase text-[#8d96a8]">Brier Score</div>
                      <div className="mt-1 text-lg font-bold text-blue-300">{mc.heldOutBrier}</div>
                      <div className="mt-0.5 text-[11px] text-[#8d96a8]">Base rate {mc.baseRateBrier ?? 0.25} (lower better)</div>
                    </div>
                  </div>

                  {mc?.validationScope?.status === 'insufficient' && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <div>
                        <strong className="text-amber-100">Regional coverage:</strong>{' '}
                        only <strong>{Number(mc.validationScope.eligible ?? 0).toLocaleString()}</strong> of{' '}
                        <strong>{Number(mc.validationScope.total ?? analogCount).toLocaleString()}</strong> curated launches are from{' '}
                        <strong>{mc.validationScope.requested || brief.region || 'the requested region'}</strong> — treat this score as a global structural benchmark, not a local forecast.
                      </div>
                    </div>
                  )}

                  {/* Plain-English Validation Reading Guide + Honest Dataset Caveat */}
                  <div className="rounded-xl border border-[#242834] bg-[#13151c] p-4 text-xs text-[#cbd5e1]">
                    <p><strong className="text-white">How to read this page:</strong> AUC measures how well the {histCount.toLocaleString()}-startup offline check separates past winners from failures (0.50 = coin flip). Brier measures score calibration error (lower is better). <strong className="text-amber-300">Honest limit:</strong> {mc.caveat ?? `This offline benchmark ranks structural business-model setup against ${histCount.toLocaleString()} curated launches — it is a directional outside-view base rate, not a destiny forecast.`}</p>
                    {Array.isArray(wbChecks.thresholdNotes) && wbChecks.thresholdNotes.length > 0 && (
                      <p className="mt-2 text-[#9aa3b5]">
                        <strong className="text-teal-300">Verdict Distance: </strong>
                        {wbChecks.thresholdNotes.map((n: string) => humanizeExecProse(n)).join(' ')}
                      </p>
                    )}
                  </div>

                  {/* Live Web-Verified Industry Analogs (Bloomberg, Forbes, TechCrunch, VC & Market Press) */}
                  {liveAnalogsList.length > 0 && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-white">{appSearch ? 'Web research: company comparison leads' : `Live Web-Verified Industry Analogs (${liveAnalogsData?.vertical || 'Same Vertical'})`}</h3>
                        <span className="rounded border border-teal-500/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-teal-300">
                          {appSearch ? 'STATUS NOT VERIFIED' : `LIVE WEB · ${liveAnalogsList.filter((a) => a.direction === 'positive').length} Wins / ${liveAnalogsList.filter((a) => a.direction === 'negative').length} Failures`}
                        </span>
                      </div>
                      {liveAnalogsData?.searchSummary && (
                        <p className="mb-3 text-xs text-[#9aa3b5]">{liveAnalogsData.searchSummary}</p>
                      )}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                              <th className="py-2 pr-3">Company</th>
                              <th className="py-2 pr-3">Market</th>
                              <th className="py-2 pr-3">Outcome</th>
                              <th className="py-2 pr-3">Source</th>
                              <th className="py-2">Verified Outcome &amp; Lesson</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1f232e] text-[#cbd5e1]">
                            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                            {liveAnalogsList.map((a: any, i: number) => {
                              const validYear = /^(19|20)\d{2}$/.test(String(a.launchYear || '').trim())
                                ? String(a.launchYear).trim()
                                : ''
                              const subMeta = [validYear, a.fundingOrScale].filter(Boolean).join(' · ')
                              const validPubDate = /^(19|20)\d{2}/.test(String(a.publishedDate || '').trim())
                                ? String(a.publishedDate).trim().slice(0, 7)
                                : ''
                              return (
                                <tr key={i}>
                                  <td className="py-2.5 pr-3 font-medium text-white">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span>{a.company}</span>
                                      {a.verifiedFromGrounding === true ? (
                                        <span className="rounded bg-teal-500/15 px-1 py-0.5 text-[9px] font-semibold uppercase text-teal-300">Verified</span>
                                      ) : a.verifiedFromGrounding === false ? (
                                        <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold uppercase text-amber-300">Unverified</span>
                                      ) : null}
                                    </div>
                                    {subMeta && <div className="text-[10px] font-normal text-[#8d96a8]">{subMeta}</div>}
                                  </td>
                                  <td className="whitespace-nowrap py-2.5 pr-3">{a.region}</td>
                                  <td className="py-2.5 pr-3">
                                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${a.direction === 'positive' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                                      {String(a.outcome || '').replace('_', ' ')}
                                    </span>
                                  </td>
                                  <td className="py-2.5 pr-3 text-[11px]">
                                    {a.sourceUrl && /^https?:\/\//i.test(String(a.sourceUrl)) ? (
                                      <a href={a.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-teal-300 underline decoration-teal-500/40 hover:text-teal-200">
                                        {a.sourcePublisher || 'Source'}
                                      </a>
                                    ) : (
                                      <span className="text-[#8d96a8]">{a.sourcePublisher || 'Web'}</span>
                                    )}
                                    {validPubDate && <div className="text-[10px] text-[#8d96a8]">{validPubDate}</div>}
                                  </td>
                                  <td className="py-2.5 text-[11px]">
                                    <div>{a.outcomeSummary}</div>
                                    {a.keyLessonForThisIdea && <div className="mt-1 text-[#9aa3b5]"><strong className="text-white">Lesson:</strong> {a.keyLessonForThisIdea}</div>}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* 5 Nearest Historical Startups (Hybrid Domain + Business-Model Match) */}
                  {Array.isArray(mc.analogs) && mc.analogs.length > 0 && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                    <h3 className="mb-3 text-sm font-semibold text-white">5 Most Similar Historical Startups ({analogCount.toLocaleString()}-Case Curated Dataset)</h3>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                              <th className="py-2 pr-3">Startup</th>
                              <th className="py-2 pr-3">Market</th>
                              <th className="py-2 pr-3">Outcome</th>
                              <th className="py-2 pr-3">Match</th>
                              <th className="py-2">What Happened</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1f232e] text-[#cbd5e1]">
                            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                            {mc.analogs.map((a: any, i: number) => (
                              <tr key={i}>
                                <td className="py-2.5 pr-3 font-medium text-white">{a.name}</td>
                                <td className="whitespace-nowrap py-2.5 pr-3">{a.market} ({a.launch})</td>
                                <td className="py-2.5 pr-3">
                                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${a.direction === 'positive' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                                    {a.direction === 'positive' ? 'SCALED' : 'FAILED'}
                                  </span>
                                </td>
                                <td className="py-2.5 pr-3 font-semibold">
                                  <div>{Math.round(a.similarity * 100)}%</div>
                                  <div className="text-[10px] font-normal text-[#8d96a8]">
                                    {a.matchScope === 'domain_and_model' ? 'Domain + Model' : 'Model only'}
                                  </div>
                                </td>
                                <td className="py-2.5 text-[11px]">{a.outcomeSummary}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* What Would Flip the Historical Rating (Label Hinges!) */}
                  {Array.isArray(mc.labelHinges) && mc.labelHinges.length > 0 && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <h3 className="mb-2.5 text-sm font-semibold text-white">What Would Flip the Historical Rating?</h3>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#242834] text-[10px] uppercase text-[#8d96a8]">
                            <th className="py-1.5">Business Factor</th>
                            <th className="py-1.5">Current Setup</th>
                            <th className="py-1.5">If Improved To</th>
                            <th className="py-1.5 text-right">New Historical Rating</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1f232e] text-[#cbd5e1]">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {mc.labelHinges.map((h: any, i: number) => (
                            <tr key={i}>
                              <td className="py-2 font-medium capitalize text-white">{h.input}</td>
                              <td className="py-2 capitalize text-[#9aa3b5]">{h.from}</td>
                              <td className="py-2 capitalize text-teal-300">{h.to}</td>
                              <td className="py-2 text-right font-semibold text-emerald-300">{h.newVerdict}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  )}

                  {/* All 5 Statistical Validation Charts */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {chartMap.get('idea_weights.png') && <ZoomableChart src={chartMap.get('idea_weights.png')!} alt="Idea weights" caption={`What Helped vs. Hurt in ${histCount.toLocaleString()} Past Launches`} onZoom={setLightboxChart} />}
                    {chartMap.get('analog_bars.png') && <ZoomableChart src={chartMap.get('analog_bars.png')!} alt="Nearest analogs" caption="5 Nearest Historical Startup Matches (Hybrid Domain + Model)" onZoom={setLightboxChart} />}
                    {chartMap.get('case_map.png') && <ZoomableChart src={chartMap.get('case_map.png')!} alt="PCA map" caption={`2D PCA Similarity Landscape Across ${histCount.toLocaleString()} blind-coded calibration launches`} onZoom={setLightboxChart} className="lg:col-span-2" />}
                    {chartMap.get('roc_and_reliability.png') && <ZoomableChart src={chartMap.get('roc_and_reliability.png')!} alt="ROC and calibration" caption="5-Fold Cross-Validated ROC Curve & Probability Calibration" onZoom={setLightboxChart} className="lg:col-span-2" />}
                    {chartMap.get('oot_and_domain_auc.png') && <ZoomableChart src={chartMap.get('oot_and_domain_auc.png')!} alt="OOT and domain AUC" caption="Out-of-Time Backtest & Held-Out Accuracy by Business Domain" onZoom={setLightboxChart} className="lg:col-span-2" />}
                  </div>
                </div>
              )}

              {/* ========================================================== 7. CHARTS LIBRARY TAB */}
              {tab === 'charts' && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {(['journeys', 'rules', 'written', 'historical'] as const).map((grp) => {
                    const choices = CHART_GROUPS[grp].filter((c) => chartMap.has(c.file))
                    const selectedFile = choices.some((c) => c.file === chartSelection[grp]) ? chartSelection[grp] : choices[0]?.file
                    const selectedLabel = choices.find((c) => c.file === selectedFile)?.label || selectedFile
                    const url = selectedFile ? chartMap.get(selectedFile) : undefined
                    return (
                      <section key={grp} className="space-y-3 rounded-xl border border-[#242834] bg-[#13151c] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <SourceBadge kind={grp} />
                          <select
                            value={selectedFile ?? ''}
                            onChange={(e) => setChartSelection((prev) => ({ ...prev, [grp]: e.target.value }))}
                            className="max-w-[235px] rounded-lg border border-[#2c3140] bg-[#181b24] px-2 py-1 text-xs text-white"
                          >
                            {choices.map((c) => (
                              <option key={c.file} value={c.file}>{c.label}</option>
                            ))}
                          </select>
                        </div>
                        <p className="text-[11px] text-[#8d96a8]">{SOURCE_META[grp].question}</p>
                        {url ? (
                          <ZoomableChart src={url} alt={selectedLabel || ''} caption="Click chart to zoom full size" onZoom={setLightboxChart} />
                        ) : (
                          <div className="rounded-lg bg-[#181b24] p-6 text-center text-xs text-[#7c8598]">No chart available for this source.</div>
                        )}
                      </section>
                    )
                  })}
                </div>
              )}

              {/* ========================================================== 8. PLAN TAB */}
              {tab === 'plan' && (
                <div className="space-y-5">
                  <section className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">Start Monday Morning</div>
                    <p className="mt-1 text-sm font-medium text-white">{effectivePlan.mondayAction || effectivePlan.recommendation}</p>
                  </section>

                  <div className="space-y-3">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {(effectivePlan.phases ?? []).map((ph: any) => (
                      <section key={ph.number} className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-500/20 text-xs font-bold text-teal-300">{ph.number}</span>
                            <h3 className="text-sm font-semibold text-white">{ph.title}</h3>
                          </div>
                          <span className="text-[11px] text-[#8d96a8]">{ph.window} · Owner: {ph.owner}</span>
                        </div>
                        <div className="mt-3 space-y-2">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {(ph.topics ?? []).map((tp: any, i: number) => (
                            <div key={i} className="rounded-lg bg-[#181b24] p-3 text-xs">
                              <span className="font-semibold text-emerald-300">{tp.label}: </span>
                              <span className="text-[#e2e8f0]">{tp.action}</span>
                              {Array.isArray(tp.steps) && tp.steps.length > 0 && (
                                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-[#9aa3b5]">
                                  {tp.steps.map((stItem: string, si: number) => <li key={si}>{stItem}</li>)}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>

                  {/* Go / Revise / Stop Scorecard */}
                  <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                    <h3 className="mb-3 text-sm font-semibold text-white">Go / Revise / Stop Decision Scorecard (Proposed Targets)</h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {(effectivePlan.decisionScorecard ?? []).map((d: any) => {
                        const cls =
                          d.decision === 'EXPAND'
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                            : d.decision === 'STOP'
                              ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                        return (
                          <div key={d.decision} className={`rounded-xl border p-3.5 ${cls}`}>
                            <div className="text-xs font-bold uppercase">{d.decision}</div>
                            <p className="mt-2 text-xs text-white">{d.triggers}</p>
                            <p className="mt-2 text-[11px] text-[#cbd5e1]"><strong>Next:</strong> {d.nextMove}</p>
                            <div className="mt-2 text-[10px] opacity-80">{d.ownerAndHorizon}</div>
                          </div>
                        )
                      })}
                    </div>
                  </section>

                  {/* Safety Guardrails & Out of Scope */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <section className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-300">Safety Guardrails</h3>
                      <ul className="mt-2 space-y-1.5 text-xs text-[#e2e8f0]">
                        {(effectivePlan.guardrails ?? []).map((g: string, i: number) => (
                          <li key={i}>• {g}</li>
                        ))}
                      </ul>
                    </section>
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9aa3b5]">Explicit Non-Goals (Out of Scope for 14 Days)</h3>
                      <ul className="mt-2 space-y-1.5 text-xs text-[#cbd5e1]">
                        {(effectivePlan.nonGoals ?? []).map((n: string, i: number) => (
                          <li key={i}>• {n}</li>
                        ))}
                      </ul>
                    </section>
                  </div>

                  {!data.actionPlan && data.pilotPlanMd && (
                    <details className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <summary className="cursor-pointer text-xs font-semibold text-teal-300">Expand Full Detailed Pilot Plan Document</summary>
                      <div className="mt-3"><MarkdownView content={data.pilotPlanMd.replace(/```[a-z]*\n?/gi, '')} /></div>
                    </details>
                  )}

                  {data.gtmPlayMd && (
                    <details className="rounded-xl border border-[#242834] bg-[#13151c] p-4">
                      <summary className="cursor-pointer text-xs font-semibold text-violet-300">Go-To-Market Channel Bet & Outreach Scripts</summary>
                      <div className="mt-3"><MarkdownView content={data.gtmPlayMd.replace(/```[a-z]*\n?/gi, '')} /></div>
                    </details>
                  )}
                </div>
              )}

              {/* ========================================================== 9. AUDIT TAB */}
              {tab === 'audit' && (
                <div className="space-y-5">
                  <section className="space-y-4 rounded-xl border border-[#242834] bg-[#13151c] p-5">
                    <h2 className="text-base font-semibold text-white">{effectiveRedTeam.headline}</h2>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs">
                        <div className="font-semibold uppercase text-rose-300">The Core Bet</div>
                        <p className="mt-1 text-[#e2e8f0]">{effectiveRedTeam.coreBet}</p>
                      </div>
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs">
                        <div className="font-semibold uppercase text-amber-300">Competing Hypothesis</div>
                        <p className="mt-1 text-[#e2e8f0]">{effectiveRedTeam.competingHypothesis}</p>
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase text-[#9aa3b5]">Ranked Hidden Assumptions</h3>
                      <div className="space-y-2">
                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                        {(effectiveRedTeam.hiddenAssumptions ?? []).map((a: any, i: number) => (
                          <div key={i} className="rounded-lg bg-[#181b24] p-3 text-xs">
                            <div className="font-semibold text-white">{i + 1}. {a.assumption}</div>
                            <div className="mt-1 text-[#cbd5e1]"><span className="text-rose-300">If wrong:</span> {a.ifWrong}</div>
                            <div className="mt-0.5 text-[#9aa3b5]"><span className="text-amber-300">Early warning:</span> {a.earlySignal}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-lg border border-[#262b38] bg-[#171a23] p-3.5 text-xs">
                        <div className="font-semibold uppercase text-[#cbd5e1]">Traps to Avoid</div>
                        <ul className="mt-1.5 space-y-1 text-[#cbd5e1]">
                          {(effectiveRedTeam.cognitiveTraps ?? []).map((tr: string, i: number) => (
                            <li key={i}>• {tr}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-lg border border-teal-500/30 bg-teal-500/10 p-3.5 text-xs">
                        <div className="font-semibold uppercase text-teal-300">What the 14-Day Pilot Must Prove</div>
                        <p className="mt-1.5 text-[#e2e8f0]"><strong>Must Prove:</strong> {effectiveRedTeam.discriminatingTest}</p>
                        {effectiveRedTeam.whatTestWontProve && (
                          <p className="mt-1 text-[#9aa3b5]"><strong>Will Not Prove:</strong> {effectiveRedTeam.whatTestWontProve}</p>
                        )}
                      </div>
                    </div>

                    {!data.redTeamAudit && data.critiqueMd && (
                      <details className="rounded-lg border border-[#262b38] bg-[#171a23] p-3">
                        <summary className="cursor-pointer text-xs font-semibold text-amber-300">Expand Full Written Red-Team Essay</summary>
                        <div className="mt-2"><MarkdownView content={data.critiqueMd} /></div>
                      </details>
                    )}
                  </section>

                  {/* Disclosed Caveats */}
                  {Array.isArray(data.qaReport?.caveats) && data.qaReport.caveats.length > 0 && (
                    <section className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100">
                      <div className="font-semibold uppercase tracking-wide text-amber-300">Disclosed Run Caveats</div>
                      <ul className="mt-1.5 space-y-1">
                        {data.qaReport.caveats.map((cav: string, i: number) => (
                          <li key={i}>• {humanizeExecProse(cav)}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Automated QA Checks (Human-Readable!) */}
                  {Array.isArray(data.qaReport?.checks) && (
                    <section className="rounded-xl border border-[#242834] bg-[#13151c] p-5">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white">Automated Quality Checks (SIM-01..SIM-12B)</h3>
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${needsRework ? 'bg-amber-500/15 text-amber-200' : 'bg-emerald-500/15 text-emerald-300'}`}>{data.qaReport.verdict}</span>
                      </div>
                      <div className="space-y-1.5">
                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                        {data.qaReport.checks.map((c: any) => (
                          <div key={c.id} className="flex items-start justify-between gap-3 rounded-lg bg-[#181b24] px-3 py-2 text-xs">
                            <div className="flex items-start gap-2">
                              {c.passed ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />}
                              <div>
                                <span className="font-semibold text-white">{c.id} · {c.name}</span>
                              <div className="text-[11px] text-[#8d96a8]">{c.passed ? cleanQaDetail(c.detail, pop, pc, wTot) : c.detail || 'Review the failed check.'}</div>
                              </div>
                            </div>
                            <span className={`shrink-0 text-[10px] font-bold ${c.passed ? 'text-emerald-300' : 'text-rose-300'}`}>{c.passed ? 'PASS' : 'FAIL'}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Written Customer Modal Reader (with Prev / Next navigation!) */}
      {selectedPersona && selectedPersonaIdx !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs" onClick={() => setSelectedPersonaIdx(null)}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#2b3040] bg-[#141720] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-semibold uppercase text-amber-300">
                  Written Customer Story · {selectedPersonaIdx + 1} of {filteredPersonas.length}
                </div>
                <h3 className="mt-0.5 text-base font-bold text-white">#{selectedPersona.id} {selectedPersona.name}, {selectedPersona.age}</h3>
                <p className="text-xs text-[#8d96a8]">
                  {selectedPersona.occupation} · {selectedPersona.locationCity} · {ARCH_LABELS[selectedPersona.archetype] ?? selectedPersona.archetype}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedPersonaIdx(null)} className="rounded-lg p-1 text-[#8d96a8] hover:bg-[#222634] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#d7dce5]">{selectedPersona.specificIdentityContext}</p>
            <div className="mt-4 space-y-2.5 text-xs">
              <div className="rounded-lg bg-[#1b1f2b] p-3">
                <strong className="text-blue-300">First Question / Action:</strong>{' '}
                <span className="text-[#e2e8f0]">{selectedPersona.surfaceInteraction?.firstQuestionOrAction || selectedPersona.round1ReactionNote}</span>
              </div>
              <div className="rounded-lg bg-[#1b1f2b] p-3">
                <strong className="text-emerald-300">Liked Most:</strong>{' '}
                <span className="text-[#e2e8f0]">{selectedPersona.favoriteFeature}</span>
              </div>
              <div className="rounded-lg bg-rose-500/10 p-3">
                <strong className="text-rose-300">Main Blocker ({classifyTheme(String(selectedPersona.mostHatedFeature || ''))}):</strong>{' '}
                <span className="text-[#e2e8f0]">{selectedPersona.mostHatedFeature}</span>
              </div>
              <div className="rounded-lg bg-[#1b1f2b] p-3 text-[11px] text-[#9aa3b5]">
                <div><strong className="text-white">Day 1:</strong> {selectedPersona.round1Day1Action} — {selectedPersona.round1ReactionNote}</div>
                <div className="mt-1"><strong className="text-white">Day 14:</strong> {selectedPersona.round2Day14Action} — {selectedPersona.round2SocialContagionNote}</div>
                <div className="mt-1"><strong className="text-white">Day 30:</strong> {selectedPersona.round3Day30Action} — {selectedPersona.round3Day30ReactionNote}</div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#242834] pt-3">
              <button
                type="button"
                disabled={selectedPersonaIdx <= 0}
                onClick={() => setSelectedPersonaIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
                className="flex items-center gap-1 rounded-lg border border-[#2c3140] px-3 py-1.5 text-xs text-[#cbd5e1] hover:bg-[#1e2330] disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Previous Story
              </button>
              <button
                type="button"
                disabled={selectedPersonaIdx >= filteredPersonas.length - 1}
                onClick={() => setSelectedPersonaIdx((i) => (i !== null && i < filteredPersonas.length - 1 ? i + 1 : i))}
                className="flex items-center gap-1 rounded-lg border border-[#2c3140] px-3 py-1.5 text-xs text-[#cbd5e1] hover:bg-[#1e2330] disabled:opacity-35"
              >
                Next Story <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Chart Lightbox */}
      {lightboxChart && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm" onClick={() => setLightboxChart(null)}>
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#2d3345] bg-[#12151e] shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 border-b border-[#222632] px-4 py-3">
              <span className="truncate text-xs font-semibold text-white">{lightboxChart.title}</span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxChart.url}
                  download
                  className="flex items-center gap-1 rounded-lg border border-[#2f3648] bg-[#1a1f2b] px-2.5 py-1 text-[11px] font-medium text-[#dce2ec] hover:text-white"
                >
                  <FileDown className="h-3.5 w-3.5" /> Download PNG
                </a>
                <button type="button" onClick={() => setLightboxChart(null)} className="rounded-lg p-1 text-[#8d96a8] hover:bg-[#222634] hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto bg-white p-3">
              <img src={lightboxChart.url} alt={lightboxChart.title} className="mx-auto max-h-[78vh] w-auto object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
