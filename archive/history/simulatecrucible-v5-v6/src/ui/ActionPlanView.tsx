import { actionBasisLabel, buildActionPlan } from '../core/action-plan'
import type { RunRecord } from '../core/types'

export function ActionPlanView({ run, onSummary }: { run: RunRecord; onSummary?: () => void }) {
  const plan = buildActionPlan(run)
  return <section className="action-plan-view" aria-labelledby="action-plan-title">
    <header className="action-plan-intro">
      <p className="workspace-kicker">Run summary · next actions</p>
      <h2 id="action-plan-title">What to do next</h2>
      <p className="action-plan-recommendation">{plan.recommendation}</p>
      {plan.interpretation && <p className="population-description">Run interpretation · {plan.interpretation}</p>}
      <p className="population-description">Target customers · {plan.target}</p>
      <div className="hero-meta"><span>{plan.place}</span><span>{plan.window}</span></div>
    </header>
    <section className="action-plan-evidence">
      <div className="workspace-section-title"><div><p className="workspace-kicker">Run summary</p><h3>What this plan is based on</h3></div>
        {onSummary && <button className="ghost print-hide" onClick={onSummary}>View run summary</button>}
      </div>
      <div className="action-evidence-grid">{plan.evidence.map((e, i) => <div key={i}>
        <span>{e.source}</span><strong>{e.label}</strong><p>{e.value}</p>
      </div>)}</div>
    </section>
    <section className="action-plan-steps">
      <div className="workspace-section-title"><div><p className="workspace-kicker">Execution</p><h3>Recommended next steps</h3></div></div>
      <p className="population-description">Review the actions in order. Supporting steps and their sources are available within each phase.</p>
      <div className="action-phases">{plan.phases.map((phase, i) => {
        const detailed = phase.topics.filter(t => t.steps.length || t.basis.length)
        return <section className="action-phase" key={phase.title}>
          <div className="action-phase-title"><span>{String(i + 1).padStart(2, '0')}</span><h4>{phase.title}</h4></div>
          <dl className="action-topics">{phase.topics.map(t => <div key={t.key}>
            <dt>{t.label}</dt><dd>{t.action}{t.unavailable && <small>Needs input · {t.unavailable}</small>}</dd>
          </div>)}</dl>
          {detailed.length > 0 && <details className="action-details"><summary>Supporting steps and sources</summary>
            {detailed.map(t => <div key={t.key}><h5>{t.label}</h5>
              {t.steps.length > 0 && <ol className="plan-list">{t.steps.map(step => <li key={step}>{step}</li>)}</ol>}
              {t.basis.length > 0 && <p className="caveat">Based on {Array.from(new Set(t.basis.map(id => actionBasisLabel(id, run)))).join(', ')}.</p>}
            </div>)}
          </details>}
        </section>
      })}</div>
    </section>
    <section className="workspace-note"><strong>Limits and assumptions</strong><p>{plan.limitation}</p>
      <p>Modeled results are scenarios. Confirm decisions with observed customer behavior.</p>
    </section>
    {run.brief.specialRequests?.trim() && <section className="workspace-note"><strong>Run-specific request</strong><p>{run.brief.specialRequests}</p><p>Used to tailor this run where the study, research and reporting tools support it.</p></section>}
  </section>
}
