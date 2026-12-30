import { Dialog, Popover } from 'radix-ui'
import { Info, X } from 'lucide-react'
import { VERDICT_ORDER, VERDICT_PLAIN, VERDICT_WHEN } from '@/engine/advice'
import { ACTION_NAME } from '@/engine/actions'
import type { Verdict } from '@/engine/types'
import { useMedia } from '@/hooks/use-media'
import { cn } from '@/lib/utils'

const LABEL = 'What the actions mean'
// Narrow or short screens get a centred panel: a popover hanging off the "i" would be cramped there.
const COMPACT = '(max-width: 639px), (max-height: 559px)'

const triggerClass =
  'inline-flex size-6 items-center justify-center rounded-full text-tv-ink-3 hover:bg-tv-panel hover:text-tv-blue focus-visible:outline-2 focus-visible:outline-tv-blue data-[state=open]:text-tv-blue print:hidden'

/** An "i" button that explains the five actions and the numbers beside them, with this run's action marked. */
export function ActionHelp({ current, className }: { current?: Verdict; className?: string }) {
  const compact = useMedia(COMPACT)
  const trigger = (
    <button type="button" aria-label={LABEL} className={cn(triggerClass, className)}>
      <Info className="size-3.5" />
    </button>
  )

  if (compact) {
    return (
      <Dialog.Root>
        <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-24px)] w-[min(420px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-md border border-tv-border bg-white text-[12px] text-tv-ink-2 shadow-lg outline-none"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-tv-border py-1 pr-1 pl-3">
              <Dialog.Title className="font-semibold text-tv-ink">{LABEL}</Dialog.Title>
              <Dialog.Close aria-label="Close" className="inline-flex size-9 items-center justify-center rounded text-tv-ink-3 hover:bg-tv-panel hover:text-tv-ink">
                <X className="size-4" />
              </Dialog.Close>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain p-3">
              <Body current={current} />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  return (
    <Popover.Root>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={LABEL}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          // Radix sets the available height after placing it, so it scrolls inside instead of running off screen.
          className="z-50 max-h-[min(560px,var(--radix-popover-content-available-height))] w-[380px] overflow-y-auto overscroll-contain rounded-md border border-tv-border bg-white p-3 text-[12px] text-tv-ink-2 shadow-lg outline-none"
        >
          <p className="font-semibold text-tv-ink">{LABEL}</p>
          <Body current={current} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Body({ current }: { current?: Verdict }) {
  return (
    <>
      <p className="mt-0.5 text-[11px] text-tv-ink-3">
        Every run ends with one of five actions. Each says what to do next, not whether the idea will succeed. All five end in the same 14-day test with real people;
        they differ in what you do before it.
      </p>
      <ul className="mt-2 grid gap-1.5">
        {VERDICT_ORDER.map((v) => (
          <li key={v} className={cn('rounded-sm border px-2 py-1.5', v === current ? 'border-tv-blue bg-tv-blue-tint' : 'border-tv-border')}>
            <div className="flex items-baseline gap-1.5">
              <span className="font-semibold text-tv-blue">{ACTION_NAME[v]}</span>
              {v === current && <span className="rounded-sm bg-tv-blue px-1 text-[11px] text-white">This run</span>}
            </div>
            <p className="text-tv-ink">{VERDICT_PLAIN[v].headline}</p>
            <p className="text-[11px] text-tv-ink-3">Given when: {VERDICT_WHEN[v]}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 font-semibold text-tv-ink">Reading the numbers</p>
      <dl className="mt-1 grid gap-1 text-[11px]">
        <Term k="P50 active">the middle result. The share of simulated customers still using or paying on day 30.</Term>
        <Term k="Likely range">after a full Run, where day 30 lands if every hand-set rate is off by up to about ×1.5. A live preview shows the narrower range from random variation only, and says so. The ×1.5 is itself a guess.</Term>
        <Term k="P10–P90">8 in 10 simulated runs end inside this band on the chart. It covers random variation, not wrong rates. A wide band means the model is unsure.</Term>
        <Term k="Baseline">on AI-Assisted runs, the result without the AI review, so you can see what the AI added.</Term>
      </dl>
      <p className="mt-2 border-t border-tv-border pt-2 text-[11px] text-tv-ink-3">These are simulated customers following set rules, not real demand. The 14-day test with real people is what decides.</p>
    </>
  )
}

function Term({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="inline font-semibold text-tv-ink-2">{k}: </dt>
      <dd className="inline">{children}</dd>
    </div>
  )
}
