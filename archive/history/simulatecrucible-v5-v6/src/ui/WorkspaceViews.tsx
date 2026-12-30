import { useMemo } from 'react'
import { studyReport } from '../core/adaptive-study'
import type { RunRecord } from '../core/types'
import { SOURCES, type SourceKind } from './workspace-sources'
import { PopulationPanel } from './PopulationPanel'
import { RunSampleGuide } from './RunSampleGuide'
import { reviewStudyGeography } from '../core/study-geography'

export type WorkspaceTab = 'overview' | 'summary' | 'customers' | 'traction' | 'experiments' | 'validation' | 'charts' | 'plan' | 'audit' | 'chat'
const percent = (v: number | null) => v === null ? '—' : `${(v * 100).toFixed(1)}%`
const destinations: Record<SourceKind, WorkspaceTab> = { rules: 'charts', journeys: 'traction', written: 'customers', historical: 'validation', experiment: 'experiments', real: 'validation' }
const icons: Record<SourceKind, React.ReactNode> = {
  rules: <><circle cx="12" cy="12" r="8"/><path d="M12 4v4M12 16v4M4 12h4M16 12h4M8.5 8.5l2.2 2.2M13.3 13.3l2.2 2.2"/><circle cx="12" cy="12" r="2" fill="currentColor"/></>,
  journeys: <><circle cx="5" cy="5" r="2.5"/><path d="M7.5 5H16a3.5 3.5 0 0 1 0 7H8a3.5 3.5 0 0 0 0 7h12m-3.5-3.5L20 19l-3.5 3.5"/></>,
  written: <><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></>,
  historical: <><path d="M4 19h16M6 16V9h3v7M11 16V5h3v11M16 16v-5h3v5"/></>,
  experiment: <><path d="M5 20l5-8V4m-3 3 3-3 3 3M10 12l8 8m-4-1 4 1-1-4"/></>,
  real: <><path d="M5 3h14v18H5zM8 12l3 3 5-7"/></>,
}
export function SourceIcon({ kind }: { kind: SourceKind }) {
  return <span className={`source-icon source-${kind}`} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icons[kind]}</svg></span>
}
export function SourceBadge({ kind }: { kind: SourceKind }) {
  return <span className={`source-badge source-${kind}`}>{SOURCES[kind].label}</span>
}

const introductions: Record<WorkspaceTab, { title: string; text: string; sources: SourceKind[] }> = {
  overview: { title: 'Overview', text: 'Review the main finding and compare the two simulations.', sources: [] },
  summary: { title: 'Run summary', text: 'Review the findings and next test, or save a PDF to share.', sources: [] },
  customers: { title: 'Customer library', text: 'Inspect individual synthetic profiles and written stories. Each collection has its own purpose and population.', sources: ['journeys', 'rules', 'written'] },
  traction: { title: 'Customer behavior', text: 'Review the idea-specific population, journey assumptions, outcome definitions and simulated paths.', sources: ['journeys'] },
  experiments: { title: 'Experiments', text: 'Compare two modeled variants using paired synthetic profiles. A real A/B test requires actual participants and recorded outcomes.', sources: ['experiment'] },
  validation: { title: 'Validation', text: 'Review historical model performance, internal study checks and any confirmed user-supplied evidence as separate checks.', sources: ['historical', 'journeys', 'real'] },
  charts: { title: 'Chart library', text: 'Browse every available chart in one place. The source label tells you which data the chart uses.', sources: ['journeys', 'rules', 'written', 'historical'] },
  plan: { title: 'Action plan', text: 'Use the recommendations to design a real-world test. Plans and suggested actions are advice.', sources: [] },
  audit: { title: 'Audit', text: 'Review what the run supports, what remains uncertain, and which next decisions follow from the saved evidence.', sources: [] },
  chat: { title: 'Harness Chat', text: 'Read the discussion copied from Harness, starting with intake. Continue typing in Harness.', sources: [] },
}

export function BehaviorComparison({ run, compact = false }: { run: RunRecord; compact?: boolean }) {
  const report = useMemo(() => run.adaptiveStudy ? studyReport(run.adaptiveStudy) : null, [run.adaptiveStudy])
  const b = run.result.behavior
  const rules = [
    { label: `Active at day ${b?.horizon ?? run.settings.days} · median`, share: run.result.final.p50 },
    ...(b ? [
      { label: 'Reached among all profiles · mean', share: b.reachedShare },
      { label: 'Tried among reached · mean', share: b.reached ? b.triedAmongReached : null },
      ...(!compact ? [
        { label: 'Active among reached · mean', share: b.reached ? b.activeAmongReached : null },
        { label: 'Stopped or left among triers · mean', share: b.tried ? b.stoppedAmongTried : null },
      ] : []),
    ] : []),
  ]
  const allJourneys = report?.results?.metrics ?? []
  const keyJourneys = allJourneys.filter(m => ['openedShare', 'resolvedShare', 'returnShare'].includes(m.id))
  const journeys = compact ? (keyJourneys.length === 3 ? keyJourneys : allJourneys.slice(0, 3)) : allJourneys
  return <section className="workspace-comparison"><div className="workspace-section-title"><div><p className="workspace-kicker">Behavior results</p><h2>Two views of behavior</h2></div></div>
    <div className="paired-views"><section className="paired-view"><div className="source-card-head"><SourceIcon kind="rules"/><SourceBadge kind="rules"/></div>
      <p className="pair-description">Generic states at calendar day {b?.horizon ?? run.settings.days}. Active means using or paying.</p>
      <div className="outcome-list">{rules.map(m => <div key={m.label}><span>{m.label}</span><strong>{percent(m.share)}</strong><i><b style={{ width: `${(m.share ?? 0) * 100}%` }}/></i></div>)}</div>
      <p className="caveat">Across seeds, p10–p90 · {percent(run.result.final.p10)}–{percent(run.result.final.p90)}.</p>
      {!b && <p className="muted">Median across seeds. Reached and tried breakdowns were not saved for this run.</p>}
    </section><section className="paired-view"><div className="source-card-head"><SourceIcon kind="journeys"/><SourceBadge kind="journeys"/></div>
      <p className="pair-description">{run.adaptiveStudy ? `${run.adaptiveStudy.plan.window.label} · idea-specific outcome definitions` : 'Idea-specific outcomes require a reviewed journey study.'}</p>
      <div className="outcome-list journey-outcomes">{journeys.map(m => <div key={m.id}><span>{m.label}<small>{m.count} of {m.denominator} eligible</small></span><strong>{percent(m.share)}</strong><i><b style={{ width: `${(m.share ?? 0) * 100}%` }}/></i></div>)}</div>
      {!journeys.length && <p className="unavailable-view">No completed journey results yet.</p>}
    </section></div>
  </section>
}
export function WorkspaceIntro({ tab, children }: { tab: WorkspaceTab; children?: React.ReactNode }) {
  const intro = introductions[tab]
  return <header className="view-intro print-hide"><div><h2>{intro.title}</h2><p>{intro.text}</p></div>
    {children}
    {intro.sources.length > 0 && <div className="source-tags">{intro.sources.map(s => <SourceBadge key={s} kind={s}/>)}</div>}
  </header>
}

export function WorkspaceOverview({ run, navigate, summary = false, children, onChanged }: { run: RunRecord; navigate: (tab: WorkspaceTab) => void; summary?: boolean; children?: React.ReactNode; onChanged?: () => Promise<void> }) {
  const report = useMemo(() => run.adaptiveStudy ? studyReport(run.adaptiveStudy) : null, [run.adaptiveStudy])
  const geographyReview = run.adaptiveStudy ? reviewStudyGeography(run.brief, run.adaptiveStudy.plan.geography) : null
  const metric = report?.results?.metrics[0]
  const confirmed = (run.realworld?.extractions ?? []).filter(e => run.realworld?.confirmations.some(c => c.evidenceId === e.id && c.approval === 'explicit_user_approval'))
  const evidenceCount = confirmed.reduce((n, e) => n + e.items.length, 0)
  const comparisons = run.syntheticComparisons?.length ?? 0
  const cards: Array<{ kind: SourceKind; value: string; detail: string; action: string }> = [
    { kind: 'rules', value: percent(run.result.final.p50), detail: `Median active at day ${run.settings.days} across ${run.settings.seeds} seeds. Range ${percent(run.result.final.p10)}–${percent(run.result.final.p90)}.`, action: 'Explore rules charts' },
    { kind: 'journeys', value: metric ? percent(metric.share) : 'Not simulated', detail: metric ? `${metric.label} · ${metric.count} of ${metric.denominator} eligible profiles.` : run.adaptiveStudy ? `Study ${run.adaptiveStudy.status}. Review the assumptions to continue.` : 'No idea-specific journey study is saved for this run.', action: metric ? 'Explore journeys' : 'Review study setup' },
    { kind: 'written', value: `${run.personas.length} stories`, detail: 'Fictional customer accounts with scripted reactions at days 1, 14 and 30.', action: 'Explore customer stories' },
    { kind: 'historical', value: `${run.quant.calibration.cases} reference launches`, detail: `Fitted score ${(run.quant.probability.p * 100).toFixed(0)}/100. ${run.quant.analogs.length} nearby launches selected for this idea.`, action: 'Review historical checks' },
    { kind: 'experiment', value: `${comparisons} saved`, detail: 'Paired synthetic A/B comparisons show the effect of changing a modeled assumption.', action: 'Open experiments' },
    { kind: 'real', value: `${evidenceCount} confirmed items`, detail: 'User-supplied observations, survey intent and qualitative feedback are reviewed separately.', action: 'Review evidence' },
  ]
  return <div className="workspace-overview">
    {!summary && <section className="card overview-finding">
      <h2>{run.audit?.headline || 'Run overview'}</h2>
      <div className="hero-meta">
        <span>{run.brief.region || 'Region unspecified'}{run.adaptiveStudy && ` (${run.adaptiveStudy.plan.geography.scope} scope)`}</span>
        <span>{run.settings.days}-day rules window</span>
        <span>{run.adaptiveStudy?.status === 'complete' ? 'Journey study complete' : 'Journey study pending'}</span>
      </div>
      <div className="finding-actions print-hide">
        <button className="primary" onClick={() => navigate('summary')}>Run summary</button>
        <button className="ghost" onClick={() => navigate('plan')}>View action plan</button>
        <button className="ghost" onClick={() => navigate('audit')}>Read audit</button>
      </div>
    </section>}
    <RunSampleGuide run={run}/>
    {summary && geographyReview && geographyReview.status !== 'aligned' && <section className="workspace-note">
      <strong>{geographyReview.status === 'mismatch' ? 'Geography mismatch' : 'Geography details to confirm'}</strong>{[...geographyReview.issues, ...geographyReview.notes].map(note => <p key={note}>{note}</p>)}
    </section>}
    {summary && run.adaptiveStudy && <PopulationPanel study={run.adaptiveStudy} runId={run.id} compact onChanged={onChanged} onExplore={() => navigate('traction')}><BehaviorComparison run={run} compact/></PopulationPanel>}
    {summary && !run.adaptiveStudy && <section className="population-card"><h3>Customer population</h3>
      <p className="population-description">This run has no saved journey population. Prepare a study to define its target and geography.</p>
      <button className="ghost print-hide" onClick={() => navigate('traction')}>Open customer behavior →</button>
    </section>}
    {summary && !run.adaptiveStudy && <BehaviorComparison run={run}/>}
    {children}
    <div className="workspace-section-title"><div><p className="workspace-kicker">Source guide</p><h2>What each result means</h2></div>
    </div>
    <div className="source-list">{cards.map(c => <section className={`source-card source-${c.kind}`} key={c.kind}>
      <div><div className="source-card-head"><SourceIcon kind={c.kind}/><SourceBadge kind={c.kind}/></div><h3>{c.value}</h3></div>
      <div><p className="source-question">{SOURCES[c.kind].question}</p><p>{c.detail}</p>
      <p className="source-detail">{SOURCES[c.kind].meaning}</p></div>
      <button className="source-action" onClick={() => navigate(destinations[c.kind])}>{c.action} <span aria-hidden="true">→</span></button>
    </section>)}</div>
    <section className="workspace-note"><strong>Reading the numbers</strong><p>Rules activity, journey outcomes, written stories and historical rankings use different definitions. Compare like-for-like outcomes and denominators. Real customer behavior requires observed records.</p>
      {summary && <button className="ghost print-hide" onClick={() => navigate('plan')}>Open action plan →</button>}
    </section>
  </div>
}

export function EvidencePanel({ run }: { run: RunRecord }) {
  const all = run.realworld?.extractions ?? []
  const confirmed = all.filter(e => run.realworld?.confirmations.some(c => c.evidenceId === e.id && c.approval === 'explicit_user_approval'))
  return <section className="card evidence-panel"><div className="source-card-head"><SourceIcon kind="real"/><SourceBadge kind="real"/></div>
    <h3>Recorded evidence</h3><p className="caveat">Confirmed user-supplied extractions are not independently verified. Observed behavior, survey intent and qualitative feedback have different meanings.</p>
    {!confirmed.length && <p>No confirmed evidence is saved for this run.{all.length ? ` ${all.length} document(s) await confirmation.` : ''}</p>}
    {confirmed.flatMap(e => e.items.map((item, n) => <article className="observation" key={`${e.id}.${n}`}>
      <h4>{item.kind === 'observed' ? 'Observed behavior' : item.kind === 'survey_intent' ? 'Survey intent' : 'Qualitative feedback'} · {item.metric}</h4>
      <blockquote>{item.quote}</blockquote>
      {item.kind === 'observed' && item.numerator !== undefined && item.denominator !== undefined && <p>Reported count {item.numerator} of {item.denominator}</p>}
      <p className="caveat">{[item.day !== undefined ? `Day ${item.day}` : null, item.activeDefinition, item.cohort].filter(Boolean).join(' · ')}</p>
      <p className="caveat">Source {e.document.name} · {item.locator}</p>
    </article>))}
  </section>
}
