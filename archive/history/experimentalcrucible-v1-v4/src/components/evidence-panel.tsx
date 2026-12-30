import { useState } from 'react'
import { Check, Loader2, RotateCcw, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { alreadySet, changeLine, competitor, describeSuggestionFor, middlePrice } from '@/engine/evidence'
import { DEFAULT_MARKET } from '@/engine/market'
import type { EvidenceFact } from '@/engine/types'
import type { Workbench } from '@/hooks/use-workbench'
import { cn, safeUrl } from '@/lib/utils'

const KIND_LABEL: Record<EvidenceFact['kind'], string> = {
  price: 'Price',
  complaint: 'Complaint',
  competitor: 'Competitor',
  demand: 'Demand',
  other: 'Fact',
}

/**
 * Market evidence: quoted facts from the web, each with an optional input change.
 * Nothing changes the run until the founder accepts a fact.
 */
export function EvidencePanel({ wb }: { wb: Workbench }) {
  const { s } = wb
  const [readPages, setReadPages] = useState(false)
  const [bulk, setBulk] = useState<string>()
  const ready = !!s.apiStatus?.firecrawl && !!s.apiStatus?.ai
  const ev = s.evidence
  const inputs = { market: s.brief.market ?? DEFAULT_MARKET, sensitivity: s.sensitivity }
  const accepted = ev?.facts.filter((f) => f.status === 'accepted').length ?? 0
  const fl = ev?.filtered
  const middle = middlePrice(ev)
  const usable = ev?.facts.filter((f) => f.suggestion && f.status === 'pending' && !alreadySet(f.suggestion, inputs)).length ?? 0
  const pricesFound = ev?.facts.filter((f) => f.suggestion?.target === 'currentSpend' && f.status !== 'rejected').length ?? 0
  const leftOut = fl
    ? [fl.offTopic && `${fl.offTopic} off-topic or shop pages`, fl.injection && `${fl.injection} with instructions aimed at the AI`].filter(Boolean).join(', ')
    : ''

  return (
    <section className="rounded-md border border-tv-border bg-white p-2.5" aria-labelledby="evidence-title">
      <div className="mb-1 flex items-center gap-1.5">
        <Search className="size-3.5 text-tv-blue" />
        <span id="evidence-title" className="text-[12px] font-semibold text-tv-ink">
          Market evidence
        </span>
        {ev && (
          <span className="num ml-auto text-[11px] text-tv-ink-3">
            {accepted} of {ev.facts.length} used
          </span>
        )}
      </div>
      <p className="text-[12px] leading-snug text-tv-ink-2">
        Looks up real prices and complaints for ideas like yours. Every fact quotes its source, including facts against the idea. A fact can set one of four inputs: what they pay today, trust risk, how often the problem comes up, or the strength of a driver. Any other fact is background and changes nothing. <strong className="font-medium">Use</strong> puts a fact into your inputs; then run again. Each input takes one fact, so a new one replaces the old.
      </p>

      {ev && ev.facts.length === 0 && ev.queries.length > 0 && (
        <p className="mt-2 rounded-sm bg-tv-panel px-2 py-1.5 text-[11px] text-tv-ink-2">
          Nothing useful found this time{ev.dropped ? ` (${ev.dropped} dropped because the quote was not in the source)` : ''}. Try <strong className="font-medium">Read full pages</strong>, or describe the offer in plainer words in step 1. Searched for: {ev.queries.map((q) => `“${q}”`).join(', ')}.
        </p>
      )}

      {ev && ev.facts.length > 0 && usable > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={s.running || !!s.busy}
            onClick={() => {
              const r = wb.applyBestFacts()
              const plural = (n: number) => (n === 1 ? '' : 's')
              setBulk(
                r.used
                  ? `Used ${r.used} fact${plural(r.used)}.${r.conflicts ? ` ${r.conflicts} input${plural(r.conflicts)} left for you to choose, because the facts disagree.` : ''} Run again to update.`
                  : r.conflicts
                    ? `Nothing used: the facts disagree on ${r.conflicts} input${plural(r.conflicts)}, so choose one.`
                    : 'Nothing to change: your inputs already match these facts.',
              )
            }}
            className="h-7 border-tv-border px-2 text-[11px] shadow-none"
            title="Uses one fact for each input that has none in use yet. A price takes the middle one. Facts that disagree are left for you."
          >
            <Check /> Use all that apply
          </Button>
          <span className="text-[11px] text-tv-ink-3" role="status">
            {bulk ?? `${usable} fact${usable === 1 ? '' : 's'} can change an input.`}
          </span>
        </div>
      )}

      {pricesFound >= 2 && middle && (
        <p className="mt-2 rounded-sm bg-tv-panel px-2 py-1.5 text-[11px] text-tv-ink-2" data-testid="price-middle">
          {pricesFound} prices found. They compete for one input, so the middle one is the fair pick: <span className="font-medium text-tv-ink">{describeSuggestionFor(middle.suggestion!, inputs)}</span> ({middle.id}).{' '}
          {middle.status === 'accepted' ? 'In use.' : alreadySet(middle.suggestion!, inputs) ? 'Your input already has this value.' : <button type="button" disabled={s.running} onClick={() => wb.decideFact(middle.id, 'accept')} className="font-medium text-tv-blue underline">Use the middle price</button>}
        </p>
      )}

      {ev && ev.facts.length > 0 && (
        <ol className="mt-2 grid max-h-[26rem] gap-1.5 overflow-y-auto" aria-label="Market facts">
          {ev.facts.map((f) => {
            const noop = f.suggestion && f.status !== 'accepted' && alreadySet(f.suggestion, inputs)
            const change = changeLine(f, inputs)
            const rival = ev && competitor(ev, f)
            return (
              <li
                key={f.id}
                className={cn(
                  'rounded-sm border px-2 py-1.5 text-[11px]',
                  f.status === 'accepted' ? 'border-tv-blue bg-tv-blue-tint/40' : f.status === 'rejected' ? 'border-tv-border opacity-60' : 'border-tv-border',
                )}
              >
                <div className="flex items-baseline gap-1.5">
                  <span className="shrink-0 rounded-sm bg-tv-panel px-1 text-[11px] font-medium text-tv-ink-2">{KIND_LABEL[f.kind]}</span>
                  {f.stance && f.stance !== 'neutral' && (
                    <span className={cn('shrink-0 rounded-sm px-1 text-[11px] font-medium', f.stance === 'contradicts' ? 'bg-[#FDECEE] text-tv-down' : 'bg-[#E6F4EA] text-tv-up')}>
                      {f.stance === 'contradicts' ? 'Against' : 'For'}
                    </span>
                  )}
                  <span className="font-medium text-tv-ink">{f.claim}</span>
                </div>
                <blockquote className="mt-1 border-l-2 border-tv-border pl-1.5 text-tv-ink-2 italic">“{f.quote}”</blockquote>
                <a href={safeUrl(f.url)} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 block truncate text-[11px] text-tv-blue hover:underline" title={f.url}>
                  {f.title}
                </a>
                {f.suggestion ? (
                  <div className="mt-1.5 grid gap-1">
                    <p className="text-tv-ink">
                      <span className="text-tv-ink-3">Suggests: </span>
                      {describeSuggestionFor(f.suggestion, inputs)}
                      {f.suggestion.note && <span className="text-tv-ink-3"> · {f.suggestion.note}</span>}
                    </p>
                    {f.status === 'accepted' && change && (
                      <p className="text-tv-blue" data-testid="fact-change">
                        {change}
                        {wb.inputsChanged && <span className="text-tv-ink-3"> · run again to update the result</span>}
                      </p>
                    )}
                    {rival && f.status === 'pending' && (
                      <p className="text-tv-ink-3" data-testid="fact-replaces">
                        {rival.inUse ? `Using this replaces ${rival.fact.id}, which is in use now.` : `Competes with ${rival.fact.id} for the same input. Use one.`}
                      </p>
                    )}
                    <div className="flex gap-1.5">
                      {f.status === 'pending' && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={s.running || noop}
                            onClick={() => wb.decideFact(f.id, 'accept')}
                            className="h-6 bg-tv-blue px-2 text-[11px] hover:bg-tv-blue-hover"
                            aria-label={`Use: ${describeSuggestionFor(f.suggestion, inputs)}`}
                            title={noop ? 'Your input already has this value' : 'Changes the input. Press Run to update the charts.'}
                          >
                            <Check /> {noop ? 'Already set' : 'Use'}
                          </Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => wb.decideFact(f.id, 'reject')} className="h-6 border-tv-border px-2 text-[11px] shadow-none">
                            <X /> Ignore
                          </Button>
                        </>
                      )}
                      {f.status !== 'pending' && (
                        <>
                          <span className={cn('self-center text-[11px] font-medium', f.status === 'accepted' ? 'text-tv-blue' : 'text-tv-ink-3')}>
                            {f.status === 'accepted' ? 'In use' : 'Ignored'}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={s.running}
                            onClick={() => wb.decideFact(f.id, 'reset')}
                            className="h-6 px-2 text-[11px] text-tv-ink-2"
                            aria-label={f.status === 'accepted' ? `Undo: ${describeSuggestionFor(f.suggestion, inputs)}` : 'Undo ignore'}
                          >
                            <RotateCcw /> Undo
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-tv-ink-3">Background only. No input change suggested.</p>
                )}
              </li>
            )
          })}
        </ol>
      )}

      <label className="mt-2 flex min-h-6 cursor-pointer items-start gap-1.5 py-0.5 text-[11px] text-tv-ink-2">
        <input type="checkbox" checked={readPages} onChange={(e) => setReadPages(e.target.checked)} className="mt-px size-4 shrink-0 accent-[var(--color-tv-blue)]" />
        <span>
          Read full pages <span className="text-tv-ink-3">(finds more facts; about 12 Firecrawl credits instead of 6)</span>
        </span>
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!ready || !!s.busy}
        onClick={() => void wb.fetchEvidence(readPages)}
        className="mt-1.5 h-7 w-full border-dashed border-tv-border text-[12px] text-tv-blue shadow-none"
      >
        {s.busy === 'evidence' ? <Loader2 className="animate-spin" /> : <Search />}
        {s.busy === 'evidence' ? 'Searching and checking quotes…' : ev ? 'Search again' : 'Find market evidence'}
      </Button>
      <p className="mt-1 text-[11px] text-tv-ink-3">{ready ? 'Runs 3 web searches and 1 model call on the server.' : 'Needs FIRECRAWL_API_KEY and OPENAI_API_KEY on the server.'}</p>
      {ev && (ev.queries.length > 0 || ev.facts.length > 0) && (
        <p className="mt-1 text-[11px] text-tv-ink-3">
          Searched {new Date(ev.searchedAt).toLocaleString()}.
          {ev.facts.length > 0 && ` ${ev.facts.filter((f) => f.stance === 'supports').length} for, ${ev.facts.filter((f) => f.stance === 'contradicts').length} against (the For and Against tags are the AI's reading and don't change the numbers).`}
          {leftOut && ` Left out before reading: ${leftOut}.`} Searching again replaces these facts but keeps your inputs.
        </p>
      )}
    </section>
  )
}
