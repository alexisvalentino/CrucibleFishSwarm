import { useRef, useState, type ReactNode } from 'react'
import { Popover } from 'radix-ui'
import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A small "i" that shows a note. Opens on hover with a mouse, and on click, tap or Enter,
 * so it works on touch screens and from the keyboard. Escape or clicking away closes it.
 */
export function InfoTip({ label, children, className, side = 'bottom', align = 'end' }: { label: string; children: ReactNode; className?: string; side?: 'top' | 'bottom' | 'left' | 'right'; align?: 'start' | 'center' | 'end' }) {
  const [open, setOpen] = useState(false)
  const pinned = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hoverOpen = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    clearTimeout(timer.current)
    setOpen(true)
  }
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || pinned.current) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(false), 150)
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        pinned.current = o
        setOpen(o)
      }}
    >
      <Popover.Trigger
        aria-label={label}
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        onClick={(e) => {
          // A click while hover-opened pins it open instead of closing it.
          if (open && !pinned.current) {
            e.preventDefault()
            pinned.current = true
          }
        }}
        className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-full text-tv-ink-3 hover:bg-tv-panel hover:text-tv-blue focus-visible:outline-2 focus-visible:outline-tv-blue data-[state=open]:text-tv-blue print:hidden', className)}
      >
        <Info className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          side={side}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          // A note has nothing to interact with, so keep focus on the "i" (Escape still closes it).
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="z-50 max-h-(--radix-popover-content-available-height) w-[min(300px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-md outline-none border border-tv-border bg-white p-2.5 text-[12px] leading-relaxed text-tv-ink-2 shadow-lg"
        >
          {children}
          <Popover.Arrow className="fill-white" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * Wraps text or a badge so its explanation opens on hover with a mouse and on click, tap or Enter,
 * not only on hover. Use it instead of a title attribute when the note matters.
 */
export function TipText({ label, tip, children, className, side = 'bottom', align = 'start', ...rest }: { label: string; tip: ReactNode; children: ReactNode; className?: string; side?: 'top' | 'bottom' | 'left' | 'right'; align?: 'start' | 'center' | 'end'; [k: `data-${string}`]: string | undefined }) {
  const [open, setOpen] = useState(false)
  const pinned = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hoverOpen = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    clearTimeout(timer.current)
    setOpen(true)
  }
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || pinned.current) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(false), 150)
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        pinned.current = o
        setOpen(o)
      }}
    >
      <Popover.Trigger
        {...rest}
        aria-label={label}
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        onClick={(e) => {
          if (open && !pinned.current) {
            e.preventDefault()
            pinned.current = true
          }
        }}
        className={cn('inline-flex min-h-6 cursor-help items-center rounded-sm text-left focus-visible:outline-2 focus-visible:outline-tv-blue print:cursor-auto', className)}
      >
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          side={side}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="z-50 max-h-(--radix-popover-content-available-height) w-[min(300px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-md outline-none border border-tv-border bg-white p-2.5 text-[12px] font-normal normal-case leading-relaxed tracking-normal text-tv-ink-2 shadow-lg"
        >
          {tip}
          <Popover.Arrow className="fill-white" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}