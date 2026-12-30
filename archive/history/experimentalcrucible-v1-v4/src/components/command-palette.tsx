import { useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

export interface Command {
  id: string
  label: string
  hint?: string
  /** Why the command cannot run right now. Disabled commands stay visible so people learn they exist. */
  disabled?: string
  run: () => void
}

/**
 * Ctrl+K / Cmd+K command list. Radix Dialog handles focus trapping and returns focus to
 * whatever had it before, which the old CrucibleFish palette got wrong in QA.
 */
export function CommandPalette({ open, onOpenChange, commands }: { open: boolean; onOpenChange: (o: boolean) => void; commands: Command[] }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? commands.filter((c) => `${c.label} ${c.hint ?? ''}`.toLowerCase().includes(t)) : commands
  }, [q, commands])
  const sel = Math.min(i, Math.max(0, list.length - 1))

  const exec = (c?: Command) => {
    if (!c || c.disabled) return
    onOpenChange(false)
    setQ('')
    // Let the dialog close and restore focus before the command opens anything else.
    setTimeout(c.run, 0)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setQ('')
      }}
    >
      <DialogContent showCloseButton={false} className="top-[20%] max-w-md translate-y-0 gap-0 overflow-hidden rounded-md border-tv-border p-0 sm:max-w-md">
        <DialogTitle className="sr-only">Commands</DialogTitle>
        <DialogDescription className="sr-only">Type to filter, use the arrow keys to choose and Enter to run.</DialogDescription>
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setI(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setI((sel + 1) % Math.max(1, list.length))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setI((sel - 1 + list.length) % Math.max(1, list.length))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              exec(list[sel])
            }
          }}
          placeholder="Type a command…"
          aria-label="Command"
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={list[sel] ? `cmd-${list[sel].id}` : undefined}
          className="h-11 w-full border-b border-tv-border px-3 text-[13px] outline-none"
        />
        <ul id="palette-list" role="listbox" aria-label="Commands" className="max-h-80 overflow-y-auto py-1">
          {list.map((c, k) => (
            <li
              key={c.id}
              id={`cmd-${c.id}`}
              role="option"
              aria-selected={k === sel}
              aria-disabled={!!c.disabled}
              onMouseEnter={() => setI(k)}
              onClick={() => exec(c)}
              className={`flex cursor-pointer items-baseline gap-2 px-3 py-1.5 text-[12px] ${k === sel ? 'bg-tv-blue-tint' : ''} ${c.disabled ? 'cursor-not-allowed text-tv-ink-3' : 'text-tv-ink'}`}
            >
              <span className="font-medium">{c.label}</span>
              <span className="ml-auto truncate text-[11px] text-tv-ink-3">{c.disabled ?? c.hint}</span>
            </li>
          ))}
          {list.length === 0 && <li className="px-3 py-2 text-[12px] text-tv-ink-3">No matching command.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
