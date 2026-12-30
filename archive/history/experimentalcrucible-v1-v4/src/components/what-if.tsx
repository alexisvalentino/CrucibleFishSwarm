import { useState } from 'react'
import { Loader2, Play, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StateTag } from '@/components/customers-tab'
import { CHANNEL_LABEL, priceText, type Channel } from '@/engine/market'
import { WHATIF_DAYS, applyChange, changeOptions, type WhatIfChange } from '@/engine/whatif'
import type { Workbench } from '@/hooks/use-workbench'
import { cn } from '@/lib/utils'

const pts = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)} pts`
const SIGNAL_TEXT = {
  consistent: 'Every seed moved the same way.',
  mixed: 'The seeds disagree on the direction, so this is within run-to-run noise.',
  noise: 'Under 1 point on the median, so this is within run-to-run noise.',
} as const

/**
 * What if from day t: one change of price or channel switched on partway through, on the same
 * seeds as the shown run. Days before the switch are identical, so the difference is the change.
 * Sits under "What would change", which tries the same changes from day 0.
 */
export function WhatIf({ wb, onOpenCustomer }: { wb: Workbench; onOpenCustomer: (id: string) => void }) {
  const { s } = wb
  const r = s.result
  const market = r?.config.market
  const opts = market ? changeOptions(market) : undefined
  const [kind, setKind] = useState<'price' | 'channel'>('price')
  const [price, setPrice] = useState<number>()
  const [channel, setChannel] = useState<Channel>()
  const [day, setDay] = useState<number>(14)
  if (!r || !market || !opts) return null
  const w = s.whatIf?.forRun === r ? s.whatIf : undefined
  const pickPrice = price ?? opts.prices.find((v) => v < opts.now.price) ?? opts.prices[0]
  const pickChannel = channel ?? opts.channels[0]
  const change: WhatIfChange | undefined = kind === 'price' ? (pickPrice !== undefined ? { input: 'price', value: pickPrice } : undefined) : pickChannel ? { input: 'channel', value: pickChannel } : undefined
  const blocked = wb.marketChanged ? 'Run again first: your inputs no longer match this result.' : s.running ? 'Running…' : undefined
  const sel = 'h-7 rounded-md border border-tv-border bg-white px-1.5 text-[12px] text-tv-ink focus-visible:border-tv-blue focus-visible:outline-none'

  return (
    <section className="text-[12px] leading-relaxed text-tv-ink-2" aria-label="What if from a later day">
      <h3 className="text-[12px] font-semibold text-tv-ink">What if you change it partway through</h3>
      <p className="text-[11px] text-tv-ink-3">Same seeds and same first days, then one change. The difference at day 30 comes from the change, not luck.</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <select aria-label="What to change" className={sel} value={kind} onChange={(e) => setKind(e.target.value as 'price' | 'channel')}>
          <option value="price" disabled={!opts.prices.length}>
            Price
          </option>
          <option value="channel">Channel</option>
        </select>
        {kind === 'price' ? (
          <select aria-label="New price" className={cn(sel, 'num')} value={pickPrice} onChange={(e) => setPrice(Number(e.target.value))}>
            {opts.prices.map((v) => (
              <option key={v} value={v}>
                {priceText(applyChange(market, { input: 'price', value: v }))}
              </option>
            ))}
          </select>
        ) : (
          <select aria-label="New channel" className={sel} value={pickChannel} onChange={(e) => setChannel(e.target.value as Channel)}>
            {opts.channels.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        )}
        <span className="text-[11px] text-tv-ink-3">from day</span>
        <select aria-label="From day" className={cn(sel, 'num')} value={day} onChange={(e) => setDay(Number(e.target.value))}>
          {WHATIF_DAYS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="sm"
          disabled={!change || !!blocked || s.whatIfRunning}
          onClick={() => change && wb.runWhatIf(change, day)}
          className="h-7 bg-tv-blue px-2 text-[12px] hover:bg-tv-blue-hover"
        >
          {s.whatIfRunning ? <Loader2 className="animate-spin" /> : <Play />} Try
        </Button>
      </div>
      {blocked && wb.marketChanged && <p className="mt-1 text-[11px] text-tv-ink-3">{blocked}</p>}

      {w && (
        <div className="mt-2 rounded-md border border-dashed border-tv-indigo/60 bg-white px-2.5 py-2" data-testid="what-if-result">
          <div className="flex items-start justify-between gap-2">
            <p className="text-tv-ink">
              <span className="font-semibold">{w.label}</span>: day-30 active{' '}
              <span className="num font-semibold text-tv-indigo">{(w.final.p50 * 100).toFixed(1)}%</span> instead of{' '}
              <span className="num">{(r.final.p50 * 100).toFixed(1)}%</span>.
            </p>
            <button type="button" aria-label="Clear what-if" onClick={wb.clearWhatIf} className="rounded p-0.5 text-tv-ink-3 hover:bg-tv-panel hover:text-tv-ink">
              <X className="size-3.5" />
            </button>
          </div>
          <p className="num mt-0.5 text-[11px]">
            Change per seed: median <span className={cn('font-semibold', w.delta.median >= 0 ? 'text-tv-up' : 'text-tv-down')}>{pts(w.delta.median)}</span>, from {pts(w.delta.min)} to {pts(w.delta.max)} across {w.delta.n} seeds.
          </p>
          <p className="text-[11px] text-tv-ink-3">{SIGNAL_TEXT[w.signal]} The dashed line on the chart shows it.</p>
          {w.flipped.length > 0 ? (
            <div className="mt-1.5">
              <p className="text-[11px] font-medium text-tv-ink">
                {w.flipped.length} customer{w.flipped.length === 1 ? '' : 's'} in seed 1 ended differently
              </p>
              <ul className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                {w.flipped.slice(0, 12).map((f) => (
                  <li key={f.id} className="flex items-center gap-1 text-[11px]">
                    <button type="button" onClick={() => onOpenCustomer(f.id)} className="num font-semibold text-tv-blue hover:underline" title={`Open ${f.id} in Customers`}>
                      {f.id}
                    </button>
                    <StateTag state={f.from} />
                    <span className="text-tv-ink-3">→</span>
                    <StateTag state={f.to} />
                  </li>
                ))}
                {w.flipped.length > 12 && <li className="text-[11px] text-tv-ink-3">and {w.flipped.length - 12} more</li>}
              </ul>
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-tv-ink-3">No customer in seed 1 changed between active and not active.</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={s.running || !!s.busy} onClick={wb.runWithWhatIf} className="h-7 border-tv-border text-[12px] text-tv-blue shadow-none">
              Run with {w.change.input === 'price' ? priceText(w.market) : CHANNEL_LABEL[w.market.channel ?? 'unsure']} from day 0
            </Button>
            <span className="text-[11px] text-tv-ink-3">Changes your input and runs in full, so you can start a test on it and compare.</span>
          </div>
          <p className="mt-1 text-[11px] text-tv-ink-3">It shows how the rules respond, not what real customers would do.</p>
        </div>
      )}
    </section>
  )
}
