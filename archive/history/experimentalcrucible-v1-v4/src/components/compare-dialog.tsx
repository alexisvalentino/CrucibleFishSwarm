import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { actionName } from '@/engine/actions'
import { compareRuns, defaultPair, type NumberRow } from '@/engine/compare'
import type { SavedRun } from '@/engine/types'
import { cn, pct, signedPts } from '@/lib/utils'

const runLabel = (r: SavedRun) =>
  `${r.brief.ideaName || 'Untitled'} · ${new Date(r.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · ${actionName(r.result.verdict.action)} · ${pct(r.result.final.p50)}`

/** Changes under half a point are seed noise at the default sizes, so they read as no change. */
const NOISE = 0.005

function Delta({ v }: { v: number }) {
  if (Math.abs(v) < NOISE) return <span className="text-tv-ink-3">no change</span>
  return <span className={cn('num font-semibold', v > 0 ? 'text-tv-up' : 'text-tv-down')}>{signedPts(v)}</span>
}

function NumberTable({ title, rows, caption }: { title: string; rows: NumberRow[]; caption?: string }) {
  return (
    <section className="grid gap-1">
      <h3 className="text-[12px] font-semibold text-tv-ink">{title}</h3>
      {caption && <p className="text-[11px] text-tv-ink-3">{caption}</p>}
      <table className="w-full text-[12px]">
        <thead>
          <tr className="text-left text-[11px] text-tv-ink-3">
            <th className="py-1 font-medium" />
            <th className="py-1 text-right font-medium">Run A</th>
            <th className="py-1 text-right font-medium">Run B</th>
            <th className="py-1 text-right font-medium">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-tv-grid">
              <td className="py-1 pr-2 text-tv-ink-2">{r.name}</td>
              <td className="num py-1 text-right">{pct(r.a)}</td>
              <td className="num py-1 text-right">{pct(r.b)}</td>
              <td className="py-1 text-right">
                <Delta v={r.delta} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Two saved runs side by side: what changed in the inputs and what moved in the result. */
export function CompareDialog({ open, onOpenChange, runs, activeId }: { open: boolean; onOpenChange: (o: boolean) => void; runs: SavedRun[]; activeId?: string }) {
  const [pair, setPair] = useState(() => defaultPair(runs, activeId))
  const ra = runs.find((r) => r.id === pair?.[0])
  const rb = runs.find((r) => r.id === pair?.[1])
  const c = ra && rb && ra.id !== rb.id ? compareRuns(ra, rb) : undefined
  const sorted = [...runs].sort((p, q) => q.createdAt.localeCompare(p.createdAt))
  const pick = (i: 0 | 1) => (e: React.ChangeEvent<HTMLSelectElement>) => setPair((p) => (i === 0 ? [e.target.value, p?.[1] ?? ''] : [p?.[0] ?? '', e.target.value]))
  const sel = 'h-8 w-full min-w-0 rounded-sm border border-tv-border bg-white px-1.5 text-[12px] text-tv-ink'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl gap-0 overflow-y-auto rounded-md border-tv-border p-0 sm:max-w-2xl">
        <div className="h-0.5 bg-tv-blue" />
        <div className="grid gap-4 p-5">
          <div>
            <DialogTitle className="text-[15px] font-semibold text-tv-ink">Compare runs</DialogTitle>
            <DialogDescription className="mt-1 text-[12px] text-tv-ink-3">
              Two saved runs side by side. Run A is the earlier one, so each change reads as what moved since then. Both are simulations of fictional customers.
            </DialogDescription>
          </div>

          {runs.length < 2 ? (
            <p className="text-[12px] text-tv-ink-2">Save at least two runs to compare them. Change something, such as the price, run again and click Save run to get a second run.</p>
          ) : (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                <label className="grid gap-1 text-[11px] text-tv-ink-3">
                  Run A
                  <select aria-label="Run A" value={pair?.[0] ?? ''} onChange={pick(0)} className={sel}>
                    {sorted.map((r) => (
                      <option key={r.id} value={r.id}>
                        {runLabel(r)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  aria-label="Swap runs"
                  title="Swap runs"
                  onClick={() => setPair((p) => p && [p[1], p[0]])}
                  className="grid size-8 place-items-center rounded-sm border border-tv-border text-tv-ink-2 hover:bg-tv-panel"
                >
                  <ArrowLeftRight className="size-3.5" />
                </button>
                <label className="grid gap-1 text-[11px] text-tv-ink-3">
                  Run B
                  <select aria-label="Run B" value={pair?.[1] ?? ''} onChange={pick(1)} className={sel}>
                    {sorted.map((r) => (
                      <option key={r.id} value={r.id}>
                        {runLabel(r)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {!c ? (
                <p className="text-[12px] text-tv-ink-2">Pick two different runs.</p>
              ) : (
                <>
                  {c.a.id !== pair?.[0] && <p className="text-[11px] text-tv-ink-3">Shown in time order: the earlier run is Run A.</p>}
                  {!c.sameIdea && (
                    <p className="rounded-sm border border-[#E0B060] bg-[#FFF6E5] px-2 py-1.5 text-[12px] text-[#8A5300]">
                      These are different ideas, so the differences come from the whole brief, not one change.
                    </p>
                  )}

                  <div className="rounded-md border border-tv-border px-3 py-2 text-[12px] text-tv-ink-2">
                    <span className="font-semibold text-tv-ink">Action:</span> {actionName(c.a.result.verdict.action)}
                    {c.actionChanged ? (
                      <>
                        {' '}
                        → <span className="font-semibold text-tv-blue">{actionName(c.b.result.verdict.action)}</span>
                      </>
                    ) : (
                      ' in both'
                    )}
                    .
                  </div>

                  <section className="grid gap-1">
                    <h3 className="text-[12px] font-semibold text-tv-ink">What changed in the inputs</h3>
                    {c.inputs.length === 0 ? (
                      <p className="text-[12px] text-tv-ink-2">Nothing: the two runs have the same inputs.</p>
                    ) : (
                      <table className="w-full text-[12px]">
                        <thead>
                          <tr className="text-left text-[11px] text-tv-ink-3">
                            <th className="py-1 font-medium" />
                            <th className="py-1 font-medium">Run A</th>
                            <th className="py-1 font-medium">Run B</th>
                          </tr>
                        </thead>
                        <tbody>
                          {c.inputs.map((i) => (
                            <tr key={i.name} className="border-t border-tv-grid align-top">
                              <td className="py-1 pr-2 text-tv-ink-2">{i.name}</td>
                              <td className="py-1 pr-2 break-words">{i.a}</td>
                              <td className="py-1 break-words font-medium">{i.b}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>

                  <NumberTable title="Result" rows={c.headline} />
                  <NumberTable title="Day-30 active share by customer group" rows={c.groups} />
                  {c.drivers.length > 0 ? (
                    <NumberTable
                      title="Drivers that moved most"
                      caption="Each driver's contribution to the day-30 active share: how much the result changes when that driver is switched off."
                      rows={c.drivers}
                    />
                  ) : (
                    <p className="text-[12px] text-tv-ink-2">No driver's contribution moved by half a point or more.</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
