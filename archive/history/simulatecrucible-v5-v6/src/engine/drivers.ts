import type { DepthTier, EffectKey, ProfileTraits } from './types'

export interface DriverDef {
  id: string
  label: string
  /** Log-odds effect on each transition at sensitivity 1. */
  effects: Partial<Record<EffectKey, number>>
  /** How strongly this driver applies to a given profile (mean ≈ 1). */
  weight: (p: ProfileTraits) => number
}

const flat = () => 1

/**
 * Driver catalogue, ordered by analytical priority. New runs show and attribute the first DEFAULT_DEPTH;
 * the rest stay at their default effect, so they still run but are not shown separately. Runs saved
 * when depth was a setting may have 5 or 15, and still load and re-run as saved.
 */
export const DRIVERS: DriverDef[] = [
  {
    id: 'workaround_gap',
    label: 'Workaround Gap',
    effects: { try: 0.55, adopt: 0.3 },
    weight: (p) => p.need * 2,
  },
  {
    id: 'onboarding_friction',
    label: 'Onboarding Friction',
    effects: { adopt: -0.5, dropTrial: 0.45 },
    weight: (p) => 1.5 - p.engagement,
  },
  {
    id: 'price_friction',
    label: 'Price Friction',
    effects: { pay: -0.55, churn: 0.25 },
    weight: (p) => p.priceSensitivity * 2,
  },
  {
    id: 'social_contagion',
    label: 'Social Contagion',
    effects: { womPositive: 0.45, womFriction: 0.35 },
    weight: (p) => p.connectedness * 2,
  },
  {
    id: 'trust_blocker',
    label: 'Trust Blocker',
    effects: { try: -0.4 },
    weight: (p) => p.trustNeed * 2,
  },
  {
    id: 'switching_cost',
    label: 'Switching Cost',
    effects: { try: -0.3, adopt: -0.2 },
    weight: (p) => 0.5 + p.need,
  },
  {
    id: 'core_value',
    label: 'Core Value',
    effects: { pay: 0.45, lapse: -0.3 },
    weight: (p) => p.need * 2,
  },
  {
    id: 'channel_reach',
    label: 'Channel Reach',
    effects: { aware: 0.4 },
    weight: flat,
  },
  {
    id: 'habit_formation',
    label: 'Habit Formation',
    effects: { lapse: -0.35, churn: -0.2 },
    weight: (p) => p.engagement * 2,
  },
  {
    id: 'trigger_events',
    label: 'Trigger Events',
    effects: { aware: 0.15, try: 0.25 },
    weight: flat,
  },
  {
    id: 'competitor_pressure',
    label: 'Competitor Pressure',
    effects: { churn: 0.3, lapse: 0.15 },
    weight: (p) => p.priceSensitivity * 2,
  },
  {
    id: 'support_load',
    label: 'Support Load',
    effects: { dropTrial: 0.25 },
    weight: (p) => 1.5 - p.engagement,
  },
  {
    id: 'feature_depth',
    label: 'Feature Depth',
    effects: { pay: 0.2 },
    weight: (p) => (p.segment === 'Power User' ? 2 : 0.7),
  },
  {
    id: 'referral_incentive',
    label: 'Referral Incentive',
    effects: { womPositive: 0.15 },
    weight: (p) => p.connectedness * 2,
  },
  {
    id: 'segment_fit_gap',
    label: 'Segment Fit Gap',
    effects: { try: -0.35 },
    weight: (p) => (p.segment === 'Late Majority' || p.segment === 'Budget' ? 1.6 : 0.3),
  },
]

/** What each driver means in plain words. The screen leads with these; the technical label is the tooltip. */
export const DRIVER_PLAIN: Record<string, string> = {
  workaround_gap: 'Their current fix is poor',
  onboarding_friction: 'Getting started is hard',
  price_friction: 'The price puts people off',
  social_contagion: 'Word of mouth',
  trust_blocker: 'Worry about trusting you',
  switching_cost: 'Effort to switch',
  core_value: 'The offer is worth paying for',
  channel_reach: 'Reaching the right people',
  habit_formation: 'Becoming a habit',
  trigger_events: 'Moments that start a search',
  competitor_pressure: 'Competitors pulling people away',
  support_load: 'Needing help to use it',
  feature_depth: 'Depth for power users',
  referral_incentive: 'Referral rewards',
  segment_fit_gap: 'Poor fit for cautious buyers',
}
export const plainDriver = (id: string, label: string) => DRIVER_PLAIN[id] ?? label

/** Drivers shown and attributed in every new run. */
export const DEFAULT_DEPTH: DepthTier = 10

export const driversForDepth = (depth: DepthTier) => DRIVERS.slice(0, depth)

export const defaultSensitivity = (): Record<string, number> =>
  Object.fromEntries(DRIVERS.map((d) => [d.id, 1]))
