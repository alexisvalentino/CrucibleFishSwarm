import { useEffect, useRef, useState } from 'react'
import { api, type StudyView } from './api'
import type { AdaptiveStudy } from '../core/adaptive-study'

const percent = (value: number | null) => value === null ? '—' : `${(value * 100).toFixed(1)}%`

export function AdaptiveCustomerList({ study }: { study: AdaptiveStudy }) {
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const journeys = new Map(study.journeys.map(j => [j.profileId, j]))
  const labels = new Map(study.plan.nodes.map(n => [n.id, n.label]))
  const profile = study.profiles.find(p => p.id === selected)
  const journey = selected === null ? undefined : journeys.get(selected)
  useEffect(() => {
    if (selected !== null && !dialog.current?.open) dialog.current?.showModal()
  }, [selected])
  return <section className="card traction-pane"><h3>Journey profiles</h3>
    <p className="caveat">Select a synthetic profile to inspect its attributes and full journey. {study.status === 'complete' ? 'Paths follow the approved assumptions.' : 'Journey results are pending.'}</p>
    <div className="table-scroll"><table><thead><tr><th>Profile</th><th>Location / channel</th><th>Last event</th></tr></thead><tbody>
      {study.profiles.slice(page * 20, (page + 1) * 20).map(p => {
        const j = journeys.get(p.id)
        const last = j?.events[j.events.length - 1]
        return <tr key={p.id}><td><button className="ghost" onClick={() => setSelected(p.id)}>#{p.id}</button></td><td>{p.location}<br/><span className="muted">{p.channel}</span></td>
          <td>{last ? labels.get(last) ?? last : 'Awaiting simulation'}{j?.windowEnded && <span className="muted"> · Window ended</span>}</td></tr>
      })}
    </tbody></table></div>
    <div className="traction-actions"><button className="ghost" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} of {Math.ceil(study.profiles.length / 20)}</span><button className="ghost" disabled={(page + 1) * 20 >= study.profiles.length} onClick={() => setPage(page + 1)}>Next</button></div>
    <dialog ref={dialog} className="profile-dialog" onClose={() => setSelected(null)} aria-labelledby="profile-dialog-title">
      {profile && <><p className="study-eyebrow">Synthetic profile</p><h2 id="profile-dialog-title">Customer {profile.id}</h2>
        <p className="muted">{profile.location} · {profile.channel}</p>
        <dl>{Object.entries(profile.attributes).map(([key, value]) => <div key={key}><dt>{study.plan.fields.find(f => f.key === key)?.label ?? key}</dt><dd>{String(value)}</dd></div>)}</dl>
        <h3>Journey</h3>{journey ? <><ol>{journey.events.map(id => <li key={id}>{labels.get(id) ?? id}</li>)}</ol>
          <p className="muted">{journey.elapsedDays} days · {journey.windowEnded ? 'Window ended' : 'Journey completed'}</p>
          {journey.question && <p>Example question: {journey.question}</p>}
          {journey.hypotheses.map((h, i) => <p className="caveat" key={i}>{h}</p>)}</> : <p>Journey pending.</p>}
        <div className="traction-actions"><button className="ghost" disabled={profile.id <= 1} onClick={() => setSelected(profile.id - 1)}>Previous profile</button>
          <button className="ghost" disabled={profile.id >= study.profiles.length} onClick={() => setSelected(profile.id + 1)}>Next profile</button>
          <button className="primary" onClick={() => dialog.current?.close()}>Close</button></div></>}
    </dialog>
  </section>
}

export function AdaptiveStudyHighlights({ runId, revision, onOpen }: { runId: string; revision: string; onOpen: () => void }) {
  const [view, setView] = useState<StudyView | null>(null)
  useEffect(() => {
    let active = true
    api.study(runId).then(v => { if (active) setView(v) }).catch(() => { if (active) setView(null) })
    return () => { active = false }
  }, [runId, revision])
  if (!view) return null
  return <section className="card summary-section"><h3>Adaptive customer behavior</h3>
    <p className="caveat">{view.study.plan.window.label} · {view.report.population.size} synthetic profiles · {view.study.plan.populationBasis.mode}</p>
    {view.report.results ? <div className="table-scroll"><table><thead><tr><th>Metric</th><th>Count</th><th>Share</th></tr></thead><tbody>
      {view.report.results.metrics.map(m => <tr key={m.id}><td>{m.label}</td><td>{m.count}/{m.denominator}</td><td>{percent(m.share)}</td></tr>)}
    </tbody></table></div> : <p>Population and journey review is pending.</p>}
    <p className="caveat">Results use the study's stated assumptions and do not measure actual demand.</p>
    <button className="ghost print-hide" onClick={onOpen}>Open customer behavior</button>
  </section>
}

export function AdaptiveStudyView({ runId, ideaName, revision, onChanged, onFork }: { runId: string; ideaName: string; revision: string; onChanged: () => Promise<void>; onFork: (id: string) => Promise<void> }) {
  const [view, setView] = useState<StudyView | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [planText, setPlanText] = useState('')
  const [seed, setSeed] = useState(0)
  const [page, setPage] = useState(0)

  useEffect(() => {
    let active = true
    setView(undefined); setError(''); setEditing(false); setPage(0)
    api.study(runId).then(v => { if (active) setView(v) }).catch(e => { if (active) setError((e as Error).message) })
    return () => { active = false }
  }, [runId, revision])

  const act = async (action: () => Promise<unknown>, reload = true) => {
    setBusy(true); setError('')
    try {
      await action()
      if (reload) setView(await api.study(runId))
      await onChanged()
      setEditing(false); setPage(0)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  if (view === undefined) return <section className="card"><h2>Customer behavior</h2><p>{error || 'Loading study…'}</p></section>
  if (!view) return <section className="card"><h2>Journey study setup</h2><p>The rules simulation is available. Prepare a separate idea-specific journey with a proposed population, steps and outcomes for {ideaName}. Review the assumptions before running it.</p>
    <button className="primary" disabled={busy} onClick={() => void act(async () => {
      const template = await api.comparisonTemplate(runId)
      await api.studyPrepare(runId, template.seed, template.plan)
    })}>{busy ? 'Preparing draft…' : 'Prepare journey draft'}</button>
    {error && <p role="alert">{error}</p>}
  </section>

  const { study, report } = view
  const labels = new Map(study.plan.nodes.map(n => [n.id, n.label]))
  const profiles = study.profiles.slice(page * 20, (page + 1) * 20)
  const journeys = new Map(study.journeys.map(j => [j.profileId, j]))
  const groups = report.results ? [
    { label: 'Locations', rows: report.results.byLocation }, { label: 'Discovery channels', rows: report.results.byChannel },
    ...report.results.bySegment.map(s => ({ label: s.label, rows: s.groups })),
  ] : []
  return <article className="traction-pane">
    <header className="summary-header"><div><h2>Customer behavior</h2><p className="muted">{study.plan.target}</p></div><span className="eyebrow">{study.status === 'complete' ? 'Study complete' : study.status === 'approved' ? 'Approved' : 'Review required'}</span></header>
    {error && <p role="alert" className="card">{error}</p>}
    <section className="card"><h3>Population and assumptions</h3>
      <p>{study.plan.populationBasis.note}</p>
      <p className="caveat">{study.plan.geography.scope} · {report.population.size} synthetic profiles · seed {study.seed} · {study.plan.populationBasis.mode} · {study.plan.window.label}</p>
      {study.approval === 'run_update' && <p className="caveat">The updated study uses assumptions from the saved brief and the modeled support journey.</p>}
      <p>{study.plan.surface.description}</p>
      {study.plan.surface.url && <p className="caveat">Surface reference {study.plan.surface.url}</p>}
      {study.plan.populationBasis.sources.map((s, i) => <p key={i}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> · {s.accessedAt.slice(0, 10)} · {s.supports}. {s.limitations}</p>)}
      <details><summary>Location and channel mix</summary>
        <div className="summary-grid">{[{ label: 'Locations', rows: report.population.locations }, { label: 'Channels', rows: report.population.channels }].map(g => <div key={g.label}><h4>{g.label}</h4>{g.rows.map(r => <p key={r.label}>{r.label} · {r.count}</p>)}</div>)}</div>
      </details>
      <details><summary>Customer attributes</summary>{report.population.fields.map(f => <div key={f.key}><h4>{f.label}</h4><p>{f.values.slice(0, 12).map(v => `${v.label} (${v.count})`).join(' · ')}{f.values.length > 12 ? ' · …' : ''}</p></div>)}</details>
      {study.status === 'draft' && <div className="traction-actions">
        <button className="primary" disabled={busy} onClick={() => void act(() => api.studyApproveRun(runId))}>Approve and simulate journeys</button>
        <button className="ghost" disabled={busy} onClick={() => { setPlanText(JSON.stringify(study.plan, null, 2)); setSeed(study.seed); setEditing(!editing) }}>Edit assumptions</button>
      </div>}
      {study.status === 'approved' && <button className="primary" disabled={busy} onClick={() => void act(() => api.studyApproveRun(runId))}>Run approved study</button>}
      {study.status === 'complete' && <button className="ghost" disabled={busy} onClick={() => void act(async () => { const child = await api.studyFork(runId); await onFork(child.runId) }, false)}>Create linked variant</button>}
      {editing && <div className="study-editor"><label>Seed <input type="number" min={0} max={4294967295} value={seed} onChange={e => setSeed(Number(e.target.value))} /></label>
        <label>Study plan (JSON)<textarea value={planText} onChange={e => setPlanText(e.target.value)} rows={18} /></label>
        <button className="primary" disabled={busy} onClick={() => void act(async () => api.studyPrepare(runId, seed, JSON.parse(planText)))}>Save draft</button>
        <button className="ghost" onClick={() => setEditing(false)}>Cancel</button></div>}
      <details><summary>Journey definitions and weights</summary><p className="caveat">Weights are relative assumptions. Each transition is sampled from its outgoing weights after applicable modifiers.</p>
        {study.plan.nodes.map(n => <p key={n.id}><strong>{n.label}</strong> · {n.terminal ? 'End' : n.edges.map(e => `${labels.get(e.to)} (${e.weight})`).join(', ')}{n.delayDays ? ` · after ${n.delayDays} days` : ''}</p>)}
      </details>
    </section>
    <section className="card"><h3>Simulated behavior</h3>{!report.results ? <p>Review the population and journey assumptions before generating results.</p> : <>
      <p className="caveat">One synthetic journey per exposed profile. Shares reflect the approved weights. They do not measure real customer behavior.</p>
      {report.results.windowEnded > 0 && <p className="caveat">{report.results.windowEnded} journeys reached the end of the study window before the next event.</p>}
      <div className="table-scroll"><table><thead><tr><th>Metric</th><th>Count</th><th>Denominator</th><th>Share</th></tr></thead><tbody>{report.results.metrics.map(m => <tr key={m.id}><td>{m.label}</td><td>{m.count}</td><td>{m.denominator}</td><td>{percent(m.share)}</td></tr>)}</tbody></table></div>
      {groups.map(g => <details key={g.label}><summary>Breakdown by {g.label.toLowerCase()}</summary><div className="table-scroll"><table><thead><tr><th>Group</th><th>Profiles</th>{report.results!.metrics.map(m => <th key={m.id}>{m.label}</th>)}</tr></thead><tbody>{g.rows.map(r => <tr key={r.label}><td>{r.label}</td><td>{r.count}</td>{r.metrics.map(m => <td key={m.id}>{percent(m.share)} ({m.count}/{m.denominator})</td>)}</tr>)}</tbody></table></div><p className="caveat">Small groups are especially sensitive to individual simulated paths.</p></details>)}
      <details><summary>Topics and hypotheses</summary><p>{report.results.topics.map(t => `${t.label} (${t.count})`).join(' · ') || 'No topics captured.'}</p>
        <p className="caveat">Reasons are hypotheses to investigate with real customers.</p>{report.results.hypotheses.map(h => <p key={h.label}>{h.label} ({h.count})</p>)}
      </details>
      <details><summary>All journey events</summary>{report.results.events.map(e => <p key={e.id}>{e.label} · {e.count}</p>)}</details>
    </>}</section>
    {view.comparison && <section className="card"><h3>Comparison with parent study</h3><p className="caveat">Changes are shown for matching metric definitions and windows. They reflect the scenario assumptions.</p>
      <div className="table-scroll"><table><thead><tr><th>Metric</th><th>Parent</th><th>Variant</th><th>Change</th></tr></thead><tbody>{view.comparison.metrics.map(m => <tr key={m.id}><td>{m.label}</td><td>{percent(m.before.share)}</td><td>{m.after ? percent(m.after.share) : '—'}</td><td>{m.changePoints === null ? 'Not comparable' : `${m.changePoints >= 0 ? '+' : ''}${m.changePoints.toFixed(1)} pts`}</td></tr>)}</tbody></table></div>
    </section>}
    <section className="card"><h3>Profile journeys</h3><div className="table-scroll"><table><thead><tr><th>ID</th><th>Location / channel</th><th>Attributes</th><th>Journey</th></tr></thead><tbody>{profiles.map(p => {
      const j = journeys.get(p.id)
      return <tr key={p.id}><td>{p.id}</td><td>{p.location} · {p.channel}</td><td>{Object.entries(p.attributes).map(([k, v]) => `${k}: ${String(v)}`).join(' · ')}</td>
        <td>{j ? <><p>{j.events.map(id => labels.get(id) ?? id).join(' → ')}</p>{j.windowEnded && <p>Study window ended</p>}{j.question && <p>{j.question}</p>}</> : 'Awaiting simulation'}</td></tr>
    })}</tbody></table></div><div className="traction-actions"><button className="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} of {Math.ceil(study.profiles.length / 20)}</span><button className="ghost" disabled={(page + 1) * 20 >= study.profiles.length} onClick={() => setPage(page + 1)}>Next</button></div></section>
  </article>
}
