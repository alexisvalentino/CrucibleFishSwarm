import type { EvidenceLabel, Provenance } from '@/engine/assumptions'
import { cn } from '@/lib/utils'
import { TipText } from '@/components/ui/info-tip'

/** Same colours as the Assumptions table, so a label means the same thing everywhere. */
export const SOURCE_TAG: Record<Provenance, string> = {
  assumption: 'bg-[#F0F3FA] text-tv-ink-2',
  input: 'bg-tv-blue-tint text-tv-blue',
  ai: 'bg-[#EEF0FE] text-tv-indigo',
}

/** A small label saying what a number rests on, with the detail in a tooltip. */
export function EvidenceTag({ e, className }: { e: EvidenceLabel; className?: string }) {
  return (
    <TipText
      label={`${e.label}: what this number rests on`}
      tip={e.detail}
      className={cn('whitespace-nowrap rounded-sm px-1 text-[11px] font-medium', SOURCE_TAG[e.source], className)}
      data-testid="evidence-tag"
      data-source={e.source}
    >
      {e.label}
    </TipText>
  )
}
