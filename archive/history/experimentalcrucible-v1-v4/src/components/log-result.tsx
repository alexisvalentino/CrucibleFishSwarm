import { useState } from 'react'
import { plan } from '@/engine/advice'
import { SOURCE_LABEL, actualRate, resultProblem } from '@/engine/track-record'
import { TEST_SOURCES, type TestSource } from '@/engine/types'
import type { Workbench } from '@/hooks/use-workbench'
import { cn, pct } from '@/lib/utils'

const CALL_WORD = {
  go: 'Go: at or above the go mark. Build the smallest real version and charge for it.',
  fix: 'Fix: between the marks. Work on the first fix in the plan and test again.',
  stop: 'Stop: below the stop mark. Change who it is for, the offer or the price before testing again.',
} as const

/**
 * Where the founder types the real 14-day count. It needs a saved run, because the saved run is what froze
 * the prediction. Logging never changes the simulation; see the track record for what it is used for.
 */
export function LogResult({ wb, onOpenRecord }: { wb: Workbench; onOpenRecord: () => void }) {
  const { s } = wb
  const run = s.savedRuns.find((x) => x.id === s.activeRunId)
  const logged = run?.testResult
  const [offered, setOffered] = useState('')
  const [active, setActive] = useState('')
  const [source, setSource] = useState<TestSource | ''>('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const people = s.result ? plan(s.brief, s.result).test.people : 40

  return (
    <details className="group rounded-md border border-tv-border bg-white" data-testid="log-result" open={!!logged || undefined}>
      <summary className="flex min-h-7 cursor-pointer items-center gap-1 px-2.5 text-[12px] font-medium text-tv-blue">
        Log the real result
        <span className="ml-auto text-[11px] font-normal text-tv-ink-3">{logged ? 'logged' : 'after your 14-day test'}</span>
      </summary>
      <div className="grid gap-2 border-t border-tv-border p-2.5 text-[12px] text-tv-ink-2">
        {!run ? (
          <p className="text-[11px] leading-snug text-tv-ink-3">
            Save the run first with <b>Save run</b>. The saved run keeps the prediction you are testing against, so the result can’t move it.
          </p>
        ) : logged ? (
          <>
            <p data-testid="logged-summary">
              <span className="num font-semibold text-tv-ink">{logged.active} of {logged.offered}</span> ({pct(actualRate(logged), 0)}) were still using it or paying. The run expected about{' '}
              <span className="num">{logged.predicted.expected} of {logged.predicted.people}</span>.
            </p>
            <p className={cn('text-[11px] font-medium', logged.call === 'go' ? 'text-tv-up' : logged.call === 'stop' ? 'text-tv-down' : 'text-[#8A5300]')}>{CALL_WORD[logged.call]}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onOpenRecord} className="min-h-7 rounded border border-tv-border px-2 text-[11px] font-medium text-tv-blue hover:border-tv-blue">
                See track record
              </button>
              <button type="button" onClick={() => void wb.clearResult(run.id)} className="min-h-7 rounded border border-tv-border px-2 text-[11px] text-tv-ink-2 hover:border-tv-down hover:text-tv-down">
                Remove this result
              </button>
            </div>
          </>
        ) : (
          <form
            className="grid gap-2"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault()
              const input = { offered: Number(offered), active: Number(active), source: source as TestSource, note }
              const problem = resultProblem(input)
              if (problem) return setError(problem)
              setError(undefined)
              setBusy(true)
              try {
                await wb.logResult(run.id, input)
                setOffered('')
                setActive('')
                setNote('')
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not log the result.')
              } finally {
                setBusy(false)
              }
            }}
          >
            <p className="text-[11px] leading-snug text-tv-ink-3">
              Count what people did on day 14, not what they said. The plan offered it to {people}; enter the number you actually offered it to.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-[11px] font-medium text-tv-ink-2">
                People offered
                <input type="number" min={1} inputMode="numeric" value={offered} onChange={(e) => setOffered(e.target.value)} placeholder={String(people)} className="num h-[30px] rounded-md border border-tv-border px-2 text-[12px]" />
              </label>
              <label className="grid gap-1 text-[11px] font-medium text-tv-ink-2">
                Still using or paying
                <input type="number" min={0} inputMode="numeric" value={active} onChange={(e) => setActive(e.target.value)} className="num h-[30px] rounded-md border border-tv-border px-2 text-[12px]" />
              </label>
            </div>
            <label className="grid gap-1 text-[11px] font-medium text-tv-ink-2">
              Where the people came from
              <select value={source} onChange={(e) => setSource(e.target.value as TestSource)} className="h-[30px] rounded-md border border-tv-border bg-white px-2 text-[12px]">
                <option value="">Choose…</option>
                {TEST_SOURCES.map((k) => (
                  <option key={k} value={k}>
                    {SOURCE_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-[11px] font-medium text-tv-ink-2">
              Note (optional)
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="h-[30px] rounded-md border border-tv-border px-2 text-[12px]" />
            </label>
            {error && (
              <p role="alert" className="text-[11px] text-tv-down">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className="h-8 rounded-md bg-tv-blue px-3 text-[12px] font-semibold text-white hover:bg-tv-blue-hover disabled:opacity-50">
              Log result
            </button>
          </form>
        )}
      </div>
    </details>
  )
}
