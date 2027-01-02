import { describe, expect, it } from 'vitest'
import { CHART_INFO, CHART_TYPES } from '../charts/spec'
import { chartSource, SOURCES } from './workspace-sources'

describe('workspace chart source labels', () => {
  it('distinguishes the two simulations and keeps written stories separate', () => {
    expect(chartSource({ type: 'study_metrics', badge: 'SIMULATED' })).toBe('journeys')
    expect(chartSource({ type: 'fan', badge: 'SIMULATED' })).toBe('rules')
    expect(chartSource({ type: 'dot_grid', badge: 'WRITTEN' })).toBe('written')
  })

  it('labels fitted and recorded historical charts while keeping reruns under rules', () => {
    expect(chartSource({ type: 'roc', badge: 'FITTED' })).toBe('historical')
    expect(chartSource({ type: 'analog_bars', badge: 'MEASURED' })).toBe('historical')
    expect(chartSource({ type: 'mc_hist', badge: 'SIMULATED' })).toBe('rules')
  })

  it('assigns every chart to a visible source with a description', () => {
    const visible = ['journeys', 'rules', 'written', 'historical']
    for (const type of CHART_TYPES) {
      const source = chartSource({ type, badge: CHART_INFO[type].badge })
      expect(visible).toContain(source)
      expect(SOURCES[source].meaning.length).toBeGreaterThan(0)
    }
  })
})
