import type { RunRecord } from '../core/types'

export function RunSampleGuide({ run }: { run: RunRecord }) {
  const study = run.adaptiveStudy
  const complete = study?.status === 'complete'
  const unit = study?.plan.populationContext?.unit
  const unitDescription = unit === 'household' ? 'Each profile represents one household.'
    : unit === 'person' ? 'Each profile represents one person.'
    : unit === 'organization' ? 'Each profile represents one organization.' : ''

  return <section className="sample-guide" aria-labelledby="sample-guide-title">
    <div>
      <h2 id="sample-guide-title">Journey sample</h2>
      {complete ? <>
        <p className="sample-primary"><strong>{study.profiles.length.toLocaleString()}</strong> synthetic journey profiles</p>
        {unitDescription && <p className="population-description">{unitDescription}</p>}
      </> : <p className="population-description">There is no completed idea-specific journey sample for this run yet.</p>}
    </div>
    <dl className="sample-sources">
      <div><dt>Rules simulation</dt><dd><strong>{run.settings.profiles.toLocaleString()} profiles per seed across {run.settings.seeds.toLocaleString()} seeds</strong></dd></div>
      <div><dt>Written stories</dt><dd><strong>{run.personas.length.toLocaleString()} fictional stories</strong></dd></div>
    </dl>
    <details className="sample-disclaimer"><summary>How to read these counts</summary><p>Do not add these collections together. Journey profiles follow the study plan. Seeds repeat the rules simulation. Stories illustrate experiences, not observed behavior. Plan the sample for a real test separately.</p></details>
  </section>
}
