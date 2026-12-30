import { cn } from '@/lib/utils'
import { TipText } from '@/components/ui/info-tip'

/**
 * Where a result comes from, with the same three words everywhere:
 *   Measured:  tested on real launches the model was not fitted on.
 *   Simulated: hand-set rules run on simulated customers, at chance on real launches so far.
 *   AI:        written by a language model, not tested against anything.
 * Click or tap the word for the explanation; it is not hover-only.
 */
const KINDS = {
  measured: { label: 'Measured', cls: 'bg-[#E7F6EC] text-[#1E6B3A]', tip: 'Checked against real launches it was not fitted on.' },
  simulated: { label: 'Simulated', cls: 'bg-[#F0F3FA] text-tv-ink-2', tip: 'From hand-set rules on simulated customers. On 158 real launches the rules alone were at chance, so use it to plan a test, not to predict.' },
  ai: { label: 'AI', cls: 'bg-[#EEF0FE] text-[#3F4FC4]', tip: 'Written by an AI model from your description. Not tested against real launches.' },
} as const

export type SourceKind = keyof typeof KINDS

export function SourceBadge({ kind, className }: { kind: SourceKind; className?: string }) {
  const k = KINDS[kind]
  return (
    <TipText label={`${k.label}: where this comes from`} tip={k.tip} data-source-kind={kind} className={cn('whitespace-nowrap px-1 text-[11px] font-semibold uppercase leading-4 tracking-wide', k.cls, className)}>
      {k.label}
    </TipText>
  )
}