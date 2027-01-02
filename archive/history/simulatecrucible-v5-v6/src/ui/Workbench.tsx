import { useEffect, useState } from 'react'
import type { WorkspaceTab } from './WorkspaceViews'
import type { RunSummary } from '../core/types'

export const groups = ['Pinned', 'Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older', 'Archived'] as const

export function historyGroup(run: Pick<RunSummary, 'createdAt' | 'favorite' | 'inArchive'>, now: Date) {
  if (run.inArchive) return 'Archived'
  if (run.favorite) return 'Pinned'
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  const age = (day(now) - day(new Date(run.createdAt))) / 86400000
  return age <= 0 ? 'Today' : age === 1 ? 'Yesterday' : age <= 7 ? 'Previous 7 days' : age <= 30 ? 'Previous 30 days' : 'Older'
}

export function filterRuns<T extends { title: string }>(runs: T[], search: string) {
  const query = search.trim().toLowerCase()
  return query ? runs.filter(run => run.title.toLowerCase().includes(query)) : runs
}

export function RunStatus({ failed, retry }: { failed: boolean; retry: () => void }) {
  return <section className="run-preparation" role={failed ? 'alert' : 'status'}>
    <h2>{failed ? 'Could not load this run' : 'Opening your workspace…'}</h2>
    {failed && <><p>Check that the local server is running, then retry. Your saved data hasn’t changed.</p>
      <button className="primary" onClick={retry}>Try again</button></>}
  </section>
}

export const views: Record<WorkspaceTab, [string, string]> = {
  overview: ['Overview', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  summary: ['Summary', 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4'],
  customers: ['Customers', 'M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7M18 14q4 1 3 6'],
  traction: ['Behavior', 'M2 12h5l3-9 4 18 3-9h5'],
  experiments: ['Experiments', 'M9 3h6M10 3v7L4 20q0 1 1 1h14q1 0 1-1l-6-10V3M8 14h8'],
  validation: ['Validation', 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6'],
  charts: ['Charts', 'M3 3v18h18M8 16v-4M13 16V6M18 16V9'],
  plan: ['Plan', 'M3 6l2 2 4-5M12 6h9M3 16l2 2 4-5M12 16h9'],
  audit: ['Audit', 'M9 3h6v4H9zM9 5H5v16h14V5h-4M9 12h6M9 16h4'],
  chat: ['Chat', 'M4 4h16q1 0 1 1v12H9l-6 4V5q0-1 1-1M8 9h8M8 13h5'],
}

function Icon({ path }: { path: string }) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none"><path d={path}/></svg>
}

export function RunNavigation({ tab, navigate }: { tab: WorkspaceTab; navigate: (key: WorkspaceTab) => void }) {
  const keys = Object.keys(views) as WorkspaceTab[]
  return <nav className="tabs" aria-label="Run views">
    <select aria-label="Run view" value={tab} onChange={e => navigate(e.target.value as WorkspaceTab)}>
      {keys.map(key => <option key={key} value={key}>{views[key][0]}</option>)}
    </select>
    {keys.map(key => <button key={key} className="tab" aria-current={tab === key ? 'page' : undefined}
      onClick={() => navigate(key)}><Icon path={views[key][1]}/>{views[key][0]}</button>)}
  </nav>
}

export function HarnessCommand() {
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(''), 3500)
    return () => clearTimeout(timer)
  }, [feedback])
  return <div className="harness-command">
    <span role="status">{feedback || 'Start a run in Harness'}</span>
    <div><code>/runcrucible start</code><button aria-label="Copy Harness command" title="Copy Harness command" onClick={async () => {
      try { await navigator.clipboard.writeText('/runcrucible start'); setFeedback('Copied. Paste in Harness.') }
      catch { setFeedback('Select and copy the command') }
    }}><Icon path="M8 8h13v13H8zM5 16H3V3h13v2"/></button></div>
  </div>
}