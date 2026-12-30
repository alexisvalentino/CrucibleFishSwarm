import { TipText } from '@/components/ui/info-tip'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, SendHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/segmented'
import { describeProfile, findingTags, moveReason, pathSummary, peersAt } from '@/engine/customers'
import type { EnsembleResult, ProfileRecord, State } from '@/engine/types'
import type { Workbench } from '@/hooks/use-workbench'
import { cn, pct } from '@/lib/utils'

const STATE_TAG: Record<State, string> = {
  unaware: 'bg-[#F0F3FA] text-tv-ink-3',
  heard: 'bg-[#F0F3FA] text-tv-ink-2',
  trying: 'bg-tv-blue-tint text-tv-blue',
  using: 'bg-tv-blue text-white',
  paying: 'bg-tv-ink text-white',
  stopped: 'bg-[#FDECEE] text-tv-down',
  left: 'bg-[#FDECEE] text-tv-down',
}

export function StateTag({ state }: { state: State }) {
  return <span className={cn('num rounded-sm px-1.5 py-px text-[11px] font-medium', STATE_TAG[state])}>{state}</span>
}

/** A segment is the weakest only when its best seed is below every other segment's worst seed. */
export function weakestSegment(r: EnsembleResult) {
  const sorted = [...r.cohorts].sort((a, b) => a.activeShare - b.activeShare)
  return sorted.length > 1 && sorted[0].high !== undefined && sorted.slice(1).every((c) => sorted[0].high! < c.low!) ? sorted[0].segment : undefined
}

type Filter = 'moved' | 'all' | 'active' | 'stopped'
/** The count line names what the filter shows, so 12 shown is never read as 12 customers in all. */
const FILTER_COUNT: Record<Filter, (n: number, all: number) => string> = {
  moved: (n, all) => `${n} of ${all} customers moved`,
  active: (n, all) => `${n} of ${all} customers using or paying`,
  stopped: (n, all) => `${n} of ${all} customers stopped`,
  all: (n) => `${n} customers`,
}
const ACTIVE: State[] = ['using', 'paying']

function Empty({ text }: { text: string }) {
  return <p className="p-6 text-center text-[12px] text-tv-ink-3">{text}</p>
}

/**
 * Customers: every segment's day-30 range, then each simulated customer from seed 1 with their
 * path in plain words, traits, moves and the contacts behind each move. All read from the run, no AI.
 */
export function CustomersTab({ wb, onOpenGuide }: { wb: Workbench; onOpenGuide?: () => void }) {
  const r = wb.s.result
  const [sel, setSel] = useState<string>()
  const [filter, setFilter] = useState<Filter>('moved')
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const listRef = useRef<HTMLUListElement>(null)
  const focus = wb.s.focusProfile

  // Another part of the app (a what-if flip, a peer link) can ask to open one customer.
  useEffect(() => {
    if (!focus || !r) return
    setSel(focus)
    if (!r.profiles.find((p) => p.id === focus)?.log.length) setFilter('all')
    wb.focusProfile(undefined)
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-profile="${focus}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [focus, r, wb])

  const tags = useMemo(() => (r ? findingTags(r) : new Map<string, string[]>()), [r])
  const byId = useMemo(() => new Map((r?.profiles ?? []).map((p) => [p.id, p])), [r])
  if (!r) return <Empty text="Run a simulation to see its customers." />
  const q = query.trim().toLowerCase()
  const matching = r.profiles.filter((p) =>
    (filter === 'all' ? true : filter === 'moved' ? p.log.length > 0 : filter === 'active' ? ACTIVE.includes(p.final) : p.final === 'stopped' || p.final === 'left') &&
    (!q || p.id.toLowerCase().includes(q) || p.segment.toLowerCase().includes(q)),
  )
  // 90 rows is a lot to scan: show the first 20 (and any open customer) until asked for the rest.
  const LIMIT = 20
  const capped = !showAll && !q && matching.length > LIMIT
  const profiles = capped ? matching.filter((p, i) => i < LIMIT || p.id === sel) : matching
  const wom = new Set(r.events.map((e) => e.profileId))
  const weakest = weakestSegment(r)
  const open = (id: string) => {
    setSel(id)
    if (!matching.some((p) => p.id === id)) {
      setFilter('all')
      setQuery('')
    }
    setShowAll(true)
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-profile="${id}"]`)?.scrollIntoView({ block: 'nearest' }))
  }

  return (
    <>
      {/* Collapses while a customer is open, so the card and its contacts get the room on small screens. */}
      <details className="group shrink-0 border-b border-tv-border" open={!sel}>
        <summary className="flex min-h-8 cursor-pointer items-center gap-1 px-3 text-[12px] font-semibold text-tv-ink">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" /> Groups
          <span className="ml-auto truncate text-[11px] font-normal text-tv-ink-3">
            {weakest ? `${weakest} is weakest` : r.cohorts.length > 1 ? 'Ranges overlap, none clearly weakest' : ''}
          </span>
        </summary>
      <table className="w-full shrink-0 text-[12px]">
        <thead>
          <tr className="border-b border-tv-border text-[11px] text-tv-ink-3">
            <th className="px-3 py-1.5 text-left font-medium">Segment</th>
            <th className="px-2 py-1.5 text-right font-medium"><TipText label="About Customers" tip="Simulated customers in this group, on average per simulation." className="ml-auto" align="end">Customers</TipText></th>
            <th className="px-2 py-1.5 text-right font-medium">Using on day 30</th>
            <th className="px-3 py-1.5 text-right font-medium"><TipText label="About Range" tip="Lowest and highest across the repeated simulations." className="ml-auto" align="end">Range</TipText></th>
          </tr>
        </thead>
        <tbody>
          {r.cohorts.map((c) => (
            <tr key={c.segment} className="border-b border-[#F0F3FA]">
              <td className="px-3 py-1.5 font-medium text-tv-ink">{c.segment}</td>
              <td className="num px-2 py-1.5 text-right text-tv-ink-2">{Math.round(c.profiles)}</td>
              <td className="num px-2 py-1.5 text-right text-tv-ink">
                {pct(c.activeShare, 0)}
                {weakest === c.segment && <span className="ml-1 font-sans text-[11px] text-tv-down">weakest</span>}
              </td>
              <td className="num px-3 py-1.5 text-right text-[11px] text-tv-ink-3">{c.low !== undefined ? `${pct(c.low, 0)}–${pct(c.high, 0)}` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </details>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-tv-border px-3 py-1.5">
        <span className="text-[11px] text-tv-ink-3">
          <span className="font-semibold text-tv-ink">{FILTER_COUNT[filter](profiles.length, r.profiles.length)}</span> in the first simulation · click one to see why it moved
        </span>
        <Segmented
          label="Customer filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'moved', label: 'Moved', title: 'Customers who changed state at least once' },
            { value: 'active', label: 'Active', title: 'Using or paying on the last day' },
            { value: 'stopped', label: 'Stopped', title: 'Stopped or left by the last day' },
            { value: 'all', label: 'All' },
          ]}
          className="[&_button]:px-2 [&_button]:py-1 [&_button]:text-[11px]"
        />
      </div>
      <div className="shrink-0 border-b border-tv-border px-3 py-1.5">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a customer: P-014 or a group name"
          aria-label="Find a customer"
          className="h-7 w-full rounded border border-tv-border bg-white px-2 text-[12px] outline-none placeholder:text-tv-ink-3 focus:border-tv-blue"
        />
      </div>
      <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto" aria-label="Customers">
        {profiles.map((p) => (
          <li key={p.id} data-profile={p.id}>
            <button
              type="button"
              aria-expanded={sel === p.id}
              onClick={() => setSel(sel === p.id ? undefined : p.id)}
              className={cn('grid w-full grid-cols-[3.25rem_1fr_auto] items-center gap-2 border-b border-[#F0F3FA] px-3 py-1.5 text-left hover:bg-white', sel === p.id && 'bg-tv-blue-tint hover:bg-tv-blue-tint')}
            >
              <span className="num text-[11px] font-semibold text-tv-ink">{p.id}</span>
              {/* Tags wrap under the segment instead of being cut off on narrow screens. */}
              <span className="min-w-0 text-[12px] leading-tight text-tv-ink-2">
                {p.segment}
                {(wom.has(p.id) || tags.get(p.id)?.length) && (
                  <span className="block text-[11px]">
                    {wom.has(p.id) && <span className="mr-1.5 text-tv-indigo">peer-influenced</span>}
                    {tags.get(p.id)?.map((t) => (
                      <span key={t} className="mr-1.5 text-tv-ink-3">
                        {t}
                      </span>
                    ))}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1">
                {p.initial !== p.final && (
                  <>
                    <StateTag state={p.initial} />
                    <span className="text-[11px] text-tv-ink-3">→</span>
                  </>
                )}
                <StateTag state={p.final} />
              </span>
            </button>
            {sel === p.id && <CustomerCard p={p} byId={byId} days={r.config.days} onOpen={open} />}
          </li>
        ))}
        {profiles.length === 0 && <Empty text={q ? `No customer matches “${query.trim()}”.` : 'No customer in this seed matches this filter.'} />}
        {capped && (
          <li className="p-2 text-center">
            <button type="button" onClick={() => setShowAll(true)} className="min-h-7 rounded border border-tv-border px-3 text-[12px] font-medium text-tv-blue hover:border-tv-blue">
              Show all {matching.length}
            </button>
          </li>
        )}
      </ul>
      <AskBar wb={wb} onAsk={(q) => { void wb.askGuide(q); onOpenGuide?.() }} />
    </>
  )
}

function PeerLinks({ ids, onOpen, tone }: { ids: string[]; onOpen: (id: string) => void; tone: 'up' | 'down' }) {
  // A contact drawn twice counts twice, as in the simulation; list it once with ×2.
  const counted = [...ids.reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map<string, number>())]
  return (
    <>
      {counted.map(([id, n]) => (
        <button
          key={id}
          type="button"
          onClick={() => onOpen(id)}
          className={cn('num inline-flex min-h-6 items-center rounded-sm border border-transparent px-1.5 text-[11px] underline underline-offset-2 hover:border-current', tone === 'up' ? 'text-tv-indigo' : 'text-tv-down')}
          title={`Open ${id}`}
        >
          {id}
          {n > 1 && `×${n}`}
        </button>
      ))}
    </>
  )
}

function CustomerCard({ p, byId, days, onOpen }: { p: ProfileRecord; byId: Map<string, ProfileRecord>; days: number; onOpen: (id: string) => void }) {
  return (
    <div className="border-b border-tv-border bg-white px-3 py-2" data-testid="customer-card">
      {/* What they did, first and in plain words, straight from the log. No AI and nothing to ask. */}
      <p className="mb-1 text-[12px] font-medium leading-snug text-tv-ink" data-testid="path-summary">
        {pathSummary(p, days)}
      </p>
      <p className="mb-1.5 text-[11px] text-tv-ink-2">{describeProfile(p)}</p>
      <dl className="num mb-2 grid grid-cols-5 gap-1 text-[11px] text-tv-ink-3">
        {(
          [
            ['Need', p.need],
            ['Price', p.priceSensitivity],
            ['Trust', p.trustNeed],
            ['Peers', p.connectedness],
            ['Engage', p.engagement],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="text-[12px] font-medium text-tv-ink">{Math.round(v * 100)}</dd>
          </div>
        ))}
      </dl>
      {p.log.length > 0 && (
        <ol className="grid gap-1" aria-label={`${p.id} moves and why`}>
          {p.log.map((l, i) => {
            const peers = p.contacts ? peersAt(p, l, byId) : undefined
            const pushedUp = l.peers.positive >= 2 && l.to !== 'stopped'
            const pulledOut = l.to === 'stopped' && l.peers.friction >= 2
            return (
              <li key={i} className="grid gap-0.5 text-[11px]">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="num w-8 text-tv-ink-3">D{String(l.day).padStart(2, '0')}</span>
                  <StateTag state={l.from} />
                  <span className="text-tv-ink-3">→</span>
                  <StateTag state={l.to} />
                  {pushedUp && <span className="text-[11px] text-tv-indigo">pushed by {l.peers.positive} active contacts:</span>}
                  {pulledOut && <span className="text-[11px] text-tv-down">pulled out by {l.peers.friction} contacts who stopped:</span>}
                  {pushedUp && peers && <PeerLinks ids={peers.active} onOpen={onOpen} tone="up" />}
                  {pulledOut && peers && <PeerLinks ids={peers.stopped} onOpen={onOpen} tone="down" />}
                </span>
                <span className="pl-[2.375rem] text-[11px] text-tv-ink-3">{moveReason(p, l)}</span>
              </li>
            )
          })}
        </ol>
      )}
      {p.contacts && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1 text-[11px] text-tv-ink-3">
          Contacts: <PeerLinks ids={p.contacts} onOpen={onOpen} tone="up" />
        </p>
      )}
    </div>
  )
}

function AskBar({ wb, onAsk }: { wb: Workbench; onAsk: (q: string) => void }) {
  const [q, setQ] = useState('')
  const r = wb.s.result
  return (
    <form
      className="shrink-0 border-t border-tv-border bg-white p-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!r || !q.trim()) return
        onAsk(q)
        setQ('')
      }}
    >
      <div className="flex items-center gap-1.5">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this run… e.g. day 12, P-014 (the answer opens in Ask)" disabled={!r} className="h-8 border-tv-border text-[12px] shadow-none focus-visible:ring-0 focus-visible:border-tv-blue" />
        <Button type="submit" size="icon-sm" disabled={!r || !q.trim()} className="bg-tv-blue hover:bg-tv-blue-hover" aria-label="Ask">
          <SendHorizontal />
        </Button>
      </div>
    </form>
  )
}
