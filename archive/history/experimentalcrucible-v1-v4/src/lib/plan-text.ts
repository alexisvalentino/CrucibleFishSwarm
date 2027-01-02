import type { Plan } from '@/engine/advice'

/**
 * The test plan as a plain checklist, for pasting into a doc, a chat or a task list. Same words as
 * the plan on screen: the steps, what to count on the last day, and what each count means.
 */
export function planText(ideaName: string, p: Plan): string {
  const t = p.test
  const lines = [
    `Test plan: ${ideaName.trim() || 'Untitled idea'}`,
    '',
    p.headline,
    '',
    `Test it with ${t.people} real people for ${t.days} days. On day ${t.days}, count how many are ${t.counted}.`,
    '',
    'Steps',
    ...t.steps.map((s, i) => `${i + 1}. ${s}${t.times[i] ? ` (${t.times[i].replace(/^\(|\)$/g, '')})` : ''}`),
    '',
    `What the count means (out of ${t.people})`,
    `- Go, ${t.goAt} or more: ${t.go.replace(/^\d+ or more of \d+: /, '')}`,
    ...(t.middle ? [`- Fix, ${t.stopBelow} to ${t.goAt - 1}: ${t.middle.replace(/^[^:]+: /, '')}`] : []),
    `- Stop, fewer than ${t.stopBelow}: ${t.stop.replace(/^Fewer than \d+: /, '')}`,
    '',
    'Made with CrucibleFish. The numbers come from simulated customers; the real test settles it.',
  ]
  return lines.join('\n')
}
