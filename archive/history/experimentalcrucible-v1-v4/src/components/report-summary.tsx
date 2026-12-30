import type { RunSummary } from '@/engine/summary'

/**
 * The rule-based summary in the report: what happened and what to do. The AI write-up is the audit
 * card, shown separately.
 */
export function ReportSummary({
  facts,
  part = 'all',
  hide = [],
}: {
  facts: RunSummary
  /** 'facts': only the "what happened" lines, for the technical part. 'all': everything. */
  part?: 'all' | 'facts'
  /** Lines shown elsewhere on the same page, left out here so nothing is said twice. */
  hide?: string[]
}) {
  const happened = facts.happened.filter((l) => !hide.includes(l))
  if (part === 'facts') {
    return (
      <section aria-label="Summary" className="rounded-md border border-tv-border bg-white p-4">
        <h2 className="text-[13px] font-semibold text-tv-ink">What happened, in numbers</h2>
        <div className="mt-2">
          <Part title="The run" items={happened} />
        </div>
      </section>
    )
  }
  return (
    <section aria-label="Summary" className="rounded-md border border-tv-border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-tv-ink">Summary</h2>
      </div>

      <div className="mt-2 grid gap-3 md:grid-cols-2 print:grid-cols-2">
        <div className="grid content-start gap-2">
          <Part title="What happened" items={happened} />
        </div>
        <div className="grid content-start gap-2">
          <Part title="What to do next" items={facts.next} ordered />
          <p className="text-[12px] leading-relaxed text-tv-ink-2">
            <span className="font-semibold text-tv-ink">How far to trust it. </span>
            {facts.trust}
          </p>
        </div>
      </div>
    </section>
  )
}

function Part({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }) {
  const List = ordered ? 'ol' : 'ul'
  return (
    <div>
      <h3 className="text-[12px] font-semibold text-tv-ink">{title}</h3>
      <List className={`mt-0.5 grid gap-1 pl-4 text-[12px] leading-relaxed text-tv-ink-2 ${ordered ? 'list-decimal' : 'list-disc'}`}>
        {items.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </List>
    </div>
  )
}
