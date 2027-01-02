import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type ChartInfo, type ChatMessage, type Customers, type Completion } from './api'
import { AdaptiveCustomerList, AdaptiveStudyView } from './AdaptiveStudyView'
import { AdaptiveRunView } from './AdaptiveRunViews'
import { PopulationPanel } from './PopulationPanel'
import { RunSampleGuide } from './RunSampleGuide'
import { ActionPlanView } from './ActionPlanView'
import { SyntheticExperimentsView } from './SyntheticExperimentsView'
import { ChartCard } from './Chart'
import { BehaviorComparison, EvidencePanel, SourceBadge, SourceIcon, WorkspaceIntro, WorkspaceOverview, type WorkspaceTab } from './WorkspaceViews'
import { chartSource, SOURCES, type SourceKind } from './workspace-sources'
import type { ChartResult } from '../charts/spec'
import { ARCHETYPE_LABEL, MODE_LABEL, type Persona, type RunRecord, type RunSummary } from '../core/types'

import { NewSimulation, RunHistory } from './RunHistory'
import { RunNavigation, RunStatus, views } from './Workbench'
import { DecisionReport } from './DecisionReport'
import { SavePdf } from './SavePdf'

type Tab = WorkspaceTab


// evidenceScenarioRun persists linkage in notes, not in a dedicated RunRecord field.
function evidenceLink(run: RunRecord): { parentId: string; evidenceId: string; populationStatus: string } | null {
  for (const note of run.notes) {
    try {
      const value = JSON.parse(note)
      if (value?.parentId === run.parent?.id && typeof value.parentId === 'string' &&
        typeof value.draft?.evidenceId === 'string' && typeof value.draft?.populationStatus === 'string' &&
        value.draft.parentId === value.parentId) {
        return { parentId: value.parentId, evidenceId: value.draft.evidenceId, populationStatus: value.draft.populationStatus }
      }
    } catch { /* Ordinary text notes are not scenario linkage. */ }
  }
  return null
}

/** Loads one chart by spec and renders it, with its own error state. */
function Live({ runId, spec, height, compact }: { runId: string; spec: { type: string; title?: string; options?: Record<string, unknown> }; height?: number; compact?: boolean }) {
  const [c, setC] = useState<ChartResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const key = JSON.stringify(spec)
  useEffect(() => {
    let live = true
    setC(null); setErr(null)
    api.chart(runId, spec).then((x) => live && setC(x)).catch((e) => live && setErr((e as Error).message))
    return () => { live = false }
  }, [runId, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <section className="card"><p className="muted">{err}</p></section>
  if (!c) return <section className="card"><p className="muted">Loading chart…</p></section>
  return <ChartCard chart={c} height={height} compact={compact} />
}

export function App() {
  const [runs, setRuns] = useState<RunSummary[]>([])
  const [completion, setCompletion] = useState<Completion | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retry = () => setAttempt(n => n + 1)
  const [runId, setRunId] = useState<string | null>(null)
  const [run, setRun] = useState<RunRecord | null>(null)
  const [tab, setTab] = useState<Tab>(() => Object.hasOwn(views, location.hash.slice(1)) ? location.hash.slice(1) as Tab : 'overview')
  const [connected, setConnected] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [agentChart, setAgentChart] = useState<{ type: string; title?: string; options?: Record<string, unknown> } | null>(null)
  const agentChartRun = useRef<string | null>(null)
  const rev = useRef({ ui: -1, chart: -1 })
  const [showChat, setShowChat] = useState(() => location.hash === '#chat')
  const [intakeCount, setIntakeCount] = useState(0)

  const loadRuns = useCallback(async () => { setRuns(await api.runs()) }, [])
  const refreshRun = useCallback(async () => { await loadRuns() }, [loadRuns])
  const selectFork = useCallback(async (id: string) => { await loadRuns(); setRunId(id); setTab('traction') }, [loadRuns])
  const openChart = (type: string) => { agentChartRun.current = runId; setAgentChart({ type }); setTab('charts') }

  // Poll the agent's screen state. When the agent opens a run or shows a chart, follow it.
  useEffect(() => {
    let stop = false
    const tick = async () => {
      try {
        const s = await api.ui()
        if (stop) return
        setConnected(true)
        api.intake(0).then((c) => { if (!stop) setIntakeCount(c.messages.length) }).catch(() => {})
        if (s.rev !== rev.current.ui) {
          await loadRuns()
          rev.current.ui = s.rev
          setShowChat(s.view === 'chat')
          if (s.runId && s.view !== 'chat') { setRunId(s.runId); setShowChat(false) }
          if (s.chartRev !== rev.current.chart) { rev.current.chart = s.chartRev; if (s.chart) { agentChartRun.current = s.runId; setAgentChart(s.chart); setTab('charts') } }
        }
      } catch (e) { if (!stop) { setConnected(false); setError((e as Error).message) } }
    }
    void tick()
    const h = setInterval(tick, 1500)
    return () => { stop = true; clearInterval(h) }
  }, [loadRuns])

  // Clear run-scoped state for sidebar and agent-driven navigation alike.
  useEffect(() => {
    setRun(null)
    setCompletion(null)
    if (agentChartRun.current !== runId) setAgentChart(null)
    agentChartRun.current = null
    setError(null)
  }, [runId])

  // First load: open the newest run.
  useEffect(() => { if (!runId) setRunId(runs.find(r => !r.inArchive)?.id ?? null) }, [runs, runId])

  useEffect(() => {
    setFailed(false)
    if (!runId) { setRun(null); return }
    let live = true
    Promise.all([api.run(runId), api.completion(runId)]).then(([record, status]) => {
      if (live) { setRun(record); setCompletion(status) }
    }).catch(() => { if (live) { setCompletion(null); setFailed(true) } })
    return () => { live = false }
  }, [runId, runs, attempt])

  const linkage = run ? evidenceLink(run) : null

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><h1><img src="./favicon.svg" width="34" height="34" alt="" />Crucible Fish</h1></div>
        <NewSimulation/>
        {!showChat && run && completion?.ready && <RunNavigation tab={tab} navigate={setTab}/>}
        <RunHistory runs={runs} selected={showChat ? null : runId} refresh={loadRuns}
          open={(id, summary) => {
            if (summary) setTab('summary')
            else if (id !== runId) setTab('overview')
            setRunId(id); setAgentChart(null); setShowChat(false)
          }}
          removed={id => {
            setRuns(items => items.filter(r => r.id !== id))
            if (id === runId) setRunId(null)
          }}>
          {(intakeCount > 0 || showChat) && <button className={showChat ? 'run-item chat-item on' : 'run-item chat-item'} onClick={() => setShowChat(true)}>Intake in progress · {intakeCount} messages</button>}
        </RunHistory>
        <div className="conn"><span className={`dot ${connected ? 'ready' : ''}`} />{connected === false ? 'Server not reachable' : connected ? 'Local server connected' : 'Connecting…'}</div>
      </aside>

      <main className="main">
        {showChat ? <IntakeView onCount={setIntakeCount} onClose={() => setShowChat(false)} /> : (runId && (!run || run.id !== runId || !completion)) || connected === null ? (
          <div className="content"><RunStatus failed={failed} retry={retry}/></div>
        ) : !run || !completion ? (
          <div className="content">
            <div className="empty workspace-empty">
              <img src="./favicon.svg" width="48" height="48" alt=""/>
              <h2>{connected === false ? 'Not connected' : runs.length ? 'Open an archived run or start a simulation' : 'Start your first simulation'}</h2>
              {connected === false ? <p>{error}</p> : <><p>Paste this command into Harness, then describe your idea and who it’s for. Your saved runs will appear here.</p><div className="empty-actions"><code>/runcrucible start</code></div></>}
            </div>
          </div>
        ) : (
          <>
            <div className="top">
              <div className="run-title"><h2>{run.title}</h2>{completion.ready && <span>{views[tab][0]}</span>}
                {run.operationalContext?.status === 'live' && <small>Live product · user reported</small>}
              </div>
              <p className="meta muted">{MODE_LABEL[run.mode]} · {run.brief.region || 'Region unspecified'} · {new Date(run.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}{run.parent ? ` · what-if of an earlier run (${run.parent.changes.slice(0, 80)})` : ''}</p>
              {run.duplicateOf && <p className="meta muted">Copied results · not a new simulation</p>}
              {run.inArchive && <p className="meta muted">Archived run</p>}
              {run.archived && <button className="ghost" onClick={() => { setRunId(run.archived!.currentRunId); setTab('traction') }}>Return to current run</button>}
            </div>
            <div className="content" key={`${run.id}:${tab}`}>
              {!completion.ready ? <RunPreparation run={run} completion={completion} /> : <>
              {linkage && <section className="card" aria-labelledby="evidence-scenario-title" style={{ marginBottom: 18 }}>
                <h3 id="evidence-scenario-title">Evidence-informed scenario</h3>
                <p>Parent run: <button className="tab" onClick={() => setRunId(linkage.parentId)}>{linkage.parentId}</button></p>
                <p><strong>Population status:</strong> {linkage.populationStatus}</p>
                <p className="caveat">No learned traits or calibration. Engine segments remain synthetic; these are simulated outcomes, not measured customer behavior.</p>
                <p className="caveat">Real-world evidence {linkage.evidenceId} remains linked on the parent run, not duplicated here. User-supplied extraction, not independently verified.</p>
              </section>}
              <WorkspaceIntro tab={tab}>
                {tab === 'summary' && <div className="report-actions"><button className="ghost" onClick={() => setTab('plan')}>View action plan</button><SavePdf title={run.title}/></div>}
              </WorkspaceIntro>
              {tab === 'overview' && <WorkspaceOverview run={run} navigate={setTab}><Overview run={run}/></WorkspaceOverview>}
              {tab === 'summary' && <div className="report-page">
                <DecisionReport run={run}/>
                <details className="card report-appendix"><summary>Full breakdown, assumptions and sources · expand to include in the PDF</summary>
                  <WorkspaceOverview run={run} navigate={setTab} summary onChanged={refreshRun}/><RunInputs run={run}/>
                </details>
              </div>}
              {tab === 'customers' && <CustomerHub run={run} onStudy={() => setTab('traction')} />}
              {tab === 'traction' && <>
                <BehaviorComparison run={run} />
                {run.adaptiveStudy && <details className="card"><summary>Population, locations, repeatability and sources</summary>
                  <PopulationPanel study={run.adaptiveStudy} runId={run.id} onChanged={refreshRun}/>
                </details>}
                <div className="source-section"><SourceBadge kind="journeys"/><AdaptiveStudyView runId={run.id} ideaName={run.brief.ideaName} revision={run.updatedAt} onChanged={refreshRun} onFork={selectFork} /></div>
              </>}
              {tab === 'experiments' && <><SyntheticExperimentsView key={run.id} run={run} onChanged={refreshRun} /><FieldTests run={run} /></>}
              {tab === 'validation' && <>
                {run.adaptiveStudy?.status === 'complete' ? <AdaptiveRunView run={run} tab="validation" navigate={setTab} agentChart={agentChart} /> : <section className="card source-section"><SourceBadge kind="journeys"/><h3>Study checks</h3><p>No completed journey study is available.</p><button className="ghost" onClick={() => setTab('traction')}>Review study setup</button></section>}
                <section className="source-section"><SourceBadge kind="historical"/><h3>Historical model checks</h3><Validation run={run} /></section>
                <EvidencePanel run={run} />
              </>}
              {tab === 'charts' && <Charts run={run} agentChart={agentChart} onStudy={() => setTab('traction')} />}
              {tab === 'plan' && <ActionPlanView run={run} onSummary={() => setTab('summary')} />}
              {tab === 'audit' && <AuditView run={run} />}
              {tab === 'chat' && <HarnessChatView run={run} onChart={openChart} />}
              </>}
            </div>
          </>
        )}
      </main>
    </div>
  )
}

function RunPreparation({ run, completion }: { run: RunRecord; completion: Completion }) {
  const studyStatus = run.adaptiveStudy?.status
  const steps = [
    { label: 'Run created', done: true },
    { label: 'Customer study completed', done: !run.adaptiveStudy || studyStatus === 'complete' },
    { label: 'Audit saved', done: Boolean(run.audit) },
    { label: 'Action plan saved', done: Boolean(run.founderPlan) },
    ...(completion.specialRequest ? [{ label: 'Special request resolved', done: Boolean(completion.specialRequest.resolution) }] : []),
  ]
  return <section className="run-preparation" aria-labelledby="run-preparation-title">
    <p className="workspace-kicker">Run preparation</p>
    <h2 id="run-preparation-title">Finish this run before exploring it</h2>
    <p className="run-preparation-lede">The finished workspace will appear after the study, audit, action plan and any run-specific request have been reviewed.</p>
    <div className="run-checklist">{steps.map(step => <div className={step.done ? 'done' : ''} key={step.label}><span aria-hidden="true">{step.done ? '✓' : '○'}</span><strong>{step.label}</strong><small>{step.done ? 'Complete' : 'Waiting for the Harness'}</small></div>)}</div>
    {completion.specialRequest && <section className="run-request"><h3>Run-specific request</h3><p>{completion.specialRequest.request}</p>{completion.specialRequest.resolution ? <p className="muted">{completion.specialRequest.resolution.status}: {completion.specialRequest.resolution.note}</p> : <p className="muted">The Harness must record whether this was fulfilled, partially fulfilled, or unsupported.</p>}</section>}
    {completion.missing.length > 0 && <p className="run-preparation-missing"><strong>Still needed:</strong> {completion.missing.join(' · ')}</p>}
    <p className="caveat">{completion.note}</p>
    <p className="muted">This run is saved. Continue in the Harness chat; the app will reveal the workspace when completion is recorded.</p>
  </section>
}

/** Chat bubbles. Used for the intake page and for the run's Harness chat tab. */
function Thread({ msgs }: { msgs: ChatMessage[] }) {
  const end = useRef<HTMLDivElement>(null)
  const top = msgs.length ? msgs[msgs.length - 1].n : 0
  useEffect(() => { const h = setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50); return () => clearTimeout(h) }, [top])
  return (
    <div className="thread">
      {msgs.map((m) => (
        <div key={m.n} className={`msg ${m.role}`}>
          <div className="who">{m.role === 'agent' ? 'Agent' : 'You'} <span className="muted">· {new Date(m.at).toLocaleTimeString()}</span></div>
          <div className="body">{m.text}</div>
        </div>
      ))}
      <div ref={end} />
    </div>
  )
}

/** Polls a conversation endpoint and keeps the full list. */
function useThread(load: () => Promise<ChatMessage[]>, deps: unknown[], onCount?: (n: number) => void) {
  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  useEffect(() => {
    let stop = false
    setMsgs([])
    const tick = async () => { try { const m = await load(); if (!stop) { setMsgs(m); onCount?.(m.length) } } catch { /* the connection badge shows the problem */ } }
    void tick()
    const h = setInterval(tick, 1500)
    return () => { stop = true; clearInterval(h) }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return msgs
}

/** The intake questions, before a run exists. When the run is created they move into that run's Harness chat tab. */
function IntakeView({ onCount, onClose }: { onCount: (n: number) => void; onClose: () => void }) {
  const msgs = useThread(async () => (await api.intake(0)).messages, [], onCount)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function discard() {
    const last = msgs.at(-1)
    if (!last || !window.confirm(`Discard ${msgs.length} pending intake messages from this app? Saved runs and the original Harness chat will not be deleted.`)) return
    setBusy(true); setError('')
    try {
      await api.discardIntake(last.session, last.n)
      onCount(0); onClose()
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <>
      <div className="top">
        <div className="run-title"><h2>Intake</h2>
          <button className="ghost" disabled={busy} onClick={onClose}>Back</button>
          {!!msgs.length && <button className="ghost" style={{ color: 'var(--red)' }} disabled={busy} onClick={discard}>Discard intake</button>}
        </div>
        {error && <p role="alert" className="error-note">{error}</p>}
        <p className="meta muted">The questions so far, copied from the Harness chat. Type your answers in the Harness chat, not here. When the run is created this conversation moves into the run's Harness chat tab.</p>
      </div>
      <div className="content">
        {msgs.length === 0 && <div className="empty"><h2>Nothing yet</h2><p>Type <code>/runcrucible start</code> in the Harness chat. The questions and your answers will appear here as you go.</p></div>}
        <Thread msgs={msgs} />
      </div>
    </>
  )
}

/** The conversation that produced this run, as the agent posted it. */
function RunConversation({ runId }: { runId: string }) {
  const msgs = useThread(async () => (await api.conversation(runId, 0)).messages, [runId])
  if (!msgs.length) return <p className="muted">No conversation has been copied to this run yet. Continue in the Harness chat; agent-posted messages will appear here as they arrive.</p>
  return (
    <>
      <div className="sec">Conversation</div>
      <p className="muted" style={{ margin: '0 0 8px' }}>A copy of the Harness chat for this run, posted by the agent. Type in the Harness, not here.</p>
      <Thread msgs={msgs} />
    </>
  )
}
function Kpi({ label, value, note, cls }: { label: string; value: React.ReactNode; note?: string; cls?: string }) {
  return <div className={`card kpi ${cls ?? ''}`}><div className="l">{label}</div><div className="v">{value}</div>{note && <div className="n">{note}</div>}</div>
}

function Overview({ run }: { run: RunRecord }) {
  return <section className="workspace-comparison"><div className="workspace-section-title"><div><p className="workspace-kicker">Results at a glance</p><h2>Simulation views</h2></div></div>
    <div className="paired-views">
      <div className="paired-view"><div className="source-card-head"><SourceIcon kind="rules"/><SourceBadge kind="rules"/></div>
        <Live runId={run.id} spec={{ type: 'fan' }} height={250} />
      </div>
      <div className="paired-view"><div className="source-card-head"><SourceIcon kind="journeys"/><SourceBadge kind="journeys"/></div>
        {run.adaptiveStudy?.status === 'complete' ? <Live runId={run.id} spec={{ type: 'study_metrics' }} height={250} /> : <div className="unavailable-view"><strong>Journey study {run.adaptiveStudy ? run.adaptiveStudy.status : 'not prepared'}</strong><p>Review the population and journey assumptions in Customer behavior.</p></div>}
      </div>
    </div>
  </section>
}

function RunInputs({ run }: { run: RunRecord }) {
  return <><section className="card source-section"><SourceBadge kind="rules"/><h3>Rules recommendation · {run.result.verdict.action}</h3><p>{run.result.verdict.reason}</p><p className="caveat">This action follows the rules model and its assumptions.</p></section>
  <section className="card source-section"><h3>Saved inputs and assumptions</h3><p className="caveat">These coded answers are inputs to the rules and historical models. Journey assumptions are reviewed in Customer behavior.</p>
    <div className="table-scroll"><table><thead><tr><th>Answer</th><th>Value</th><th>Basis</th></tr></thead><tbody>{run.coding.map(c => <tr key={c.field}><td>{c.field}</td><td>{c.value}</td><td>{c.because}</td></tr>)}</tbody></table></div>
  </section></>
}

function FieldTests({ run }: { run: RunRecord }) {
  const plans = run.experiments?.plans ?? []
  const observations = run.experiments?.observations ?? []
  return <section className="source-section"><div className="source-card-head"><SourceIcon kind="real"/><SourceBadge kind="real"/></div>
    <h2>Recorded field tests</h2><p className="pair-description">Precommitted plans and user-supplied observations use real-world definitions. Threshold decisions are descriptive and do not establish causality.</p>
    {!plans.length && <div className="unavailable-view">No field-test plans are saved for this run. Plans and observations can be recorded through the Harness.</div>}
    <div className="paired-views">{plans.map(p => <article className="card" key={p.id}><h3>{p.metric.replace(/_/g, ' ')}</h3><p>{p.populationDescription}</p>
      <p className="caveat">Eligible {p.eligibleDefinition} · Success {p.successDefinition} · {p.horizonDays} days</p>
      <p className="caveat">Minimum sample {p.minSample} · Lower threshold {(p.stopBelowRate * 100).toFixed(1)}% · Upper threshold {(p.goAtRate * 100).toFixed(1)}% · {p.comparisonDirection} is better</p>
      {p.prediction !== null && <p className="caveat">Comparable rules prediction {(p.prediction * 100).toFixed(1)}%</p>}
      {observations.filter(o => o.planId === p.id).map(o => <div className="field-observation" key={o.id}><strong>{o.status}</strong><p>{o.numerator} of {o.denominator} · {o.rate === null ? 'Rate unavailable' : `${(o.rate * 100).toFixed(1)}%`} · {o.observedAt}</p>
        <blockquote>{o.source.quote}</blockquote><p className="caveat">Source {o.source.locator}</p></div>)}
      {!observations.some(o => o.planId === p.id) && <p className="caveat">Awaiting observations.</p>}
    </article>)}</div>
  </section>
}

function RuleProfiles({ run }: { run: RunRecord }) {
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const profiles = run.result.profiles
  const profile = selected === null ? undefined : profiles[selected]
  useEffect(() => { if (selected !== null && !dialog.current?.open) dialog.current?.showModal() }, [selected])
  return <section className="card customer-collection"><div className="source-card-head"><SourceIcon kind="rules"/><SourceBadge kind="rules"/></div>
    <h3>Rules profiles</h3><p className="caveat">Representative seed: {profiles.length} synthetic profiles. The full rules run uses {run.settings.profiles} profiles per seed across {run.settings.seeds} seeds.</p>
    {profiles.length > 0 && <><div className="table-scroll"><table><thead><tr><th>Profile</th><th>Group</th><th>Final state</th></tr></thead><tbody>{profiles.slice(page * 20, (page + 1) * 20).map((p, i) => <tr key={p.id}><td><button className="ghost" onClick={() => setSelected(page * 20 + i)}>{p.id}</button></td><td>{p.segment}</td><td>{p.final}</td></tr>)}</tbody></table></div>
      <div className="traction-actions"><button className="ghost" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} of {Math.ceil(profiles.length / 20)}</span><button className="ghost" disabled={(page + 1) * 20 >= profiles.length} onClick={() => setPage(page + 1)}>Next</button></div></>}
    <dialog ref={dialog} className="profile-dialog" onClose={() => setSelected(null)} aria-labelledby="rules-profile-title">{profile && <>
      <p className="workspace-kicker">Rules profile</p><h2 id="rules-profile-title">{profile.id}</h2><p className="muted">{profile.segment} · Representative seed</p>
      <dl>{Object.entries({ Need: profile.need, 'Price sensitivity': profile.priceSensitivity, 'Trust need': profile.trustNeed, Connectedness: profile.connectedness, Engagement: profile.engagement }).map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <h3>State changes</h3><p>Initial state {profile.initial}</p>{profile.log.length ? <ol>{profile.log.map((l, i) => <li key={i}>Day {l.day} · {l.from} → {l.to}</li>)}</ol> : <p>No state changes recorded.</p>}
      <div className="traction-actions"><button className="ghost" disabled={selected === 0} onClick={() => setSelected(selected! - 1)}>Previous profile</button><button className="ghost" disabled={selected === profiles.length - 1} onClick={() => setSelected(selected! + 1)}>Next profile</button><button className="primary" onClick={() => dialog.current?.close()}>Close</button></div>
    </>}</dialog>
  </section>
}

function CustomerHub({ run, onStudy }: { run: RunRecord; onStudy: () => void }) {
  return <><RunSampleGuide run={run}/><div className="customer-pairs">
    <div className="customer-collection">{run.adaptiveStudy ? <><div className="source-card-head"><SourceIcon kind="journeys"/><SourceBadge kind="journeys"/></div><AdaptiveCustomerList study={run.adaptiveStudy} /></> : <section className="card"><div className="source-card-head"><SourceIcon kind="journeys"/><SourceBadge kind="journeys"/></div><h3>No journey study saved</h3><p>Prepare a study to inspect idea-specific profiles and paths.</p><button className="ghost" onClick={onStudy}>Review study setup</button></section>}</div>
    <details className="card"><summary>Rules profiles · technical details</summary><RuleProfiles run={run} /></details>
  </div><section className="source-section"><div className="source-card-head"><SourceIcon kind="written"/><SourceBadge kind="written"/></div><h2>Written customer stories</h2>
    {run.personas.length ? <Customers run={run} /> : <p className="card">No written stories are saved for this run.</p>}
  </section></>
}

const pips = (p: Persona) => [p.round1Day1Action, p.round2Day14Action, p.round3Day30Action].map((a) => a === 'ADOPT_AND_EVANGELIZE' || a === 'ADOPT_PASSIVELY' || a === 'CONVERT_TO_PAID')

function Customers({ run }: { run: RunRecord }) {
  const [data, setData] = useState<Customers | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [arch, setArch] = useState('all')
  const [page, setPage] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    let live = true; setData(null); setError('')
    api.customers(run.id, true).then(v => { if (live) setData(v) }).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [run.id, run.personas.length])
  const list = useMemo(() => arch === 'all' ? run.personas : run.personas.filter(p => p.archetype === arch), [run.personas, arch])
  const open = selected === null ? undefined : list[selected]
  useEffect(() => { if (selected !== null && !dialog.current?.open) dialog.current?.showModal() }, [selected])
  return <>
    <p className="reading-guide">Written stories are fictional. Day 1, 14 and 30 are scripted snapshots. Select a story to read it and move through the collection.</p>
    {error && <p role="alert" className="error-note">{error}</p>}
    {data?.telemetry && <div className="grid g4">
      <Kpi label="Written stories" value={data.telemetry.customerCount} />
      <Kpi label="Scripted active · day 1" value={data.telemetry.day1Adoption + '%'} />
      <Kpi label="Scripted active · day 14" value={data.telemetry.day14Active + '%'} />
      <Kpi label="Scripted active · day 30" value={data.telemetry.day30Active + '%'} />
    </div>}
    <div className="paired-views source-section">
      {['dot_grid', 'persona_sankey', 'archetype_retention', 'churn_reasons'].map(type => <Live key={type} runId={run.id} spec={{ type }} height={250} />)}
    </div>
    {data?.compare && <p className="caveat">{data.compare.note}</p>}
    <div className="workspace-section-title"><div><p className="workspace-kicker">Individual stories</p><h2>Browse written customers</h2></div>
      <select className="ghost" value={arch} aria-label="Filter by archetype" onChange={e => { setArch(e.target.value); setPage(0) }}>
        <option value="all">All archetypes</option>{Object.entries(ARCHETYPE_LABEL).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    <div className="cust">{list.slice(page * 12, (page + 1) * 12).map((p, i) => <button key={p.id} className="pcard" onClick={() => setSelected(page * 12 + i)}>
      <div className="h"><span>#{p.id} {p.name}</span><span className="a">{p.age}</span></div>
      <div className="a">{p.occupation}, {p.locationCity}</div><div className="a">{ARCHETYPE_LABEL[p.archetype]}</div>
      <div className="b" title="Scripted activity at days 1, 14 and 30">{pips(p).map((on, j) => <span key={j} className={'pip ' + (on ? 'on' : '')}/>)}</div>
    </button>)}</div>
    {!list.length && <p className="muted">No stories match this archetype.</p>}
    {list.length > 0 && <div className="traction-actions"><button className="ghost" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} of {Math.ceil(list.length / 12)}</span><button className="ghost" disabled={(page + 1) * 12 >= list.length} onClick={() => setPage(page + 1)}>Next</button></div>}
    <dialog ref={dialog} className="profile-dialog" onClose={() => setSelected(null)} aria-labelledby="written-profile-title">{open && <>
      <p className="workspace-kicker">Written story</p><h2 id="written-profile-title">#{open.id} {open.name}, {open.age}</h2>
      <p className="muted">{open.occupation}, {open.locationCity} · {ARCHETYPE_LABEL[open.archetype]} · {open.monthlyDisposableBudgetLocal} a month</p>
      <p style={{ marginTop: 8 }}>{open.specificIdentityContext}</p>
      <dl><dt>Day 1</dt><dd>{open.round1Day1Action.replace(/_/g, ' ').toLowerCase()}. {open.round1ReactionNote}</dd>
        <dt>Day 14</dt><dd>{open.round2Day14Action.replace(/_/g, ' ').toLowerCase()}. {open.round2SocialContagionNote}</dd>
        <dt>Day 30</dt><dd>{open.round3Day30Action.replace(/_/g, ' ').toLowerCase()}. {open.round3Day30ReactionNote}</dd>
        <dt>Liked most</dt><dd>{open.favoriteFeature}</dd><dt>Liked least</dt><dd>{open.mostHatedFeature}</dd>
        <dt>Uses today</dt><dd>{open.incumbentToolsUsed.join(', ')}</dd><dt>Memory</dt><dd>{open.episodicMemoryLog.join(' → ')}</dd>
      </dl>
      <div className="traction-actions"><button className="ghost" disabled={selected === 0} onClick={() => setSelected(selected! - 1)}>Previous story</button>
        <button className="ghost" disabled={selected === list.length - 1} onClick={() => setSelected(selected! + 1)}>Next story</button>
        <button className="primary" onClick={() => dialog.current?.close()}>Close</button></div>
    </>}</dialog>
  </>
}

function Validation({ run }: { run: RunRecord }) {
  const c = run.quant.calibration
  const q = run.quant
  return (
    <>
      <section className="card historical-idea"><h3>Idea position in the reference set</h3>
        <p><strong>{(q.probability.p * 100).toFixed(0)}/100 fitted score</strong> · refit interval {(q.probability.low * 100).toFixed(0)}–{(q.probability.high * 100).toFixed(0)}/100</p>
        <p className="caveat">The score ranks the coded idea against the reference set. It does not estimate the chance of business success. {q.validationScope?.note}</p>
      </section>
      <p className="reading-guide">AUC measures ranking, not accuracy: higher means better separation of past outcomes. Brier measures score error; lower is better. Neither validates this idea’s future.</p>
      <details className="disclosure technical"><summary>Historical training and evaluation limits</summary><p>The launches were purposively chosen, mostly in Southeast Asia. Answers were coded and the model fitted on these same cases, so the reported scores are optimistic, not independent proof. Historical fit may not transfer to your market.</p><p>The rules simulation alone scored at chance (AUC 0.48) on the same launches.</p></details>
      <div className="grid g3">
        <Kpi label="Idea check: held-out AUC" value={c.heldOutAuc.toFixed(2)} note={`90% interval ${c.heldOutAuc90[0].toFixed(2)} to ${c.heldOutAuc90[1].toFixed(2)}; 0.50 is a coin flip`} />
        <Kpi label="Brier score" value={c.heldOutBrier.toFixed(3)} note={`vs ${c.baseRateBrier.toFixed(3)} for always guessing the base rate (lower is better)`} />
        <Kpi label="Past launches" value={c.cases} note={`${c.positives} scaled; purposively chosen, mostly Southeast Asia`} />
      </div>

      <div className="sec">How well the idea check works</div>
      <div className="grid g2">
        <Live runId={run.id} spec={{ type: 'roc' }} />
        <Live runId={run.id} spec={{ type: 'reliability' }} />
        <Live runId={run.id} spec={{ type: 'oot_bars' }} />
        <Live runId={run.id} spec={{ type: 'domain_auc' }} />
      </div>
      <div className="sec">This idea among past launches</div>
      <div className="grid g2">
        <Live runId={run.id} spec={{ type: 'case_map' }} height={380} />
        <Live runId={run.id} spec={{ type: 'idea_weights' }} height={380} />
      </div>
      <div className="sec">Nearest launches</div>
      <section className="card">
        {q.analogs.length ? <div className="table-scroll"><table>
          <thead><tr><th>Launch</th><th>Market</th><th>Outcome</th><th>Same answers</th><th>What happened</th></tr></thead>
          <tbody>{run.quant.analogs.map((a) => <tr key={a.caseId}><td>{a.name}</td><td>{a.market}</td><td>{a.direction === 'positive' ? 'Scaled' : 'Did not scale'}</td><td>{a.sharedAnswers.join(', ') || 'none'}</td><td>{a.outcomeSummary}</td></tr>)}</tbody>
        </table></div> : <p>No directly comparable launches were selected for this idea.</p>}
      </section>
    </>
  )
}

type WorkspaceChartSpec = { type: string; title?: string; options?: Record<string, unknown> }
type ChartSourceKind = Extract<SourceKind, 'journeys' | 'rules' | 'written' | 'historical'>
const CHART_SOURCES: ChartSourceKind[] = ['journeys', 'rules', 'written', 'historical']
const DEFAULT_CHARTS: Record<ChartSourceKind, string> = { journeys: 'study_metrics', rules: 'fan', written: 'dot_grid', historical: 'roc' }

function Charts({ run, agentChart, onStudy }: { run: RunRecord; agentChart: WorkspaceChartSpec | null; onStudy: () => void }) {
  const [list, setList] = useState<ChartInfo[]>([])
  const [selection, setSelection] = useState<Partial<Record<ChartSourceKind, WorkspaceChartSpec>>>({})
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true; setList([]); setError(''); setSelection({})
    api.charts(run.id).then(c => { if (live) setList(c) }).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [run.id, run.updatedAt])
  useEffect(() => {
    if (!agentChart) return
    const info = list.find(c => c.type === agentChart.type && c.ready)
    if (!info) return
    const kind = chartSource(info) as ChartSourceKind
    setSelection(s => ({ ...s, [kind]: agentChart }))
    document.getElementById(`chart-source-${kind}`)?.scrollIntoView({ block: 'start' })
  }, [agentChart, list])
  const select = (kind: ChartSourceKind, spec: WorkspaceChartSpec) => setSelection(s => ({ ...s, [kind]: spec }))
  return <div className="chart-library">
    {error && <p role="alert" className="card error-note">{error}</p>}
    {!list.length && !error && <p className="muted">Loading chart library…</p>}
    {list.length > 0 && <div className="paired-views chart-source-grid">{CHART_SOURCES.map(kind => {
      const choices = list.filter(c => chartSource(c) === kind)
      const chosen = selection[kind] ?? { type: DEFAULT_CHARTS[kind] }
      const available = choices.some(c => c.type === chosen.type && c.ready)
      const grouped = ['study_locations', 'study_channels', 'study_segments'].includes(chosen.type)
      return <section className="chart-source-section" id={`chart-source-${kind}`} key={kind}>
        <div className="source-card-head"><SourceIcon kind={kind}/><SourceBadge kind={kind}/></div>
        <h3>{SOURCES[kind].question}</h3><p className="pair-description">{SOURCES[kind].meaning}</p>
        <label className="chart-picker">Chart
          <select value={chosen.type} onChange={e => select(kind, { type: e.target.value })}>
            {choices.map(c => <option key={c.type} value={c.type} disabled={!c.ready}>{c.title}{!c.ready ? ' · unavailable' : ''}</option>)}
          </select>
        </label>
        {available ? <Live runId={run.id} spec={chosen} height={chosen.type === 'study_locations' ? Math.max(280, 70 + (run.adaptiveStudy?.plan.geography.locations.length ?? 0) * 23) : 280} /> : <div className="unavailable-view"><strong>Chart unavailable</strong><p>{choices.find(c => c.type === chosen.type)?.reason ?? 'No completed study or data is saved for this source.'}</p>{kind === 'journeys' && <button className="ghost" onClick={onStudy}>Review study setup</button>}</div>}
        {grouped && run.adaptiveStudy && <div className="chart-controls"><label>Outcome<select value={String(chosen.options?.metric ?? '')} onChange={e => select(kind, { ...chosen, options: { ...chosen.options, metric: e.target.value || undefined } })}><option value="">Default outcome</option>{run.adaptiveStudy.plan.metrics.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
          {chosen.type === 'study_segments' && <label>Group<select value={String(chosen.options?.field ?? '')} onChange={e => select(kind, { ...chosen, options: { ...chosen.options, field: e.target.value || undefined } })}><option value="">Default group</option>{run.adaptiveStudy.plan.segments.map(s => <option key={s.field} value={s.field}>{s.label}</option>)}</select></label>}</div>}
      </section>
    })}</div>}
    {run.pinned.length > 0 && <section className="source-section"><h3>Pinned charts</h3><div className="paired-views">{run.pinned.map((s, i) => <Live key={i} runId={run.id} spec={s as WorkspaceChartSpec} height={260} />)}</div></section>}
  </div>
}

function chartForCitation(id: string): string | null {
  if (id.startsWith('study.metric.')) return 'study_metrics'
  if (id.startsWith('study.group.location.')) return 'study_locations'
  if (id.startsWith('study.group.channel.')) return 'study_channels'
  if (id.startsWith('study.group.segment_')) return 'study_segments'
  if (id.startsWith('study.topic.')) return 'study_topics'
  if (id.startsWith('sim.p50') || id.startsWith('sim.range')) return 'fan'
  if (id.startsWith('sim.day14')) return 'states_area'
  if (id.startsWith('driver.')) return 'driver_bars'
  if (id.startsWith('segment.')) return 'segment_bars'
  if (id.startsWith('lever.') || id.startsWith('option.') || id.startsWith('swing.')) return 'lever_bars'
  if (id.startsWith('analog.')) return 'analog_bars'
  if (id.startsWith('quant.idea')) return 'case_map'
  if (id.startsWith('quant.cal')) return 'roc'
  if (id.startsWith('crowd.')) return 'crowd_vs_rules'
  if (id.startsWith('arch.')) return 'archetype_retention'
  if (id.startsWith('churn.')) return 'churn_reasons'
  return null
}

function AuditView({ run }: { run: RunRecord }) {
  return (
    <div className="chat">
      {run.audit ? (
        <section className="card">
          <p className="workspace-kicker">Conclusion</p><h3>{run.audit.headline}</h3>
          <p className="muted">Written by the agent, {new Date(run.audit.writtenAt).toLocaleString()}. Each item names the stored fact it comes from; items without one were dropped.</p>
          <p className="sec">Findings and evidence</p>
          <details className="disclosure" open><summary>Technical basis</summary>
          {run.audit.findings.length > 0 && <ul className="plain">{run.audit.findings.map((f, i) => <li key={i}><strong>{f.severity}:</strong> {f.text} <span className="muted">[{f.basis}]</span></li>)}</ul>}
          {!run.audit.findings.length && <p className="muted">No fact-linked findings were saved.</p>}
          </details>
          <p className="sec">Risks and unknowns</p>
          {run.audit.risks.length > 0 ? <ul className="plain">{run.audit.risks.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted">No additional risks were recorded.</p>}
          <p className="sec">Recommended next steps</p>
          {run.audit.nextSteps.length > 0 ? <ul className="plain">{run.audit.nextSteps.map((s, i) => <li key={i}><strong>{s.action}</strong>. {s.why} <details className="disclosure"><summary>Advice basis</summary><p>{s.basis}</p></details></li>)}</ul> : <p className="muted">No next steps were recorded.</p>}
        </section>
      ) : <p className="muted">No audit yet. Ask the agent to audit this run.</p>}
      <section className="card"><h3>How to use this audit</h3><p>The audit reviews the saved run, not a new simulation or score. Findings cite stored facts. Next steps are advice, not observed behavior. Validate important decisions with real customers.</p></section>
    </div>
  )
}

function HarnessChatView({ run, onChart }: { run: RunRecord; onChart: (type: string) => void }) {
  return <div className="chat card">
      <h3>Questions answered from this run</h3>
      {run.chat.length === 0 && <p className="muted">Nothing asked yet. Ask in the Harness chat; accepted answers are logged here with the facts they cite.</p>}
      {run.chat.map((t, i) => (
        <section key={i} className="turn">
          <p className="q">{t.question}</p>
          <p className="a">{t.answer}</p>
          <div className="traction-actions">{[...new Set(t.citations.map(chartForCitation).filter((x): x is string => Boolean(x)))].map(type =>
            <button className="ghost" key={type} onClick={() => onChart(type)}>View {type.replace(/^study_/, '').replace(/_/g, ' ')} chart</button>)}</div>
          <details className="disclosure"><summary>Answer type and citations</summary><p className="c"><span className={`kind kind-${t.kind}`}>{t.kind}</span> {t.citations.length ? `cites ${t.citations.join(', ')}` : 'not in the run'} · {new Date(t.at).toLocaleTimeString()}</p></details>
        </section>
      ))}
      <RunConversation runId={run.id} />
    </div>
}
