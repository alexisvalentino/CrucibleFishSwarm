import { cn } from '@/lib/utils'

/** Compact TradingView-style segmented pill group. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T
  options: Array<{ value: T; label: string; title?: string; disabled?: boolean }>
  onChange: (v: T) => void
  label: string
  className?: string
}) {
  return (
    // flex-wrap: in a narrow panel long option rows wrap to a second line instead of spilling out.
    <div role="radiogroup" aria-label={label} className={cn('inline-flex max-w-full flex-wrap rounded-md bg-[#F0F3FA] p-0.5', className)}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex-1 whitespace-nowrap rounded-[5px] px-2.5 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              on ? 'bg-white text-tv-blue shadow-[0_1px_2px_rgba(19,23,34,0.12)]' : 'text-tv-ink-2 hover:text-tv-ink',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
