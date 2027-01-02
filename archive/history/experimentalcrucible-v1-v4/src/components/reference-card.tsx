import { Loader2, Sparkles } from 'lucide-react'
import { CHECK_IGNORES, CHECK_READS, labelHinges, referenceResult, verdictRecords, withAiAnswers, VERDICT_WORD, type CheckVerdict } from '@/engine/reference'
import type { MarketInputs } from '@/engine/market'
import type { Judge } from '@/lib/api'
import { cn } from '@/lib/utils'
import { SourceBadge } from '@/components/source-badge'

export { VERDICT_WORD }
const VERDICT_STYLE: Record<CheckVerdict, string> = {
  weak: 'bg-[#FDECEC] text-[#9B1C1C] border-[#F3C4C4]',
  tossup: 'bg-[#FFF4E0] text-[#8A5300] border-[#F2D7A6]',
  promising: 'bg-[#E7F6EC] text-[#1E6B3A] border-[#BFE3CB]',
}
const OUTCOME_WORD = { scaled: 'scaled', failed: 'failed', mixed: 'mixed' } as const

export function Badge({ v, children, ai = false, big = false }: { v: CheckVerdict; children?: React.ReactNode; ai?: boolean; big?: boolean }) {
  // The AI's own read uses the same words but a plain outline, so it is not mistaken for the measured label.
  if (ai) return <span className="inline-block rounded border border-dashed border-tv-border bg-white px-1.5 py-px text-[11px] font-semibold tracking-wide text-tv-ink-2" data-testid="ai-verdict">{children ?? VERDICT_WORD[v]}</span>
  return <span className={cn('inline-block rounded border font-semibold uppercase tracking-wide', big ? 'px-2 py-0.5 text-[12px]' : 'px-1.5 py-px text-[11px]', VERDICT_STYLE[v])}>{children ?? VERDICT_WORD[v]}</span>
}

/** The label follows the founder's own answers, so say which one answer would change it. */
function Hinges({ market }: { market: MarketInputs }) {
  const hinges = labelHinges(market)
  if (!hinges.length) return <p className="mt-1 text-[11px] text-tv-ink-3" data-testid="check-hinges">No single answer you gave would change this label on its own.</p>
  // One clause per answer: "whether the fee covers the cost (now Covers the cost): Not sure gives Toss-up, Thin gives Likely to struggle".
  const byInput = new Map<string, typeof hinges>()
  for (const h of hinges) byInput.set(h.input, [...(byInput.get(h.input) ?? []), h])
  const clauses = [...byInput.values()].slice(0, 3).map((hs) => `${hs[0].input} (now ${hs[0].from.toLowerCase()}): ${hs.map((h) => `${h.to.toLowerCase()} gives ${VERDICT_WORD[h.verdict]}`).join(', ')}`)
  return (
    <p className="mt-1 text-[11px] text-tv-ink-3" data-testid="check-hinges">
      This label follows your own answers. Changing one answer on its own would change it: {clauses.join('; ')}.
    </p>
  )
}

/** "Promising 39 of 61 (64%) · Toss-up 27 of 46 (59%) · Likely to struggle 16 of 51 (31%)", and whether the top two differ. */
export function VerdictRecords({ current }: { current?: CheckVerdict }) {
  const rec = verdictRecords()
  return (
    <div className="mt-1.5 text-[11px] text-tv-ink-3" data-testid="check-records">
      <p>
        How each label did on the {rec.rows.reduce((a, r) => a + r.cases, 0)} real launches:{' '}
        {rec.rows.map((r, i) => (
          <span key={r.verdict} className={cn(r.verdict === current && 'font-semibold text-tv-ink')}>
            {i > 0 && ' · '}
            {VERDICT_WORD[r.verdict]} {r.good} of {r.cases} ({Math.round(r.share * 100)}%)
          </span>
        ))}
        .
      </p>
      {!rec.promisingVsTossup && <p className="mt-0.5" data-testid="check-records-note">Promising and Toss-up scaled about equally often, so treat them as one level. Only Likely to struggle did clearly worse.</p>}
    </div>
  )
}

/**
 * The idea check: whether ideas with answers like these scaled or failed among real launches, from
 * the model fitted on the backtest's reference set. With an AI check, the AI's reading of the brief
 * fills the answers the founder left empty, and its own judgement is shown beside the measured one.
 */
export function ReferenceCard({
  market,
  compact = false,
  judge,
  aiOn = false,
  busy = false,
  disabled = false,
  onAsk,
  inReport = false,
}: {
  market: MarketInputs
  compact?: boolean
  /** The AI idea check for the current brief, if one was asked for. */
  judge?: Judge
  aiOn?: boolean
  busy?: boolean
  disabled?: boolean
  onAsk?: () => void
  /** In the report there is no form to go to, so the hints about where to answer are dropped. */
  inReport?: boolean
}) {
  const ai = judge ? { pain: judge.answers.pain.value, competition: judge.answers.competition.value, unitEconomics: judge.answers.unitEconomics.value, regulation: judge.answers.regulation.value, subsidy: judge.answers.subsidy.value } : undefined
  const own = referenceResult(market)
  const r = ai ? referenceResult(withAiAnswers(market, ai)) : own
  const filled = ai ? own.unanswered.filter((u) => !r.unanswered.includes(u)) : []
  const share = Math.round((r.good / r.cases) * 100)
  const agree = judge && judge.verdict === r.verdict
  return (
    <section aria-label="Idea check" data-testid="reference-card" className={cn('rounded-md border border-tv-border px-2.5 py-2 text-[12px] leading-relaxed text-tv-ink-2', !compact && 'print:break-inside-avoid')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold text-tv-ink">Idea check <SourceBadge kind="measured" /></h3>
        <span data-testid="check-verdict"><Badge v={r.verdict} /></span>
      </div>
      <p className="mt-1">
        Of the <span className="num font-semibold text-tv-ink">{r.cases}</span> real launches with answers like these, <span className="num font-semibold text-tv-ink">{r.good}</span> ({share}%) went on to scale.
      </p>
      {(r.up.length > 0 || r.down.length > 0) && (
        <p className="mt-1">
          {r.up.length > 0 && <>Helping: {r.up.join(', ')}. </>}
          {r.down.length > 0 && <>Holding it back: {r.down.join(', ')}.</>}
        </p>
      )}
      <VerdictRecords current={r.verdict} />
      <Hinges market={ai ? withAiAnswers(market, ai) : market} />
      {filled.length > 0 && <p className="mt-1 text-[11px] text-tv-ink-3" data-testid="check-ai-filled">The AI answered {filled.join(', ')} from your description.{inReport ? '' : ' Set them yourself under More market detail to override.'}</p>}
      {r.unanswered.length > 0 && <p className="mt-1 text-[11px] text-tv-ink-3">Left empty, so the middle answer is used: {r.unanswered.join(', ')}. {inReport ? 'Answer them in the app to sharpen the check.' : <>Set them under More market detail{aiOn && !judge ? ', or ask the AI to read them from your description' : ''}.</>}</p>}

      {judge && (
        <div className="mt-2 grid gap-1.5 border-t border-tv-border pt-2" data-testid="check-ai">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold text-tv-ink">
            <Sparkles className="size-3.5 text-tv-blue" /> AI's own read <SourceBadge kind="ai" /> <Badge v={judge.verdict} ai />
            <span className="text-[11px] font-normal text-tv-ink-3">{agree ? 'Agrees with the check above.' : 'Differs from the check above.'}</span>
          </p>
          {judge.take && <p>{judge.take}</p>}
          {judge.forIt.length > 0 && <p><span className="font-semibold text-tv-ink">For it:</span> {judge.forIt.join(' · ')}</p>}
          {judge.against.length > 0 && <p><span className="font-semibold text-tv-ink">Against it:</span> {judge.against.join(' · ')}</p>}
          {judge.mustBeTrue.length > 0 && (
            <div>
              <span className="font-semibold text-tv-ink">Must be true, riskiest first:</span>
              <ol className="list-decimal pl-5">{judge.mustBeTrue.map((m, i) => <li key={i}>{m}</li>)}</ol>
            </div>
          )}
          {judge.comparables.length > 0 && (
            <div data-testid="check-comparables">
              <span className="font-semibold text-tv-ink">Similar past launches:</span>
              <ul className="pl-1">{judge.comparables.map((c, i) => <li key={i}><span className="font-medium text-tv-ink">{c.name}</span> ({OUTCOME_WORD[c.outcome]}): {c.similarity}</li>)}</ul>
            </div>
          )}
          <p className="text-[11px] text-tv-ink-3">
            Written by AI from your description and what it knows. Its own read has not been tested against real launches, and the launches it names are from memory, so check them. It never changes the simulation.
            {judge.dropped > 0 && ` ${judge.dropped} ${judge.dropped === 1 ? 'item was' : 'items were'} removed for quoting numbers your description doesn't contain.`}
          </p>
        </div>
      )}

      {aiOn && onAsk && (
        <button
          type="button"
          onClick={onAsk}
          disabled={busy || disabled}
          data-testid="check-ask-ai"
          className="mt-2 flex min-h-8 items-center gap-1.5 rounded border border-tv-border px-2.5 text-[12px] font-medium text-tv-blue hover:border-tv-blue disabled:opacity-50 print:hidden"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
          {judge ? 'Check again with AI' : 'Check with AI'}
        </button>
      )}
      {market.buyer !== 'consumer' && (
        <p className="mt-1.5 rounded-sm border border-[#F2D7A6] bg-[#FFF9EE] px-2 py-1 text-[11px] text-[#6B4300]" data-testid="check-business-warning">
          Low confidence for this kind of idea. On the 20 launches of software sold to businesses the check ranked worse than chance (AUC 0.25), so lean on the 14-day test, not this label.
        </p>
      )}
      <p className="mt-1.5 text-[11px] text-tv-ink-3" data-testid="check-rank-note">
        This is a rank, not a chance of success. The {r.total} launches are a balanced set picked with their outcomes known (about half scaled), so a verdict says how an idea compares with that set, not how likely it is to work in the world. Measured on launches it was not fitted on: it ranks a launch that scaled above one that failed {Math.round(r.auc * 100)} times in 100 (50 is chance). It reads your market answers only, not the simulation. The 14-day test with real people is what settles it.
      </p>
      <p className="mt-1 text-[11px] text-tv-ink-3" data-testid="check-reads">
        It reads: {CHECK_READS.join(', ')}. It does not read, so changing these leaves the label alone: {CHECK_IGNORES.join(', ')}.
      </p>
    </section>
  )
}
