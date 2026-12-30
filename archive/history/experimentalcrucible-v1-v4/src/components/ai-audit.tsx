import { ClipboardCheck, Loader2 } from 'lucide-react'
import type { Audit, AuditPoint, AuditSource, BlindSpot } from '@/lib/api'

const AREA_LABEL: Record<BlindSpot['area'], string> = { legal: 'Legal', platform: 'App stores', advertising: 'Ads', safety: 'Safety', market: 'Market', other: 'Other' }

/** Where each item comes from, in the words the rest of the app uses. Matches AUDIT_SOURCES on the server. */
export const SOURCE_LABEL: Record<AuditSource, string> = {
  paying: 'Who pays',
  guesses: 'Your guessed answers',
  stability: 'How stable the call is',
  price: 'Price against today',
  test: 'The suggested test',
  backtest: 'The backtest',
  plan: 'Your plan',
  drivers: 'What helps and hurts',
  evidence: 'Market evidence',
  ideaCheck: 'Idea check',
}

/** What the AI is sent, said once wherever the founder can ask for the audit. */
export const AUDIT_PRIVACY =
  'Sends this run to OpenAI: your idea’s text, the numbers and any quoted market facts. Emails and phone numbers are removed first. Don’t ask if the idea is confidential.'

function Source({ s }: { s?: AuditSource }) {
  if (!s) return null
  return <span className="ml-1 whitespace-nowrap rounded-sm bg-tv-panel px-1 text-[11px] font-normal text-tv-ink-3">From: {SOURCE_LABEL[s]}</span>
}

function Heading({ children, big }: { children: React.ReactNode; big?: boolean }) {
  return <h4 className={big ? 'text-[13px] font-semibold text-tv-ink' : 'text-[12px] font-semibold text-tv-ink'}>{children}</h4>
}

function Points({ items, body, testId }: { items: AuditPoint[]; body: string; testId: string }) {
  return (
    <ul className="grid gap-1.5" data-testid={testId}>
      {items.map((x, i) => (
        <li key={i} className={body}>
          <span className="font-semibold text-tv-ink">{x.point}</span>
          {x.detail && <span> {x.detail}</span>}
          <Source s={x.source} />
        </li>
      ))}
    </ul>
  )
}

/**
 * The AI write-up, the one place AI text about a run appears: the bottom line, what the run tells
 * you, reasons to trust it less, this week's steps and risks the simulation can't see. Each item
 * names the part of the run it comes from. Shared by the Run Guide card and the report.
 */
export function AuditBody({ audit: a, big }: { audit: Audit; big?: boolean }) {
  const body = big ? 'text-[13px] leading-relaxed text-tv-ink-2' : 'text-[12px] leading-snug text-tv-ink-2'
  const removed = a.dropped.unsourced + a.dropped.numbers
  return (
    <div className="grid gap-3" data-testid="ai-audit">
      {a.take && (
        <div className="grid gap-1 rounded-sm bg-tv-blue-tint/50 p-2" data-testid="audit-take">
          <Heading big={big}>The bottom line</Heading>
          <p className={`${body} text-tv-ink`}>{a.take}</p>
        </div>
      )}
      {a.findings.length > 0 && (
        <div className="grid gap-1">
          <Heading big={big}>What the run tells you</Heading>
          <Points items={a.findings} body={body} testId="audit-findings" />
        </div>
      )}
      {a.caveats.length > 0 && (
        <div className="grid gap-1">
          <Heading big={big}>Reasons to trust it less</Heading>
          <Points items={a.caveats} body={body} testId="audit-caveats" />
        </div>
      )}
      {a.doNext.length > 0 && (
        <div className="grid gap-1">
          <Heading big={big}>What to do this week</Heading>
          <ol className={`grid list-decimal gap-0.5 pl-5 ${body}`} data-testid="audit-do-next">
            {a.doNext.map((s, i) => (
              <li key={i}>
                {s.step}
                <Source s={s.source} />
              </li>
            ))}
          </ol>
        </div>
      )}
      {a.blindSpots.length > 0 && (
        <div className="grid gap-1">
          <Heading big={big}>Risks the simulation can’t see</Heading>
          <ul className="grid gap-1.5">
            {a.blindSpots.map((b, i) => (
              <li key={i} className={body}>
                <span className="mr-1.5 rounded bg-[#FFF4E0] px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-[#8A5300]">{AREA_LABEL[b.area]}</span>
                <span className="font-semibold text-tv-ink">{b.risk}</span>
                {b.why && <span> {b.why}</span>}
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-tv-ink-3">Written by AI and not checked against the law or platform rules. Treat each as a question to confirm.</p>
        </div>
      )}
      <p className="text-[11px] leading-snug text-tv-ink-3">
        Written by AI from this run. The checks it builds on (who pays, the guessed answers, how stable the call is) come from the rules, and it doesn’t change any number.
        {removed > 0 && ` ${removed} ${removed === 1 ? 'item was' : 'items were'} removed before you saw ${removed === 1 ? 'it' : 'them'}: ${[a.dropped.numbers ? `${a.dropped.numbers} quoted a number this run doesn’t have` : '', a.dropped.unsourced ? `${a.dropped.unsourced} cited nothing in this run` : ''].filter(Boolean).join(', ')}.`}
        {a.screened > 0 && ` ${a.screened} ${a.screened === 1 ? 'piece of text was' : 'pieces of text were'} withheld from the AI because ${a.screened === 1 ? 'it looked' : 'they looked'} like instructions to it.`}
      </p>
    </div>
  )
}

/** What the audit covers, shown before it is asked for so the section is not an empty panel. */
const AUDIT_COVERS: [string, string][] = [
  ['How to read the number', 'what the simulated share means and what it does not.'],
  ['What it hangs on', 'the assumptions and answers the result leans on most.'],
  ['How far to trust it', 'how stable the call is, and where the run is weakest.'],
  ['What to do this week', 'the first thing to check with real people.'],
]

/** Card in the Plan tab: before it is asked for, what it covers and one button; after, the audit. Hidden when the server has no AI key. */
export function AiAudit({ aiOn, busy, disabled, audit, onAsk }: { aiOn: boolean; busy: boolean; disabled?: boolean; audit?: Audit; onAsk: () => void }) {
  if (!aiOn) return null
  return (
    <section aria-label="AI audit" className="rounded-md border border-tv-border bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-tv-ink">
          <ClipboardCheck className="size-4 text-tv-blue" /> AI second opinion
        </h3>
        {audit && (
          <button
            type="button"
            onClick={onAsk}
            disabled={busy || disabled}
            className="flex min-h-8 items-center gap-1.5 rounded border border-tv-border px-2.5 text-[12px] font-medium text-tv-blue hover:border-tv-blue disabled:opacity-50"
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Ask again
          </button>
        )}
      </div>
      {!audit && (
        <div className="mt-2 grid gap-3 text-[12px] leading-relaxed text-tv-ink-2">
          <p>An AI reads this run the way an advisor would. Each point says which part of the run it comes from. It appears here and in the report.</p>
          <ul className="grid gap-2" data-testid="audit-covers">
            {AUDIT_COVERS.map(([k, v]) => (
              <li key={k}>
                <span className="font-semibold text-tv-ink">{k}:</span> {v}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onAsk}
            disabled={busy || disabled}
            className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded bg-tv-blue px-3 text-[12px] font-semibold text-white hover:bg-tv-blue-hover disabled:opacity-50"
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Get a second opinion
          </button>
          <p className="text-[11px] text-tv-ink-3" data-testid="audit-privacy">{AUDIT_PRIVACY}</p>
        </div>
      )}
      {audit && (
        <div className="mt-2 border-t border-tv-border pt-2">
          <AuditBody audit={audit} />
        </div>
      )}
    </section>
  )
}
