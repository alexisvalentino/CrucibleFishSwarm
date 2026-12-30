// The three ideas used by the accuracy tests: HomeSwarm (the README example) and two contrasting ones.
import type { MarketInputs } from '../../src/engine/market'
import type { Brief } from '../../src/engine/types'
import type { World } from './synthetic-logs'

export interface Idea {
  tag: string
  brief: Brief
  market: MarketInputs
  /** Feature names that appear in its usage log. */
  features: string[]
}

export const IDEAS: Idea[] = [
  {
    tag: 'homeswarm',
    brief: {
      ideaName: 'HomeSwarm',
      targetUsers: 'Busy dual-income households in San Francisco apartments and houses who outsource cleaning and small chores',
      coreOffer: 'Book home-service robots like booking a ride: a self-driving van brings a swarm of robots from a nearby depot to clean, do laundry and handle small fixes, all managed in one booking portal on a monthly subscription',
      currentWorkaround: 'Hiring house cleaners and handymen through Handy, TaskRabbit, Thumbtack or word of mouth',
      region: 'San Francisco, California, USA',
    },
    market: { buyer: 'consumer', pricePerMonth: 300, frequency: 'weekly', trustRisk: true, currentSpend: 300, trustKinds: ['home'] },
    features: ['clean', 'laundry', 'fix', 'schedule'],
  },
  {
    tag: 'b2b-saas',
    brief: {
      ideaName: 'LedgerLoop',
      targetUsers: 'Owners of design and marketing agencies with 5 to 30 staff who chase late client invoices themselves',
      coreOffer: 'Connects to Xero or QuickBooks and sends polite, escalating payment reminders for overdue invoices, with a dashboard of who owes what',
      currentWorkaround: 'Manual reminder emails and phone calls from the owner, tracked in a spreadsheet',
      region: 'United Kingdom',
    },
    market: { buyer: 'smb', pricePerMonth: 49, frequency: 'weekly', trustRisk: true, currency: 'GBP', pain: 'high', switching: 'some', channel: 'warm', trustKinds: ['money', 'data'], pricing: { model: 'subscription', amount: 39, period: 'month' } },
    features: ['reminders', 'dashboard', 'sync', 'templates'],
  },
  {
    tag: 'cheap-consumer',
    brief: {
      ideaName: 'StudyStreak',
      targetUsers: 'University students in Malaysia preparing for exams',
      coreOffer: 'A phone app that turns revision into daily streaks with friends, with short quizzes made from your own notes',
      currentWorkaround: 'Free flashcard apps, YouTube and study group chats',
      region: 'Malaysia',
    },
    market: { buyer: 'consumer', pricePerMonth: 1.1, frequency: 'daily', trustRisk: false, currency: 'MYR', pain: 'low', switching: 'easy', channel: 'paid', pricing: { model: 'freemium', amount: 4.9, freeKind: 'tier' } },
    features: ['streak', 'quiz', 'notes', 'friends'],
  },
]

/** Three hidden customer processes, from good to poor. Written by hand, independently of the simulator's rules. */
export const WORLDS: World[] = [
  { name: 'strong', waitlistShare: 0.3, waitlistSignup: 0.03, activate: 0.65, pay: 0.55, login: 0.7, churn: 0.015, cancel: 0.008, winback: 0.05, pilotSignup: 0.6 },
  { name: 'middling', waitlistShare: 0.3, waitlistSignup: 0.03, activate: 0.42, pay: 0.32, login: 0.5, churn: 0.045, cancel: 0.025, winback: 0.04, pilotSignup: 0.45 },
  { name: 'weak', waitlistShare: 0.3, waitlistSignup: 0.03, activate: 0.2, pay: 0.15, login: 0.35, churn: 0.1, cancel: 0.06, winback: 0.03, pilotSignup: 0.3 },
]
