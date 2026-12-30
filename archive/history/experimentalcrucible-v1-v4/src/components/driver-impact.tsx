import { TipText } from '@/components/ui/info-tip'
import { useState } from 'react'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Slider } from '@/components/ui/slider'
import type { DriverImpact as DI } from '@/engine/types'
import { cn, signedPts } from '@/lib/utils'
import { DRIVER_EVIDENCE } from '@/engine/assumptions'
import { plainDriver } from '@/engine/drivers'
import { EvidenceTag } from '@/components/evidence-tag'

/**
 * Effect of each driver on day-30 active share, measured by turning that driver off with
 * everything else unchanged. Effects interact, so they don't add up to P50.
 * Each driver shows its plain-words name; the technical name is the tooltip. The sensitivity
 * sliders are behind "Adjust rates" until a rate has been changed.
 */
export function DriverImpact({
  drivers,
  onSensitivity,
  onReset,
  disabled,
  printable,
}: {
  drivers: DI[]
  onSensitivity: (id: string, v: number) => void
  onReset: () => void
  disabled?: boolean
  /** In the report: on paper the list grows to fit and the sliders print as a plain number. */
  printable?: boolean
}) {
  const sorted = [...drivers].sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
  const max = Math.max(0.01, ...drivers.map((d) => Math.abs(d.impact)))
  const changed = drivers.some((d) => d.sensitivity !== 1)
  const [adjust, setAdjust] = useState(false)
  const sliders = adjust || changed || !!printable
  const cols = sliders ? 'grid-cols-[minmax(0,12rem)_1fr_3.5rem_5.5rem]' : 'grid-cols-[minmax(0,14rem)_1fr_3.5rem]'
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn('grid items-center gap-x-3 border-b border-tv-border px-3 text-[11px] font-medium text-tv-ink-3', cols)}>
        <span className="flex items-center gap-1">
          What affects it <EvidenceTag e={DRIVER_EVIDENCE} />
        </span>
        <TipText label="About Effect" tip="How much lower or higher day-30 active would be without this driver. Each is tested on its own, so effects don't add up to P50." className="justify-center">Effect</TipText>
        <TipText label="About points" tip="Percentage points of day-30 active share." className="justify-end" align="end">points</TipText>
        {sliders && (
          <span className="flex items-center justify-end gap-1">
            Rate
            {changed && (
              <button
                type="button"
                onClick={onReset}
                className="grid size-6 place-items-center rounded text-tv-blue hover:bg-tv-blue-tint"
                aria-label="Reset all sensitivities"
                title="Reset all sensitivities"
              >
                <RotateCcw className="size-3" />
              </button>
            )}
          </span>
        )}
      </div>
      <ul className={cn('min-h-0 flex-1 overflow-y-auto', printable && 'print:overflow-visible')}>
        {sorted.map((d) => {
          const w = (Math.abs(d.impact) / max) * 50
          const pos = d.impact >= 0
          return (
            <li key={d.id} className={cn('grid items-center gap-x-3 px-3 py-px hover:bg-tv-panel', cols)}>
              <TipText label={`${plainDriver(d.id, d.label)}: technical name`} tip={<>Technical name: <span className="font-semibold text-tv-ink">{d.label}</span></>} className="min-w-0 text-[12px] text-tv-ink">
                <span className="truncate">{plainDriver(d.id, d.label)}</span>
              </TipText>
              <span className="relative h-3">
                <span className="absolute inset-y-0 left-1/2 w-px bg-tv-border" />
                <span
                  className={cn('absolute inset-y-0.5 rounded-[1px]', pos ? 'bg-tv-blue' : 'bg-[#787B86]')}
                  style={pos ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                />
              </span>
              <span className={cn('num text-right text-[12px] font-semibold', pos ? 'text-tv-up' : 'text-tv-down')}>
                {signedPts(d.impact).replace(' pts', '')}
              </span>
              {sliders && (
                <span className="flex items-center gap-1.5">
                  <Slider
                    className={cn('[&_[data-slot=slider-thumb]]:size-3 [&_[data-slot=slider-track]]:h-1', printable && 'print:hidden')}
                    value={[d.sensitivity]}
                    min={0}
                    max={2}
                    step={0.1}
                    disabled={disabled}
                    onValueChange={([v]) => onSensitivity(d.id, v)}
                    aria-label={`${d.label} sensitivity`}
                  />
                  <span className={cn('num w-8 text-right text-[11px]', d.sensitivity === 1 ? 'text-tv-ink-3' : 'font-semibold text-tv-blue')}>{d.sensitivity.toFixed(1)}×</span>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {!printable && !disabled && (
        <div className="flex shrink-0 items-center gap-2 border-t border-tv-border px-3 py-1 text-[11px] text-tv-ink-3 print:hidden">
          {sliders && !changed ? (
            <button type="button" onClick={() => setAdjust(false)} className="-my-1 min-h-7 shrink-0 whitespace-nowrap font-medium text-tv-blue hover:underline">
              Hide rate sliders
            </button>
          ) : !sliders ? (
            <button type="button" onClick={() => setAdjust(true)} className="-my-1 flex min-h-7 shrink-0 items-center gap-1 whitespace-nowrap font-medium text-tv-blue hover:underline">
              <SlidersHorizontal className="size-3" /> Adjust rates
            </button>
          ) : null}
          <span className="truncate" title="Hover or focus a name for its technical label. Rates are hand-set; move one to see how much the result leans on it.">Rates are hand-set. Move one to see how much the result leans on it.</span>
        </div>
      )}
    </div>
  )
}
