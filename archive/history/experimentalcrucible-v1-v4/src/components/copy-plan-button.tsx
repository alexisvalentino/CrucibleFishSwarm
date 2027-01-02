import { useState } from 'react'
import { Check, ClipboardCopy } from 'lucide-react'
import { plan } from '@/engine/advice'
import { planText } from '@/lib/plan-text'
import type { Workbench } from '@/hooks/use-workbench'
import { cn } from '@/lib/utils'

/** Copies the test plan as a plain checklist. */
export function CopyPlanButton({ wb, className }: { wb: Workbench; className?: string }) {
  const r = wb.s.result
  const [done, setDone] = useState(false)
  if (!r) return null
  return (
    <button
      type="button"
      data-testid="copy-plan"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(planText(wb.s.brief.ideaName, plan(wb.s.brief, r)))
          setDone(true)
          setTimeout(() => setDone(false), 2000)
        } catch {
          // Clipboard blocked: nothing to do, the plan is still on screen.
        }
      }}
      className={cn('flex min-h-7 items-center gap-1 rounded border border-tv-border px-2 text-[11px] font-medium text-tv-blue hover:border-tv-blue print:hidden', className)}
      title="Copy the steps and the go, fix and stop counts as a plain checklist"
    >
      {done ? <Check className="size-3.5" /> : <ClipboardCopy className="size-3.5" />}
      {done ? 'Copied' : 'Copy test plan'}
    </button>
  )
}
