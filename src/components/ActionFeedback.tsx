import { useEffect, useId, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, X } from 'lucide-react'

export function ActionToast({ text, warning = false, onDismiss, inDialog = false, placement = 'viewport' }: {
  text: string; warning?: boolean; onDismiss: () => void; inDialog?: boolean; placement?: 'viewport' | 'chat'
}) {
  const Icon = warning ? AlertTriangle : AlertCircle
  const position = inDialog
    ? 'absolute bottom-[4.75rem] right-3 max-w-[min(24rem,calc(100%-1.5rem))]'
    : placement === 'chat'
      ? 'studio-toast-chat'
      : 'fixed bottom-[var(--studio-toast-bottom,1rem)] right-4 z-[80] w-[calc(100%-2rem)] max-w-sm'
  return (
    <div className={`${position} flex items-start gap-3 rounded-xl border bg-[#17191f] px-3.5 py-3 text-sm ${warning ? 'border-amber-400/35 text-amber-100' : 'border-rose-400/35 text-rose-100'}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <p role={warning ? 'status' : 'alert'} className="min-w-0 flex-1 break-words leading-relaxed">{text}</p>
      <button type="button" aria-label="Dismiss notification" onClick={onDismiss} className="-m-1 grid size-10 shrink-0 place-items-center rounded-md hover:bg-white/10 focus-visible:outline-2">
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}

export type Confirmation = {
  title: string
  description: string
  label: string
  pendingLabel: string
  perform: () => Promise<void>
}

export function ConfirmActionDialog({ action, onClose }: { action: Confirmation; onClose: () => void }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const started = useRef(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    element?.showModal()
    cancel.current?.focus()
    return () => {
      if (element?.open) element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [])

  async function performConfirmedAction() {
    if (started.current) return
    started.current = true
    setBusy(true)
    try { await action.perform() } finally { onClose() }
  }

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} aria-busy={busy}
      onCancel={event => { event.preventDefault(); if (!started.current) onClose() }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-[#303541] bg-[#15171c] p-5 text-[#eceef2] backdrop:bg-black/70 sm:p-6">
      <h2 id={`${id}-title`} className="text-lg font-semibold">{action.title}</h2>
      <p id={`${id}-body`} className="mt-2 break-words text-sm leading-relaxed text-[#aeb7c7]">{action.description}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button ref={cancel} type="button" disabled={busy} onClick={onClose} className="min-h-11 rounded-lg border border-[#303541] px-4 text-sm hover:bg-[#22252e] focus-visible:outline-2 disabled:opacity-50">Cancel</button>
        <button type="button" disabled={busy} onClick={() => void performConfirmedAction()} className="min-h-11 rounded-lg bg-rose-300 px-4 text-sm font-semibold text-[#2e0b17] enabled:hover:bg-rose-200 focus-visible:outline-2 focus-visible:outline-rose-200 disabled:opacity-65">{busy ? action.pendingLabel : action.label}</button>
      </div>
    </dialog>
  )
}