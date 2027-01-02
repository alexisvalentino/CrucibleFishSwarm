import { ArrowLeft, ClipboardCopy, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DriverImpact } from '@/components/driver-impact'
import { AdoptionChart } from '@/components/charts/adoption-chart'
import { AssumptionsTable, RiskRegister } from '@/components/side-panel'
import { nextSteps } from '@/engine/next-steps'
import { plan } from '@/engine/advice'
import { headlineEvidence } from '@/engine/assumptions'
import { EvidenceTag } from '@/components/evidence-tag'
import { ActionChangesBody, GoChanges, OutlookLine, PlanBody, PlanDetails } from '@/components/plan-card'
import { AuditBody } from '@/components/ai-audit'
import type { Audit, Judge } from '@/lib/api'
import { describeSuggestion } from '@/engine/evidence'
import { REGULATED_LABEL } from '@/engine/market'
import { bandWidth, signalOf } from '@/engine/simulate'
import { customerStories, findings } from '@/engine/stories'
import type { Brief, EnsembleResult, EvidenceFact, MarketEvidence, SavedRun, SeedRange } from '@/engine/types'
import { cn, pct, safeUrl, signedPts } from '@/lib/utils'
import { ActionHelp } from '@/components/action-help'
import { ReportSummary } from '@/components/report-summary'
import { runSummary } from '@/engine/summary'
import { useEffect, useRef } from 'react'
import { ReferenceCard } from '@/components/reference-card'
import { SourceBadge } from '@/components/source-badge'
import { planText } from '@/lib/plan-text'

const MODE_LABEL = { rule: 'Baseline', ai: 'AI-assisted', customer_data: 'Customer-data grounded' } as const
const STANCE_LABEL = { supports: 'Supports the idea', contradicts: 'Against the idea', neutral: 'Neutral' } as const

const noise = (p?: SeedRange) => {
  if (!p) return ''
  const sig = signalOf(p)
  return sig === 'noise' ? ' · no real change' : sig === 'mixed' ? ' · seeds disagree' : ''
}

export function ReportView({
  brief,
  result,
  onBack,
  onSeeDay,
  evidence,
  audit,
  judge,
  run,
  runs = [],
}: {
  /** The saved run behind this report, when it was saved. */
  run?: { id: string; createdAt: string }
  /** Every saved run, so the summary can say what changed since the last run of this idea. */
  runs?: SavedRun[]
  /** The AI audit of this result, if the founder asked for one. */
  audit?: Audit
  /** The AI idea check for this brief, if the founder asked for one. */
  judge?: Judge
  brief: Brief
  result: EnsembleResult
  onBack: () => void
  /** Back to the workbench with the chart zoomed around this day. */
  onSeeDay?: (day: number) => void
  evidence?: MarketEvidence
}) {
  const steps = nextSteps(brief, result)
  const p = plan(brief, result)
  const c = result.config
  const regulated = (brief.market?.regulated ?? []).map((k) => REGULATED_LABEL[k])
  const usedFacts = evidence?.facts.filter((f) => f.status === 'accepted' && f.suggestion) ?? []
  const stories = customerStories(result)
  const found = findings(result)
  const facts = evidence?.facts ?? []
  const byStance = (s: NonNullable<EvidenceFact['stance']>) => facts.filter((f) => (f.stance ?? 'neutral') === s)
  const sum = runSummary(brief, result, { runs, runId: run?.id })
  const made = run ? new Date(run.createdAt) : new Date()
  const dateText = made.toISOString().slice(0, 10)
  // The saved PDF is named after the page title, so name it after the idea and the date.
  useEffect(() => {
    const was = document.title
    document.title = `${brief.ideaName || 'Untitled idea'} decision report ${dateText}`
    return () => {
      document.title = was
    }
  }, [brief.ideaName, dateText])
  const articleRef = useRef<HTMLElement>(null)
  return (
    <div className="h-full overflow-y-auto bg-tv-panel print:h-auto print:overflow-visible print:bg-white">
      <div className="no-print sticky top-0 z-10 flex h-12 items-center gap-2 border-b border-tv-border bg-white px-2 sm:px-4">
        <Button variant="ghost" size="sm" onClick={onBack} className="text-tv-ink-2" aria-label="Back to workbench">
          <ArrowLeft /> <span className="hidden sm:inline">Workbench</span>
        </Button>
        <span className="min-w-0 truncate text-[13px] font-semibold text-tv-ink">Decision report · {brief.ideaName || 'Untitled idea'}</span>
        <div className="ml-auto flex shrink-0 gap-2">
          <Button variant="outline" size="sm" className="border-tv-border shadow-none" data-testid="report-copy-plan" onClick={() => void navigator.clipboard?.writeText(planText(brief.ideaName, p)).catch(() => {})} aria-label="Copy test plan" >
            <ClipboardCopy /> <span className="hidden sm:inline">Copy test plan</span>
          </Button>
          <Button variant="outline" size="sm" className="border-tv-border shadow-none" onClick={() => window.print()} aria-label="Print or save as PDF">
            <Printer /> <span className="hidden sm:inline">Print or save as PDF</span>
          </Button>
        </div>
      </div>

      <article ref={articleRef} className="mx-auto [&_h2]:scroll-mt-16 [&_h3]:scroll-mt-16 [&_section]:scroll-mt-16 [&_header]:scroll-mt-16 grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 p-3 sm:p-6 print:max-w-none print:p-0">
        <nav aria-label="Report contents" data-testid="report-contents" className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[12px] text-tv-ink-3 print:hidden">
          <span className="mr-1 font-semibold">Jump to</span>
          {[
            ...(brief.market ? [['r-idea-check', 'Idea check']] : []),
            ['r-next-step', 'Next step'],
            ['r-plan', 'Plan'],
            ['r-technical', 'Technical part'],
            ['r-assumptions', 'Assumptions'],
          ].map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }} className="min-h-7 rounded px-2 py-1 font-medium text-tv-blue hover:bg-tv-blue-tint">
              {label}
            </a>
          ))}
        </nav>
        {brief.market && (
          <section id="r-idea-check" aria-label="Idea check" data-testid="report-idea-check" className="rounded-md border border-tv-border bg-white p-4">
            <ReferenceCard market={brief.market} judge={judge} inReport />
          </section>
        )}
        <header id="r-next-step" className="rounded-md border border-tv-blue bg-white p-4 sm:p-5">
          <p className="text-[12px] text-tv-ink-3">
            {brief.ideaName} · {brief.targetUsers} · {brief.region?.trim() || 'Global'}
          </p>
          <p className="num mt-0.5 text-[11px] text-tv-ink-3" data-testid="report-stamp">
            {run ? `Saved ${dateText} · ${run.id}` : dateText}
          </p>
          <OutlookLine plan={p} className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-tv-ink-2" />
          <h1 className="mt-2 text-[22px] font-semibold tracking-[-0.02em] text-tv-ink text-balance">
            <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-tv-blue">
              Suggested next step · {p.action} <ActionHelp current={result.verdict.action} /> <SourceBadge kind="simulated" />
            </span>
            {p.headline}
          </h1>
          <p className="mt-2 max-w-[70ch] text-[13px] leading-relaxed text-tv-ink-2">{p.meaning} A suggestion from fixed rules, not a forecast.</p>
          {/* The headline number in plain words. The P50, range and run settings are in the technical part. */}
          <p className="mt-3 max-w-[70ch] text-[14px] leading-relaxed text-tv-ink" data-testid="report-plain-number">
            About <span className="num font-semibold">{Math.round(result.final.p50 * 100)} in 100</span> simulated customers are still using it after 30 days
            {' '}(likely {Math.round(result.final.p10 * 100)} to {Math.round(result.final.p90 * 100)}).
          </p>
          <p className="mt-1 max-w-[70ch] text-[12px] leading-relaxed text-tv-ink-2">
            <span className="font-semibold text-tv-ink">How far to trust it. </span>
            {sum.trust}
          </p>
        </header>

        <section id="r-plan" className="rounded-md border border-tv-border bg-white p-4" aria-label="Plan">
          <PlanBody plan={p} details={false} />
        </section>


        {regulated.length > 0 && (
          <section aria-label="Regulated products" className="rounded-md border border-[#F0C36D] bg-[#FFF9EE] p-4">
            <h2 className="text-[13px] font-semibold text-tv-ink">Regulated: {regulated.join(', ')}</h2>
            <p className="mt-0.5 text-[12px] text-tv-ink-2">
              The simulation ignores this answer, so the numbers above don't include legal, app store or advertising limits. Check the rules for {brief.region?.trim() || 'each market'} before you run the test.
            </p>
          </section>
        )}

        {result.changes?.options && (
          <section className="rounded-md border border-tv-border bg-white p-4">
            <GoChanges changes={result.changes} current={result.verdict.action} p50={result.final.p50} band={bandWidth(result.final, result.config.profiles)} priority={p.priority} />
          </section>
        )}

        {audit && (
          <section aria-label="AI audit" className="rounded-md border border-tv-border bg-white p-4">
            <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-tv-ink">AI second opinion <SourceBadge kind="ai" /></h2>
            <p className="mb-2 mt-0.5 text-[11px] text-tv-ink-3">The same write-up as in the Plan tab. Advice only; it did not change the simulation.</p>
            <AuditBody audit={audit} big />
          </section>
        )}

        {/* Everything below is for a technical reader: how the numbers were made and every rule behind them. */}
        <header id="r-technical" className="mt-6 rounded-md border-2 border-dashed border-tv-border bg-tv-panel/60 p-4 print:break-before-page print:border-0 print:bg-white print:p-0" data-testid="report-technical">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-tv-ink-3">Part 2 · the numbers behind the plan</p>
          <h2 className="text-[16px] font-semibold text-tv-ink">For the technical reader</h2>
          <p className="mt-0.5 max-w-[70ch] text-[12px] text-tv-ink-3">How the numbers above were made: the run settings, the exact thresholds, every driver and every hand-set rate. You don't need this to act on the plan.</p>
          <dl className="num mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[12px] text-tv-ink-2">
            <Metric k="P50 active D30" v={pct(result.final.p50)} tag={<EvidenceTag e={headlineEvidence(c)} />} />
            <Metric k="P10–P90" v={`${pct(result.final.p10)} – ${pct(result.final.p90)}`} />
            {result.assumptionRange && (
              <Metric
                k="If the hand-set rates are off"
                v={`${pct(result.assumptionRange.p10)} – ${pct(result.assumptionRange.p90)} · “${p.action}” in ${result.assumptionRange.actions[result.verdict.action] ?? 0} of ${result.assumptionRange.draws}`}
              />
            )}
            {result.aiWhatIf && (
              <Metric k="If the AI review is right" v={`${pct(result.aiWhatIf.p50)} · AI ${signedPts(result.aiWhatIf.p50 - result.final.p50)}${noise(result.aiWhatIf.pairs)}`} />
            )}
            {result.baseline && (
              <Metric k="Baseline (no AI)" v={`${pct(result.baseline.p50)} · AI ${signedPts(result.final.p50 - result.baseline.p50)}${noise(result.baseline.pairs)}`} />
            )}
            <Metric k="Mode" v={MODE_LABEL[c.mode]} />
            <Metric k="Drivers" v={String(c.depth)} />
            <Metric k="Seeds × profiles" v={`${c.seeds} × ${c.profiles}`} />
          </dl>
        </header>

        <ReportSummary facts={sum} part="facts" hide={result.changes?.thresholds ?? []} />

        <section className="rounded-md border border-tv-border bg-white p-4">
          <h2 className="text-[13px] font-semibold text-tv-ink">Where the plan's numbers come from</h2>
          <div className="mt-1">
            <PlanDetails plan={p} />
          </div>
          {result.changes && (
            <div className="mt-3 border-t border-tv-border pt-3">
              <ActionChangesBody changes={result.changes} current={result.verdict.action} />
            </div>
          )}
        </section>

        <section className="rounded-md border border-tv-border bg-white">
          <h2 className="border-b border-tv-border px-4 py-2.5 text-[13px] font-semibold text-tv-ink">More tests to try</h2>
          <div>
          {/* Under 640px each row stacks, so no column hides off to the side. */}
          <table className="w-full text-left text-[12px] max-sm:block [&_tbody]:max-sm:block">
            <thead className="text-[11px] text-tv-ink-3 max-sm:hidden">
              <tr className="border-b border-tv-border">
                <th className="px-4 py-2 font-medium">Test</th>
                <th className="px-4 py-2 font-medium">Signal to watch</th>
                <th className="px-4 py-2 font-medium">Go threshold</th>
              </tr>
            </thead>
            <tbody>
              {/* The first suggested test is covered by the plan above, with its own go / stop rules. */}
              {steps.slice(1).map((s) => (
                <tr key={s.test} className="border-b border-tv-border align-top last:border-0 max-sm:block max-sm:px-4 max-sm:py-2.5">
                  <td className="max-w-[44ch] px-4 py-2.5 text-tv-ink max-sm:block max-sm:max-w-none max-sm:p-0">{s.test}</td>
                  <td className="px-4 py-2.5 text-tv-ink-2 max-sm:mt-1 max-sm:block max-sm:p-0"><span className="font-medium text-tv-ink-3 sm:hidden">Watch: </span>{s.signal}</td>
                  <td className="num px-4 py-2.5 text-tv-ink max-sm:mt-0.5 max-sm:block max-sm:p-0"><span className="font-medium text-tv-ink-3 sm:hidden">Go at: </span>{s.threshold}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] print:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <section className="rounded-md border border-tv-border bg-white">
            <h2 className="border-b border-tv-border px-4 py-2.5 text-[13px] font-semibold text-tv-ink">30-day simulated adoption</h2>
            <div className="h-64 p-2">
              <AdoptionChart result={result} window={30} showBands />
            </div>
            {/* On screen these show on hover; paper has no hover. */}
            <p className="px-4 pb-2 text-[11px] text-tv-ink-3">
              Line: middle case (P50). Band: P10 to P90 across seeds.
              {result.markers.map((m) => `  ${m.kind}: ${m.label.toLowerCase()} (day ${m.day}).`).join('')}
            </p>
          </section>
          <section className="flex flex-col rounded-md border border-tv-border bg-white">
            <h2 className="border-b border-tv-border px-4 py-2.5 text-[13px] font-semibold text-tv-ink">What each driver adds ({result.drivers.length})</h2>
            {/* On paper the list grows to fit instead of scrolling, and the sliders give way to a plain number. */}
            <div className="h-64 print:h-auto">
              <DriverImpact drivers={result.drivers} onSensitivity={() => {}} onReset={() => {}} disabled printable />
            </div>
            <p className="px-4 pb-2 pt-1 text-[11px] text-tv-ink-3">Each number is day-30 active with that driver switched off, one at a time. They don't add up to the P50.</p>
          </section>
        </div>

        {(stories.length > 0 || found.length > 0) && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 print:grid-cols-2">
            {stories.length > 0 && (
              <section className="rounded-md border border-tv-border bg-white p-4">
                <h2 className="text-[13px] font-semibold text-tv-ink">Example customer paths</h2>
                <p className="mt-0.5 text-[11px] text-tv-ink-3">Simulated profiles from one seed. Each reason is the rule engine's own record, not a written story.</p>
                <ul className="mt-2 grid gap-2 text-[12px]">
                  {stories.map((st) => (
                    <li key={st.id}>
                      <span className="font-semibold text-tv-ink">{st.title}</span>{' '}
                      <span className="num text-[11px] text-tv-ink-3">
                        {st.id} · {st.segment}
                      </span>
                      <ol className="mt-0.5 grid gap-0.5 pl-3 text-[11px] text-tv-ink-2">
                        {st.steps.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ol>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {found.length > 0 && (
              <section className="rounded-md border border-tv-border bg-white p-4">
                <h2 className="text-[13px] font-semibold text-tv-ink">Patterns in this run</h2>
                <p className="mt-0.5 text-[11px] text-tv-ink-3">Found by fixed rules. Each cites the profiles behind it.</p>
                <ul className="mt-2 grid gap-1.5 text-[12px] text-tv-ink-2">
                  {found.map((f) => (
                    <li key={f.kind}>
                      {f.text} <span className="num text-[11px] text-tv-ink-3">({f.profiles.join(', ')})</span>{' '}
                      {f.day !== undefined &&
                        (onSeeDay ? (
                          <button type="button" onClick={() => onSeeDay(f.day!)} className="no-print ml-1 inline-flex min-h-6 items-center text-[11px] text-tv-blue hover:underline">
                            See day {f.day}
                          </button>
                        ) : (
                          <span className="num ml-1 text-[11px] text-tv-ink-3">day {f.day}</span>
                        ))}
                      {f.day !== undefined && onSeeDay && <span className="num hidden text-[11px] text-tv-ink-3 print:inline">· day {f.day}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 print:grid-cols-2">
          <section className="rounded-md border border-tv-border bg-white p-4">
            <h2 className="text-[13px] font-semibold text-tv-ink">Evidence & limitations</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[12px] leading-relaxed text-tv-ink-2">
              <li>These are seeded scenarios from model rules, not observed purchases. They do not show real willingness to pay or market size.</li>
              <li>Almost every number in the model is a hand-set assumption (listed below). None has been fitted to real launches yet.</li>
              <li>Driver contributions come from neutralising one driver at a time. Interactions between drivers are not separated.</li>
              <li>{c.hasPriors ? 'Starting states come from your grouped customer counts (groups under 5 rolled up). Individual customers were not replayed.' : 'No customer data was used. Starting states are generic assumptions.'}</li>
              <li>
                {c.mode === 'ai'
                  ? 'AI-assisted: a model proposed bounded (±1 log-odds) segment adjustments. The simulation itself stayed deterministic, and the baseline without them is shown above.'
                  : 'Baseline rules: no model calls were made.'}
              </li>
              <li>
                {facts.length
                  ? `Market evidence: ${facts.length} quoted fact${facts.length === 1 ? '' : 's'} found on the web, ${byStance('supports').length} for the idea and ${byStance('contradicts').length} against it. ${usedFacts.length} ${usedFacts.length === 1 ? 'was' : 'were'} used to change inputs. Unused facts did not affect the numbers.`
                  : 'No market evidence was used. All inputs are your own.'}
              </li>
            </ul>
            {usedFacts.length > 0 && (
              <div className="mt-3 border-t border-tv-border pt-2 text-[11px]">
                <h3 className="text-[12px] font-semibold text-tv-ink">Inputs changed by market evidence</h3>
                <ul className="mt-0.5 grid gap-0.5">
                  {usedFacts.map((f) => (
                    <li key={f.id} className="text-tv-ink-2">
                      {describeSuggestion(f.suggestion!)} ({f.id})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {facts.length > 0 && (
              <div className="mt-3 grid gap-2 border-t border-tv-border pt-2 text-[11px]">
                {(['contradicts', 'supports', 'neutral'] as const).map((st) =>
                  byStance(st).length ? (
                    <div key={st}>
                      <h3 className={cn('text-[12px] font-semibold', st === 'contradicts' ? 'text-tv-down' : st === 'supports' ? 'text-tv-up' : 'text-tv-ink')}>{STANCE_LABEL[st]}</h3>
                      <ul className="mt-0.5 grid gap-1">
                        {byStance(st).map((f) => (
                          <li key={f.id}>
                            <span className="text-tv-ink">{f.claim}</span>
                            <span className="text-tv-ink-2"> “{f.quote}” · </span>
                            <a href={safeUrl(f.url)} target="_blank" rel="noopener noreferrer nofollow" className="text-tv-blue hover:underline">
                              {f.title}
                            </a>
                            {f.status === 'accepted' && f.suggestion && <span className="font-medium text-tv-ink"> · Used: {describeSuggestion(f.suggestion)}</span>}
                            {f.status === 'rejected' && <span className="text-tv-ink-3"> · Rejected by you</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </section>

        </div>

        <section id="r-assumptions" className="rounded-md border border-tv-border bg-white p-4 print:break-before-page">
          <h2 className="text-[13px] font-semibold text-tv-ink">Assumptions behind these numbers</h2>
          <div className="mt-2 grid gap-4">
            <RiskRegister result={result} compact />
            <AssumptionsTable config={c} compact />
          </div>
        </section>
      </article>
    </div>
  )
}

function Metric({ k, v, tag }: { k: string; v: string; tag?: React.ReactNode }) {
  return (
    <div>
      <dt className="font-sans text-[11px] text-tv-ink-3">{k}</dt>
      <dd className="flex items-baseline gap-1.5 font-semibold text-tv-ink">
        {v}
        {tag}
      </dd>
    </div>
  )
}
