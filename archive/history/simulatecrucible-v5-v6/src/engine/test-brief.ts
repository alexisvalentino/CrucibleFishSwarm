import type { Brief } from './types'

/**
 * A fixed brief for the engine tests: a weekly US$15/month consumer subscription with a home-access trust risk.
 * It is not the demo. The demo (SAMPLE_BRIEF in use-workbench.ts) can change its inputs without touching these tests.
 */
export const FIXTURE_BRIEF: Brief = {
  ideaName: 'FixFinder',
  targetUsers: 'Homeowners who need regular cleaning, plus repairs or renovation work',
  coreOffer: 'Marketplace that matches homeowners with background-checked local service providers, with upfront quotes, booking and in-app payment',
  currentWorkaround: 'Asking neighbours, Facebook groups and calling contractors from Google search',
  region: 'Singapore',
  market: { buyer: 'consumer', pricePerMonth: 15, frequency: 'weekly', trustRisk: true, trustKinds: ['home'] },
}
