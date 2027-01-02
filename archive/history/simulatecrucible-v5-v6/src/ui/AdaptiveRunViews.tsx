import { useEffect, useState } from 'react'
import { api, type StudyView } from './api'
import { AdaptiveCustomerList } from './AdaptiveStudyView'
import { ActionPlanView } from './ActionPlanView'
import { ChartCard } from './Chart'
import { SavePdf } from './SavePdf'
import type { ChartResult } from '../charts/spec'
import type { RunRecord } from '../core/types'

type View = 'overview' | 'summary' | 'customers' | 'validation' | 'charts' | 'plan' | 'audit' | 'chat'
type ChartSpec = { type: string; title?: string; options?: Record<string, unknown> }
const percent = (v: number | null) => v === null ? '—' : `${(v * 100).toFixed(1)}%`

function StudyChart({ runId, revision, spec, height = 300 }: { runId: string; revision: string; spec: ChartSpec; height?: number }) {
  const [chart, setChart] = useState<ChartResult | null>(null)
  const [error, setError] = useState('')
  const key = JSON.stringify(spec)
  useEffect(() => {
    let live = true
    setChart(null); setError('')
    api.chart(runId, spec).then(c => { if (live) setChart(c) }).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [runId, revision, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!chart) return <section className="card chart-placeholder">{error || 'Loading chart…'}</section>
  return <ChartCard chart={chart} height={height} />
}

function MetricCards({ view }: { view: StudyView }) {
  const all = view.report.results?.metrics ?? []
  const preferred = ['resolvedShare', 'handoffShare', 'openedShare', 'inquiryShare']
  const metrics = preferred.every(id => all.some(m => m.id === id)) ? preferred.map(id => all.find(m => m.id === id)!) : all.slice(0, 4)
  return <div className="study-metrics">{metrics.map(m => <section className="study-metric" key={m.id}>
    <div className="metric-top"><span className="metric-dot" /><span>Modeled outcome</span></div>
    <h3>{m.label}</h3><strong>{percent(m.share)}</strong>
    <div className="metric-track" aria-hidden="true"><span style={{ width: `${(m.share ?? 0) * 100}%` }} /></div>
    <p>{m.count} of {m.denominator} eligible profiles</p>
  </section>)}</div>
}

function StudyHero({ run, view, navigate }: { run: RunRecord; view: StudyView; navigate: (t: View | 'traction') => void }) {
  const { study, report } = view
  return <section className="study-hero">
    <div className="hero-content"><p className="hero-kicker">Customer behavior</p>
      <h2>{run.brief.ideaName} journey overview</h2>
      <p className="hero-description">{study.plan.target}</p>
      <div className="hero-tags"><span>{report.population.size} synthetic profiles</span><span>{study.plan.window.days}-day window</span><span>{study.plan.geography.scope}</span></div>
      <div className="hero-actions"><button onClick={() => navigate('traction')}>Explore journeys <span aria-hidden="true">↗</span></button>
        <button className="hero-secondary" onClick={() => navigate('charts')}>View charts</button></div>
    </div>
  </section>
}

function ChartGrid({ run, specs }: { run: RunRecord; specs: ChartSpec[] }) {
  return <div className="study-chart-grid">{specs.map(s => <div className={s.type === 'study_paths' ? 'chart-wide' : ''} key={JSON.stringify(s)}>
    <StudyChart runId={run.id} revision={run.updatedAt} spec={s} height={s.type === 'study_paths' ? 390 : 300} />
  </div>)}</div>
}

function TileIcon({ type }: { type: string }) {
  const glyphs: Record<string, React.ReactNode> = {
    study_metrics: <><path d="M3 5h17M3 11h12M3 17h8" /><path d="M21 3v4M16 9v4M12 15v4" /></>,
    study_paths: <><path d="M5 11c6 0 5-7 14-7M5 11c6 0 5 7 14 7M5 11h14" /><circle cx="4" cy="11" r="2" /><circle cx="20" cy="4" r="2" /><circle cx="20" cy="11" r="2" /><circle cx="20" cy="18" r="2" /></>,
    study_locations: <><path d="M12 20s-6-6-6-11a6 6 0 1 1 12 0c0 5-6 11-6 11Z" /><circle cx="12" cy="9" r="2" /></>,
    study_segments: <><path d="M3 19h18M5 16V9h3v7M11 16V4h3v12M17 16V7h3v9" /></>,
    study_channels: <><circle cx="12" cy="11" r="8" /><circle cx="12" cy="11" r="3" /><path d="m12 3 0 5m3 4 5 2m-11 0-3 4" /></>,
    study_timing: <><path d="M3 18h18M4 15l5-5 4 3 7-9" /><circle cx="20" cy="4" r="2" /></>,
    study_topics: <><path d="M4 5h16v11H9l-5 4V5Z M8 9h8M8 12h5" /></>,
  }
  return <span className="tile-icon" aria-hidden="true"><svg viewBox="0 0 24 22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{glyphs[type]}</svg></span>
}

function StudyChecks({ view }: { view: StudyView }) {
  const { study, report } = view
  const ids = new Set(study.profiles.map(p => p.id)), nodes = new Set(study.plan.nodes.map(n => n.id))
  const checks = [
    ['Profile coverage', study.journeys.length === ids.size && new Set(study.journeys.map(j => j.profileId)).size === ids.size && study.journeys.every(j => ids.has(j.profileId))],
    ['Journey events match the plan', study.journeys.every(j => j.events.every(e => nodes.has(e)))],
    ['Journeys stay within the window', study.journeys.every(j => j.elapsedDays <= study.plan.window.days)],
    ['Outcome counts fit their denominators', report.results?.metrics.every(m => m.count <= m.denominator) ?? false],
  ] as const
  return <div className="study-section">
    <div className="section-heading"><div><p className="study-eyebrow">Model review</p><h2>Study checks</h2></div></div>
    <div className="check-grid">{checks.map(([label, ok]) => <section className="check-card" key={label}><span className={ok ? 'check-ok' : 'check-fail'}>{ok ? '✓' : '!'}</span><div><h3>{label}</h3><p>{ok ? 'Passed' : 'Review required'}</p></div></section>)}</div>
    <section className="card study-note"><h3>Evidence and limitations</h3><p>{study.plan.populationBasis.note}</p><p>These checks confirm the stored simulation is internally consistent. Real customer outcomes require observed support records.</p>
      <p className="muted">Seed {study.seed} · {report.population.size} profiles · {report.results?.windowEnded ?? 0} journeys ended at the window boundary</p></section>
  </div>
}

function StudyGallery({ run, view, agentChart }: { run: RunRecord; view: StudyView; agentChart: ChartSpec | null }) {
  const [selected, setSelected] = useState('study_metrics')
  const [metric, setMetric] = useState('')
  const [field, setField] = useState('')
  const [charts, setCharts] = useState<Awaited<ReturnType<typeof api.charts>>>([])
  useEffect(() => { let live = true; api.charts(run.id).then(c => { if (live) setCharts(c) }).catch(() => {}); return () => { live = false } }, [run.id, run.updatedAt])
  useEffect(() => {
    if (agentChart?.type.startsWith('study_')) {
      setSelected(agentChart.type)
      setMetric(typeof agentChart.options?.metric === 'string' ? agentChart.options.metric : '')
      setField(typeof agentChart.options?.field === 'string' ? agentChart.options.field : '')
    }
  }, [agentChart])
  const grouped = ['study_locations', 'study_channels', 'study_segments'].includes(selected)
  const options = { ...(grouped && metric ? { metric } : {}), ...(selected === 'study_segments' && field ? { field } : {}) }
  return <div className="study-section"><div className="section-heading"><div><p className="study-eyebrow">Visualization library</p><h2>Study charts</h2></div></div>
    <div className="study-gallery">{charts.filter(c => c.type.startsWith('study_')).map(c => <button key={c.type} disabled={!c.ready} className={`gallery-tile ${selected === c.type ? 'selected' : ''}`} onClick={() => setSelected(c.type)}>
      <TileIcon type={c.type} /><strong>{c.title}</strong><small>{c.ready ? c.question : c.reason}</small>
    </button>)}</div>
    {grouped && <div className="chart-controls"><label>Outcome <select value={metric} onChange={e => setMetric(e.target.value)}><option value="">Default outcome</option>{view.study.plan.metrics.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      {selected === 'study_segments' && <label>Group <select value={field} onChange={e => setField(e.target.value)}><option value="">Default group</option>{view.study.plan.segments.map(s => <option key={s.field} value={s.field}>{s.label}</option>)}</select></label>}</div>}
    {charts.some(c => c.type === selected && c.ready) && <StudyChart runId={run.id} revision={run.updatedAt} spec={{ type: selected, options }} height={410} />}
  </div>
}

export function AdaptiveRunView({ run, tab, navigate, agentChart }: { run: RunRecord; tab: View; navigate: (t: View | 'traction') => void; agentChart: ChartSpec | null }) {
  const [view, setView] = useState<StudyView | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true; setView(null); setError('')
    api.study(run.id).then(v => { if (live) setView(v) }).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [run.id, run.updatedAt])
  if (!view) return <section className="card">{error || 'Loading customer study…'}</section>
  if (view.study.status !== 'complete') return <section className="card"><h3>Study pending</h3><button className="primary" onClick={() => navigate('traction')}>Review assumptions</button></section>
  if (tab === 'overview') return <div className="study-workspace">
    <StudyHero run={run} view={view} navigate={navigate} />
    <div className="section-heading"><div><p className="study-eyebrow">At a glance</p><h2>Modeled outcomes</h2></div><span className="scope-pill">Simulated</span></div>
    <MetricCards view={view} />
    <div className="section-heading"><div><p className="study-eyebrow">Journey analysis</p><h2>Explore the results</h2></div><button className="ghost" onClick={() => navigate('charts')}>All charts →</button></div>
    <ChartGrid run={run} specs={[{ type: 'study_metrics' }, { type: 'study_locations' }, { type: 'study_paths' }, { type: 'study_timing' }, { type: 'study_channels' }]} />
    <p className="study-footnote">Shares use the eligible group for each outcome. All paths and rates reflect the study assumptions.</p>
  </div>
  if (tab === 'summary') return <div className="study-workspace">
    <div className="section-heading"><div><p className="study-eyebrow">Decision brief</p><h2>{run.brief.ideaName} run summary</h2></div><SavePdf title={run.title}/></div>
    <MetricCards view={view} /><ChartGrid run={run} specs={[{ type: 'study_metrics' }, { type: 'study_locations' }]} />
    <section className="card study-note"><h3>Interpretation</h3><p>{view.study.plan.populationBasis.note}</p><p>Review the outcome denominators and validate the support journey with observed customer records.</p>
      <button className="ghost" onClick={() => navigate('plan')}>Open validation plan →</button></section>
  </div>
  if (tab === 'customers') return <div className="study-workspace">
    <div className="section-heading"><div><p className="study-eyebrow">Population</p><h2>Customer profiles</h2></div></div>
    <ChartGrid run={run} specs={[{ type: 'study_segments' }, { type: 'study_channels' }]} />
    <AdaptiveCustomerList study={view.study} />
  </div>
  if (tab === 'validation') return <StudyChecks view={view} />
  if (tab === 'charts') return <StudyGallery run={run} view={view} agentChart={agentChart} />
  if (tab === 'plan') return <ActionPlanView run={run} onSummary={() => navigate('summary')} />
  return <div className="study-section"><div className="section-heading"><div><p className="study-eyebrow">Study record</p><h2>Assumptions and findings</h2></div></div>
    <section className="card study-note"><h3>Population and method</h3><p>{view.study.plan.populationBasis.note}</p><p>{view.study.plan.surface.description}</p><p className="muted">Seed {view.study.seed} · {view.study.plan.window.label}</p></section>
    <ChartGrid run={run} specs={[{ type: 'study_topics' }, { type: 'study_paths' }]} />
    <section className="card study-note"><h3>Hypotheses from simulated paths</h3>{view.report.results?.hypotheses.map(h => <p key={h.label}>{h.label} · {h.count}</p>)}<p className="muted">These hypotheses need confirmation with customers.</p></section>
  </div>
}
