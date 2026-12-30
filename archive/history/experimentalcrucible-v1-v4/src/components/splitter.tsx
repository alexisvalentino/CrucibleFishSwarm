import { useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * A drag handle between two areas. Mouse, touch and pen drag it; arrow keys move it in steps;
 * Home or a double-click puts it back to the default. Shown only on screens 1024px and wider.
 */
export function Splitter({
  orientation,
  label,
  value,
  onDrag,
  onStep,
  onReset,
  className,
}: {
  /** `vertical` is a vertical bar that resizes columns; `horizontal` resizes rows. */
  orientation: 'vertical' | 'horizontal'
  label: string
  /** Current size as a percent, for screen readers. */
  value: number
  /** Called with the pointer position (clientX or clientY) while dragging. */
  onDrag: (pos: number) => void
  /** Called with -1 or +1 for arrow keys, ×4 with Shift. */
  onStep: (dir: number) => void
  onReset: () => void
  className?: string
}) {
  const dragging = useRef(false)
  const vertical = orientation === 'vertical'
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      title={`${label}. Drag to resize, double-click to reset.`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        dragging.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        document.body.style.cursor = vertical ? 'col-resize' : 'row-resize'
        document.body.style.userSelect = 'none'
      }}
      onPointerMove={(e) => dragging.current && onDrag(vertical ? e.clientX : e.clientY)}
      onPointerUp={(e) => {
        dragging.current = false
        e.currentTarget.releasePointerCapture(e.pointerId)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }}
      onLostPointerCapture={() => {
        dragging.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const back = vertical ? 'ArrowLeft' : 'ArrowUp'
        const fwd = vertical ? 'ArrowRight' : 'ArrowDown'
        if (e.key === back || e.key === fwd) {
          e.preventDefault()
          onStep((e.key === fwd ? 1 : -1) * (e.shiftKey ? 4 : 1))
        } else if (e.key === 'Home') {
          e.preventDefault()
          onReset()
        }
      }}
      className={cn(
        'group absolute z-20 hidden touch-none outline-none lg:block',
        vertical ? 'inset-y-0 w-2 -translate-x-1/2 cursor-col-resize' : 'inset-x-0 h-2 translate-y-1/2 cursor-row-resize',
        className,
      )}
    >
      {/* The visible line; it turns blue on hover, drag and keyboard focus. */}
      <span
        aria-hidden="true"
        className={cn(
          'absolute bg-transparent transition-colors group-hover:bg-tv-blue/60 group-focus-visible:bg-tv-blue group-active:bg-tv-blue',
          vertical ? 'inset-y-0 left-1/2 w-[3px] -translate-x-1/2' : 'inset-x-0 top-1/2 h-[3px] -translate-y-1/2',
        )}
      />
    </div>
  )
}
