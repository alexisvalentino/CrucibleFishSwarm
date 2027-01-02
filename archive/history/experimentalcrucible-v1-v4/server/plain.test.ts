import { describe, expect, it } from 'vitest'
import { actionNames, plainShares } from './plain'

describe('plainShares', () => {
  it('turns ranges of shares into "about N to M in 100"', () => {
    expect(plainShares('likely between 32.4% and 43.8%;')).toBe('likely about 32 to 44 in 100;')
    expect(plainShares('range 10.8% to 17.6% of simulated customers')).toBe('range about 11 to 18 in 100 simulated customers')
    expect(plainShares('18.4%–22.2%')).toBe('about 18 to 22 in 100')
  })

  it('turns a share of people into "about N in 100"', () => {
    expect(plainShares('The run says 34% of simulated customers still use it')).toBe('The run says about 34 in 100 simulated customers still use it')
    expect(plainShares('at 13.0% on day 30')).toBe('at about 13 in 100 on day 30')
    expect(plainShares('roughly 19.0% stay')).toBe('about 19 in 100 stay')
  })

  it('rounds decimal points and leaves price changes and plain text alone', () => {
    expect(plainShares('Workaround Gap helps most (+11.6 pts)')).toBe('Workaround Gap helps most (about 12 points)')
    expect(plainShares('Charge 25% less for the first month')).toBe('Charge 25% less for the first month')
    expect(plainShares('Run the test with 60 people for 14 days.')).toBe('Run the test with 60 people for 14 days.')
  })

  it('drops median and AUC, which the founder does not need', () => {
    expect(plainShares('The median simulated active share on day 30 is 46%.')).toBe('The share of simulated customers still using it on day 30 is 46%.')
    expect(plainShares('It is no better than chance (AUC 0.42).')).toBe('It is no better than chance.')
    expect(plainShares('The median price is fine.')).toBe('The median price is fine.')
    expect(plainShares('the simulated active share on day 30 is 46% median with a tight range')).toBe('the simulated active share on day 30 is 46% with a tight range')
    expect(plainShares('about 18.0% median on day 30')).toBe('about 18 in 100 on day 30')
  })
  it('swaps the internal action ids for the names the app shows, and only the ids', () => {
    expect(actionNames('The recommendation is WAIT BEFORE PIVOT: still climbing.')).toBe('The recommendation is “Test as it is”: still climbing.')
    expect(actionNames('It got "TEST FIRST" and the AI run gave PROTOTYPE.')).toBe('It got “Just test” and the AI run gave “Test a small build”.')
    expect(actionNames('from HOLD to TRIM')).toBe('from “Fix, then test” to “Narrow, then test”')
    expect(actionNames('Hold the price and trim the scope; test first with 40 people.')).toBe('Hold the price and trim the scope; test first with 40 people.')
  })
})
