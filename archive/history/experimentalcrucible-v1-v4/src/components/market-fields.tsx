import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/segmented'
import {
  BUYER_LABEL, CHANNEL_LABEL, CURRENCIES, FREQUENCY_LABEL, PAIN_LABEL, PRICING_DEFAULTS, PRICING_LABEL, READINESS_LABEL, REFERENCE_PRICE, REGULATED_LABEL,
  SWITCHING_LABEL, TRUST_LABEL, USES_PER_MONTH, currencyOf, fromUsd, isFree, money, monthlyUsd, priceText, pricingOf, referencePrice, referenceSource, spendMismatch, trialDaysOf, usesPerMonth,
  simMarket, sweepValue, withPricing, withSweepValue, COMPETITION_LABEL, REGULATION_LABEL, UNIT_ECONOMICS_LABEL,
  type Competition, type ReferenceAnswers, type Regulation, type UnitEconomics,
  type Buyer, type Channel, type Currency, type Frequency, type MarketInputs, type Pain, type Pricing, type PricingModel, type SupplyReadiness,
  type Regulated, type Switching, type TrustKind,
} from '@/engine/market'
import { bestPrice, priceRange, rowValue } from '@/engine/pricing'
import { Slider } from '@/components/ui/slider'
import type { Workbench } from '@/hooks/use-workbench'
import { cn } from '@/lib/utils'

const MODEL_HINT: Record<PricingModel, string> = {
  subscription: 'A fixed charge every month or year.',
  one_time: `Paid once. Compared with monthly prices as if spread over 12 months.`,
  commission: 'A share of each order or booking, as on a marketplace.',
  per_use: 'A charge each time they use it.',
  per_seat: 'A monthly charge per user on a team.',
  freemium: 'Free to start; some move to a paid plan.',
  free: 'Nobody pays. Optionally earn from ads per active user.',
}

/** Starting pricing when the founder switches model, carrying the current monthly amount where it makes sense. */
function startPricing(model: PricingModel, cur: Pricing): Pricing {
  const amount = cur.model === 'commission' || cur.model === 'free' ? 0 : cur.amount
  switch (model) {
    case 'subscription':
      return { model, amount, period: 'month' }
    case 'commission':
      return { model, amount: 0, takeRate: PRICING_DEFAULTS.takeRate, feePaidBy: 'provider' }
    case 'per_seat':
      return { model, amount, seats: PRICING_DEFAULTS.seats }
    case 'freemium':
      return { model, amount, freeKind: 'tier' }
    case 'free':
      return { model, amount: 0 }
    default:
      return { model, amount }
  }
}

type ChosenChannel = Exclude<Channel, 'unsure'>
const CHANNEL_CHOICES = Object.fromEntries(Object.entries(CHANNEL_LABEL).filter(([k]) => k !== 'unsure')) as Record<ChosenChannel, string>

const select = 'h-[30px] w-full rounded-md border border-tv-border bg-white px-2 text-[12px] text-tv-ink focus-visible:border-tv-blue focus-visible:outline-none'

/** The basic answers that change the simulation. The optional ones are in MarketDetail, under More market detail. */
export function MarketFields({ market: m, onChange, wb }: { market: MarketInputs; onChange: (m: MarketInputs) => void; wb: Workbench }) {
  const p = pricingOf(m)
  const c = currencyOf(m)
  const setPricing = (next: Partial<Pricing>) => onChange(withPricing(m, { ...p, ...next }))
  const free = isFree(m)
  const refUsd = referencePrice(m)
  const monthly = monthlyUsd(m)

  return (
    // minmax(0,1fr): long button rows such as "Who pays" shrink with the panel instead of pushing it wider.
    <section className="grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-md border border-tv-border bg-white p-2.5">
      <span className="text-[12px] font-semibold text-tv-ink">Market inputs</span>

      <div className="grid gap-1">
        <span className="text-[11px] font-medium text-tv-ink-2">Who pays</span>
        <Segmented<Buyer>
          label="Who pays"
          value={m.buyer}
          onChange={(buyer) => onChange(withPricing({ ...m, buyer }, p))}
          className="w-full"
          options={(Object.keys(BUYER_LABEL) as Buyer[]).map((v) => ({ value: v, label: BUYER_LABEL[v] }))}
        />
      </div>

      <div className="grid grid-cols-[1fr_96px] gap-2">
        <label className="grid gap-1">
          <span className="text-[11px] font-medium text-tv-ink-2">How you charge</span>
          <select aria-label="How you charge" className={select} value={p.model} onChange={(e) => onChange(withPricing(m, startPricing(e.target.value as PricingModel, p)))}>
            {(Object.keys(PRICING_LABEL) as PricingModel[]).map((k) => (
              <option key={k} value={k}>
                {PRICING_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-[11px] font-medium text-tv-ink-2">Currency</span>
          <select aria-label="Currency" className={select} value={c} onChange={(e) => onChange(withPricing({ ...m, currency: e.target.value as Currency }, p))}>
            {CURRENCIES.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="-mt-1.5 text-[11px] text-tv-ink-3">{MODEL_HINT[p.model]}</p>

      <PriceInputs p={p} c={c} f={m.frequency} setPricing={setPricing} />
      <PriceSlider m={m} onChange={onChange} />

      {/* Every price is judged against this when it's set, so it sits with the price, not under More market detail. */}
      {p.model !== 'free' && (
        <MoneyField
          label={`They pay today / month (${c}, optional)`}
          value={m.currentSpend}
          placeholder={`${Math.round(fromUsd(REFERENCE_PRICE[m.buyer], c))} (typical)`}
          onCommit={(v) => onChange({ ...m, currentSpend: v > 0 ? v : undefined })}
        />
      )}
      {(() => {
        const mm = spendMismatch(m)
        if (!mm) return null
        return (
          <p className="rounded-sm border border-[#F2D7A6] bg-[#FFF9EE] px-2 py-1 text-[11px] text-[#6B4300]" data-testid="spend-mismatch">
            You entered {money(mm.entered, c)} a month, but {money(pricingOf(m).orderValue ?? 0, c)} per order × {usesPerMonth(pricingOf(m), m.frequency)} a month is {money(mm.orders, c)}. This price is being judged against {money(mm.entered, c)}, which makes it look {Math.round(monthly / Math.max(refUsd, 1e-9) * 10) / 10} times the going rate. For a commission, leave this empty so only your fee counts.{' '}
            <button type="button" className="font-semibold text-tv-blue hover:underline" onClick={() => onChange({ ...m, currentSpend: undefined })}>
              Clear it
            </button>
          </p>
        )
      })()}

      <div className="grid gap-1">
        <span className="text-[11px] font-medium text-tv-ink-2">How often the problem comes up</span>
        <Segmented<Frequency>
          label="How often the problem comes up"
          value={m.frequency}
          onChange={(frequency) => onChange({ ...m, frequency })}
          className="w-full"
          options={(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((v) => ({ value: v, label: FREQUENCY_LABEL[v] }))}
        />
      </div>

      <p className="text-[11px] text-tv-ink-3" data-testid="price-summary">
        {free
          ? 'Free: nobody moves to paying.'
          : monthly <= 0
            ? p.model === 'commission'
              ? 'Enter the typical order value so the model can judge the price.'
              : 'No price yet: enter one so the model can judge it. Until then the price has no effect, as if it matched what they pay today.'
            : (() => {
                const perMonth = `${money(fromUsd(monthly, c), c)}/month`
                const vs = `compared with ${money(fromUsd(refUsd, c), c)}/month (${referenceSource(m)}).`
                // "$15/month works out to $15/month" says nothing; only convert when the price isn't already monthly.
                const trial = trialDaysOf(p) ? `, after a ${trialDaysOf(p)}-day free trial` : ''
                return priceText(m, { trial: false }) === perMonth ? `${perMonth} per buyer${trial}, ${vs}` : `${priceText(m)} works out to ${perMonth} per buyer, ${vs}`
              })()}
      </p>

      <PriceCheck m={m} onChange={onChange} wb={wb} />
    </section>
  )
}

/** How many of the optional market answers are set. */
export const detailCount = (m: MarketInputs) =>
  [m.switching, m.channel === 'unsure' ? undefined : m.channel, m.trustKinds?.length ? 1 : undefined, m.supply].filter(Boolean).length

/** The five questions that matter most to the idea check: how many are answered, of the three that have no safe default. */
export const keyAnswered = (m: MarketInputs) => [m.pain, m.reference?.competition, m.reference?.unitEconomics].filter(Boolean).length

/** The optional market answers, shown under More market detail. Empty means the middle answer. */
export function MarketDetail({ market: m, onChange }: { market: MarketInputs; onChange: (m: MarketInputs) => void }) {
  return (
    <section className="grid gap-2.5" aria-label="More market detail" data-testid="market-detail">
      <p className="text-[11px] text-tv-ink-3">Optional. These change the simulation. Empty means the middle answer.</p>
      <Choice<Switching> label="Effort to switch from what they use now" value={m.switching} labels={SWITCHING_LABEL} onChange={(switching) => onChange({ ...m, switching })} />
      {/* "Not sure" gives the same result as no answer, so only the real channels are offered. Older briefs saved with it show as empty. */}
      <Choice<ChosenChannel>
        label="How you'll reach the first users"
        value={m.channel === 'unsure' ? undefined : m.channel}
        labels={CHANNEL_CHOICES}
        onChange={(channel) => onChange({ ...m, channel })}
        wrap
      />
      <TrustKinds m={m} onChange={onChange} />
      <SupplyFields m={m} onChange={onChange} />
    </section>
  )
}

/**
 * The questions that decide the idea check most, kept in the main form. How painful the problem is
 * also changes the simulation; the other four are read by the idea check only. An empty answer means
 * the middle one, and the idea check says which are still empty.
 */
export function KeyQuestions({ market: m, onChange }: { market: MarketInputs; onChange: (m: MarketInputs) => void }) {
  const r = m.reference ?? {}
  // Clearing every answer removes the field, so the brief is the same as one that never had them.
  const set = (next: Partial<ReferenceAnswers>) => {
    const merged = Object.fromEntries(Object.entries({ ...r, ...next }).filter(([, v]) => v !== undefined && v !== false)) as ReferenceAnswers
    const { reference: _old, ...rest } = m
    onChange(Object.keys(merged).length ? { ...rest, reference: merged } : rest)
  }
  return (
    <section className="grid gap-2.5" aria-label="Key questions" data-testid="key-questions">
        <Choice<Pain> label="How painful is the problem?" value={m.pain} labels={PAIN_LABEL} onChange={(pain) => onChange({ ...m, pain })} />
      <div className="grid gap-2.5" data-testid="reference-fields">
        <Choice<UnitEconomics> label="Does the fee cover the cost of serving each customer?" value={r.unitEconomics} labels={UNIT_ECONOMICS_LABEL} onChange={(unitEconomics) => set({ unitEconomics })} />
        <Choice<Competition> label="Competitors with the same offer at launch" value={r.competition} labels={COMPETITION_LABEL} onChange={(competition) => set({ competition })} />
        <Choice<Regulation> label="Rules you must follow to operate" value={r.regulation} labels={REGULATION_LABEL} onChange={(regulation) => set({ regulation })} />
        <label className="flex min-h-6 cursor-pointer items-center gap-1.5 text-[12px] text-tv-ink-2">
          <input type="checkbox" checked={!!r.subsidy} onChange={(e) => set({ subsidy: e.target.checked })} className="size-4 accent-[var(--color-tv-blue)]" />
          The plan relies on discounts or paying providers more than it earns
        </label>
      </div>
    </section>
  )
}
/** Free days before anyone is asked to pay. Empty is no trial. */
function TrialField({ p, setPricing }: { p: Pricing; setPricing: (next: Partial<Pricing>) => void }) {
  const days = trialDaysOf(p)
  return (
    <div className="grid gap-1" data-testid="trial-field">
      <MoneyField label="Free trial (days, optional)" value={p.trialDays} placeholder="none" onCommit={(v) => setPricing({ trialDays: v > 0 ? Math.min(365, Math.round(v)) : undefined })} />
      {days > 0 && (
        <p className="text-[11px] text-tv-ink-3" data-testid="trial-note">
          {days >= 30
            ? `A ${days}-day trial runs past the 30-day window, so nobody is asked to pay inside it and the simulation shows no payers. Read the active share, and test whether people stay once the trial ends.`
            : `Nobody is asked to pay in the first ${days} days after they try it. The rule that people pay less at a higher price is unchanged.`}
        </p>
      )}
    </div>
  )
}

/** The price fields for the chosen model. */function PriceInputs({ p, c, f, setPricing }: { p: Pricing; c: Currency; f: Frequency; setPricing: (next: Partial<Pricing>) => void }) {
  const amount = (label: string) => <MoneyField label={`${label} (${c})`} value={p.amount} onCommit={(amount) => setPricing({ amount })} />
  switch (p.model) {
    case 'subscription':
      return (
        <div className="grid gap-2">
          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            {amount('Price')}
            <Segmented<'month' | 'year'> label="Billing period" value={p.period ?? 'month'} onChange={(period) => setPricing({ period })} options={[{ value: 'month', label: '/ month' }, { value: 'year', label: '/ year' }]} />
          </div>
          <TrialField p={p} setPricing={setPricing} />
        </div>
      )
    case 'one_time':
      return amount('Price, paid once')
    case 'per_use':
      return (
        <div className="grid grid-cols-2 gap-2">
          {amount('Price per use')}
          <MoneyField label="Uses per buyer / month" value={p.perMonth} placeholder={String(USES_PER_MONTH[f])} onCommit={(perMonth) => setPricing({ perMonth: perMonth || undefined })} />
        </div>
      )
    case 'per_seat':
      return (
        <div className="grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            {amount('Price per seat / month')}
            <MoneyField label="Seats per customer" value={p.seats} placeholder={String(PRICING_DEFAULTS.seats)} onCommit={(seats) => setPricing({ seats: seats ? Math.round(seats) : undefined })} />
          </div>
          <TrialField p={p} setPricing={setPricing} />
        </div>
      )
    case 'freemium':
      return (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          {amount('Paid plan / month')}
          <Segmented<'tier' | 'trial'> label="Free part" value={p.freeKind ?? 'tier'} onChange={(freeKind) => setPricing({ freeKind })} options={[{ value: 'tier', label: 'Free tier' }, { value: 'trial', label: 'Free trial' }]} />
        </div>
      )
    case 'commission':
      return (
        <div className="grid gap-2">
          <div className="grid grid-cols-3 gap-2">
            {/* Empty means the usual 15%; a typed 0 is kept as 0, not turned into 15%. */}
            <MoneyField label="Fee %" value={p.takeRate} placeholder={String(PRICING_DEFAULTS.takeRate)} emptyAs={NaN} onCommit={(takeRate) => setPricing({ takeRate: Number.isFinite(takeRate) ? Math.min(100, Math.max(0, takeRate)) : undefined })} />
            <MoneyField label={`Order value (${c})`} value={p.orderValue} onCommit={(orderValue) => setPricing({ orderValue: orderValue || undefined })} />
            <MoneyField label="Orders / month" value={p.perMonth} placeholder={String(USES_PER_MONTH[f])} onCommit={(perMonth) => setPricing({ perMonth: perMonth || undefined })} />
          </div>
          <Segmented<'provider' | 'buyer'>
            label="Who pays the fee"
            value={p.feePaidBy ?? 'provider'}
            onChange={(feePaidBy) => setPricing({ feePaidBy })}
            className="w-full"
            options={[{ value: 'provider', label: 'Provider pays fee' }, { value: 'buyer', label: 'Buyer pays fee' }]}
          />
        </div>
      )
    case 'free':
      return <MoneyField label={`Ad revenue per active user / month (${c}, optional)`} value={p.revenuePerUser} onCommit={(v) => setPricing({ revenuePerUser: v || undefined })} />
  }
}

function Choice<T extends string>({ label, value, labels, onChange, wrap }: { label: string; value?: T; labels: Record<T, string>; onChange: (v: T | undefined) => void; wrap?: boolean }) {
  const keys = Object.keys(labels) as T[]
  return (
    <div className="grid gap-1">
      <span className="flex items-center justify-between text-[11px] font-medium text-tv-ink-2">
        {label}
        {value !== undefined && (
          <button type="button" className="font-normal text-tv-blue hover:underline" onClick={() => onChange(undefined)}>
            Clear
          </button>
        )}
      </span>
      <Segmented<T | ''>
        label={label}
        value={value ?? ''}
        onChange={(v) => onChange(v === '' ? undefined : (v as T))}
        className={cn('w-full', wrap && 'flex-wrap')}
        options={keys.map((k) => ({ value: k, label: labels[k] }))}
      />
    </div>
  )
}

/** Kinds of trust risk. Ticking any replaces the single on/off answer. */
function TrustKinds({ m, onChange }: { m: MarketInputs; onChange: (m: MarketInputs) => void }) {
  // Old briefs have only the on/off answer; show it as "Personal data" was never picked, so keep the flag visible.
  const kinds = m.trustKinds ?? []
  const legacy = !m.trustKinds && m.trustRisk
  const toggle = (k: TrustKind) => {
    const next = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]
    onChange({ ...m, trustKinds: next, trustRisk: next.length > 0 })
  }
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-[11px] font-medium text-tv-ink-2">What customers trust you with</legend>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {(Object.keys(TRUST_LABEL) as TrustKind[]).map((k) => (
          <label key={k} className="flex min-h-6 cursor-pointer items-center gap-1.5 text-[12px] text-tv-ink-2">
            <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} className="size-4 accent-[var(--color-tv-blue)]" />
            {TRUST_LABEL[k]}
          </label>
        ))}
      </div>
      {legacy && <p className="text-[11px] text-tv-ink-3">This idea has the older "trust risk: on" answer. Tick the kinds that apply to replace it.</p>}
    </fieldset>
  )
}

/**
 * Regulated products. Display only: the rules ignore it, the AI audit and report flag the risks.
 * Shown with the idea description, not the market inputs, because it doesn't change the simulation.
 */
export function RegulatedKinds({ m, onChange }: { m: MarketInputs; onChange: (m: MarketInputs) => void }) {
  const kinds = m.regulated ?? []
  const toggle = (k: Regulated) => {
    const next = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]
    onChange({ ...m, regulated: next.length ? next : undefined })
  }
  return (
    // Most ideas tick none, so the list starts closed and opens when one is ticked.
    <details className="group" open={kinds.length > 0 || undefined}>
      <summary className="flex min-h-6 cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-tv-ink-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
        Sells or advertises alcohol, tobacco, gambling, medicine, loans or similar?
        {kinds.length > 0 && <span className="font-normal text-tv-ink-3">({kinds.length} ticked)</span>}
      </summary>
    <fieldset className="mt-1 grid gap-1 pl-4">
      <legend className="sr-only">Regulated products you sell, advertise or help people use (optional)</legend>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {(Object.keys(REGULATED_LABEL) as Regulated[]).map((k) => (
          <label key={k} className="flex min-h-6 cursor-pointer items-center gap-1.5 text-[12px] text-tv-ink-2">
            <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} className="size-4 accent-[var(--color-tv-blue)]" />
            {REGULATED_LABEL[k]}
          </label>
        ))}
      </div>
      <p className="text-[11px] text-tv-ink-3">Doesn't change the numbers. The AI audit and the report flag legal, app store and ad rules to check.</p>
    </fieldset>
    </details>
  )
}

/** Two-sided marketplaces: the providers side. */
function SupplyFields({ m, onChange }: { m: MarketInputs; onChange: (m: MarketInputs) => void }) {
  const s = m.supply
  return (
    <div className="grid gap-1.5">
      <label className="flex min-h-6 cursor-pointer items-center gap-2 text-[12px] text-tv-ink-2">
        <input
          type="checkbox"
          checked={!!s}
          onChange={(e) => onChange({ ...m, supply: e.target.checked ? { needed: 20, atStart: 5, readiness: 'some' } : undefined })}
          className="size-4 accent-[var(--color-tv-blue)]"
        />
        Two-sided: I also need providers (cleaners, tutors, sellers…)
      </label>
      {s && (
        <div className="grid gap-2 rounded-sm bg-tv-panel p-2">
          <div className="grid grid-cols-2 gap-2">
            <MoneyField label="Providers needed" value={s.needed} onCommit={(v) => onChange({ ...m, supply: { ...s, needed: Math.max(1, Math.round(v) || 1) } })} />
            <MoneyField label="Signed up at start" value={s.atStart} onCommit={(v) => onChange({ ...m, supply: { ...s, atStart: Math.round(v) } })} />
          </div>
          <Segmented<SupplyReadiness>
            label="How easy providers are to sign up"
            value={s.readiness}
            onChange={(readiness) => onChange({ ...m, supply: { ...s, readiness } })}
            className="w-full"
            options={(Object.keys(READINESS_LABEL) as SupplyReadiness[]).map((k) => ({ value: k, label: READINESS_LABEL[k] }))}
          />
          <p className="text-[11px] text-tv-ink-3">Too few providers means customers can't get served: fewer start and more give up after trying. Providers join faster as customers grow.</p>
        </div>
      )}
    </div>
  )
}

/** Runs the setup at 7 values of the main price (or take rate) and compares revenue. */
function PriceCheck({ m, onChange, wb }: { m: MarketInputs; onChange: (m: MarketInputs) => void; wb: Workbench }) {
  const p = pricingOf(m)
  const c = currencyOf(m)
  const pc = wb.s.priceCheck
  const pcP = pc ? pricingOf(pc.market) : undefined
  // Shown only while it matches every input except the swept value.
  const pcFresh =
    pc && pcP &&
    JSON.stringify({ ...pc.market, pricePerMonth: 0, pricing: withSweepValue(pcP, 0) }) === JSON.stringify({ ...simMarket(m), pricePerMonth: 0, pricing: withSweepValue(p, 0) })
  const best = pcFresh ? bestPrice(pc.rows) : undefined
  const profiles = pc?.profiles ?? wb.s.profiles
  const step = Math.round((100 / profiles) * 10) / 10
  const commission = p.model === 'commission'
  const unit = commission ? 'Fee %' : `${c} ${{ subscription: p.period === 'year' ? '/ year' : '/ month', one_time: 'once', per_use: '/ use', per_seat: '/ seat', freemium: '/ month', commission: '', free: '' }[p.model]}`
  const fmt = (v: number) => (commission ? `${v}%` : money(v, c))
  // One simulated paying person at the best value. Gaps smaller than that are noise.
  const onePerson = best ? (best.payingShare > 0 ? best.revenuePer1000 / (best.payingShare * profiles) : 0) : 0
  const near = best && pc ? pc.rows.filter((r) => r !== best && best.revenuePer1000 - r.revenuePer1000 <= onePerson + 1e-9) : []
  const mine = sweepValue(p)

  if (p.model === 'free') return null
  return (
    <div className="grid gap-1.5 border-t border-tv-border pt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-tv-ink-2">{commission ? 'Not sure on the fee?' : 'Not sure on price?'}</span>
        <Button type="button" variant="outline" size="sm" className="h-7 border-tv-border text-[12px] text-tv-blue shadow-none" onClick={() => wb.checkPrices()} disabled={commission && !(p.orderValue && p.orderValue > 0)}>
          {pcFresh ? 'Re-check prices' : 'Check 7 prices'}
        </Button>
      </div>
      {pcFresh && best ? (
        <>
          <table className="num w-full text-[11px]" aria-label="Price check">
            <thead className="text-tv-ink-3">
              <tr>
                <th className="text-left font-medium">{unit}</th>
                <th className="text-right font-medium">Paying D30</th>
                <th className="text-right font-medium">Revenue / 1k people</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pc.rows.map((row) => {
                const v = rowValue(row)
                const isBest = row === best
                const isMine = v === mine
                return (
                  <tr key={v} className={cn(isBest && 'font-semibold text-tv-blue', !isBest && 'text-tv-ink-2')}>
                    <td className="py-0.5">
                      {v}
                      {isMine && <span className="ml-1 font-sans text-[11px] text-tv-ink-3">yours</span>}
                    </td>
                    <td className="text-right">{(row.payingShare * 100).toFixed(1)}%</td>
                    <td className="text-right">{money(row.revenuePer1000, c)}</td>
                    <td className="w-14 text-right">
                      {!isMine && (
                        <button type="button" className="font-sans text-[11px] text-tv-blue hover:underline" onClick={() => onChange(withPricing(m, withSweepValue(p, v)))} aria-label={`Set my price to ${fmt(v)}`}>
                          Set price
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="grid gap-1 rounded-sm bg-tv-panel px-2 py-1.5 text-[11px] leading-snug text-tv-ink-2">
            {commission && p.feePaidBy !== 'buyer' && !m.supply ? (
              <p className="font-medium text-[#8A5300]">
                The model can't pick a fee here: buyers don't see a fee the provider pays, so a higher fee always looks better. Set up the provider side under More market detail, or ask providers what they would accept.
              </p>
            ) : (
              <p>
                Highest simulated revenue: <span className="font-semibold text-tv-ink">{fmt(rowValue(best))}</span>
                {near.length > 0 && <>, but {near.map((r) => fmt(rowValue(r))).join(', ')} {near.length === 1 ? 'is' : 'are'} within one simulated customer of it</>}.
              </p>
            )}
            <p className="text-tv-ink-3">
              Where this comes from: one hand-set rule. Each price is turned into a monthly figure per buyer and each doubling above {referenceSource(m)} makes paying less likely. It is not fitted to real buyers, so it can't tell you what your market will pay.
              {commission && p.feePaidBy !== 'buyer' && ' The buyer doesn\u2019t see a fee the provider pays, so the fee only changes revenue here, and the supply side if you set one.'}
              {p.model === 'one_time' && ' Revenue counts each buyer paying once inside the 30 days.'}
            </p>
            <p className="text-tv-ink-3">
              Each price runs {pc.profiles} simulated people, so one person is {step}% and smaller gaps are noise. Use this to pick 2 or 3 prices to test with real people.
            </p>
          </div>
        </>
      ) : (
        <p className="text-[11px] text-tv-ink-3">
          {commission && !(p.orderValue && p.orderValue > 0)
            ? 'Enter the order value first.'
            : `Runs this setup at 7 ${commission ? 'fee rates' : 'prices'} and compares paying customers and revenue, using the model's price rule. Runs locally, no AI calls.`}
        </p>
      )}
    </div>
  )
}

const STEPS = 1000

/**
 * Drag the price (or the fee rate) and the chart follows. The span runs from a quarter to four times the
 * reference price, spaced by ratio, because doubling a price is the step the model's price rule counts.
 */
function PriceSlider({ m, onChange }: { m: MarketInputs; onChange: (m: MarketInputs) => void }) {
  const range = priceRange(m)
  const p = pricingOf(m)
  if (!range) return null
  const cur = sweepValue(p)
  const { lo, hi, log } = range
  const toPos = (v: number) => {
    const x = Math.min(hi, Math.max(lo, v > 0 ? v : lo))
    return Math.round((log ? Math.log(x / lo) / Math.log(hi / lo) : (x - lo) / (hi - lo)) * STEPS)
  }
  const fromPos = (n: number) => {
    const t = n / STEPS
    const v = log ? lo * Math.pow(hi / lo, t) : lo + t * (hi - lo)
    // Round to a figure a person would charge: whole numbers once past 20, halves below.
    return v >= 100 ? Math.round(v / 5) * 5 : v >= 20 ? Math.round(v) : Math.round(v * 2) / 2
  }
  const commission = p.model === 'commission'
  const unit = commission ? '%' : ` ${currencyOf(m)}`
  const outside = cur > 0 && (cur < lo || cur > hi)
  // A secondary control: the field above is the exact input and takes any value. This one is for comparing
  // nearby prices quickly, so it says what it does not do instead of looking like the only way in.
  return (
    <div className="grid gap-1 rounded-sm bg-tv-panel/60 px-2 py-1.5" data-testid="price-slider">
      <div className="flex items-baseline justify-between text-[11px] text-tv-ink-2">
        <span className="font-medium">{commission ? 'Try other fee rates' : 'Try other prices'}</span>
        <span className="num font-semibold text-tv-ink">{cur > 0 ? `${cur}${unit}` : 'not set'}</span>
      </div>
      <Slider
        aria-label={commission ? 'Fee rate slider' : 'Price slider'}
        min={0}
        max={STEPS}
        step={1}
        value={[toPos(cur)]}
        onValueChange={([n]) => onChange(withPricing(m, withSweepValue(p, fromPos(n))))}
      />
      <div className="flex justify-between text-[11px] text-tv-ink-3">
        <span className="num">{lo}{unit}</span>
        <span className="num">{hi}{unit}</span>
      </div>
      <p className="text-[11px] text-tv-ink-3" data-testid={outside ? 'price-out-of-range' : 'price-slider-hint'}>
        {outside
          ? `Your ${commission ? 'rate' : 'price'} is outside this range, so the handle sits at the end. The field above takes any value.`
          : `Type an exact ${commission ? 'rate' : 'price'} in the field above. The slider moves in round steps.`}
      </p>
    </div>
  )
}

/** `emptyAs` is what a cleared field commits; NaN lets a field tell "left empty" from a typed 0. */
function MoneyField({ label, value, placeholder, onCommit, emptyAs = 0 }: { label: string; value?: number; placeholder?: string; onCommit: (v: number) => void; emptyAs?: number }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (raw: string) => {
    setDraft(null)
    if (raw.trim() === '') return onCommit(emptyAs)
    const v = Number(raw)
    if (Number.isFinite(v)) onCommit(Math.min(1e9, Math.max(0, Math.round(v * 100) / 100)))
  }
  return (
    <label className="grid gap-1">
      <span className="text-[11px] font-medium text-tv-ink-2">{label}</span>
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={draft ?? (value || value === 0 ? value : '')}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          // Commit the value instead of submitting the form with the old one.
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        className="num h-[30px] border-tv-border px-2 text-[12px] shadow-none focus-visible:border-tv-blue focus-visible:ring-0"
      />
    </label>
  )
}
