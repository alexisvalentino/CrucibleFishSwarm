import { useMemo, useState } from 'react'
import { studyReport, type AdaptiveStudy, type StudyPlan, type StudyRepeatability } from '../core/adaptive-study'
import { api } from './api'

const pct = (n: number | null) => n === null ? '—' : `${(n * 100).toFixed(1)}%`
const average = (n: number | null | undefined) => n == null ? '—' : n.toFixed(1)
const scopeLabels = { global: 'Global', country: 'Country', region: 'Region', city: 'City', town: 'Town', district: 'District', community: 'Community', hyperlocal: 'Hyperlocal', unspecified: 'Unspecified' }

export function PopulationPanel({ study, runId, compact = false, children, onExplore, onChanged }: { study: AdaptiveStudy; runId?: string; compact?: boolean; children?: React.ReactNode; onExplore?: () => void; onChanged?: () => Promise<void> }) {
  const [showAllLocations, setShowAllLocations] = useState(false)
  const [checked, setChecked] = useState<{ study: AdaptiveStudy; value: StudyRepeatability | null } | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const report = useMemo(() => studyReport(study), [study])
  const repeat = report.repeatability ?? (checked?.study === study ? checked.value : null)
  const checkRepeatability = async () => {
    if (!runId) return
    setChecking(true); setCheckError('')
    try {
      const view = await api.studyRepeat(runId)
      setChecked({ study, value: view.report.repeatability })
      await onChanged?.()
    } catch (e) { setCheckError((e as Error).message) }
    finally { setChecking(false) }
  }
  const { population: p, results } = report
  const context: NonNullable<StudyPlan['populationContext']> = study.plan.populationContext ?? {
    unit: 'other', note: 'Profile attributes and locations come from this saved study.', cohorts: [],
    profileFields: (study.plan.segments.length ? study.plan.segments.map(s => s.field) : study.plan.fields.map(f => f.key))
      .filter(key => (p.fields.find(f => f.key === key)?.values.length ?? 100) <= 12).slice(0, 8),
  }
  const field = (key?: string) => p.fields.find(f => f.key === key)
  const rooms = field(context.breakdowns?.rooms)
  const priority = p.cohorts[0]
  const locations = compact && !showAllLocations ? p.locations.slice(0, 5) : p.locations
  const locationNames = new Set(locations.map(l => l.label))
  const distributions = [
    { field: field(context.breakdowns?.property), title: 'Property type' },
    { field: field(context.breakdowns?.sex), title: 'Contact sex' },
    { field: field(context.breakdowns?.age), title: 'Contact age' },
    { field: field(context.breakdowns?.rooms), title: `Rooms per ${context.unit}` },
    ...(!compact ? context.profileFields ?? [] : []).map(key => ({ field: field(key), title: field(key)?.label ?? key })),
  ].filter(d => d.field)
  const keyMetrics = results?.metrics.filter(m => ['openedShare', 'resolvedShare', 'returnShare'].includes(m.id)) ?? []
  const displayedMetrics = compact && results ? (keyMetrics.length === 3 ? keyMetrics : results.metrics.slice(0, 3)) : results?.metrics ?? []
  const unit = context.unit === 'household' ? 'households' : context.unit === 'person' ? 'people' : context.unit === 'organization' ? 'organizations' : 'profiles'
  const unitTitle = unit[0].toUpperCase() + unit.slice(1)
  return <section className="population-panel" aria-labelledby="population-title">
    <div className="workspace-section-title"><div><p className="workspace-kicker">Customer composition</p><h2 id="population-title">Who is in this run?</h2></div></div>
    <p className="population-description"><strong>{scopeLabels[study.plan.geography.scope]} scope</strong> · {study.plan.target}</p>
    <p className="population-description">{context.note}</p>
    <div className="population-stats">
      <div><span>Modeled {unit}</span><strong>{p.size.toLocaleString()}</strong><small>{study.status === 'complete' ? 'Journey sample size' : 'Draft profiles'}</small></div>
      {p.members !== null && <div><span>{context.unit === 'household' ? 'Modeled household members' : 'Modeled members'}</span><strong>{p.members.toLocaleString()}</strong><small>Represented in profiles, not tested separately</small></div>}
      {p.averageMembers !== null && <div><span>People per {context.unit}</span><strong>{average(p.averageMembers)}</strong><small>Sample average</small></div>}
      {rooms && <div><span>Rooms per {context.unit}</span><strong>{average(rooms.mean)}</strong><small>{rooms.label}</small></div>}
      {priority && <div><span>{priority.label}</span><strong>{pct(priority.share)}</strong><small>{priority.count} of {p.size} {unit}</small></div>}
    </div>
    <div className="population-card">
      <h3>Where the sample comes from</h3>
      <p className="population-description">Counts describe the modeled sample in the selected geography.{locations.length < p.locations.length ? ` Showing the largest ${locations.length} of ${p.locations.length} locations.` : ''}</p>
      <div className="table-scroll"><table><thead><tr><th>Location</th><th>{unitTitle}</th><th>Share</th>{p.members !== null && <><th>People</th><th>People / {context.unit}</th></>}</tr></thead>
        <tbody>{locations.map(g => <tr key={g.label}><td>{g.label}</td><td>{g.count}</td><td><div className="share-cell"><span>{pct(g.count / p.size)}</span><i aria-hidden="true"><b style={{ width: `${g.count / p.size * 100}%` }}/></i></div></td>
          {p.members !== null && <><td>{g.members?.toLocaleString() ?? '—'}</td><td>{average(g.averageMembers)}</td></>}</tr>)}</tbody></table></div>
      {compact && p.locations.length > 5 && <button className="ghost location-toggle print-hide" aria-expanded={showAllLocations} onClick={() => setShowAllLocations(!showAllLocations)}>
        {showAllLocations ? 'Show largest locations' : `Show all ${p.locations.length} locations`}</button>}
    </div>
    {children}
    {study.status === 'complete' && <div className="population-card">
      <h3>Simulation repeatability</h3>
      {repeat ? <>
        <p className="population-description">{repeat.seeds.length} seeded runs use the same assumptions. The range shows variation between simulated runs. It excludes uncertainty in the assumptions and real customer behavior.</p>
        {!repeat.matchesPrimary && <p className="error-note">The current model could not reproduce the saved primary sample. Review the model version before comparing these ranges.</p>}
        <div className="table-scroll"><table><thead><tr><th>Outcome</th><th>Mean share</th><th>p10–p90</th><th>MC error</th></tr></thead>
          <tbody>{repeat.metrics.filter(m => !compact || displayedMetrics.some(d => d.id === m.id)).map(m => <tr key={m.id}>
            <td>{study.plan.metrics.find(x => x.id === m.id)?.label ?? m.id}</td><td>{pct(m.mean)}</td>
            <td>{pct(m.p10)}–{pct(m.p90)}</td><td>{m.mcStandardError === null ? '—' : `${(m.mcStandardError * 100).toFixed(2)} pp`}</td>
          </tr>)}</tbody></table></div>
        <p className="population-description">MC error is the standard error of the mean across seeds, in percentage points.</p>
      </> : <>
        <p className="population-description">Repeat the model with the same assumptions to see how much results vary across seeds.</p>
        {runId && <button className="ghost print-hide" disabled={checking} onClick={() => void checkRepeatability()}>{checking ? 'Checking…' : 'Check repeatability'}</button>}
        {checkError && <p role="alert" className="error-note">{checkError}</p>}
      </>}
    </div>}
    <div className="population-grid">{distributions.map(({ field: f, title }) => {
      if (!f) return null
      const values = [...f.values].sort((a, b) => f.kind === 'number' ? Number(a.label) - Number(b.label) : b.count - a.count)
      return <div className="population-card" key={f.key}><h3>{title}</h3>
        <div className="population-bars">{values.map(v => <div key={v.label}><span>{f.kind === 'boolean' ? v.label === 'true' ? 'Yes' : 'No' : v.label}</span><strong>{v.count} · {pct(v.count / p.size)}</strong>
          <i><b style={{ width: `${v.count / p.size * 100}%` }}/></i></div>)}</div>
      </div>
    })}</div>
    {rooms && context.roomNote && <p className="population-description">{context.roomNote}</p>}
    {!!p.properties.length && p.members !== null && <div className="population-card"><h3>People by property type</h3>
      <div className="table-scroll"><table><thead><tr><th>Property type</th><th>{unitTitle}</th><th>People</th><th>People / {context.unit}</th></tr></thead>
        <tbody>{p.properties.map(g => <tr key={g.label}><td>{g.label}</td><td>{g.count}</td><td>{g.members?.toLocaleString()}</td><td>{average(g.averageMembers)}</td></tr>)}</tbody></table></div>
    </div>}
    {results && <div className="population-card"><h3>Behavior by location and customer group</h3>
      <p className="population-description">Each cell shows the modeled outcome share and its eligible count. Small groups can vary substantially.</p>
      <div className="table-scroll"><table><thead><tr><th>Group</th><th>Profiles</th>{displayedMetrics.map(m => <th key={m.id}>{m.label}</th>)}</tr></thead>
        <tbody>{[...results.byLocation.filter(g => locationNames.has(g.label)).map(g => ({ label: g.label, count: g.count, metrics: g.metrics })),
          ...p.cohorts.map(g => ({ label: g.label, count: g.count, metrics: g.metrics }))].map((g, i) => <tr key={i}>
          <td>{g.label}</td><td>{g.count}</td>{g.metrics.filter(m => displayedMetrics.some(d => d.id === m.id)).map(m => <td key={m.id}>{pct(m.share)}<small className="population-count">{m.count} / {m.denominator}</small></td>)}
        </tr>)}</tbody></table></div>
    </div>}
    {onExplore && <button className="ghost print-hide" onClick={onExplore}>Explore customer behavior and profiles →</button>}
    <div className="population-card"><h3>Study checks</h3>
      <p className="population-description">These checks verify the saved simulation’s internal consistency.</p>
      <ul className="population-checks">{report.checks.map(c => <li key={c.label}><strong className={c.passed ? 'check-pass' : 'check-review'}>{c.passed ? 'Passed' : 'Review'}</strong> {c.label}</li>)}</ul>
    </div>
    <div className="population-card population-sources"><h3>Assumptions and sources</h3>
      <p>{study.plan.populationBasis.note}</p>
      <p className="population-description">The sample and its outcomes are simulated. The figures do not establish the number or behavior of real customers.</p>
      {!!study.plan.populationBasis.assumptions?.length && <ul className="population-assumptions">{study.plan.populationBasis.assumptions.map(a => <li key={a}>{a}</li>)}</ul>}
      {study.plan.populationBasis.sources.map(s => <div key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title} ↗</a><span>{s.supports}. {s.limitations} {s.retrievalId ? 'App-read source.' : 'Provided citation.'}{s.locator ? ' ' + s.locator : ''}</span></div>)}
    </div>
  </section>
}
