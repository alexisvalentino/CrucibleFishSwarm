import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RunNavigation, HarnessCommand, filterRuns } from './Workbench'
import { DecisionReport } from './DecisionReport'
import type { RunRecord } from '../core/types'
import { editedLocations } from './SyntheticExperimentsView'
import { RunStatus, historyGroup } from './Workbench'

it('groups by local calendar day, with pinned and archived runs taking priority', () => {
  const now = new Date(2026, 0, 2, 0, 5)
  const dates = [0, 1, 2, 7, 8, 30, 31].map(days => new Date(2026, 0, 2 - days).toISOString())
  expect(dates.map(createdAt => historyGroup({ createdAt }, now))).toEqual(['Today', 'Yesterday', 'Previous 7 days', 'Previous 7 days', 'Previous 30 days', 'Previous 30 days', 'Older'])
  expect(historyGroup({ createdAt: dates[0], favorite: true }, now)).toBe('Pinned')
  expect(historyGroup({ createdAt: dates[0], favorite: true, inArchive: true }, now)).toBe('Archived')
})

it('offers recovery instead of a permanent loading screen when readiness fails', () => {
  const html = renderToStaticMarkup(createElement(RunStatus, { failed: true, retry: () => {} }))
  expect(html).toContain('Try again')
  expect(html).toContain('role="alert"')
})

it('preserves reviewed weights, rejects empty or duplicate locations and splits new places evenly', () => {
  const saved = [{ name: 'Manila', weight: 3 }, { name: 'Cebu City', weight: 1 }]
  expect(editedLocations(saved, 'Manila, Cebu City')).toEqual(saved)
  expect(editedLocations(saved, ' , ')).toBeNull()
  expect(editedLocations(saved, 'Manila, manila')).toBeNull()
  expect(editedLocations(saved, 'Manila, Pasig')).toEqual([{ name: 'Manila', weight: 1 }, { name: 'Pasig', weight: 1 }])
})

it('filters a long run list without changing the order or the source', () => {
  const runs = Array.from({ length: 100 }, (_, i) => ({ title: `Test ${i}` }))
  expect(filterRuns(runs, ' TEST 99 ')).toEqual([runs[99]])
  expect(filterRuns(runs, 'missing')).toEqual([])
  expect(filterRuns(runs, '')).toHaveLength(100)
})

it('reports a rules-only run without inventing journeys or observed results', () => {
  const run = { title: 'Trial', brief: { targetUsers: 'Shoppers', coreOffer: 'Pickup' }, settings: { days: 7, profiles: 40, seeds: 3 },
    result: { final: { p50: .125, p10: .1, p90: .15 } }, quant: { analogs: [], idea: { verdict: 'mixed' } },
    audit: { headline: 'Check pickup', risks: ['Long queues'], nextSteps: [{ action: 'Time the wait', why: 'Check delays' }] } } as unknown as RunRecord
  const html = renderToStaticMarkup(createElement(DecisionReport, { run }))
  for (const text of ['Check pickup', 'Long queues', 'Time the wait', '12.5%', 'day 7', 'No completed journey study', 'No confirmed observations']) expect(html).toContain(text)
})

it('keeps all run destinations and identifies the selected one', () => {
  const html = renderToStaticMarkup(createElement(RunNavigation, { tab: 'audit', navigate: () => {} }))
  expect(html.match(/<button/g)).toHaveLength(10)
  expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  expect(html.match(/<option/g)).toHaveLength(10)
  expect(html).toMatch(/<option value="audit" selected="">Audit/)
  const labels = ['Overview', 'Summary', 'Customers', 'Behavior', 'Experiments', 'Validation', 'Charts', 'Plan', 'Audit', 'Chat']
  expect([...html.matchAll(/>([^<>]+)<\/button>/g)].map(m => m[1])).toEqual(labels)
  expect([...html.matchAll(/>([^<>]+)<\/option>/g)].map(m => m[1])).toEqual(labels)
})

it('offers the Harness command without an in-app composer', () => {
  const html = renderToStaticMarkup(createElement(HarnessCommand))
  expect(html).toContain('/runcrucible start')
  expect(html).not.toContain('<input')
})