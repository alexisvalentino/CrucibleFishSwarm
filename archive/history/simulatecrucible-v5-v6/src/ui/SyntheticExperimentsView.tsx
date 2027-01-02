import { useEffect, useState } from 'react'
import { api } from './api'
import type { RunRecord } from '../core/types'
import type { SyntheticComparison, SyntheticComparisonInput } from '../core/synthetic-comparison'
import { StudyPlanZ } from '../core/adaptive-study'

const share = (v: number | null) => v === null ? '—' : `${(v * 100).toFixed(1)}%`
const points = (v: number | null) => v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)} pts`

type Locations = SyntheticComparisonInput['plan']['geography']['locations']
export function editedLocations(saved: Locations, text: string) {
  if (text === saved.map(l => l.name).join(', ')) return saved
  const names = text.split(',').map(name => name.trim())
  if (names.length > 100 || names.some(n => !n || n.length > 180) || new Set(names.map(n => n.toLowerCase())).size !== names.length) return null
  return names.length === saved.length && names.every((n, i) => n === saved[i].name)
    ? saved : names.map(name => ({ name, weight: 1 }))
}

function ComparisonResult({ result }: { result: SyntheticComparison }) {
  const primary = result.metrics.find(m => m.id === result.spec.primaryMetric)!
  return <section className="card comparison-result">
    <div className="section-heading"><div><p className="study-eyebrow">Synthetic comparison</p><h3>{result.spec.label}</h3></div><span className="scope-pill">{result.profiles} paired profiles</span></div>
    <p className="muted">{new Date(result.createdAt).toLocaleString()} · Seed {result.spec.seed}</p>
    <div className="comparison-highlight"><div><span>Primary outcome</span><h3>{primary.label}</h3></div><strong>{points(primary.changePoints)}</strong></div>
    <div className="comparison-bars">
      {[{ label: 'A · Current assumptions', value: primary.a.share, count: primary.a.count, n: primary.a.denominator }, { label: `B · ${result.spec.variantLabel}`, value: primary.b.share, count: primary.b.count, n: primary.b.denominator }].map((v, i) =>
        <div className={`comparison-bar tone-${i ? 'teal' : 'blue'}`} key={v.label}><div><span>{v.label}</span><strong>{share(v.value)}</strong></div>
          <div className="metric-track"><span style={{ width: `${(v.value ?? 0) * 100}%` }} /></div><small>{v.count} / {v.n} eligible</small></div>)}
    </div>
    <p className="caveat">Primary difference resampling range {points(result.interval.low)} to {points(result.interval.high)}. This describes variation across paired synthetic profiles and excludes uncertainty in the assumptions.</p>
    <details className="disclosure"><summary>All outcomes and assumptions</summary>
      <div className="table-scroll"><table><thead><tr><th>Outcome</th><th>A</th><th>B</th><th>Difference</th></tr></thead><tbody>{result.metrics.map(m =>
        <tr key={m.id}><td>{m.label}</td><td>{share(m.a.share)} ({m.a.count}/{m.a.denominator})</td><td>{share(m.b.share)} ({m.b.count}/{m.b.denominator})</td><td>{points(m.changePoints)}</td></tr>)}</tbody></table></div>
      <p>Changed transition {result.transition.from} → {result.transition.to}. Relative weight multiplier {result.spec.multiplier}. {result.affectedEligible} profiles reached this choice with competing eligible paths in A.</p>
      <p>{result.method}</p><p>{result.spec.plan.populationBasis.note}</p>
      <pre className="plan-json">{JSON.stringify(result.spec.plan, null, 2)}</pre>
    </details>
  </section>
}

export function SyntheticExperimentsView({ run, onChanged }: { run: RunRecord; onChanged: () => Promise<void> }) {
  const [spec, setSpec] = useState<SyntheticComparisonInput | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [planText, setPlanText] = useState('')
  const [notice, setNotice] = useState('')
  const [geographyText, setGeographyText] = useState('')
  useEffect(() => {
    let live = true; setSpec(null); setError(''); setNotice(''); setEditing(false); setGeographyText('')
    api.comparisonTemplate(run.id).then(s => { if (live) { setSpec(s); setGeographyText(s.plan.geography.locations.map(l => l.name).join(', ')) } }).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [run.id])
  const change = (patch: Partial<SyntheticComparisonInput>) => setSpec(s => s ? { ...s, ...patch } : s)
  const locations = spec && editedLocations(spec.plan.geography.locations, geographyText)
  const reviewedPlan = spec && locations && { ...spec.plan, geography: {
    scope: spec.plan.geography.scope, locations,
    place: locations === spec.plan.geography.locations ? spec.plan.geography.place : locations.length === 1 ? locations[0].name : undefined,
  } }
  const node = spec?.plan.nodes.find(n => n.id === spec.nodeId)
  const branches = spec?.plan.nodes.filter(n => n.edges.length > 1) ?? []
  const savePlan = () => {
    try {
      const plan = StudyPlanZ.parse(JSON.parse(planText))
      const branch = plan.nodes.find(n => n.id === spec?.nodeId && n.edges?.length > 1) ?? plan.nodes.find(n => n.edges?.length > 1)
      if (!branch || !plan.metrics.length) throw new Error('The plan needs a branching step and a metric.')
      setGeographyText(plan.geography.locations.map(l => l.name).join(', '))
      change({ plan, nodeId: branch.id, edgeIndex: 0, primaryMetric: plan.metrics[0].id }); setEditing(false); setError('')
    } catch (e) { setError((e as Error).message) }
  }
  const execute = async () => {
    if (!spec || !reviewedPlan) return
    setBusy(true); setError(''); setNotice('')
    try {
      await api.compareSynthetic(run.id, { ...spec, plan: reviewedPlan })
      await onChanged()
      setNotice('Comparison saved to this run.')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="study-workspace experiment-workspace">
    {error && <p role="alert" className="card error-note">{error}</p>}
    {notice && <p role="status" className="card study-note">{notice}</p>}
    {spec ? <section className="card study-note"><h3>Set up a synthetic A/B comparison</h3>
      <p className="muted">{spec.plan.target}</p>
      <p className="caveat">Both variants use the same {spec.plan.profileSize} profiles and random draws. Only the selected transition weight changes in B.</p>
      <div className="experiment-form">
        <label>Comparison name<input value={spec.label} maxLength={120} onChange={e => change({ label: e.target.value })} /></label>
        <label>Variant B name<input value={spec.variantLabel} maxLength={120} onChange={e => change({ variantLabel: e.target.value })} /></label>
        <label>Branching step<select value={spec.nodeId} onChange={e => change({ nodeId: e.target.value, edgeIndex: 0 })}>{branches.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
        <label>Transition to change<select value={spec.edgeIndex} onChange={e => change({ edgeIndex: Number(e.target.value) })}>{node?.edges.map((edge, i) =>
          <option value={i} key={i}>{spec.plan.nodes.find(n => n.id === edge.to)?.label ?? edge.to}{edge.when ? ` · ${edge.when.field} = ${String(edge.when.equals ?? 'range')}` : ''}</option>)}</select></label>
        <label>Relative weight multiplier<input type="number" min="0.1" max="5" step="0.1" value={spec.multiplier} onChange={e => change({ multiplier: Number(e.target.value) })} /></label>
        <label>Primary outcome<select value={spec.primaryMetric} onChange={e => change({ primaryMetric: e.target.value })}>{spec.plan.metrics.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <label>Random seed<input type="number" min="0" max="4294967295" step="1" value={spec.seed} onChange={e => change({ seed: Number(e.target.value) })} /></label>
        <label>Geography scope<select disabled={editing} value={spec.plan.geography.scope} onChange={e => change({ plan: { ...spec.plan, geography: { ...spec.plan.geography, scope: e.target.value as SyntheticComparisonInput['plan']['geography']['scope'] } } })}>
          {['global', 'country', 'region', 'city', 'town', 'district', 'community', 'hyperlocal', 'unspecified'].map(scope => <option key={scope} value={scope}>{scope[0].toUpperCase() + scope.slice(1)}</option>)}
        </select></label>
        <label className="experiment-places">Locations or cities<textarea disabled={editing} rows={geographyText.length > 120 ? 4 : 2} aria-invalid={!locations} value={geographyText} placeholder="Manila, Cebu City" onChange={e => setGeographyText(e.target.value)} /></label>
      </div>
      {!locations ? <p role="alert" className="error-note">Enter 1–100 distinct places separated by commas. Remove blank entries or duplicates.</p> : <p className="caveat">{locations.length} locations · {locations === spec.plan.geography.locations ? 'Study weights retained' : 'New list, equal weights'}. Separate places with commas. Your baseline stays unchanged.</p>}
      <p className="caveat">The multiplier changes a relative weight. Other eligible paths keep their weights. Review the assumptions before running.</p>
      <details className="disclosure"><summary>Population and journey assumptions</summary><p>{spec.plan.populationBasis.note}</p>
        <button className="ghost" disabled={!reviewedPlan} onClick={() => { setPlanText(JSON.stringify(reviewedPlan, null, 2)); setEditing(!editing) }}>{editing ? 'Hide editor' : 'Edit study plan'}</button>
        {editing && <div className="study-editor"><label>Study plan JSON<textarea rows={16} value={planText} onChange={e => setPlanText(e.target.value)} /></label><button className="primary" onClick={savePlan}>Apply plan</button></div>}
      </details>
      <button className="primary" disabled={busy || editing || !reviewedPlan} onClick={() => void execute()}>{busy ? 'Running comparison…' : 'Run and save comparison'}</button>
    </section> : !error && <p className="card">Loading comparison setup…</p>}
    <div className="section-heading"><div><p className="study-eyebrow">Saved results</p><h2>Comparisons</h2></div></div>
    {run.syntheticComparisons?.length ? [...run.syntheticComparisons].reverse().map(r => <ComparisonResult key={r.id} result={r} />) : <p className="card">No comparisons saved yet.</p>}
  </div>
}
