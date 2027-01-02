import { useEffect, useRef, useState } from 'react'
import type { RunSummary } from '../core/types'
import { api } from './api'
import { filterRuns, groups, HarnessCommand, historyGroup } from './Workbench'

export function NewSimulation() {
  const dialog = useRef<HTMLDialogElement>(null)
  return <>
    <button className="new-simulation" onClick={() => dialog.current?.showModal()}>
      <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v14M3 10h14" stroke="currentColor" strokeWidth="1.7"/></svg>
      New simulation
    </button>
    <dialog ref={dialog} className="history-dialog" aria-label="New simulation">
      <h2>Start in Harness</h2>
      <p>Paste this command in a new Harness chat. Describe your idea, then review the proposed study. The run will appear in your history when it’s created.</p>
      <HarnessCommand/>
      <button className="ghost" onClick={() => dialog.current?.close()}>Close</button>
    </dialog>
  </>
}

interface Props {
  runs: RunSummary[]
  selected: string | null
  open: (id: string, summary?: boolean) => void
  refresh: () => Promise<void>
  removed: (id: string) => void
  children: React.ReactNode
}

export function RunHistory({ runs, selected, open, refresh, removed, children }: Props) {
  const [search, setSearch] = useState('')
  const [archive, setArchive] = useState(false)
  const [target, setTarget] = useState<RunSummary | null>(null)
  const [rename, setRename] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])
  const selectedArchived = !!runs.find(r => r.id === selected)?.inArchive
  useEffect(() => { if (target) dialog.current?.showModal() }, [target])
  useEffect(() => { setSearch(''); setArchive(selectedArchived) }, [selected, selectedArchived])
  useEffect(() => {
    if (search) list.current?.scrollTo(0, 0)
    else list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [search, selected, archive, runs])
  const pool = runs.filter(r => !!r.inArchive === archive)
  const visible = filterRuns(pool, search)
  const sections = new Map<string, RunSummary[]>()
  for (const r of visible) {
    const group = historyGroup(r, now)
    if (!sections.has(group)) sections.set(group, [])
    sections.get(group)!.push(r)
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError('')
    try { await action(); await refresh(); dialog.current?.close() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <>
    <div className="history-head">
      <h2>{archive ? 'Archived' : 'Saved runs'} <span>{search ? `${visible.length}/` : ''}{pool.length}</span></h2>
      {(archive || runs.some(r => r.inArchive)) && <button onClick={() => { setSearch(''); setArchive(!archive) }}>{archive ? 'Back' : 'Archive'}</button>}
    </div>
    <input className="run-search" type="search" aria-label="Search saved runs" placeholder={archive ? 'Search archive' : 'Search runs'} value={search} onChange={e => setSearch(e.target.value)}/>
    <div className="runs" aria-label="Saved runs" role="region" ref={list}>
      {children}
      {!visible.length && <div role="status" className="runs-empty">{search ? 'No matching runs.' : archive ? 'Archive is empty.' : 'No saved runs yet.'}{search && <button className="ghost" onClick={() => setSearch('')}>Clear search</button>}</div>}
      {groups.map(group => sections.has(group) && <section key={group} className="history-group" aria-label={group}>
        {!archive && <h3>{group}</h3>}
        {sections.get(group)!.map(r => <div key={r.id} className={`run-item ${r.id === selected ? 'on' : ''}`}>
          <button className="run-select" aria-pressed={r.id === selected} onClick={() => open(r.id)} title={`${r.title} · ${new Date(r.createdAt).toLocaleString()} · ${r.personas} stories`}>
            <span className="t">{r.title}</span>
            <span className="s">{r.duplicateOf ? 'Snapshot' : r.studyStatus === 'complete' ? 'Rules + journeys' : r.studyStatus || 'Rules baseline'} · {new Date(r.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          </button>
          <button className="history-more" aria-label={`Actions for ${r.title}`} aria-haspopup="dialog" onClick={() => {
            setTarget(r); setError(''); setRename(false)
          }}>•••</button>
        </div>)}
      </section>)}
    </div>
    <dialog className="history-dialog" ref={dialog} aria-label="Run actions" onClose={() => setTarget(null)} onCancel={e => { if (busy) e.preventDefault() }}>
      {target && <fieldset disabled={busy}>
        <h2>{target.title}</h2>
        {rename ? <form onSubmit={e => {
          e.preventDefault()
          const title = String(new FormData(e.currentTarget).get('title')).trim()
          if (!title) return setError('Enter a name for this run.')
          void perform(async () => { await api.updateHistory(target.id, { title }) })
        }}>
          <label>Run name<input autoFocus name="title" defaultValue={target.title} required maxLength={120}/></label>
          <button className="primary">Save name</button>
        </form> : <div className="history-options">
          <button onClick={() => setRename(true)}>Rename</button>
          {!target.inArchive && <button onClick={() => void perform(async () => { await api.updateHistory(target.id, { favorite: !target.favorite }) })}>{target.favorite ? 'Unpin' : 'Pin'}</button>}
          <button onClick={() => void perform(async () => open((await api.duplicate(target.id)).runId))}>Duplicate results <small>Copy saved results without chat. No new simulation.</small></button>
          {target.studyStatus === 'complete' && <button onClick={() => void perform(async () => open((await api.studyFork(target.id)).runId))}>Create variant <small>Start a linked draft to review in Harness.</small></button>}
          <button onClick={() => { open(target.id, true); dialog.current?.close() }}>Open summary for PDF</button>
          <button onClick={() => void perform(async () => { await api.updateHistory(target.id, { inArchive: !target.inArchive }) })}>{target.inArchive ? 'Restore' : 'Archive'}</button>
          <button className="danger" onClick={() => {
            if (window.confirm(`Delete “${target.title}”? This permanently removes its simulation, personas, evidence, experiments and copied run conversation.`)) void perform(async () => {
              if (!(await api.remove(target.id)).deleted) throw new Error('Run was not deleted')
              removed(target.id)
            })
          }}>Delete</button>
        </div>}
        {error && <p role="alert" className="error-note">{error}</p>}
        <button className="ghost" onClick={() => dialog.current?.close()}>Cancel</button>
      </fieldset>}
    </dialog>
  </>
}