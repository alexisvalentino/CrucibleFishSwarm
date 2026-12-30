import { Download } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { MIN_TESTS_TO_CALIBRATE, SOURCE_LABEL, actualRate, calibrate, insideRange, predictedRate, resultsCsv, resultsOf } from '@/engine/track-record'
import type { SavedRun } from '@/engine/types'
import { cn, pct, signedPts } from '@/lib/utils'

const CALL_STYLE = { go: 'text-tv-up', fix: 'text-[#8A5300]', stop: 'text-tv-down' } as const

/** Download text as a file. Done from a Blob in the browser; nothing is sent anywhere. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * How the model did against the real tests the founder counted. It reports a record. It changes no
 * number in the simulation; a correction is only suggested once there are enough tests to say anything.
 */
export function TrackRecordDialog({ open, onOpenChange, runs }: { open: boolean; onOpenChange: (o: boolean) => void; runs: SavedRun[] }) {
  const rows = resultsOf(runs)
  const c = calibrate(rows.map((x) => x.result))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl gap-0 overflow-y-auto rounded-md border-tv-border p-0 sm:max-w-2xl">
        <div className="h-0.5 bg-tv-blue" />
        <div className="grid gap-4 p-5" data-testid="track-record">
          <div>
            <DialogTitle className="text-[15px] font-semibold text-tv-ink">Track record</DialogTitle>
            <DialogDescription className="mt-1 text-[12px] text-tv-ink-3">
              Your real 14-day counts against what each saved run predicted. It stays in this browser. The prediction was frozen when you saved the run.
            </DialogDescription>
          </div>

          {rows.length === 0 ? (
            <p className="text-[12px] text-tv-ink-2">
              No tests logged yet. Save a run, run the 14-day test from its plan, then log the count under <b>Plan → Log the real result</b>.
            </p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4" data-testid="track-stats">
                <Stat k="Tests logged" v={String(c.n)} />
                <Stat k="Average gap" v={`${(c.meanError * 100).toFixed(1)} pts`} />
                <Stat k="Leans" v={Math.abs(c.bias) < 0.005 ? 'neither way' : `${c.bias > 0 ? 'too low' : 'too high'} (${signedPts(c.bias, 1)})`} />
                <Stat k="Inside the likely range" v={`${Math.round(c.hitRate * 100)}% (aims for about 80%)`} />
              </dl>

              <p className="rounded-sm bg-tv-panel p-2 text-[11px] leading-snug text-tv-ink-2" data-testid="calibration-note">
                {c.ready ? (
                  <>
                    With {c.n} tests the model leans {c.shift < 0 ? 'high' : 'low'}. A correction of <span className="num font-semibold">{c.shift.toFixed(2)}</span> in log-odds, weighted by how many tests there are, would
                    move a 25% prediction to about <span className="num font-semibold">{Math.round(100 / (1 + Math.exp(-(Math.log(1 / 3) + c.shift))))}%</span>. It is shown here and not applied to the simulation.
                  </>
                ) : (
                  <>
                    Not enough tests to correct anything: {c.n} of {MIN_TESTS_TO_CALIBRATE}. A few tests are mostly luck (40 people give a count that moves by about ±3 from chance alone), so the model stays as it is
                    and only the record is shown.
                  </>
                )}
              </p>

              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[11px] text-tv-ink-3">
                    <th className="py-1 font-medium">Idea</th>
                    <th className="py-1 text-right font-medium">Predicted</th>
                    <th className="py-1 text-right font-medium">Real</th>
                    <th className="py-1 text-right font-medium">Call</th>
                    <th className="hidden py-1 text-right font-medium sm:table-cell">Sample</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ run, result: t }) => (
                    <tr key={run.id} className="border-t border-tv-grid">
                      <td className="max-w-[10rem] truncate py-1 pr-2 text-tv-ink-2">{run.brief.ideaName || 'Untitled'}</td>
                      <td className="num py-1 text-right">
                        {pct(predictedRate(t), 0)} <span className="text-tv-ink-3">({pct(t.predicted.low / t.predicted.people, 0)}–{pct(t.predicted.high / t.predicted.people, 0)})</span>
                      </td>
                      <td className={cn('num py-1 text-right font-semibold', insideRange(t) ? 'text-tv-ink' : 'text-tv-down')}>
                        {t.active} of {t.offered} · {pct(actualRate(t), 0)}
                      </td>
                      <td className={cn('py-1 text-right font-semibold capitalize', CALL_STYLE[t.call])}>{t.call}</td>
                      <td className="hidden py-1 text-right text-[11px] text-tv-ink-3 sm:table-cell">{SOURCE_LABEL[t.source]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-tv-ink-3">
                Red means the real rate fell outside the range the run called likely. Where your first users came from matters: people you know usually say yes more often than strangers, which would make the model look low.
              </p>
              <button
                type="button"
                data-testid="export-csv"
                onClick={() => download(`cruciblefish-track-record-${new Date().toISOString().slice(0, 10)}.csv`, resultsCsv(runs))}
                className="flex min-h-8 items-center gap-1.5 justify-self-start rounded border border-tv-border px-2.5 text-[12px] font-medium text-tv-blue hover:border-tv-blue"
              >
                <Download className="size-3.5" /> Download as CSV
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-sm border border-tv-border px-2 py-1.5">
      <dt className="text-[11px] text-tv-ink-3">{k}</dt>
      <dd className="num mt-0.5 font-semibold text-tv-ink">{v}</dd>
    </div>
  )
}
