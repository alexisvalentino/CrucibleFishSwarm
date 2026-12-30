export async function saveReport(title: string, render: () => Promise<Buffer>,
  choose: (name: string) => Promise<string | undefined>, write: (file: string, data: Buffer) => Promise<void>) {
  const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'Run'
  // Capture the current report before the user spends time choosing a destination.
  const pdf = await render()
  const file = await choose(`${name} - Summary.pdf`)
  if (!file) return false
  if (!/\.pdf$/i.test(file)) throw new Error('Choose a PDF filename')
  await write(file, pdf)
  return true
}