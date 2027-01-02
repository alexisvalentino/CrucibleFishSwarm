import { useState } from 'react'

export function SavePdf({ title }: { title: string }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save() {
    const exportPdf = window.simulatecrucible?.saveSummaryPdf
    if (!exportPdf) return setMessage('Open the desktop app to save a PDF.')
    setBusy(true)
    setMessage('')
    try {
      setMessage(await exportPdf(title) ? 'PDF saved.' : '')
    } catch {
      setMessage('Could not save. Choose a writable location and a .pdf filename.')
    } finally { setBusy(false) }
  }
  return <div className="report-actions print-hide">
    <span role="status">{message}</span>
    <button className="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save as PDF'}</button>
  </div>
}