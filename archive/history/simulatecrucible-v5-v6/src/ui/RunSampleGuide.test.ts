import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { RunRecord } from '../core/types'
import { RunSampleGuide } from './RunSampleGuide'

function sampleRun(status: 'complete' | 'draft'): RunRecord {
  return {
    settings: { profiles: 400, seeds: 12 },
    personas: Array(100).fill({}),
    adaptiveStudy: {
      status, profiles: Array(400).fill({}),
      plan: { populationContext: { unit: 'household' } },
    },
  } as unknown as RunRecord
}

describe('run sample guide', () => {
  it('distinguishes journey profiles, rules repetitions and written stories', () => {
    const html = renderToStaticMarkup(createElement(RunSampleGuide, { run: sampleRun('complete') }))
    expect(html).toContain('400</strong> synthetic journey profiles')
    expect(html).toContain('one household')
    expect(html).toContain('400 profiles per seed across 12 seeds')
    expect(html).toContain('100 fictional stories')
    expect(html).toContain('Do not add these collections together')
  })

  it('does not recommend an unfinished journey sample', () => {
    const html = renderToStaticMarkup(createElement(RunSampleGuide, { run: sampleRun('draft') }))
    expect(html).toContain('no completed idea-specific journey sample')
    expect(html).not.toContain('synthetic journey profiles')
  })
})
