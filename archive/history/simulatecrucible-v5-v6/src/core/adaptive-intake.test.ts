import { describe, expect, it } from 'vitest'
import { intakeQuestions } from './adaptive-intake'

describe('end-to-end hybrid V4 + adaptive intake', () => {
  it('collects only clean inputs without meta-questions and ends with specialRequests', () => {
    const facts: Record<string, string> = {}
    const seen: string[] = []
    for (let turn = 0; turn < 12; turn++) {
      const res = intakeQuestions({ idea: 'TrustMop cleaning marketplace', kind: 'marketplace', facts })
      if (!res.questions.length) break
      expect(res.questions.length).toBeLessThanOrEqual(4)
      for (const q of res.questions) {
        expect(seen).not.toContain(q.id)
        seen.push(q.id)
        facts[q.id] = q.id === 'pricing'
          ? 'Commission 15% USD'
          : q.id === 'geography'
            ? 'Cebu'
            : q.id === 'geographyScope'
              ? 'city'
              : 'answered'
      }
    }
    expect(seen.slice(0, 6)).toEqual(['mode', 'websiteUrl', 'target', 'geography', 'geographyScope', 'offer'])
    expect(seen).toContain('supply')
    expect(seen).toContain('workaround')
    expect(seen).toContain('buyer')
    expect(seen).toContain('frequency')
    expect(seen).toContain('pricing')
    expect(seen).toContain('pricingDetails')
    expect(seen).toContain('currentSpend')
    expect(seen).toContain('channel')
    expect(seen).toContain('switching')
    expect(seen).toContain('trustKinds')
    expect(seen).toContain('pain')
    expect(seen).toContain('unitEconomics')
    expect(seen).toContain('competition')
    expect(seen).toContain('regulation')
    expect(seen).toContain('subsidy')
    expect(seen[seen.length - 1]).toBe('specialRequests')
    // No meta-questions asking the founder to design the funnel or toggle public research.
    for (const removed of ['surface', 'success', 'research', 'regulated']) {
      expect(seen).not.toContain(removed)
    }
  })

  it('asks conditional pricingDetails for commission, per_use, per_seat and freemium, and skips currentSpend for free', () => {
    const base = {
      mode: 'new_startup', websiteUrl: 'none', target: 'Users', geography: 'Singapore', geographyScope: 'country',
      offer: 'App', workaround: 'Manual', buyer: 'consumer', frequency: 'weekly',
    }
    const comm = intakeQuestions({ idea: 'Market', kind: 'consumer', facts: { ...base, pricing: 'Commission 17% USD' } })
    expect(comm.questions[0].id).toBe('pricingDetails')
    expect(comm.questions[0].question).toMatch(/orderValue/i)

    const commDone = intakeQuestions({ idea: 'Market', kind: 'consumer', facts: { ...base, pricing: 'Commission 17%, average order $25, buyer pays' } })
    expect(commDone.questions[0].id).toBe('currentSpend')

    const perUse = intakeQuestions({ idea: 'Paygo', kind: 'consumer', facts: { ...base, pricing: 'Pay per use $5' } })
    expect(perUse.questions[0].id).toBe('pricingDetails')
    expect(perUse.questions[0].question).toMatch(/perMonth/i)

    const perSeat = intakeQuestions({ idea: 'TeamApp', kind: 'consumer', facts: { ...base, pricing: 'Per seat $12/mo' } })
    expect(perSeat.questions[0].id).toBe('pricingDetails')
    expect(perSeat.questions[0].question).toMatch(/seats/i)

    const freemium = intakeQuestions({ idea: 'NoteApp', kind: 'consumer', facts: { ...base, pricing: 'Freemium $10/mo' } })
    expect(freemium.questions[0].id).toBe('pricingDetails')
    expect(freemium.questions[0].question).toMatch(/free tier|free trial/i)

    const free = intakeQuestions({ idea: 'FreeTool', kind: 'consumer', facts: { ...base, pricing: 'Free' } })
    expect(free.questions.map(q => q.id)).not.toContain('pricingDetails')
    expect(free.questions.map(q => q.id)).not.toContain('currentSpend')
    expect(free.questions[0].id).toBe('channel')
  })

  it('accepts canonical CreateRunZ and legacy fact aliases without repeating questions', () => {
    const res = intakeQuestions({
      idea: 'Delivery bot',
      kind: 'consumer',
      facts: {
        mode: 'new_startup',
        website: 'https://example.com',
        targetUsers: 'Commuters',
        region: 'Quezon City',
        coreOffer: 'Robot delivery',
        currentWorkaround: 'Uber Eats',
        payer: 'consumer',
        frequency: 'daily',
      },
    })
    expect(res.questions[0].id).toBe('pricing')
  })

  it('returns context-aware adaptiveHints tailored to the idea, mode, website, and domain', () => {
    const expansion = intakeQuestions({
      idea: 'TrustMop cleaning marketplace expanding from the Philippines to Singapore',
      kind: 'marketplace',
      facts: {
        mode: 'existing_initiative',
        websiteUrl: 'https://www.trustmop.net',
        region: 'Singapore',
        geographyScope: 'country',
      },
    })
    expect(expansion.adaptiveHints.some(h => /expansion/i.test(h))).toBe(true)
    expect(expansion.adaptiveHints.some(h => /website provided/i.test(h))).toBe(true)
    expect(expansion.adaptiveHints.some(h => /two-sided marketplace/i.test(h))).toBe(true)
    expect(expansion.adaptiveHints.some(h => /trust or compliance/i.test(h))).toBe(true)
    expect(expansion.adaptiveHints.some(h => /never recite pretemplated/i.test(h))).toBe(true)

    const b2b = intakeQuestions({
      idea: 'Developer API monitoring SaaS for engineering teams',
      kind: 'business',
      facts: { mode: 'new_startup', websiteUrl: 'none' },
    })
    expect(b2b.adaptiveHints.some(h => /business\/b2b/i.test(h))).toBe(true)
    expect(b2b.adaptiveHints.some(h => /expansion/i.test(h))).toBe(false)
    expect(b2b.adaptiveHints.some(h => /website provided/i.test(h))).toBe(false)

    const edu = intakeQuestions({
      idea: 'Math prep cohort app for junior high students',
      kind: 'education',
      facts: { mode: 'new_startup' },
    })
    expect(edu.adaptiveHints.some(h => /education context/i.test(h))).toBe(true)
  })
})
