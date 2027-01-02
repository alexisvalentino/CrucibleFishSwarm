import { describe, expect, it } from 'vitest'
import { result } from './common'

describe('chart presentation', () => {
  it('preserves semantic colors and opacity in saved chart options', () => {
    const chart = result('fan', {
      option: { color: ['#2563eb', '#0f766e', '#12345678', '#fff'] },
      source: [], caveat: '', columns: [], rows: [],
    })
    const colors = chart.option.color as string[]
    expect(colors).toEqual(['#2563eb', '#0f766e', '#12345678', '#fff'])
    expect(colors[2]).toMatch(/78$/)
  })
})
