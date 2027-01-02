import { chanceIn100, type Plan, type Priority } from '@/engine/advice'
import { ACTION_NAME } from '@/engine/actions'
import { VERDICT_RULES } from '@/engine/simulate'
import type { ActionChanges, Verdict } from '@/engine/types'

const pts = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} pts`
/** Driver size in words, so the plain view needs no points. The same cut-offs as the risk register. */
export const effectWord = (points: number) => (Math.abs(points) >= 5 ? 'big effect' : Math.abs(points) >= 2 ? 'some effect' : 'small effect')

/**
 * The pass rule in one place, so the Idea & Data step, the plan and the report say it the same way:
 * a count of people, then what to do.
 */
export function PassLines({ goAt, stopBelow, fix, className = 'text-[12px]' }: { goAt: number; stopBelow: number; fix?: string; className?: string }) {
  const fixRange = goAt - 1 >= stopBelow ? (stopBelow === goAt - 1 ? `${stopBelow}` : `${stopBelow} to ${goAt - 1}`) : undefined
  return (
    <ul className={`grid gap-1 leading-snug ${className}`} aria-label="What the count means">
      <li className="flex gap-2">
        <span className="num w-[6.5rem] shrink-0 whitespace-nowrap font-semibold text-tv-up">{goAt} or more</span>
        <span className="text-tv-ink-2">
          <span className="font-semibold text-tv-up">Go.</span> Build the smallest real version and charge for it. Check again at day 30: two weeks shows they kept going, not a habit yet.
        </span>
      </li>
      {fixRange && (
        <li className="flex gap-2">
          <span className="num w-[6.5rem] shrink-0 whitespace-nowrap font-semibold text-[#8A5300]">{fixRange}</span>
          <span className="text-tv-ink-2">
            <span className="font-semibold text-[#8A5300]">Fix.</span> {fix ? `Work on ${fix}, then test again.` : 'Work on the biggest blocker, then test again.'}
          </span>
        </li>
      )}
      <li className="flex gap-2">
        <span className="num w-[6.5rem] shrink-0 whitespace-nowrap font-semibold text-tv-down">{stopBelow <= 0 ? 'none' : `fewer than ${stopBelow}`}</span>
        <span className="text-tv-ink-2">
          <span className="font-semibold text-tv-down">Stop.</span> Change who it’s for, the offer or the price first.
        </span>
      </li>
    </ul>
  )
}

const per100 = (v: number) => Math.round(v * 100)

/**
 * The headline number: what the model expects the real test to show on its last day, as a count of
 * the people in it, then the chance of reaching the go mark. The action follows as a suggestion.
 */
export function OutlookLine({ plan: p, className = '' }: { plan: Plan; className?: string }) {
  const o = p.outlook
  const range = o.low === o.high ? '' : ` (likely ${o.low} to ${o.high})`
  return (
    <p className={className} data-testid="outlook">
      Expected on day {o.day}: <span className="num font-semibold text-tv-ink">about {o.expected} of {o.people}</span> people {p.test.counted}{range}.
      {o.goChance !== undefined && (
        <>
          {' '}
          Chance of reaching the go mark of {p.test.goAt}: <span className="num font-semibold text-tv-ink">{chanceIn100(o.goChance)} in 100</span>.
        </>
      )}
    </p>
  )
}

/**
 * "What would make this a go?" in plain words: the bar for PROTOTYPE as people out of 100, where
 * this run is, and the best change of each kind with what it gives. Every number is from the same
 * seeds as the run; each change is tried on its own.
 */
export function GoChanges({
  changes,
  current,
  p50,
  band,
  priority,
  compact = false,
}: {
  changes?: ActionChanges
  current: Verdict
  p50: number
  band: number
  /** The plan's first fix, marked in the list so the two never disagree. */
  priority?: Priority
  compact?: boolean
}) {
  const h = compact ? 'text-[12px]' : 'text-[13px]'
  const goal = per100(VERDICT_RULES.prototypeP50)
  const lead =
    current === 'PROTOTYPE'
      ? `This already clears the bar to build: ${per100(p50)} in 100 simulated customers still use it on day 30 (the bar is ${goal}). The changes below could make it stronger.`
      : current === 'TEST FIRST'
        ? `The simulated runs disagree too much to call (they spread over ${per100(band)} in 100). A small real test will tell you more than any change here.`
        : `To be worth building, about ${goal} in 100 simulated customers need to still use it on day 30. Now it is ${per100(p50)}.`
  const opts = changes?.options ?? []
  return (
    <section className="text-[12px] leading-relaxed text-tv-ink-2" aria-label="What would make this a go">
      <h3 className={`${h} font-semibold text-tv-ink`}>What would make this a go?</h3>
      <p className="mt-0.5 text-tv-ink">{lead}</p>
      {opts.length > 0 ? (
        <>
          <p className="mt-2 font-medium text-tv-ink">Changes that help most, each tried on its own:</p>
          <ol className="mt-1 grid gap-1.5" data-testid="go-options">
            {opts.map((o) => (
              <li key={`${o.input}-${o.to}`} className="grid grid-cols-1 items-baseline gap-x-2 gap-y-0.5 rounded-sm border border-tv-border px-2 py-1.5 sm:grid-cols-[1fr_auto]">
                <span className="text-tv-ink">
                  {o.what}
                  {priority?.input === o.input && (
                    <span className="ml-1.5 whitespace-nowrap rounded-sm bg-tv-blue-tint px-1 text-[11px] font-semibold text-tv-blue" data-testid="plan-fix">
                      In your plan
                    </span>
                  )}
                </span>
                <span className="num sm:whitespace-nowrap sm:text-right">
                  <span className="font-semibold text-tv-ink">{per100(o.p50)} in 100</span>{' '}
                  <span className={o.action === 'PROTOTYPE' ? 'font-semibold text-tv-up' : o.action !== current ? 'font-semibold text-tv-blue' : 'text-tv-ink-3'}>
                    · {o.action === current ? `still “${ACTION_NAME[o.action]}”` : `becomes “${ACTION_NAME[o.action]}”`}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-1.5 text-[11px] text-tv-ink-3">
            {priority
              ? `Your plan starts with ${priority.label}: fully fixing it is worth about ${Math.max(1, per100(priority.gain))} more in 100. If one of these is also cheap, add it to the same test. `
              : 'Pick one and build it into your real test. '}
            These come from the simulation’s rules, so the real test is what decides whether it works.
          </p>
        </>
      ) : changes?.options ? (
        <p className="mt-1.5">None of the changes tried (price, channel, easier switching, less trust worry, an urgent problem) moves it by much on its own. Look at who it is for, or the offer itself.</p>
      ) : null}
    </section>
  )
}

/**
 * What would move the run to a different action: how far each threshold is, and single-input
 * changes that give another action on the same seeds. Runs saved before this existed have none.
 * Technical: shown under Details in the Run Guide and in the report's technical part.
 */
export function ActionChangesBody({ changes, current, compact = false }: { changes?: ActionChanges; current: Verdict; compact?: boolean }) {
  if (!changes) return null
  const h = compact ? 'text-[12px]' : 'text-[13px]'
  // One list of changes: a lever the go options already show (same input and value) isn't repeated here.
  const shown = new Set((changes.options ?? []).map((o) => `${o.input}|${o.to}`))
  const levers = changes.levers.filter((l) => !shown.has(`${l.input}|${l.to}`))
  return (
    <section className="text-[12px] leading-relaxed text-tv-ink-2" aria-label="What would change the action">
      <h3 className={`${h} font-semibold text-tv-ink`}>What would change “{ACTION_NAME[current]}”</h3>
      <ul className="mt-1 grid gap-1">
        {changes.thresholds.map((t) => (
          <li key={t}>{t}</li>
        ))}
        {levers.map((l) => (
          <li key={`${l.input}-${l.to}`}>
            {l.input === 'price' ? 'Price' : 'Reaching people through'} <span className="font-semibold text-tv-ink">{l.to}</span> gives{' '}
            <span className="font-semibold text-tv-blue">“{ACTION_NAME[l.action]}”</span> <span className="num">({(l.p50 * 100).toFixed(1)}%)</span>.
          </li>
        ))}
        {changes.levers.length === 0 && <li>No single change of price or channel gives a different action on these seeds.</li>}
        {changes.levers.length > 0 && levers.length === 0 && <li>The price and channel changes that give a different action are in the list above.</li>}
      </ul>
      <p className="mt-1 text-[11px] text-tv-ink-3">Each line changes one input on the same seeds. It shows how the rules respond, not what real customers would do.</p>
    </section>
  )
}

/**
 * "Your next step": the one card that answers what to do now. The decision in one line, this week's
 * steps with how long each takes, and what the day-14 count means. Everything else on the screen is
 * the reasons behind it. Rules only, from the same plan the rest of the screen uses.
 */
export function NextStepCard({ plan: p, compact = false }: { plan: Plan; compact?: boolean }) {
  return (
    <section aria-label="Your next step" data-testid="next-step" className="grid gap-2.5 text-[12px] leading-relaxed text-tv-ink-2">
      <div>
        <h3 className="font-semibold text-tv-ink">
          This week and next: test it with {p.test.people} real people for {p.test.days} days
        </h3>
        <ol className="mt-1 grid gap-1">
          {p.test.steps.map((s, i) => (
            <li key={s} className="grid grid-cols-[1.25rem_1fr] gap-x-1">
              <span className="num font-semibold text-tv-ink">{i + 1}.</span>
              <span>
                {s} {p.test.times[i] && <span className="whitespace-nowrap text-[11px] text-tv-ink-3">({p.test.times[i]})</span>}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <h3 className="font-semibold text-tv-ink">
          On day {p.test.days}, count how many of the {p.test.people} are {p.test.counted}
        </h3>
        <div className="mt-1">
          <PassLines goAt={p.test.goAt} stopBelow={p.test.stopBelow} fix={p.priority?.label} className={compact ? 'text-[12px]' : 'text-[13px]'} />
        </div>
        {p.sizeNote && (
          <p className="mt-1.5 rounded-md border border-[#F0C36D] bg-[#FFF9EE] px-2.5 py-1.5 text-tv-ink" data-testid="size-note">
            {p.sizeNote}
          </p>
        )}
      </div>
    </section>
  )
}

/**
 * The plan, plain first: what to do, how to read the result, and what helps or holds it back in
 * words. The points, the reason for the test size and the source of each mark sit under Details.
 */
export function PlanBody({ plan: p, compact = false, details = true }: { plan: Plan; compact?: boolean; details?: boolean }) {
  const h = compact ? 'text-[12px]' : 'text-[13px]'
  return (
    <div className="grid gap-3 text-[12px] leading-relaxed text-tv-ink-2">
      <NextStepCard plan={p} compact={compact} />
      {p.priceNote && <p className="rounded-md bg-tv-panel px-2.5 py-1.5 text-tv-ink">{p.priceNote}</p>}
      <div className={compact ? 'grid gap-3 border-t border-tv-border pt-3' : 'grid gap-4 border-t border-tv-border pt-3 md:grid-cols-2 print:grid-cols-2'}>
        <div>
          <h3 className={`${h} font-semibold text-tv-ink`}>Why it could work</h3>
          {p.works.length ? (
            <ul className="mt-1 grid gap-1.5">
              {p.works.map((w) => (
                <li key={w.label}>
                  {w.text} <span className="text-[11px] text-tv-up">({effectWord(w.points)})</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1">Nothing in this run gives it a clear lift.</p>
          )}
        </div>
        <div>
          <h3 className={`${h} font-semibold text-tv-ink`}>What holds it back</h3>
          {p.blocks.length ? (
            <ul className="mt-1 grid gap-1.5">
              {p.blocks.map((b) => (
                <li key={b.label}>
                  {b.text} <span className="text-[11px] text-tv-down">({effectWord(b.points)})</span> <span className="mt-0.5 block text-tv-ink"><span className="font-semibold">What to do:</span> {b.fix}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1">Nothing is holding it back much.</p>
          )}
        </div>
      </div>
      {details && (
        <details className="rounded-md border border-tv-border px-2.5 py-1.5 text-[11px] text-tv-ink-3" data-testid="plan-details">
          <summary className="min-h-6 cursor-pointer font-medium text-tv-ink-2">Details: where these numbers come from</summary>
          <div className="mt-1">
            <PlanDetails plan={p} />
          </div>
        </details>
      )}
    </div>
  )
}

/** The technical part of the plan: why the test has this many people, where each mark comes from, and the driver points. */
export function PlanDetails({ plan: p }: { plan: Plan }) {
  return (
    <div className="grid gap-1.5 text-[11px] leading-snug text-tv-ink-3">
      {p.sizeReason && <p data-testid="size-reason">{p.sizeReason}</p>}
      <ul className="grid gap-0.5">
        <li>Go: {p.test.go}</li>
        {p.test.middle && <li>Fix: {p.test.middle}</li>}
        <li>Stop: {p.test.stop}</li>
      </ul>
      {(p.works.length > 0 || p.blocks.length > 0) && (
        <p>
          Effect on day-30 active, in percentage points, by switching each driver off: {[...p.works, ...p.blocks].map((d) => `${d.label} ${pts(d.points)}`).join(', ')}. Big is 5 or more, some is 2 to 5.
        </p>
      )}
      <p>The numbers come from simulated customers following hand-set rules, not real ones. Treat them as a bar to beat, not a forecast.</p>
    </div>
  )
}
