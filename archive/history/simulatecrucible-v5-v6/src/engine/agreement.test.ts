import { describe, expect, it } from 'vitest'
import { disagreement } from './agreement'

describe('action against the idea check', () => {
  it('flags build small on a weak idea and narrow it on a promising one', () => {
    expect(disagreement('PROTOTYPE', 'weak')).toMatch(/untested/)
    expect(disagreement('TRIM', 'promising')).toMatch(/disagree/)
  })
  it('stays quiet when they agree or are not opposed', () => {
    expect(disagreement('PROTOTYPE', 'promising')).toBeUndefined()
    expect(disagreement('TRIM', 'weak')).toBeUndefined()
    expect(disagreement('HOLD', 'weak')).toBeUndefined()
    expect(disagreement('TEST FIRST', 'tossup')).toBeUndefined()
  })
})
