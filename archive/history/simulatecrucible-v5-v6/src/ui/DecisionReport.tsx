import { studyReport } from '../core/adaptive-study'
import { buildActionPlan } from '../core/action-plan'
import type { RunRecord } from '../core/types'

const percent = (value: number | null) => value === null ? 'Not available' : `${(value * 100).toFixed(1)}%`

export function DecisionReport({ run }: { run: RunRecord }) {
  const { audit, brief, settings, result, quant } = run
  const study = run.adaptiveStudy?.status === 'complete' ? run.adaptiveStudy : null
  const outcomes = study && studyReport(study).results
  const observations = run.realworld?.extractions.filter(e => run.realworld?.confirmations.some(c =>
    c.evidenceId === e.id && c.approval === 'explicit_user_approval')).flatMap(e => e.items.filter(i => i.kind === 'observed')) ?? []
  const next = audit?.nextSteps[0]
  return <article className="decision-report">
    <section className="card">
      <h2>{run.title} summary</h2>
      <p className="muted">{brief.region || 'Region unspecified'} · {new Date(run.createdAt).toLocaleDateString()} · Crucible Fish</p>
      <h3>What the review suggests</h3>
      <p className="conclusion">{audit?.headline || 'No review saved.'}</p>
      <h3>Who this is for</h3><p>{study?.plan.target || brief.targetUsers}</p>
      <h3>The offer</h3><p>{brief.coreOffer}</p>
      {brief.websiteUrl?.trim() && <p><strong>Website:</strong> {brief.websiteUrl.trim()}</p>}
      {brief.currentWorkaround && <p><strong>Current alternative:</strong> {brief.currentWorkaround}</p>}
      <h3>What could get in the way</h3>
      {audit?.risks.length ? <ul>{audit.risks.slice(0, 3).map((risk, i) => <li key={i}>{risk}</li>)}</ul> : <p>No risks recorded in the audit.</p>}
      <h3>What to test next</h3>
      {next ? <><p><strong>{next.action}</strong></p><p>{next.why}</p></> : <p>{buildActionPlan(run).recommendation}</p>}
      <p className="muted">This is advice based on a simulation. Check it with real customers before expanding.</p>
    </section>
    <section className="card">
      <h2>What happened in the simulation</h2>
      {study && outcomes ? <>
        <p>{study.profiles.length.toLocaleString()} synthetic profiles · {study.plan.window.label}</p>
        <p className="muted">Each row counts only the profiles eligible for that outcome. One profile can appear in several rows.</p>
        <table><thead><tr><th>Customer outcome</th><th>Count out of eligible</th><th>Share</th></tr></thead>
          <tbody>{outcomes.metrics.map(m => <tr key={m.id}><td>{m.label}</td><td>{m.count} of {m.denominator}</td><td>{percent(m.share)}</td></tr>)}</tbody></table>
      </> : <p>No completed journey study is available.</p>}
      <h3>Activity in the separate rules simulation</h3>
      <p>On day {settings.days}, the median share using or paying was <strong>{percent(result.final.p50)}</strong> across {settings.seeds} simulations of {settings.profiles} profiles each. The middle 80% ranged from {percent(result.final.p10)} to {percent(result.final.p90)}.</p>
      <h3>How the idea compares with past launches</h3>
      <p>Historical rating: <strong>{quant.idea.verdict}</strong>. {quant.analogs.length ? `${quant.analogs.length} nearby launches selected.` : 'No directly comparable launches selected.'} This ranks the idea, not its chance of success.</p>
      {quant.validationScope?.note && <p className="muted">{quant.validationScope.note}</p>}
      <h3>What we know from real customers</h3>
      <p>{observations.length ? `${observations.length} user-confirmed observations on file, not independently verified.` : 'No confirmed observations on file.'} Simulated behavior and survey responses are not proof of demand.</p>
      {brief.specialRequests && <><h3>Special request</h3><p>{brief.specialRequests}</p>{run.specialRequestResolution && <p>{run.specialRequestResolution.status}: {run.specialRequestResolution.note}</p>}</>}
    </section>
  </article>
}