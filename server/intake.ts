import { z } from 'zod'
import type { WebsiteInspectionSnapshot } from './websiteInspector.js'
export {
  safeFetchPublicUrlText,
  safeFetchPublicWebsiteSnapshot,
  type WebsiteInspectionMode,
  type WebsiteInspectionSnapshot,
} from './websiteInspector.js'

export type IntakeSectionKey =
  | 'context'
  | 'brief'
  | 'geography'
  | 'marketPricing'
  | 'gtmFriction'
  | 'viability'
  | 'followups'
  | 'scaleCustomization'

export type SectionStatus = 'missing' | 'captured' | 'defaulted_na'

export interface IntakeSectionDef {
  key: IntakeSectionKey
  number: number
  title: string
  fields: string[]
  description: string
}

export const INTAKE_SECTIONS: IntakeSectionDef[] = [
  {
    key: 'context',
    number: 1,
    title: 'Context & URL',
    fields: ['mode', 'websiteUrl', 'simulationFrame'],
    description: 'Startup mode (new_startup/new_product/existing_initiative/change), optional public URL, prototype vs live frame.',
  },
  {
    key: 'brief',
    number: 2,
    title: 'Core Brief',
    fields: ['ideaName', 'coreOffer', 'targetUsers', 'currentWorkaround'],
    description: 'Idea name, core offer, first target users, and their current real-world workaround.',
  },
  {
    key: 'geography',
    number: 3,
    title: 'Launch Geography',
    fields: ['region', 'geographyScope'],
    description: 'Exact launch place and geographic scope (hyperlocal, city, country, global).',
  },
  {
    key: 'marketPricing',
    number: 4,
    title: 'Market & Pricing',
    fields: ['buyer', 'frequency', 'pricingModel', 'currency', 'priceAmount', 'currentSpend'],
    description: 'Buyer type, usage frequency, pricing model + currency + amount, and current workaround spend.',
  },
  {
    key: 'gtmFriction',
    number: 5,
    title: 'GTM, Trust & Friction',
    fields: ['channel', 'switching', 'trustKinds', 'kindSpecific'],
    description: 'Acquisition channel, switching difficulty, trust sensitivities, and marketplace supply/sales context.',
  },
  {
    key: 'viability',
    number: 6,
    title: 'Idea-Check Viability',
    fields: ['pain', 'unitEconomics', 'competition', 'regulation', 'subsidy'],
    description: 'Pain urgency, unit economics, competition strength, regulatory hurdles, and subsidy reliance.',
  },
  {
    key: 'followups',
    number: 7,
    title: 'Adaptive Follow-Ups',
    fields: ['notes'],
    description: '1-2 targeted nuances specific to your domain, surface gaps, supply vetting, or monetization.',
  },
  {
    key: 'scaleCustomization',
    number: 8,
    title: 'Scale & Special Requests',
    fields: ['specialRequests', 'profileSize', 'writtenProfileCount'],
    description: 'Custom synthetic cohort size (default 400, up to 50,000), written customer count (default 100), and special breakdowns.',
  },
]

export type IdeaKind = 'consumer' | 'business' | 'marketplace' | 'service' | 'education' | 'other'

export interface AbTestSpec {
  enabled: boolean
  name: string
  variantALabel: string
  variantBLabel: string
  variantBOverrides: {
    pricing?: {
      model: 'subscription' | 'one_time' | 'commission' | 'per_use' | 'per_seat' | 'freemium' | 'free'
      amount: number
      period?: 'month' | 'year'
      takeRate?: number
      orderValue?: number
      perMonth?: number
      feePaidBy?: 'buyer' | 'provider'
      seats?: number
      freeKind?: 'tier' | 'trial'
      trialDays?: number
    }
    channel?: 'unsure' | 'warm' | 'community' | 'paid' | 'sales'
    switching?: 'easy' | 'some' | 'hard'
    trustKinds?: Array<'money' | 'home' | 'children' | 'health' | 'data'>
    pain?: 'low' | 'medium' | 'high'
    frequency?: 'daily' | 'weekly' | 'monthly' | 'rarely'
    buyer?: 'consumer' | 'smb' | 'enterprise' | 'developer'
    dagStepModifier?: {
      nodeId?: string
      stage?: 'landed' | 'engaged' | 'submitted' | 'returned'
      multiplier: number
    }
  }
}

export interface CrucibleBriefDraft {
  mode: 'new_startup' | 'new_product' | 'existing_initiative' | 'change'
  kind: IdeaKind
  simulationType: 'standard' | 'website_teardown' | 'ab_test' | 'population_scale'
  websiteUrl: string | null
  simulationFrame: 'treated_as_live' | 'prototype_as_is'
  ideaName: string
  coreOffer: string
  targetUsers: string
  currentWorkaround: string
  region: string
  geographyScope: string
  coding: {
    buyer: 'consumer' | 'smb' | 'enterprise' | 'developer'
    frequency: 'daily' | 'weekly' | 'monthly' | 'rarely'
    pricing: {
      model: 'subscription' | 'one_time' | 'commission' | 'per_use' | 'per_seat' | 'freemium' | 'free'
      amount: number
      period?: 'month' | 'year'
      takeRate?: number
      orderValue?: number
      perMonth?: number
      feePaidBy?: 'buyer' | 'provider'
      seats?: number
      freeKind?: 'tier' | 'trial'
      trialDays?: number
    }
    currency: string
    currentSpend: number | null
    channel: 'unsure' | 'warm' | 'community' | 'paid' | 'sales'
    switching: 'easy' | 'some' | 'hard'
    trustKinds: Array<'money' | 'home' | 'children' | 'health' | 'data'>
    supply?: { needed: number; atStart: number; readiness: 'keen' | 'some' | 'hard'; dailyDemandAtFullAdoption?: number } | null
    pain: 'low' | 'medium' | 'high'
    unitEconomics: 'good' | 'thin' | 'unknown'
    competition: 'none' | 'weak' | 'strong'
    regulation: 'none' | 'some' | 'heavy'
    regulated: string[]
    subsidy: boolean
  }
  abTest?: AbTestSpec | null
  customSegmentWeights?: Record<string, number> | null
  excludePricing?: boolean
  currencyExplicit?: boolean
  customLocations?: string[]
  locationWeights?: Record<string, number>
  kindSpecificNotes: string
  adaptiveNotes: string
  adaptiveHints: string[]
  specialRequests: string
  profileSize: number
  rulesProfiles: number
  writtenProfileCount: number
  seed: number
  days: number
  ephemeral: boolean
  includeMaya: boolean
  disclosedDefaults: string[]
  revenueScope?: string
  unmodeledFunding?: string[]
  urlPreviewSnippet?: string
  websiteSnapshot?: WebsiteInspectionSnapshot | null
  walkLiveFlow?: boolean
}

export interface IntakeState {
  sections: Record<IntakeSectionKey, SectionStatus>
  inputSources?: Partial<Record<keyof IntakeExtraction['updates'], 'answered' | 'review' | 'not_applicable'>>
  revenueChoice?: { streams: Partial<Record<RevenueStream, string>> }
  draft: CrucibleBriefDraft
  turnsCompleted: number
  readyForConfirmation: boolean
  confirmed: boolean
  reRunRequested?: boolean
  lastUpdatedAt: string
}

export function createInitialIntakeState(ephemeral = true, includeMaya = false): IntakeState {
  return {
    sections: {
      context: 'missing',
      brief: 'missing',
      geography: 'missing',
      marketPricing: 'missing',
      gtmFriction: 'missing',
      viability: 'missing',
      followups: 'missing',
      scaleCustomization: 'missing',
    },
    draft: {
      mode: 'new_startup',
      kind: 'consumer',
      simulationType: 'standard',
      websiteUrl: null,
      simulationFrame: 'treated_as_live',
      ideaName: '',
      coreOffer: '',
      targetUsers: '',
      currentWorkaround: '',
      region: '',
      geographyScope: 'city',
      coding: {
        buyer: 'consumer',
        frequency: 'weekly',
        pricing: { model: 'subscription', amount: 0, period: 'month' },
        currency: 'USD',
        currentSpend: null,
        channel: 'unsure',
        switching: 'some',
        trustKinds: [],
        supply: null,
        pain: 'medium',
        unitEconomics: 'unknown',
        competition: 'weak',
        regulation: 'none',
        regulated: [],
        subsidy: false,
      },
      abTest: null,
      customSegmentWeights: null,
      kindSpecificNotes: '',
      adaptiveNotes: '',
      adaptiveHints: [],
      specialRequests: 'none',
      profileSize: 400,
      rulesProfiles: 400,
      writtenProfileCount: 100, // V6 Crucible Fish default: 100 written customer interactions
      seed: 20261204,
      days: 30,
      ephemeral,
      includeMaya,
      disclosedDefaults: [],
      websiteSnapshot: null,
      walkLiveFlow: false,
    },
    turnsCompleted: 0,
    readyForConfirmation: false,
    confirmed: false,
    reRunRequested: false,
    lastUpdatedAt: new Date().toISOString(),
  }
}

export const IntakeExtractionSchema = z.object({
  capturedSections: z.array(z.enum([
    'context', 'brief', 'geography', 'marketPricing',
    'gtmFriction', 'viability', 'followups', 'scaleCustomization',
  ])).default([]),
  defaultedNaSections: z.array(z.enum([
    'context', 'brief', 'geography', 'marketPricing',
    'gtmFriction', 'viability', 'followups', 'scaleCustomization',
  ])).default([]),
  updates: z.object({
    mode: z.enum(['new_startup', 'new_product', 'existing_initiative', 'change']).optional(),
    websiteUrl: z.string().nullable().optional(),
    simulationFrame: z.enum(['treated_as_live', 'prototype_as_is']).optional(),
    walkLiveFlow: z.boolean().optional(),
    ideaName: z.string().optional(),
    coreOffer: z.string().optional(),
    targetUsers: z.string().optional(),
    currentWorkaround: z.string().optional(),
    region: z.string().optional(),
    geographyScope: z.string().optional(),
    buyer: z.enum(['consumer', 'smb', 'enterprise', 'developer']).optional(),
    frequency: z.enum(['daily', 'weekly', 'monthly', 'rarely']).optional(),
    pricingModel: z.enum(['subscription', 'one_time', 'commission', 'per_use', 'per_seat', 'freemium', 'free']).optional(),
    priceAmount: z.number().min(0).optional(),
    pricingPeriod: z.enum(['month', 'year']).optional(),
    takeRate: z.number().min(0).max(100).optional(),
    orderValue: z.number().min(0).optional(),
    perMonth: z.number().min(0).max(10000).optional(),
    feePaidBy: z.enum(['buyer', 'provider']).optional(),
    seats: z.number().int().min(1).max(100000).optional(),
    freeKind: z.enum(['tier', 'trial']).optional(),
    trialDays: z.number().int().min(0).max(365).optional(),
    currency: z.string().optional(),
    currentSpend: z.number().nullable().optional(),
    channel: z.enum(['unsure', 'warm', 'community', 'paid', 'sales']).optional(),
    switching: z.enum(['easy', 'some', 'hard']).optional(),
    trustKinds: z.array(z.enum(['money', 'home', 'children', 'health', 'data'])).optional(),
    supply: z.object({
      needed: z.number().int().min(1).max(1_000_000),
      atStart: z.number().int().min(0).max(1_000_000),
      dailyDemandAtFullAdoption: z.number().finite().positive().optional(),
      readiness: z.enum(['keen', 'some', 'hard']).default('some'),
    }).nullable().optional(),
    pain: z.enum(['low', 'medium', 'high']).optional(),
    unitEconomics: z.enum(['good', 'thin', 'unknown']).optional(),
    competition: z.enum(['none', 'weak', 'strong']).optional(),
    regulation: z.enum(['none', 'some', 'heavy']).optional(),
    subsidy: z.boolean().optional(),
    kindSpecificNotes: z.string().optional(),
    adaptiveNotes: z.string().optional(),
    specialRequests: z.string().optional(),
    customLocations: z.array(z.string().min(2).max(80)).max(12).optional(),
    locationWeights: z.record(z.string(), z.number().finite().positive().max(1e6)).optional(),
    profileSize: z.number().int().min(100).max(50000).optional(),
    rulesProfiles: z.number().int().min(100).max(5000).optional(),
    writtenProfileCount: z.number().int().min(10).max(200).optional(),
    days: z.number().int().min(7).max(180).optional(),
    seed: z.number().int().min(0).max(0xffffffff).optional(),
    simulationType: z.enum(['standard', 'website_teardown', 'ab_test', 'population_scale']).optional(),
    abTest: z.object({
      enabled: z.boolean().default(true),
      name: z.string(),
      variantALabel: z.string(),
      variantBLabel: z.string(),
      variantBOverrides: z.object({
        pricing: z.object({
          model: z.enum(['subscription', 'one_time', 'commission', 'per_use', 'per_seat', 'freemium', 'free']),
          amount: z.number().min(0),
          period: z.enum(['month', 'year']).optional(),
          takeRate: z.number().min(0).max(100).optional(),
          orderValue: z.number().min(0).optional(),
          perMonth: z.number().min(0).max(10000).optional(),
          feePaidBy: z.enum(['buyer', 'provider']).optional(),
          seats: z.number().int().min(1).max(100000).optional(),
          freeKind: z.enum(['tier', 'trial']).optional(),
          trialDays: z.number().int().min(0).max(365).optional(),
        }).optional(),
        channel: z.enum(['unsure', 'warm', 'community', 'paid', 'sales']).optional(),
        switching: z.enum(['easy', 'some', 'hard']).optional(),
        trustKinds: z.array(z.enum(['money', 'home', 'children', 'health', 'data'])).optional(),
        pain: z.enum(['low', 'medium', 'high']).optional(),
        frequency: z.enum(['daily', 'weekly', 'monthly', 'rarely']).optional(),
        buyer: z.enum(['consumer', 'smb', 'enterprise', 'developer']).optional(),
        dagStepModifier: z.object({
          nodeId: z.string().min(1).max(60).optional(),
          stage: z.enum(['landed', 'engaged', 'submitted', 'returned']).optional(),
          multiplier: z.number().min(0.1).max(5),
        }).optional(),
      }).default({}),
    }).nullable().optional(),
    customSegmentWeights: z.record(z.string(), z.number().positive()).nullable().optional(),
  }).default({}),
  userConfirmedLaunch: z.boolean().default(false),
})

export type IntakeExtraction = z.infer<typeof IntakeExtractionSchema>
type RevenueStream = 'subscription' | 'commission' | 'per_use' | 'per_seat' | 'one_time' | 'freemium'
type LocalIntakeExtraction = IntakeExtraction & {
  assumedInputs?: Array<keyof IntakeExtraction['updates']>
  notApplicableInputs?: Array<keyof IntakeExtraction['updates']>
  revenueChoice?: IntakeState['revenueChoice'] | null
  revenueScope?: string
  unmodeledFunding?: string[]
}

const VALID_SECTION_KEY_SET = new Set<string>(INTAKE_SECTIONS.map((s) => s.key))

/**
 * Resiliently sanitizes an LLM-emitted ```intake_state``` JSON patch BEFORE strict Zod parsing.
 * Prevents a single malformed or null field inside `updates` from discarding valid
 * `capturedSections`, `defaultedNaSections`, or `userConfirmedLaunch` flags.
 */
export function sanitizeIntakePatch(raw: unknown): IntakeExtraction {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const toSectionList = (v: unknown): IntakeSectionKey[] => {
    if (!Array.isArray(v)) return []
    const out: IntakeSectionKey[] = []
    for (const item of v) {
      const k = String(item ?? '').trim()
      if (VALID_SECTION_KEY_SET.has(k) && !out.includes(k as IntakeSectionKey)) {
        out.push(k as IntakeSectionKey)
      }
    }
    return out
  }

  const capturedSections = toSectionList(obj.capturedSections)
  const defaultedNaSections = toSectionList(obj.defaultedNaSections)
  const userConfirmedLaunch = obj.userConfirmedLaunch === true

  const rawUpdates =
    obj.updates && typeof obj.updates === 'object' && !Array.isArray(obj.updates)
      ? (obj.updates as Record<string, unknown>)
      : {}

  // Fast path: if the full object parses cleanly, return it directly
  const direct = IntakeExtractionSchema.safeParse({
    capturedSections,
    defaultedNaSections,
    updates: rawUpdates,
    userConfirmedLaunch,
  })
  if (direct.success) return direct.data

  // Resilient per-field salvage: coerce simple numeric strings / strip null-on-optional fields,
  // and validate each update field individually so one bad field never kills the whole patch.
  const cleanUpdates: Record<string, unknown> = {}
  const updatesShape = IntakeExtractionSchema.shape.updates.removeDefault().shape
  const numericKeys = new Set([
    'priceAmount', 'takeRate', 'orderValue', 'perMonth', 'seats',
    'trialDays', 'currentSpend', 'profileSize', 'rulesProfiles',
    'writtenProfileCount', 'days', 'seed',
  ])

  for (const [key, val] of Object.entries(rawUpdates)) {
    if (!(key in updatesShape)) continue
    if (val === undefined || val === '') continue
    let candidate = val
    if (candidate === null && key !== 'currentSpend' && key !== 'supply' && key !== 'abTest' && key !== 'customSegmentWeights') {
      continue
    }
    if (numericKeys.has(key) && typeof candidate === 'string') {
      const cleanedNum = candidate.replace(/[,$\s€£¥₱₹]/g, '').match(/-?\d+(?:\.\d+)?/)?.[0]
      if (cleanedNum !== undefined) {
        const n = Number(cleanedNum)
        if (Number.isFinite(n)) candidate = n
      }
    }
    if (key === 'writtenProfileCount' && typeof candidate === 'number' && candidate > 200) {
      candidate = 200
    }
    if (key === 'profileSize' && typeof candidate === 'number') {
      candidate = Math.min(50000, Math.max(100, Math.round(candidate)))
    }
    if (key === 'rulesProfiles' && typeof candidate === 'number') {
      candidate = Math.min(5000, Math.max(100, Math.round(candidate)))
    }
    if (key === 'days' && typeof candidate === 'number') {
      candidate = Math.min(180, Math.max(7, Math.round(candidate)))
    }
    if (key === 'pricingModel' && typeof candidate === 'string') {
      candidate = candidate.toLowerCase().trim().replace(/[\s-]+/g, '_')
    }
    const fieldSchema = updatesShape[key as keyof typeof updatesShape]
    const fieldRes = fieldSchema.safeParse(candidate)
    if (fieldRes.success && fieldRes.data !== undefined) {
      cleanUpdates[key] = fieldRes.data
    }
  }

  return IntakeExtractionSchema.parse({
    capturedSections,
    defaultedNaSections,
    updates: cleanUpdates,
    userConfirmedLaunch,
  })
}

export function isReRunOrChangeRequest(message: string): boolean {
  const lower = message.trim().toLowerCase()
  if (!lower) return false
  if (/^what[\s-]*if\b/.test(lower) && !/\b(?:re[\s-]*run|re[\s-]*simulate|(?:run|simulate|test)\s+(?:it\s+)?again)\b/.test(lower)) return false
  // Explicit re-run / try again / re-simulate / launch again / new experiment / slash-command change requests
  if (
    /^(?:a\/b\s+test:|scale\s+request:|exclude\s+pricing\s+and\s+monetization|walk\s+my\s+live\s+prototype)/i.test(lower) ||
    /\b(?:re[\s-]*run|run\s+(?:it\s+|this\s+|the\s+(?:sim|simulation)\s+)?again|run\s+another|another\s+(?:run|simulation)|new\s+(?:run|simulation)|try\s+(?:it\s+|this\s+)?again|re[\s-]*simulate|simulate\s+(?:it\s+|this\s+)?again|re[\s-]*test|test\s+(?:it\s+|this\s+)?again|launch\s+(?:it\s+|this\s+)?again|run\s+a\s+new|run\s+an?\s+a\/b\s*test|test\s+a\s+change|what[\s-]*if\s+we\s+(?:change|lower|raise|drop|cut|remove|add|switch|price|test))\b/i.test(
      lower,
    )
  ) {
    return true
  }
  // Explicit parameter change + simulate/run command (e.g. "change price to $19 and run", "switch channel to warm and re-run")
  if (
    /\b(?:change|adjust|update|set|switch|lower|raise|increase|reduce|test\s+with)\b.{1,80}\b(?:price|pricing|channel|horizon|days|profiles|scale|budget|supply|a\/b|variant|seed|switching|trust|free\s+tier|trial|commission)\b/i.test(
      lower,
    ) &&
    /\b(?:run|simulate|launch|test|try|re-?run|again|new)\b/i.test(lower)
  ) {
    return true
  }
  return false
}

export function isExplicitLaunchConfirmation(message: string): boolean {
  const lower = message.trim().toLowerCase()
  if (!lower) return false
  // Match the whole reply: an edit followed by "run it" is not approval.
  return /^(?:yes|ok(?:ay)?|sure|looks good|sounds good|(?:ok(?:ay)?|yes|sure|please|let'?s)?[\s,!-]*(?:go(?: ahead)?|approve(?: and launch)?|approved|confirm(?:ed)?|proceed|start(?: the simulation)?|launch(?: it| now| the simulation)?|run (?:it|the simulation)))[.!]*$/i.test(lower)
}

export function describePricing(d: CrucibleBriefDraft): string {
  const c = d.coding
  const p = c.pricing
  if (d.excludePricing) return 'Excluded'
  if (p.model === 'free') return 'Free (0)'
  if (!hasBillablePricing(d)) return 'Excluded (no billable terms provided)'
  const period = p.period || 'month'
  const frequency = p.perMonth != null ? ` · ${p.perMonth} uses/month` : ''
  const trial = p.trialDays ? ` · ${p.trialDays}-day trial` : ''
  if (p.model === 'commission') return `Commission — ${p.takeRate ?? 15}% on ${c.currency} ${p.orderValue || p.amount} per order${p.feePaidBy ? ` (${p.feePaidBy} pays)` : ''}${frequency}${trial}`
  const unit = p.model === 'one_time' ? ' once' : p.model === 'per_use' ? `/use${frequency}` :
    p.model === 'per_seat' ? `/seat/${period} · ${p.seats ?? 5} seats` : `/${period}`
  return `${p.model} — ${c.currency} ${p.amount}${unit}${trial}`
}

function pricingCalculation(d: CrucibleBriefDraft): string {
  if (!hasBillablePricing(d)) return ''
  const { pricing: p, currency, frequency } = d.coding
  const money = (amount: number) => `${currency} ${Number(amount.toFixed(4)).toString()}`
  // Keep the normalization aligned with the Python engine's monthly revenue basis.
  const uses = p.perMonth ?? { daily: 20, weekly: 4, monthly: 1, rarely: 1 }[frequency]
  const seats = p.seats ?? 5
  const annual = p.period === 'year'
  const trial = p.trialDays ? ` after a ${p.trialDays}-day trial` : ''
  const divide = annual ? ' ÷ 12 months' : ''
  if (p.model === 'per_seat') return `${money(p.amount)} × ${seats} seats${divide} = ${money(p.amount * seats / (annual ? 12 : 1))}/month per paying account${trial}.`
  if (p.model === 'per_use') return `${money(p.amount)} × ${uses} uses/month = ${money(p.amount * uses)}/month per paying customer${trial}.`
  if (p.model === 'commission') {
    const orderValue = p.orderValue || p.amount
    const rate = p.takeRate ?? 15
    return `${money(orderValue)} × ${uses} orders/month × ${rate}% = ${money(orderValue * uses * rate / 100)}/month in platform fees per paying customer, not gross order value${trial}.`
  }
  if (p.model === 'one_time') return `${money(p.amount)} once ÷ 12 months = ${money(p.amount / 12)}/month equivalent${trial}, not recurring billing.`
  return annual
    ? `${money(p.amount)} ÷ 12 months = ${money(p.amount / 12)}/month equivalent per paying customer${trial}.`
    : `${money(p.amount)}/month per paying customer${trial}${p.model === 'freemium' && p.freeKind !== 'trial' ? ' (paid tier only)' : ''}.`
}

function describeInputSources(state: IntakeState): string {
  const d = state.draft
  const c = d.coding
  const p = c.pricing
  const groups = { Answered: [] as string[], Assumed: [] as string[], 'Not applicable': [] as string[], 'Still unknown': [] as string[], 'Check extracted values': [] as string[] }
  const field = (key: keyof IntakeExtraction['updates'], label: string, value: string | number | boolean | undefined | null, applies = true) => {
    const source = state.inputSources?.[key]
    if (!applies || source === 'not_applicable') groups['Not applicable'].push(label)
    else if (value === undefined || value === null || value === '') groups['Still unknown'].push(label)
    else if (source === 'answered') groups.Answered.push(label)
    else if (source === 'review') groups['Check extracted values'].push(`${label}: ${value}`)
    else groups.Assumed.push(`${label}: ${value}`)
  }
  const billable = hasBillablePricing(d)
  field('mode', 'launch context', d.mode)
  field('simulationFrame', 'launch frame', d.simulationFrame)
  field('websiteUrl', 'website', d.websiteUrl, Boolean(d.websiteUrl))
  field('coreOffer', 'offer', d.coreOffer)
  field('targetUsers', 'target users', d.targetUsers === 'Target buyers in the launch market' ? undefined : d.targetUsers)
  field('currentWorkaround', 'current workaround', d.currentWorkaround === 'Existing manual or incumbent alternatives' ? undefined : d.currentWorkaround)
  field('region', 'market', d.region || 'Global')
  field('geographyScope', 'geographic scope', d.geographyScope)
  field('buyer', 'buyer type', c.buyer)
  field('frequency', 'usage frequency', c.frequency)
  field('currency', 'currency', c.currency, billable)
  field('pricingModel', 'billing model', billable || p.model === 'free' ? p.model : undefined)
  field('priceAmount', 'price amount', p.amount, billable && p.model !== 'commission')
  field('pricingPeriod', 'billing period', p.period ?? 'month', billable && ['subscription', 'per_seat', 'freemium'].includes(p.model))
  field('seats', 'seat count', p.seats ?? 5, billable && p.model === 'per_seat')
  field('orderValue', 'order value', p.orderValue || p.amount, billable && p.model === 'commission')
  field('takeRate', 'commission rate', p.takeRate ?? 15, billable && p.model === 'commission')
  field('feePaidBy', 'commission payer', p.feePaidBy, billable && p.model === 'commission')
  field('perMonth', 'uses per month', p.perMonth ?? { daily: 20, weekly: 4, monthly: 1, rarely: 1 }[c.frequency], billable && ['per_use', 'commission'].includes(p.model))
  field('freeKind', 'free entry', p.freeKind ?? 'tier', billable && p.model === 'freemium')
  field('trialDays', 'trial duration', p.trialDays, billable && p.freeKind === 'trial')
  field('currentSpend', 'monthly workaround spend', c.currentSpend, p.model !== 'free')
  field('channel', 'acquisition', c.channel === 'unsure' ? undefined : c.channel)
  field('switching', 'switching', c.switching)
  field('trustKinds', 'trust risks', c.trustKinds.join(', ') || 'none specified')
  field('pain', 'urgency', c.pain)
  field('unitEconomics', 'unit economics', c.unitEconomics === 'unknown' ? undefined : c.unitEconomics)
  field('competition', 'competition', c.competition)
  field('regulation', 'regulation', c.regulation)
  field('subsidy', 'subsidy', c.subsidy ? 'yes' : 'no')
  field('supply', 'launch supply', c.supply ? `${c.supply.atStart}/${c.supply.needed} providers (${c.supply.readiness})` : undefined, d.kind === 'marketplace')
  field('supply', 'market-wide daily demand', c.supply?.dailyDemandAtFullAdoption, d.kind === 'marketplace')
  field('kindSpecificNotes', 'business-specific details', d.kindSpecificNotes)
  field('adaptiveNotes', 'decision follow-up', d.adaptiveNotes)
  field('specialRequests', 'special requests', d.specialRequests)
  field('rulesProfiles', 'rules profiles', d.rulesProfiles)
  field('profileSize', 'study profiles', d.profileSize)
  field('writtenProfileCount', 'written profiles', d.writtenProfileCount)
  field('days', 'horizon', d.days)
  return Object.entries(groups).filter(([, fields]) => fields.length).map(([label, fields]) => `- **${label}:** ${fields.join('; ')}.`).join('\n')
}

export function formatPreRunSummaryFallback(state: IntakeState): string {
  const d = state.draft
  const c = d.coding
  const pricingStr = describePricing(d)
  const calculation = pricingCalculation(d)
  const limitations = [...(d.unmodeledFunding ?? []), ...(d.kind === 'business' ? ['a full buying-committee or procurement timeline'] : [])]
  return (
    `\n\n### Pre-Run Confirmation Summary\n` +
    `- **Idea:** ${d.ideaName || 'Crucible Idea'} (${d.mode}, ${d.simulationFrame})\n` +
    (d.targetUsers && d.targetUsers !== 'Target buyers in the launch market' ? `- **First users:** ${d.targetUsers}\n` : '') +
    (d.currentWorkaround && d.currentWorkaround !== 'Existing manual or incumbent alternatives' ? `- **Current alternative:** ${d.currentWorkaround}\n` : '') +
    `- **Geography:** ${d.region || 'Global'} (${d.geographyScope})\n` +
    (d.customLocations?.length ? `- **Locations:** ${d.customLocations.join(', ')}\n` : '') +
    `- **Buyer & Pricing:** ${c.buyer} · ${c.frequency} · ${pricingStr}\n` +
    (calculation ? `- **Pricing calculation:** ${calculation}\n` : '') +
    (d.revenueScope ? `- **Revenue scope:** ${d.revenueScope}\n` : '') +
    (limitations.length ? `- **Model limits:** This run can explore adoption and friction; ${limitations.join(' and ')} ${limitations.length === 1 ? 'is' : 'are'} not modeled.\n` : '') +
    `- **Acquisition:** ${c.channel}\n` +
    (c.supply ? `- **Supply:** ${c.supply.atStart} of ${c.supply.needed} providers · ${c.supply.dailyDemandAtFullAdoption ? `${c.supply.dailyDemandAtFullAdoption} daily requests at full adoption` : 'capacity stress not modeled'}\n` : '') +
    (d.adaptiveNotes ? `- **Decision follow-up:** ${d.adaptiveNotes}\n` : '') +
    `- **Scale & Horizon:** Rules ${d.rulesProfiles} · Study ${d.profileSize.toLocaleString()} · Written ${d.writtenProfileCount} · ${d.days} days` +
    (d.abTest?.enabled ? ` · Paired A/B: ${d.abTest.name}` : '') +
    `\n- **Run settings:** ${d.ephemeral ? 'Ephemeral' : 'Saved'} · Maya ${d.includeMaya ? 'included' : 'not included'}` +
    (d.disclosedDefaults.length > 0 ? `\n- **Disclosed Defaults:** ${d.disclosedDefaults.join(', ')}` : '') +
    `\n\n**Input review**\n${describeInputSources(state)}` +
    `\n\nClick **Approve & Launch Crucible Run (Waves 0–6)** below or reply **"go"** / **"approve"** to start.`
  )
}

const NOISY_IDEA_PREFIX_RX =
  /^(?:hey\s+tin[,!:\s-]*|hi\s+tin[,!:\s-]*|please\s+|can\s+(?:we|you)\s+|let'?s\s+)?(?:try\s+this\s+idea|test\s+this\s+idea|try\s+this|test\s+this|simulate\s+this\s+idea|simulate\s+this|simulate|analyze\s+this\s+website|analyze\s+this|evaluate\s+this|i\s+want\s+to\s+(?:build|test|launch|simulate|validate|try)|we\s+want\s+to\s+(?:build|test|launch|simulate|validate)|what\s+if\s+we\s+(?:build|launch|test)|check\s+out|proposed\s+product|idea)[:\s,-]*/i

const DEFAULTS_ONLY_RX = /^(?:please\s+)?(?:(?:use|apply|go\s+with|pick|fill(?:\s+in)?\s+with|stick\s+with)\s+)?(?:(?:the|your|my|best|realistic|smart|sensible|reasonable|standard|recommended)\s+)*defaults?(?:\s+(?:for\s+)?(?:the\s+)?(?:rest|everything|remaining|all|missing))?[.!]*$/i
const GENERIC_IDEA_REQUEST_RX = /^(?:hi[,!\s]+|hey[,!\s]+)?(?:(?:could|can|would|will)\s+you\s+)?(?:please\s+)?(?:help\s+me\s+)?(?:(?:evaluate|validate|analyze|test|simulate|review)\s+(?:(?:my|an?|this|the)\s+)?(?:(?:startup|business|product)\s+)?(?:idea|concept|product|business)|(?:i\s+want\s+to\s+)?run\s+(?:an?\s+)?simulation)[.!?]*$/i
const IDEA_METADATA_ONLY_RX = /^(?:(?:launch|launching|target market|location|geography|region)\s*(?:[:=]\s*|(?:in|across|is)\s+).+|(?:(?:monthly|annual|yearly)\s+)?(?:price|pricing|subscription|commission)\s*(?:[:=]\s*|(?:is|at|of)\s+|(?=(?:[A-Z]{3}\s*)?[$€£₱₹¥\d])).+)$/i
const STUDY_STARTER_RX = /^(?:i want to simulate an? )?(?:an? )?idea and analyze customer behaviors?\b[,.;:\s-]*/i

function isNonIdeaInput(text: string): boolean {
  return DEFAULTS_ONLY_RX.test(text) || GENERIC_IDEA_REQUEST_RX.test(text) || IDEA_METADATA_ONLY_RX.test(text) ||
    STUDY_STARTER_RX.test(text)
}

function hasIdeaInput(draft: CrucibleBriefDraft): boolean {
  return Boolean(draft.websiteUrl) || [draft.coreOffer, draft.ideaName].some(text => text.trim() && !isNonIdeaInput(text.trim()))
}

export function isNoisyIdeaName(name: string): boolean {
  const s = (name || '').trim()
  if (!s) return true
  if (isNonIdeaInput(s)) return true
  if (s.length > 52) return true
  if (/^(?:try\s+this|test\s+this|i\s+want\s+to|simulate|analyze|can\s+(?:we|you)|let'?s\s+)/i.test(s)) return true
  if (/\([A-Za-z0-9\s-]{3,}$/.test(s) && !s.includes(')')) return true
  return false
}

function extractExplicitIdeaName(text: string, answeringName = false): string | undefined {
  const label = /(?:\b(?:(?<!\b(?:i|we|you|they|he|she)\s)(?:called|named|branded)|(?:call|name)\s+(?:it|this)|(?:product|app|service|idea|brand|the)\s+name\s*(?:is|:))|^name\s*:)\s+/im.exec(text)
  const direct = text.trim()
  const value = label ? text.slice(label.index + label[0].length).trimStart()
    : /(?:^|[.!?;]\s+|\n)\s*(["“][^"”\r\n]+["”])\s+(?:is|will be)\b/i.exec(text)?.[1]
      ?? (answeringName && /^[\p{L}][\p{L}\p{N}&'’ -]{1,51}$/u.test(direct) &&
        !/\b(?:skip|defaults?|unknown|unsure|not sure|no name|no url|not decided|no idea|don't know|do not know|yes|no|launch|monthly|yearly|target|for|currently|revenue|price|subscri\w*|customers)\b/i.test(direct) ? direct : undefined)
  if (!value) return undefined
  const quoted = /^(?:"([^"\r\n]+)"|“([^”\r\n]+)”|'([^'\r\n]+)'|‘([^’\r\n]+)’)/u.exec(value)
  const name = (quoted ? quoted.slice(1).find(Boolean)! : value.split(/[.,;!?\n]|\s+(?:for|in|at|with|that|which|to|priced|charging|use\s+defaults)\b/i)[0]).trim()
  return name.length >= 2 && !isNoisyIdeaName(name) ? name : undefined
}

function websiteHostname(url?: string | null): string {
  if (!url) return ''
  try { return new URL(url).hostname.replace(/^www\./i, '') } catch { return '' }
}

function extractIntakeWebsite(text: string): string | undefined {
  const full = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0]
  const bare = /(?:^|\b(?:analy[sz]e|review|inspect|visit|website:?|site:?|url:?)\s+)((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?=\b)(?:[/?#][^\s<>"']*)?)(?![@\w-])/i.exec(text.trim())?.[1]
  const input = full || (bare && `https://${bare}`)
  if (!input) return undefined
  const cleaned = input.replace(/[.,;!?\])]+$/, '')
  return websiteHostname(cleaned) ? cleaned : undefined
}

export function deriveCleanIdeaName(rawText: string, snap?: WebsiteInspectionSnapshot | null, websiteUrl?: string | null): string {
  const explicit = extractExplicitIdeaName(rawText || '')
  if (explicit) return explicit
  // Use an inspected website brand when the user did not give a name.
  if (snap) {
    const candidates = [snap.title, ...(snap.headings ?? []).slice(0, 2)].filter(Boolean)
    for (const c of candidates) {
      let brand = String(c)
        .split(/\s+-\s+|[—–|·]/)[0]
        .replace(/\bv\d+(?:\.\d+)*\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (!isNoisyIdeaName(brand) && brand.length >= 2 && brand.length <= 42 && !/^(home|welcome|index|untitled|404)$/i.test(brand)) {
        if (brand === brand.toUpperCase() && brand.length > 4) {
          brand = brand
            .toLowerCase()
            .replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
        }
        return brand
      }
    }
  }
  const hostname = websiteHostname(websiteUrl || snap?.url)
  if (hostname) return hostname

  // 2. Otherwise clean the user's message: strip URLs, conversational prefixes & clip cleanly at word boundaries
  let clean = (rawText || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  for (let pass = 0; pass < 3; pass++) {
    const stripped = clean.replace(NOISY_IDEA_PREFIX_RX, '').trim()
    if (stripped === clean || stripped.length < 3) break
    clean = stripped
  }

  const firstClause = clean.replace(/\s*\([^)]*\)/g, ' ').split(
    /[.!?\n;]|\s+(?:for\s+existing|targeting|in\s+metro|in\s+singapore|test\s+it|where\s+users|(?:at|priced\s+at|charging|with(?:\s+an?)?)\s+(?=(?:[A-Z]{3}\s*)?[$€£₱₹¥]\s*\d|(?:[A-Z]{3}\s*)?\d)|(?:use|apply)\s+defaults?\b)/i,
  )[0].trim()
  const base = (firstClause || clean).replace(/^(?:a|an|the)\s+/i, '').trim()
  if (base.length <= 44) return base.replace(/\s*\([^)]*$/, '').trim()
  const cut = base.slice(0, 44).replace(/\s+\S*$/, '').replace(/[,;:\-(]+$/, '').trim()
  return cut.replace(/\s+(?:in|at|for|with|to|across|and)$/i, '') || base.slice(0, 40).trim()
}

export function acceptWebsiteSnapshot(state: IntakeState, requestedUrl: string, snapshot: WebsiteInspectionSnapshot): void {
  if (state.draft.websiteUrl !== requestedUrl) return
  state.draft.websiteSnapshot = snapshot
  state.draft.urlPreviewSnippet = snapshot.extractedText
  if (state.inputSources?.ideaName !== 'answered' || isNoisyIdeaName(state.draft.ideaName)) {
    state.draft.ideaName = deriveCleanIdeaName('', snapshot, requestedUrl)
    if (state.inputSources) delete state.inputSources.ideaName
  }
  if (!state.draft.coreOffer || isNonIdeaInput(state.draft.coreOffer) || /^analy[sz]e\b/i.test(state.draft.coreOffer)) {
    const offer = trimWordBoundary(snapshot.metaDescription || snapshot.extractedText, 500)
    if (offer) state.draft.coreOffer = offer
  }
}

export function trimWordBoundary(text: string, maxLen: number): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (s.length <= maxLen) return s
  const slice = s.slice(0, maxLen)
  const nextChar = s[maxLen]
  const atBoundary = !nextChar || /[\s.,;:!?)\]}]/.test(nextChar)
  const cut = (atBoundary ? slice : slice.replace(/\s+\S*$/, '')).replace(/[,;:\-(]+$/, '').trim()
  return cut || slice.trim()
}

export function deriveCleanCoreOffer(
  rawText: string,
  snap?: WebsiteInspectionSnapshot | null,
  maxLen = 500,
): string {
  let clean = String(rawText || '')
    .replace(/https?:\/\/[^\s)>"']+/gi, ' ')
    .replace(/\bwww\.[^\s)>"']+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  for (let pass = 0; pass < 4; pass++) {
    const stripped = clean.replace(NOISY_IDEA_PREFIX_RX, '').replace(/^[:\s,;\-—–]+/, '').trim()
    if (stripped === clean) break
    clean = stripped
  }

  if (clean.length < 12 && snap) {
    const snapSummary = [snap.title, ...(snap.headings ?? []).slice(0, 2)]
      .filter(Boolean)
      .join(' — ')
      .replace(/\s+/g, ' ')
      .trim()
    clean = snapSummary || String(snap.extractedText || '').replace(/\s+/g, ' ').trim()
  }

  return trimWordBoundary(clean, maxLen)
}

function extractTargetUsersFromText(rawText: string, snap?: WebsiteInspectionSnapshot | null): string {
  const tryExtract = (src: string): string => {
    const clean = src
      .replace(/https?:\/\/[^\s)>"']+/gi, ' ')
      .replace(/\bwww\.[^\s)>"']+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!clean) return ''
    const patterns = [
      /\b(?:targeting|target\s+(?:users?|customers?|audience|buyers?)\s*(?:are|is|:)?|built\s+for|designed\s+for|made\s+for|aimed\s+at)\s+([^.!?\n;]{4,160})/i,
      /\bfor\s+((?:[a-z0-9][a-z0-9'/-]*\s+){0,4}(?:households?|homeowners?|parents?|families|renters?|tenants?|commuters?|consumers?|buyers?|shoppers?|patients?|clinics?|doctors?|dentists?|pharmacies|students?|learners?|teachers?|developers?|engineers?|teams?|founders?|startups?|smbs?|small\s+businesses?|merchants?|restaurants?|cafes?|agencies?|freelancers?|contractors?|technicians?|drivers?|operators?|landlords?|residents?|neighborhoods?|communities|professionals?|users?|customers?|businesses?|companies|organizations?)(?:[^.!?\n;]{0,90})?)/i,
    ]
    for (const rx of patterns) {
      const m = rx.exec(clean)
      if (!m?.[1]) continue
      const phrase = m[1]
        .replace(/\b(?:who\s+(?:currently|today)\s+.+|priced\s+at\s+.+|charging\s+.+|at\s+(?:USD|SGD|PHP|EUR|GBP|INR|\$|₱|€|£|₹)\s*\d.+|with\s+a\s+\d+\s*-?\s*day.+)$/i, '')
        .replace(/^[\s,:-]+|[\s,;:.-]+$/g, '')
        .trim()
      if (phrase.length >= 4) return trimWordBoundary(phrase, 180)
    }
    return ''
  }

  const fromMsg = tryExtract(rawText)
  if (fromMsg) return fromMsg
  if (snap) {
    const snapCorpus = [snap.title, ...(snap.headings ?? []).slice(0, 4), (snap.extractedText ?? '').slice(0, 1000)]
      .filter(Boolean)
      .join('. ')
    const fromSnap = tryExtract(snapCorpus)
    if (fromSnap) return fromSnap
  }
  return ''
}

function extractWorkaroundFromText(rawText: string, snap?: WebsiteInspectionSnapshot | null): string {
  const tryExtract = (src: string): string => {
    const clean = src
      .replace(/https?:\/\/[^\s)>"']+/gi, ' ')
      .replace(/\bwww\.[^\s)>"']+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!clean) return ''
    const patterns = [
      /\b(?:instead\s+of|rather\s+than|replacing|replace|alternative\s+to|workaround\s*(?:is|are|:)?|currently\s+(?:use|using|rely\s+on|relying\s+on|book\s+(?:via|through|on)|manage\s+with|do|doing|spend\s+on)|today\s+(?:they\s+)?(?:use|rely\s+on|book\s+(?:via|through|on)|manage\s+with|do))\s+([^.!?\n;]{4,160})/i,
      /\b((?:manual(?:ly)?\s+[a-z\s]{3,40}|spreadsheets?|excel\s+sheets?|whatsapp(?:\s+groups?)?|viber(?:\s+groups?)?|facebook\s+groups?|word[\s-]of[\s-]mouth|ad[\s-]hoc\s+[a-z\s]{3,35}|phone\s+calls?\s+and\s+[a-z\s]{3,35}))/i,
    ]
    for (const rx of patterns) {
      const m = rx.exec(clean)
      if (!m?.[1]) continue
      const phrase = m[1].replace(/^[\s,:-]+|[\s,;:.-]+$/g, '').trim()
      if (phrase.length >= 3) return trimWordBoundary(phrase, 180)
    }
    return ''
  }

  const fromMsg = tryExtract(rawText)
  if (fromMsg) return fromMsg
  if (snap) {
    const snapCorpus = [...(snap.headings ?? []).slice(0, 4), (snap.extractedText ?? '').slice(0, 1000)]
      .filter(Boolean)
      .join('. ')
    const fromSnap = tryExtract(snapCorpus)
    if (fromSnap) return fromSnap
  }
  return ''
}

const REGION_CURRENCY_RULES: Array<[RegExp, string]> = [
  [/\b(?:philippines?|metro\s+manila|manila|makati|bgc|ortigas|quezon\s+city|taguig|pasig|alabang|cebu|davao)\b/i, 'PHP'],
  [/\b(?:singapore|orchard|tampines|jurong|woodlands)\b/i, 'SGD'],
  [/\b(?:malaysia|kuala\s+lumpur|penang|johor\s+bahru)\b/i, 'MYR'],
  [/\b(?:indonesia|jakarta|bali|surabaya|bandung)\b/i, 'IDR'],
  [/\b(?:thailand|bangkok|chiang\s+mai|phuket)\b/i, 'THB'],
  [/\b(?:vietnam|ho\s+chi\s+minh|saigon|hanoi|da\s+nang)\b/i, 'VND'],
  [/\b(?:india|mumbai|bangalore|bengaluru|new\s+delhi|delhi|hyderabad|pune|chennai|kolkata)\b/i, 'INR'],
  [/\b(?:japan|tokyo|osaka|kyoto|yokohama|shibuya|shinjuku)\b/i, 'JPY'],
  [/\b(?:south\s+korea|korea|seoul|busan|gangnam)\b/i, 'KRW'],
  [/\b(?:hong\s+kong)\b/i, 'HKD'],
  [/\b(?:taiwan|taipei|kaohsiung)\b/i, 'TWD'],
  [/\b(?:new\s+zealand|auckland|wellington|christchurch)\b/i, 'NZD'],
  [/\b(?:australia|sydney|melbourne|brisbane|perth|adelaide)\b/i, 'AUD'],
  [/\b(?:united\s+kingdom|u\.k\.?|uk|britain|england|scotland|wales|london|manchester|bristol|birmingham|edinburgh|glasgow|leeds)\b/i, 'GBP'],
  [/\b(?:switzerland|zurich|geneva|basel)\b/i, 'CHF'],
  [/\b(?:sweden|stockholm|gothenburg)\b/i, 'SEK'],
  [/\b(?:eurozone|germany|france|spain|italy|netherlands|ireland|belgium|austria|portugal|finland|greece|berlin|munich|hamburg|frankfurt|paris|lyon|madrid|barcelona|milan|rome|amsterdam|rotterdam|dublin|lisbon|vienna|brussels)\b/i, 'EUR'],
  [/\b(?:canada|toronto|vancouver|montreal|calgary|ottawa)\b/i, 'CAD'],
  [/\b(?:united\s+arab\s+emirates|u\.a\.e\.?|uae|dubai|abu\s+dhabi)\b/i, 'AED'],
  [/\b(?:saudi\s+arabia|riyadh|jeddah)\b/i, 'SAR'],
  [/\b(?:brazil|s[aã]o\s+paulo|rio\s+de\s+janeiro)\b/i, 'BRL'],
  [/\b(?:mexico|mexico\s+city|monterrey|guadalajara)\b/i, 'MXN'],
  [/\b(?:nigeria|lagos|abuja)\b/i, 'NGN'],
  [/\b(?:kenya|nairobi|mombasa)\b/i, 'KES'],
  [/\b(?:south\s+africa|johannesburg|cape\s+town|pretoria)\b/i, 'ZAR'],
  [/\b(?:united\s+states|u\.s\.a?\.?|usa|nyc|new\s+york|manhattan|brooklyn|austin|san\s+francisco|sf|bay\s+area|seattle|los\s+angeles|chicago|boston|miami|denver|atlanta|dallas|houston|portland)\b/i, 'USD'],
]

export function inferCurrencyFromRegion(region: string): string | null {
  const s = String(region || '').trim()
  if (!s) return null
  if (/^(?:global|worldwide|international|unspecified|specified\s+region)$/i.test(s)) return null
  for (const [rx, code] of REGION_CURRENCY_RULES) {
    if (rx.test(s)) return code
  }
  if (/^(?:us|u\.s\.)$/i.test(s) || /\bUS\b/.test(s)) return 'USD'
  return null
}

function extractExplicitCurrencyFromText(message: string): string | null {
  if (!message) return null
  if (message.includes('₱') || (/\bphp\b/i.test(message) && !/\bphp\s+(?:dev|developer|developers|code|backend|framework|laravel|symfony|app|script)\b/i.test(message))) return 'PHP'
  if (/\bUS\$|\busd\b/i.test(message)) return 'USD'
  if (/\bcny\b/i.test(message)) return 'CNY'
  if (/\bS\$|\bsgd\b/i.test(message)) return 'SGD'
  if (/\bAU?\$\s*\d|\baud\b/i.test(message)) return 'AUD'
  if (/\bCA?\$\s*\d|\bcad\b/i.test(message)) return 'CAD'
  if (/\bNZ\$\s*\d|\bnzd\b/i.test(message)) return 'NZD'
  if (/\bHK\$\s*\d|\bhkd\b/i.test(message)) return 'HKD'
  if (/\bNT\$\s*\d|\btwd\b/i.test(message)) return 'TWD'
  if (/\bR\$\s*\d|\bbrl\b/i.test(message)) return 'BRL'
  if (/\bMX\$\s*\d|\bmxn\b/i.test(message)) return 'MXN'
  if (message.includes('€') || /\beur\b/i.test(message)) return 'EUR'
  if (message.includes('£') || /\bgbp\b/i.test(message)) return 'GBP'
  if (message.includes('₹') || /\binr\b/i.test(message)) return 'INR'
  if (message.includes('¥') || /\bjpy\b/i.test(message)) return 'JPY'
  if (message.includes('₩') || /\bkrw\b/i.test(message)) return 'KRW'
  if (message.includes('฿') || /\bthb\b/i.test(message)) return 'THB'
  if (message.includes('₫') || /\bvnd\b/i.test(message)) return 'VND'
  if (message.includes('₦') || /\bngn\b/i.test(message)) return 'NGN'
  if (/\bmyr\b/i.test(message) || /\bRM\s*\d/.test(message)) return 'MYR'
  if (/\bidr\b/i.test(message) || /\bRp\.?\s*\d/i.test(message)) return 'IDR'
  if (/\bchf\b/i.test(message)) return 'CHF'
  if (/\bsek\b/i.test(message)) return 'SEK'
  if (/\baed\b/i.test(message)) return 'AED'
  if (/\bsar\b/i.test(message)) return 'SAR'
  if (/\bkes\b/i.test(message)) return 'KES'
  if (/\bzar\b/i.test(message)) return 'ZAR'
  if (/(?:^|[^A-Za-z])\$(?=\s*\d)/.test(message)) return 'USD'
  return null
}

const GLOBAL_REGION = /^(?:global|worldwide|international)$/i
const SUPPORTED_CURRENCIES = new Set([...REGION_CURRENCY_RULES.map(([, code]) => code), 'CNY'])

const fields = IntakeExtractionSchema.shape.updates.removeDefault().shape
const pricingModel = fields.pricingModel.unwrap()
const runPricing = z.object({
  model: pricingModel, amount: z.number().finite().min(0), period: fields.pricingPeriod,
  takeRate: fields.takeRate, orderValue: z.number().finite().min(0).optional(), perMonth: fields.perMonth,
  feePaidBy: fields.feePaidBy, seats: fields.seats, freeKind: fields.freeKind, trialDays: fields.trialDays,
})
const RunWebsiteSnapshot = z.object({
  url: z.string(), title: z.string(), extractedText: z.string(), headings: z.array(z.string()),
  ctaLabels: z.array(z.string()), inputHints: z.array(z.string()),
  inspectionMode: z.enum(['static', 'static_plus_links', 'browser_rendered', 'browser_walk']).optional(),
  metaDescription: z.string().optional(), pagesVisited: z.array(z.string()).optional(), customerObservations: z.array(z.string()).optional(),
  walkedActions: z.array(z.object({ label: z.string(), outcome: z.string() })).optional(),
  browserEscalationReason: z.enum(['none', 'thin_spa_shell', 'user_requested_walk']).optional(),
})
const RunBriefSchema = z.object({
  mode: fields.mode.unwrap(), kind: z.enum(['consumer', 'business', 'marketplace', 'service', 'education', 'other']),
  simulationType: fields.simulationType.unwrap(), websiteUrl: fields.websiteUrl.unwrap(), simulationFrame: fields.simulationFrame.unwrap(),
  ideaName: z.string(), coreOffer: z.string(), targetUsers: z.string(), currentWorkaround: z.string(), region: z.string(), geographyScope: z.string(),
  coding: z.object({
    buyer: fields.buyer.unwrap(), frequency: fields.frequency.unwrap(), pricing: runPricing, currency: z.string(), currentSpend: z.number().finite().nullable(),
    channel: fields.channel.unwrap(), switching: fields.switching.unwrap(), trustKinds: fields.trustKinds.unwrap(), supply: fields.supply,
    pain: fields.pain.unwrap(), unitEconomics: fields.unitEconomics.unwrap(), competition: fields.competition.unwrap(),
    regulation: fields.regulation.unwrap(), regulated: z.array(z.string()), subsidy: z.boolean(),
  }),
  abTest: fields.abTest, customSegmentWeights: z.record(z.number().finite().positive()).nullable().optional(),
  customLocations: fields.customLocations, locationWeights: fields.locationWeights,
  excludePricing: z.boolean().optional(), currencyExplicit: z.boolean().optional(), kindSpecificNotes: z.string(),
  adaptiveNotes: z.string(), adaptiveHints: z.array(z.string()), specialRequests: z.string(),
  profileSize: fields.profileSize.unwrap(), rulesProfiles: fields.rulesProfiles.unwrap(), writtenProfileCount: fields.writtenProfileCount.unwrap(),
  seed: fields.seed.unwrap(), days: fields.days.unwrap(), ephemeral: z.boolean(), includeMaya: z.boolean(),
  disclosedDefaults: z.array(z.string()), revenueScope: z.string().optional(), unmodeledFunding: z.array(z.string()).optional(),
  urlPreviewSnippet: z.string().optional(), websiteSnapshot: RunWebsiteSnapshot.nullable().optional(), walkLiveFlow: fields.walkLiveFlow,
  shocks: z.array(z.object({ day: z.number().int().min(1).max(180), offsets: z.record(z.number().finite()) })).optional(),
})

export function validateRunInputs(input: unknown): CrucibleBriefDraft {
  const parsed = RunBriefSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    if (issue.path[0] === 'seed') throw new Error('Simulation seed must be an integer between 0 and 4294967295.')
    throw new Error(`Invalid simulation input${issue.path.length ? ` (${issue.path.join('.')})` : ''}: ${issue.message}`)
  }
  const brief = parsed.data
  const currency = (brief.coding.currency || 'USD').toUpperCase()
  if (!SUPPORTED_CURRENCIES.has(currency)) throw new Error(`Unsupported currency: ${currency}. Choose a supported currency before launching.`)
  return { ...brief, coding: { ...brief.coding, currency } }
}

function hasPriceTerms(pricing: CrucibleBriefDraft['coding']['pricing']) {
  if (['per_use', 'commission'].includes(pricing.model) && pricing.perMonth === 0) return false
  return pricing.model !== 'free' && (pricing.model === 'commission' ? (pricing.orderValue || pricing.amount) : pricing.amount) > 0
}

export function hasBillablePricing(brief: CrucibleBriefDraft) {
  return !brief.excludePricing && hasPriceTerms(brief.coding.pricing)
}

export function applyIntakeExtraction(state: IntakeState, ext: LocalIntakeExtraction, source: 'answered' | 'review' = 'answered'): IntakeState {
  const next: IntakeState = structuredClone(state)
  const u = ext.updates
  if (ext.revenueChoice === null) delete next.revenueChoice
  else if (ext.revenueChoice) next.revenueChoice = ext.revenueChoice
  if (ext.revenueChoice || (u.pricingModel && u.pricingModel !== state.draft.coding.pricing.model)) delete next.draft.revenueScope
  if (ext.revenueScope) next.draft.revenueScope = ext.revenueScope
  if (ext.unmodeledFunding?.length) next.draft.unmodeledFunding = [...new Set([...(next.draft.unmodeledFunding ?? []), ...ext.unmodeledFunding])]
  const sources = next.inputSources ??= {}
  for (const key of Object.keys(u) as Array<keyof typeof u>) {
    if (ext.assumedInputs?.includes(key)) delete sources[key]
    else if (u[key] !== undefined && u[key] !== '') sources[key] = source
  }
  if (u.supply && state.draft.coding.supply && u.supply.needed === state.draft.coding.supply.needed &&
      u.supply.atStart === state.draft.coding.supply.atStart && u.supply.readiness === state.draft.coding.supply.readiness &&
      u.supply.dailyDemandAtFullAdoption !== state.draft.coding.supply.dailyDemandAtFullAdoption) {
    if (state.inputSources?.supply) sources.supply = state.inputSources.supply
    else delete sources.supply
  }
  for (const key of ext.notApplicableInputs ?? []) sources[key] = 'not_applicable'

  if (u.mode) next.draft.mode = u.mode
  if (u.websiteUrl !== undefined && u.websiteUrl !== next.draft.websiteUrl) {
    next.draft.websiteUrl = u.websiteUrl
    next.draft.websiteSnapshot = null
    delete next.draft.urlPreviewSnippet
  }
  if (u.simulationFrame) next.draft.simulationFrame = u.simulationFrame
  if (typeof u.walkLiveFlow === 'boolean') next.draft.walkLiveFlow = u.walkLiveFlow
  if (u.ideaName && source === 'answered' && !ext.assumedInputs?.includes('ideaName') && !isNoisyIdeaName(u.ideaName)) {
    next.draft.ideaName = u.ideaName.trim().replace(/\s+/g, ' ')
  } else if (state.inputSources?.ideaName === 'answered' && !isNoisyIdeaName(state.draft.ideaName)) {
    sources.ideaName = 'answered'
  } else if (next.draft.websiteUrl) {
    next.draft.ideaName = deriveCleanIdeaName('', next.draft.websiteSnapshot, next.draft.websiteUrl)
    delete sources.ideaName
  } else if (u.ideaName && !isNoisyIdeaName(u.ideaName)) {
    next.draft.ideaName = u.ideaName.trim()
  } else if (isNoisyIdeaName(next.draft.ideaName)) {
    next.draft.ideaName = ''
    delete sources.ideaName
  }
  if (u.coreOffer) {
    const cleanedOffer = deriveCleanCoreOffer(u.coreOffer, next.draft.websiteSnapshot, 500)
    if (cleanedOffer) next.draft.coreOffer = cleanedOffer
  }
  if (u.targetUsers) next.draft.targetUsers = u.targetUsers
  if (u.currentWorkaround) next.draft.currentWorkaround = u.currentWorkaround
  const changedRegion = u.region && u.region.trim().toLowerCase() !== next.draft.region.trim().toLowerCase()
  const globalSwitch = u.geographyScope && GLOBAL_REGION.test(u.geographyScope.trim()) && !GLOBAL_REGION.test(next.draft.geographyScope.trim())
  if (changedRegion || globalSwitch) {
    delete next.draft.customLocations
    delete next.draft.locationWeights
    if (!u.geographyScope) {
      next.draft.geographyScope = 'city'
      delete sources.geographyScope
    }
  }
  if (globalSwitch && !u.region) next.draft.region = 'Global'
  if (u.region) {
    next.draft.region = u.region
    if (!u.geographyScope && GLOBAL_REGION.test(u.region.trim())) next.draft.geographyScope = 'global'
    else if (!u.geographyScope && GLOBAL_REGION.test(next.draft.geographyScope.trim())) next.draft.geographyScope = 'city'
  }
  if (u.geographyScope) next.draft.geographyScope = u.geographyScope
  if (u.buyer) next.draft.coding.buyer = u.buyer
  if (u.frequency) next.draft.coding.frequency = u.frequency
  if (u.pricingModel && (u.pricingModel !== next.draft.coding.pricing.model || ext.revenueChoice === null)) {
    const prevPricing = next.draft.coding.pricing
    next.draft.coding.pricing = {
      model: u.pricingModel,
      amount: prevPricing.amount ?? 0,
      ...(ext.revenueChoice !== null && prevPricing.period ? { period: prevPricing.period } : {}),
    }
    for (const key of ['seats', 'takeRate', 'orderValue', 'perMonth', 'feePaidBy', 'freeKind', 'trialDays', ...(ext.revenueChoice === null ? ['pricingPeriod'] as const : [])] as const) {
      if (u[key] === undefined) delete sources[key]
    }
  }
  if (typeof u.priceAmount === 'number') next.draft.coding.pricing.amount = Math.max(0, u.priceAmount)
  if (u.pricingPeriod) next.draft.coding.pricing.period = u.pricingPeriod
  if (typeof u.takeRate === 'number') next.draft.coding.pricing.takeRate = u.takeRate
  if (typeof u.orderValue === 'number') next.draft.coding.pricing.orderValue = u.orderValue
  if (typeof u.perMonth === 'number') next.draft.coding.pricing.perMonth = u.perMonth
  if (u.feePaidBy) next.draft.coding.pricing.feePaidBy = u.feePaidBy
  if (typeof u.seats === 'number') next.draft.coding.pricing.seats = u.seats
  if (u.freeKind) next.draft.coding.pricing.freeKind = u.freeKind
  if (typeof u.trialDays === 'number') next.draft.coding.pricing.trialDays = u.trialDays
  if (next.draft.coding.pricing.model === 'free') {
    next.draft.coding.pricing.amount = 0
  } else if (
    next.draft.coding.pricing.model === 'commission' &&
    !next.draft.coding.pricing.orderValue &&
    next.draft.coding.pricing.amount > 0
  ) {
    next.draft.coding.pricing.orderValue = next.draft.coding.pricing.amount
  }
  if (u.currency) {
    next.draft.coding.currency = u.currency.toUpperCase()
    next.draft.currencyExplicit = true
  }
  if (u.currentSpend !== undefined) next.draft.coding.currentSpend = u.currentSpend
  if (u.channel) next.draft.coding.channel = u.channel
  if (u.switching) next.draft.coding.switching = u.switching
  if (u.trustKinds) next.draft.coding.trustKinds = u.trustKinds
  if (u.supply !== undefined) next.draft.coding.supply = u.supply ? { ...next.draft.coding.supply, ...u.supply } : null
  if (u.pain) next.draft.coding.pain = u.pain
  if (u.unitEconomics) next.draft.coding.unitEconomics = u.unitEconomics
  if (u.competition) next.draft.coding.competition = u.competition
  if (u.regulation) next.draft.coding.regulation = u.regulation
  if (typeof u.subsidy === 'boolean') next.draft.coding.subsidy = u.subsidy
  if (u.kindSpecificNotes) next.draft.kindSpecificNotes = u.kindSpecificNotes
  if (u.adaptiveNotes) next.draft.adaptiveNotes = u.adaptiveNotes
  if (u.specialRequests) next.draft.specialRequests = u.specialRequests
  if (u.profileSize) next.draft.profileSize = u.profileSize
  if (u.rulesProfiles) next.draft.rulesProfiles = u.rulesProfiles
  if (u.writtenProfileCount) next.draft.writtenProfileCount = Math.min(200, Math.max(10, u.writtenProfileCount))
  if (u.days) next.draft.days = u.days
  if (u.seed !== undefined) next.draft.seed = u.seed
  if (u.simulationType) next.draft.simulationType = u.simulationType
  if (u.abTest !== undefined) next.draft.abTest = u.abTest
  if (u.customSegmentWeights !== undefined) next.draft.customSegmentWeights = u.customSegmentWeights
  // Apply scope instructions once, on the turn that sets them. An old note
  // must not veto a subsequent explicit offer price or order value.
  const reqCorpus = `${u.specialRequests ?? ''} ${u.adaptiveNotes ?? ''} ${u.coreOffer ?? ''}`.toLowerCase()
  const explicitExcludePricing = /\b(exclude\s+(?:all\s+)?(?:pricing|monetization)|no\s+pricing|no\s+monetization|without\s+pricing|pricing\s+excluded)\b/i.test(reqCorpus)
  if (explicitExcludePricing) {
    next.draft.excludePricing = true
    next.draft.coding.pricing = { model: 'free', amount: 0 }
    if (next.draft.revenueScope && !ext.revenueScope) next.draft.revenueScope = 'Adoption only; all stated revenue streams are excluded.'
    for (const key of ['pricingModel', 'priceAmount', 'pricingPeriod', 'takeRate', 'orderValue', 'seats', 'perMonth', 'feePaidBy', 'freeKind', 'trialDays'] as const) delete sources[key]
  }
  if (Array.isArray(u.customLocations) && u.customLocations.length === 0) {
    delete next.draft.customLocations
    delete next.draft.locationWeights
  } else if (Array.isArray(u.customLocations) && u.customLocations.length >= 2) {
    const cleanedLocs = Array.from(
      new Set(u.customLocations.map((l) => l.trim()).filter((l) => l.length >= 2 && l.length <= 60)),
    ).slice(0, 10)
    if (cleanedLocs.length >= 2) {
      if (cleanedLocs.join('|') !== next.draft.customLocations?.join('|')) delete next.draft.locationWeights
      next.draft.customLocations = cleanedLocs
    }
  } else if (!next.draft.customLocations?.length && (u.region || u.specialRequests)) {
    const extractedLocs = extractCustomLocationsFromText(`${next.draft.region}; ${u.specialRequests ?? ''}`)
    if (extractedLocs.length >= 2) next.draft.customLocations = extractedLocs
  }
  if (u.locationWeights) {
    next.draft.locationWeights = Object.fromEntries(Object.entries(u.locationWeights)
      .filter(([name]) => next.draft.customLocations?.includes(name)))
  }

  if (!next.draft.currencyExplicit) {
    next.draft.coding.currency = GLOBAL_REGION.test(next.draft.region.trim()) || GLOBAL_REGION.test(next.draft.geographyScope.trim())
      ? 'USD'
      : inferCurrencyFromRegion(next.draft.region) ?? 'USD'
  }

  if (next.draft.abTest?.enabled) next.draft.simulationType = 'ab_test'
  else if (next.draft.websiteUrl) next.draft.simulationType = 'website_teardown'
  else if (next.draft.profileSize >= 5000) next.draft.simulationType = 'population_scale'

  for (const k of ext.capturedSections) next.sections[k] = 'captured'
  for (const k of ext.defaultedNaSections) {
    if (k === 'brief' && !hasIdeaInput(next.draft)) continue
    if (next.sections[k] === 'missing') next.sections[k] = 'defaulted_na'
  }
  if (
    ext.defaultedNaSections.includes('marketPricing') &&
    !hasPriceTerms(next.draft.coding.pricing) &&
    next.draft.coding.pricing.model !== 'free'
  ) {
    next.draft.excludePricing = true
  } else if (
    !explicitExcludePricing &&
    (u.priceAmount !== undefined || u.orderValue !== undefined) &&
    hasPriceTerms(next.draft.coding.pricing) &&
    next.draft.excludePricing
  ) {
    next.draft.excludePricing = false
    next.draft.specialRequests = next.draft.specialRequests.split(';').filter(s => !/^exclude pricing and monetization for this run$/i.test(s.trim())).join(';').trim() || 'none'
  }

  // Recompute idea kind + V6 adaptiveHints (ported directly from simulatecruciblev5v6/src/core/adaptive-intake.ts)
  const corpus = [
    next.draft.ideaName,
    next.draft.coreOffer,
    next.draft.targetUsers,
    next.draft.currentWorkaround,
    next.draft.kindSpecificNotes,
    next.draft.adaptiveNotes,
  ].join(' ').toLowerCase()

  if (next.draft.coding.supply || /\b(marketplace|two-sided)\b|\b(?:connects?|matches?|pairs?)\b.{0,80}\b(?:with|to)\b.{0,50}\b(?:providers?|sellers?|buyers?|customers?|drivers?|cleaners?)\b/.test(corpus)) {
    next.draft.kind = 'marketplace'
  } else if (/\b(b2b|saas|enterprise|smb|developer|teams?|procurement|workflow|api)\b/.test(corpus) || next.draft.coding.buyer !== 'consumer') {
    next.draft.kind = 'business'
  } else if (/\b(school|student|learner|course|cohort|tutoring|edtech|credential|bootcamp|university)\b/.test(corpus)) {
    next.draft.kind = 'education'
  } else if (/\b(service|clinic|pickup|delivery|repair|cleaning|laundry|salon|agency|concierge)\b/.test(corpus)) {
    next.draft.kind = 'service'
  } else {
    next.draft.kind = 'consumer'
  }

  const hints: string[] = []
  const isExistingOrExpansion =
    next.draft.mode === 'existing_initiative' ||
    next.draft.mode === 'change' ||
    next.draft.mode === 'new_product' ||
    /\b(existing|already\s+live|expand(?:ing|ed)?|expansion|roll\s*out|new\s+market|cross[\s-]*border)\b/.test(corpus)
  if (isExistingOrExpansion) {
    hints.push('Existing product/expansion detected: probe what carries over vs changes for this launch (local payments, pricing, competitors, compliance, or current baseline traction).')
  }
  if (next.draft.websiteUrl) {
    hints.push('Website supplied: prefill only explicitly stated facts, skip already-answered basics, and probe where the site differs from this launch.')
  }
  if (next.draft.kind === 'marketplace') {
    hints.push('Two-sided marketplace: probe supply density (needed, atStart, readiness keen/some/hard), provider onboarding friction, and which side seeds first.')
  } else if (next.draft.kind === 'business') {
    hints.push('Business/B2B context: probe buyingProcess (champion vs budget approver, evaluation/security steps, workflow integration friction).')
  } else if (next.draft.kind === 'service') {
    hints.push('Service context: probe availability (delivery hours, coverage zones, fulfillment capacity, repeat triggers).')
  } else if (next.draft.kind === 'education') {
    hints.push('Education context: probe learnerContext (learner vs payer split, devices/connectivity, completion drivers).')
  }
  if (/\b(home|house|condo|clean|health|medical|child|kids|finance|loan|bank|payment|escrow|insurance|legal|vetting|background\s+check)\b/.test(corpus)) {
    hints.push('Trust/compliance-sensitive domain: probe the main local trust, verification, or licensing hurdle expected by buyers.')
  }
  if (next.draft.coding.pricing.model === 'commission') {
    hints.push('Commission pricing: verify orderValue, perMonth, and feePaidBy (provider vs buyer) and avoid tiny currentSpend mismatching monthly order volume.')
  } else if (next.draft.coding.pricing.model === 'freemium') {
    hints.push('Freemium pricing: clarify freeKind (permanent free tier vs time-limited free trial).')
  } else if (next.draft.coding.pricing.model === 'per_seat') {
    hints.push('Per-seat pricing: clarify typical seats per customer and trialDays if any.')
  }
  hints.push('Adapt every question’s phrasing and local examples to this exact idea and launch geography—never recite a rigid script verbatim, and ask specialRequests last.')
  next.draft.adaptiveHints = hints

  // Recompute disclosed defaults
  const defaults: string[] = []
  for (const sec of INTAKE_SECTIONS) {
    if (next.sections[sec.key] === 'defaulted_na') {
      defaults.push(`${sec.title} (explicit NA/default)`)
    }
  }
  next.draft.disclosedDefaults = defaults

  next.turnsCompleted += 1
  const missing = getMissingSections(next)
  next.readyForConfirmation = missing.length === 0 && !next.revenueChoice
  next.confirmed = next.readyForConfirmation && ext.userConfirmedLaunch
  next.lastUpdatedAt = new Date().toISOString()
  return next
}

const LOCATION_STOPWORDS = new Set([
  'none', 'default', 'standard', 'global', 'worldwide', 'local', 'city', 'region', 'country',
  'households', 'customers', 'users', 'profiles', 'corridors', 'districts', 'neighborhoods',
  'markets', 'cities', 'areas', 'zones', 'regions', 'segments', 'pricing', 'revenue',
  'subscription', 'freemium', 'commission', 'written', 'rules', 'simulation', 'breakdown',
  'breakdowns', 'analysis', 'comparison', 'audit', 'report', 'special', 'requests', 'include',
])

const NON_LOCATION_TERMS = new Set([
  // Industries & business categories
  'saas', 'fintech', 'edtech', 'healthtech', 'medtech', 'proptech', 'insurtech', 'agritech',
  'biotech', 'cleantech', 'legaltech', 'martech', 'adtech', 'regtech', 'foodtech', 'deeptech',
  'ecommerce', 'e-commerce', 'retail', 'healthcare', 'finance', 'banking', 'insurance',
  'logistics', 'manufacturing', 'hospitality', 'media', 'gaming', 'crypto', 'blockchain',
  'web3', 'ai', 'ml', 'cloud', 'devops', 'cybersecurity', 'enterprise', 'consumer',
  'marketplace', 'b2b', 'b2c', 'd2c', 'smb', 'smbs', 'tech', 'energy', 'defense',
  'design', 'engineering', 'marketing', 'operations', 'product', 'legal', 'hr', 'support',
  'consulting', 'education', 'automotive', 'telecom', 'pharma', 'travel', 'fitness',
  'wellness', 'beauty', 'fashion', 'food', 'beverage', 'construction', 'agriculture',
  'software', 'hardware', 'analytics', 'data', 'security', 'automation', 'payments',
  'lending', 'wealth', 'commerce', 'startups', 'startup', 'agencies', 'agency',
  // Platforms, brands & tech stacks
  'stripe', 'paypal', 'square', 'adyen', 'gcash', 'maya', 'shopify', 'woocommerce',
  'android', 'ios', 'web', 'mobile', 'desktop', 'mac', 'macos', 'windows', 'linux',
  'aws', 'gcp', 'azure', 'react', 'vue', 'angular', 'slack', 'teams', 'zoom', 'notion',
  'linear', 'jira', 'figma', 'canva', 'whatsapp', 'viber', 'telegram', 'messenger',
  'facebook', 'instagram', 'tiktok', 'linkedin', 'google', 'apple', 'meta', 'amazon',
  'microsoft', 'openai', 'gemini', 'claude', 'gpt', 'hubspot', 'salesforce', 'zendesk',
  'excel', 'sheets', 'airtable', 'quickbooks', 'xero', 'uber', 'lyft', 'grab', 'doordash',
  // Pricing, plan & feature comparisons
  'monthly', 'annual', 'annually', 'yearly', 'weekly', 'daily', 'quarterly', 'free', 'paid',
  'pro', 'basic', 'starter', 'premium', 'plus', 'tier', 'trial', 'direct', 'indirect',
  'organic', 'inbound', 'outbound', 'warm', 'cold', 'self-serve', 'sales', 'manual',
  'automated', 'hybrid', 'remote', 'onsite', 'online', 'offline', 'public', 'private',
  'solo', 'team', 'freelance', 'in-house', 'variant', 'control', 'baseline', 'option',
  'plan', 'model', 'native', 'cross-platform', 'cash', 'card', 'credit', 'debit',
  'instant', 'scheduled', 'subscription', 'one-time', 'per-seat', 'per-use',
])

const KNOWN_GEO_TERMS = new Set([
  'nyc', 'new york', 'manhattan', 'brooklyn', 'queens', 'bronx', 'sf', 'san francisco',
  'bay area', 'los angeles', 'la', 'chicago', 'boston', 'miami', 'austin', 'denver',
  'seattle', 'atlanta', 'dallas', 'houston', 'phoenix', 'portland', 'washington', 'dc',
  'london', 'manchester', 'bristol', 'birmingham', 'edinburgh', 'glasgow', 'leeds', 'uk',
  'paris', 'berlin', 'munich', 'hamburg', 'amsterdam', 'madrid', 'barcelona', 'milan',
  'rome', 'dublin', 'zurich', 'stockholm', 'lisbon', 'toronto', 'vancouver', 'montreal',
  'sydney', 'melbourne', 'brisbane', 'auckland', 'singapore', 'orchard', 'tampines',
  'jurong', 'woodlands', 'manila', 'metro manila', 'makati', 'bgc', 'ortigas', 'cebu',
  'davao', 'taguig', 'pasig', 'quezon city', 'alabang', 'tokyo', 'osaka', 'shibuya',
  'shinjuku', 'seoul', 'gangnam', 'taipei', 'hong kong', 'shanghai', 'beijing', 'shenzhen',
  'jakarta', 'bali', 'surabaya', 'bangkok', 'chiang mai', 'kuala lumpur', 'penang',
  'ho chi minh', 'hanoi', 'mumbai', 'bangalore', 'bengaluru', 'delhi', 'hyderabad',
  'pune', 'chennai', 'dubai', 'abu dhabi', 'riyadh', 'sao paulo', 'mexico city',
  'us', 'usa', 'canada', 'europe', 'apac', 'sea', 'southeast asia', 'latam', 'india',
  'philippines', 'indonesia', 'thailand', 'vietnam', 'malaysia', 'japan', 'korea',
  'australia', 'germany', 'france', 'spain', 'italy', 'netherlands', 'brazil', 'mexico',
])

const LOCATION_VS_CONTEXT_RX =
  /\b(?:in|across|between|cities|corridors?|districts?|neighborhoods?|boroughs?|suburbs?|regions?|markets?|zones?|areas?|locations?|launch(?:ing)?\s+(?:in|across)|expand(?:ing)?\s+(?:to|in|into)|compare\s+(?:cities|markets|regions|corridors?|districts?|locations?|neighborhoods?))\b[:\s-]*$/i

/**
 * T15: Domain- & geography-agnostic corridor/location list extractor (works globally: NYC, London,
 * Singapore, Manila, Tokyo, etc. — no hardcoded 12-city SEA list).
 */
export function extractCustomLocationsFromText(text: string): string[] {
  // Strip URLs before location parsing so path segments like https://100xvc.io/OS/CIC/askjojo/ never leak into customLocations
  const src = String(text || '')
    .replace(/https?:\/\/[^\s<>)"']+/gi, ' ')
    .replace(/\bwww\.[^\s<>)"']+/gi, ' ')
  if (!src.trim()) return []
  const candidates: string[] = []
  const isBlockedCandidate = (cleaned: string): boolean => {
    const low = cleaned.toLowerCase()
    if (LOCATION_STOPWORDS.has(low) || NON_LOCATION_TERMS.has(low)) return true
    const words = low.split(/\s+/)
    if (words.every((w) => LOCATION_STOPWORDS.has(w) || NON_LOCATION_TERMS.has(w))) return true
    if (words.some((w) => NON_LOCATION_TERMS.has(w))) return true
    return false
  }
  const pushItem = (raw: string) => {
    const cleaned = raw
      .replace(/^(?:and|or|vs\.?|versus|in|across|for|between|comparing|breakdown(?:s)?\s+(?:for|of|across|by)|corridors?|districts?|cities|neighborhoods?|markets?|regions?|zones?)\s+/i, '')
      .replace(/\s+(?:corridors?|districts?|cities|neighborhoods?|markets?|regions?|zones?|areas?|households?|users?|customers?|breakdown(?:s)?)$/i, '')
      .replace(/^[\s:;()[\]"'-]+|[\s:;()[\]"'.,!?-]+$/g, '')
      .trim()
    if (cleaned.length < 2 || cleaned.length > 42) return
    if (/\d{3,}/.test(cleaned)) return
    const words = cleaned.split(/\s+/)
    if (words.length > 4) return
    if (isBlockedCandidate(cleaned)) return
    // Must contain at least one capitalized proper-noun word or uppercase acronym (e.g. BGC, NYC, UK, HDB)
    if (!words.some((w) => /^[A-Z][a-zA-Z'-]+$/.test(w) || /^[A-Z]{2,5}$/.test(w))) return
    if (!candidates.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
      candidates.push(cleaned)
    }
  }

  // Pattern 1: explicit multi-location clauses ("across Austin, Denver, and Seattle" / "corridors: BGC, Makati, Ortigas")
  const clauseRx = /\b(?:across|between|in|corridors?|districts?|cities|neighborhoods?|boroughs?|suburbs?|regions?|markets?|zones?)[:\s]+([A-Z][A-Za-z0-9'\s,&/.-]{3,140}?)(?=[.;\n]|$|\b(?:over|with|for|using|at\s+\$|and\s+(?:include|compare|written|track|show))\b)/g
  let m: RegExpExecArray | null
  while ((m = clauseRx.exec(src)) !== null) {
    const seg = m[1]
    if (!/[,/&]|\band\b|\bvs\.?\b/i.test(seg)) continue
    const parts = seg.split(/\s*(?:,|\/|&|\band\b|\bvs\.?\b)\s*/i)
    if (parts.length >= 2) {
      const beforeCount = candidates.length
      const matchedItems: string[] = []
      for (const p of parts) {
        const prevLen = candidates.length
        pushItem(p)
        if (candidates.length > prevLen) matchedItems.push(candidates[candidates.length - 1])
      }
      // If an "in ..." clause yielded only 1 non-blocked item (e.g. mixed industry noise), roll it back
      if (matchedItems.length < 2 && beforeCount === 0) {
        candidates.length = 0
      }
    }
  }

  // Pattern 2: explicit "X vs Y" proper-noun place comparisons (requires location context or known geo name)
  if (candidates.length < 2) {
    const vsRx = /\b([A-Z][a-zA-Z]{1,}(?:\s+[A-Z][a-zA-Z]{2,})?)\s+(?:vs\.?|versus)\s+([A-Z][a-zA-Z]{1,}(?:\s+[A-Z][a-zA-Z]{2,})?)\b/g
    while ((m = vsRx.exec(src)) !== null) {
      const left = m[1].trim()
      const right = m[2].trim()
      if (isBlockedCandidate(left) || isBlockedCandidate(right)) continue
      const prefix = src.slice(Math.max(0, m.index - 45), m.index)
      const hasGeoContext =
        LOCATION_VS_CONTEXT_RX.test(prefix) ||
        KNOWN_GEO_TERMS.has(left.toLowerCase()) ||
        KNOWN_GEO_TERMS.has(right.toLowerCase())
      if (!hasGeoContext) continue
      pushItem(left)
      pushItem(right)
    }
  }

  // Pattern 3: comma-separated list directly inside region field (e.g. "London, Manchester, Bristol")
  if (candidates.length < 2) {
    const firstChunk = src.split(';')[0] ?? ''
    if (firstChunk.includes(',') || firstChunk.includes('/')) {
      const parts = firstChunk.split(/\s*(?:,|\/|\band\b)\s*/i)
      if (parts.length >= 2) {
        for (const p of parts) pushItem(p)
      }
    }
  }

  return candidates.length >= 2 ? candidates.slice(0, 10) : []
}

export function getMissingSections(state: IntakeState): IntakeSectionDef[] {
  return INTAKE_SECTIONS.filter((s) => state.sections[s.key] === 'missing')
}

const REVENUE_STREAM_PATTERNS: Record<RevenueStream, RegExp> = {
  subscription: /\bsubscription\b/i,
  commission: /\bcommission\b|\btake[ -]?rate\b/i,
  per_use: /\bper[ -](?:use|visit|booking|order|job|transaction)\b/i,
  per_seat: /\bper[ -]seat\b|\/seat\b/i,
  one_time: /\bone[ -]time\b/i,
  freemium: /\bfreemium\b/i,
}

function detectRevenueStreams(text: string): IntakeState['revenueChoice'] {
  if (/\b(?:a\/b|variant|vs\.?|versus|compare)\b/i.test(text)) return undefined
  const streams: NonNullable<IntakeState['revenueChoice']>['streams'] = {}
  for (const clause of text.split(/\s*\+\s*|\s+(?:plus|as well as|on top of|alongside|and)\s+|;\s*/i)) {
    const matches = (Object.keys(REVENUE_STREAM_PATTERNS) as RevenueStream[]).filter(model => REVENUE_STREAM_PATTERNS[model].test(clause))
    // A per-seat subscription is a single stream.
    if (matches.includes('per_seat') || matches.includes('freemium')) {
      const index = matches.indexOf('subscription')
      if (index >= 0) matches.splice(index, 1)
    }
    if (matches.includes('commission') && matches.includes('per_use')) matches.splice(matches.indexOf('per_use'), 1)
    for (const model of matches) streams[model] = streams[model] ? `${streams[model]}; ${clause}` : clause
  }
  return Object.keys(streams).length > 1 ? { streams } : undefined
}

export function revenueClarification(state: IntakeState): string | undefined {
  if (!state.revenueChoice) return undefined
  const options = Object.keys(state.revenueChoice.streams).map(model => `“Model ${model.replace('_', '-')} only”`)
  return `**4. Market & Pricing:** Which revenue stream should this run model? The engine calculates one billing model per scenario, not combined revenue. Reply ${options.join(' or ')}, or use \`/nopricing\` to compare adoption without monetization.`
}

export function adaptiveIntakeQuestion(d: CrucibleBriefDraft): string {
  if (d.mode === 'change' || d.mode === 'existing_initiative') return 'What happens today, and what outcome would justify making this change? Share a current measured result if you have one.'
  if (d.kind === 'marketplace') return 'How many providers will be ready on day one, and how many orders can they handle on a busy day? If you already gave supply details, what is the biggest remaining bottleneck?'
  if (d.kind === 'business') return 'Who uses it day to day, who signs off on the purchase, and how long does approval normally take?'
  if (d.kind === 'education') return 'Who decides to enroll or pay, and what would make learners return or finish?'
  if (d.kind === 'service') return 'What could prevent the first customers from receiving the service as promised?'
  return 'What is the one assumption that could change your decision to launch or pilot this idea?'
}

/**
 * Deterministic regex/heuristic intake extractor used as fast baseline & offline fallback.
 */
export function heuristicExtractIntake(message: string, state: IntakeState, answeringFollowUp = getMissingSections(state)[0]?.key === 'followups', answeringName = false): LocalIntakeExtraction {
  const lower = message.toLowerCase()
  const firstMissing = getMissingSections(state)[0]?.key
  const captured: IntakeSectionKey[] = []
  const defaulted: IntakeSectionKey[] = []
  const updates: IntakeExtraction['updates'] = {}
  const assumedInputs: NonNullable<LocalIntakeExtraction['assumedInputs']> = []
  const notApplicableInputs: NonNullable<LocalIntakeExtraction['notApplicableInputs']> = []
  const noPricing = /^exclude pricing and monetization for this run$/i.test(message.trim())
  const newRevenueChoice = detectRevenueStreams(message)
  const pending = state.revenueChoice
  const stream = pending && (Object.keys(pending.streams) as RevenueStream[]).find(model => new RegExp(`^(?:model\\s+)?${model.replace('_', '[-_ ]')}(?:\\s+only)?[.!]?$`, 'i').test(message.trim()))
  if (pending && stream && !newRevenueChoice) {
    const clause = pending.streams[stream]!
    const selected = heuristicExtractIntake(clause, { ...state, revenueChoice: undefined }, false)
    const keys = ['priceAmount', 'pricingPeriod', 'takeRate', 'orderValue', 'perMonth', 'feePaidBy', 'seats', 'freeKind', 'trialDays', 'currency'] as const
    const chosenPricing = { ...Object.fromEntries(keys.filter(key => selected.updates[key] !== undefined).map(key => [key, selected.updates[key]])), pricingModel: stream } as IntakeExtraction['updates']
    chosenPricing.priceAmount ??= 0
    return {
      capturedSections: ['marketPricing'], defaultedNaSections: [], userConfirmedLaunch: false,
      updates: chosenPricing,
      assumedInputs: selected.updates.priceAmount === undefined ? ['priceAmount'] : [],
      revenueChoice: null,
      revenueScope: `Modeling ${stream.replace('_', '-')} only. Other stated revenue streams are excluded.`,
    }
  }
  const unmodeledFunding = [
    /\b(?:grants?|grant-funded|donations?|charitable funding)\b/i.test(message) ? 'grant funding or donations' : '',
    /\b(?:ad[- ]funded|ad[- ]supported|ad revenue|advertising revenue|sponsorship revenue|funded by (?:ads|advertising)|moneti[sz]e\w* with ads)\b/i.test(message) ? 'advertising or sponsorship revenue' : '',
  ].filter(Boolean)
  if (noPricing) {
    updates.specialRequests = [state.draft.specialRequests, message.trim()].filter(s => s && s !== 'none').join('; ')
    captured.push('marketPricing')
  }

  // Explicit natural-language "use (best/realistic/smart/your) defaults / NA / skip the rest"
  if ((!DEFAULTS_ONLY_RX.test(message.trim()) || hasIdeaInput(state.draft) || state.sections.brief === 'captured') && (
    /\b(?:use|apply|go\s+with|pick|fill(?:\s+in)?\s+with|stick\s+with)\s+(?:the\s+|your\s+|my\s+)?(?:best\s+|realistic\s+|smart\s+|sensible\s+|reasonable\s+|standard\s+|recommended\s+)?defaults?\b/i.test(message) ||
    /\b(?:defaults?\s+(?:for\s+)?(?:the\s+rest|everything|remaining|all|missing)|(?:na|n\/a|skip)\s+(?:for\s+)?(?:the\s+rest|remaining|missing)|default\s+the\s+rest|auto[\s-]*fill\s+defaults?)\b/i.test(message)
  )) {
    for (const sec of getMissingSections(state)) {
      defaulted.push(sec.key)
    }
  }

  // URL extraction + optional Customer-Eyes Live Flow Walk opt-in
  const modeCode = /^(?:it is (?:an? )?)?(new_startup|new_product|existing_initiative|change)(?:[.!?]|\s*,\s*no url[.!?]?)?$/i.exec(message.trim())
  if (modeCode) {
    updates.mode = modeCode[1].toLowerCase() as CrucibleBriefDraft['mode']
    captured.push('context')
  }
  const website = extractIntakeWebsite(message)
  if (website) {
    updates.websiteUrl = website
    captured.push('context')
  }
  if (/\b(?:walk\s+(?:my|the)\s+(?:live\s+)?(?:site|website|app|prototype|flow)|try\s+clicking\s+through|click\s+through\s+(?:my|the)\s+(?:site|prototype|flow))\b/i.test(lower)) {
    updates.walkLiveFlow = true
    captured.push('context')
  }
  if (/\b(new startup|new product|existing initiative|existing business|prototype|live product|test\s+(?:a|this)\s+change|what[\s-]if\s+change)\b/i.test(lower)) {
    if (lower.includes('test a change') || lower.includes('test this change') || lower.includes('what-if') || lower.includes('what if we change')) updates.mode = 'change'
    else if (lower.includes('new product')) updates.mode = 'new_product'
    else if (lower.includes('existing')) updates.mode = 'existing_initiative'
    else updates.mode = 'new_startup'
    if (lower.includes('prototype')) updates.simulationFrame = 'prototype_as_is'
    captured.push('context')
  }

  // Brief (clean adaptive naming using websiteSnapshot + prefix stripping & word-boundary truncation!)
  const explicitIdeaName = extractExplicitIdeaName(message, answeringName && !website)
  if (explicitIdeaName) updates.ideaName = explicitIdeaName
  const briefText = message.trim().replace(STUDY_STARTER_RX, '')
  if (!modeCode && explicitIdeaName !== briefText && briefText.length > 15 && !isNonIdeaInput(briefText) && (state.sections.brief === 'missing' || isNoisyIdeaName(state.draft.ideaName))) {
    const cleanOffer = deriveCleanCoreOffer(briefText, state.draft.websiteSnapshot, 500)
    if (!state.draft.ideaName || isNoisyIdeaName(state.draft.ideaName)) {
      if (!explicitIdeaName && !website && !state.draft.websiteUrl) {
        updates.ideaName = deriveCleanIdeaName(cleanOffer || message)
        assumedInputs.push('ideaName')
      }
      if ((!state.draft.coreOffer || isNonIdeaInput(state.draft.coreOffer.trim())) && cleanOffer) updates.coreOffer = cleanOffer
    } else if (!state.draft.coreOffer && cleanOffer) {
      updates.coreOffer = cleanOffer
    }
    const extractedTarget = extractTargetUsersFromText(message, state.draft.websiteSnapshot)
    const extractedWorkaround = extractWorkaroundFromText(message, state.draft.websiteSnapshot)
    if (
      extractedTarget ||
      extractedWorkaround ||
      /\b(workaround|instead|currently|today they|target|users|customers|households|homeowners|smbs|developers|teams|clinics|parents|students|businesses)\b/i.test(lower)
    ) {
      if (!state.draft.targetUsers) {
        updates.targetUsers = extractedTarget || 'Target buyers in the launch market'
        if (!extractedTarget) assumedInputs.push('targetUsers')
      }
      if (!state.draft.currentWorkaround) {
        updates.currentWorkaround = extractedWorkaround || 'Existing manual or incumbent alternatives'
        if (!extractedWorkaround) assumedInputs.push('currentWorkaround')
      }
      captured.push('brief')
    }
  }

  // Geography + global custom locations
  const geoFallbackRx = /\b(singapore|metro\s+manila|manila|makati|bgc|cebu|davao|philippines|united\s+states|usa|united\s+kingdom|uk|london|manchester|india|mumbai|bangalore|bengaluru|delhi|global|apac|southeast\s+asia|indonesia|jakarta|bali|thailand|bangkok|vietnam|ho\s+chi\s+minh|hanoi|malaysia|kuala\s+lumpur|japan|tokyo|south\s+korea|seoul|new\s+york|nyc|san\s+francisco|sf|bay\s+area|austin|seattle|europe|germany|berlin|france|paris|spain|italy|netherlands|amsterdam|ireland|switzerland|zurich|sweden|stockholm|canada|toronto|vancouver|australia|sydney|melbourne|new\s+zealand|auckland|brazil|sao\s+paulo|mexico|uae|dubai|saudi\s+arabia|riyadh|nigeria|lagos|kenya|nairobi|south\s+africa|hong\s+kong|taiwan|taipei)\b/i
  const geoText = message.replace(/\b(?:US|S|NZ|HK|NT|AU?|CA?|MX|R)\$/gi, '$')
  const inAcrossGeoMatch = /\b(?:in|across)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2})\b/.exec(geoText)
  const forGeoMatch = /\bfor\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2})\b/.exec(message)
  const geoFallbackMatch = geoFallbackRx.exec(geoText) ?? /\b(worldwide|international)\b/i.exec(geoText)
  const place = inAcrossGeoMatch?.[1]
  const resolvedRegion =
    (place && !SUPPORTED_CURRENCIES.has(place.toUpperCase()) ? place : null) ??
    geoFallbackMatch?.[0] ??
    (forGeoMatch && (inferCurrencyFromRegion(forGeoMatch[1]) || KNOWN_GEO_TERMS.has(forGeoMatch[1].toLowerCase())) ? forGeoMatch[1] : null)
  if (resolvedRegion) {
    updates.region = resolvedRegion
    if (/\b(?:nationwide|countrywide|nation-wide|nationally)\b|\b(?:whole|entire) country\b/i.test(message)) updates.geographyScope = 'country'
    captured.push('geography')
  }
  const multiLocs = extractCustomLocationsFromText(message)
  if (resolvedRegion && /\b(?:also\s+(?:add|expand|include)|expand(?:ing)?\s+(?:to|into)|in addition to)\b/i.test(message) && state.draft.region) {
    const previous = state.draft.customLocations ?? [state.draft.region]
    updates.customLocations = Array.from(new Set([...previous, ...(multiLocs.length ? multiLocs : [resolvedRegion])]))
    updates.region = state.draft.region
  } else if (multiLocs.length >= 2) {
    updates.customLocations = multiLocs
  } else if (resolvedRegion && state.draft.customLocations?.length && /\b(?:only|solely|exclusively)\b/i.test(message)) {
    updates.customLocations = []
  }

  // Pricing & Market (T2: capture period, commission takeRate/orderValue/feePaidBy, trialDays, seats, supply)
  const proposedTerms = /\b(?:proposed price\s*(?:is|:|=)|(?:test|make|model)\s+(?:a\s+)?(?:price\s+)?change\s+to|change\s+(?:the\s+)?price\s+to|new price\s*(?:is|:|=))\s*([^!\n;]+)/i.exec(message)?.[1]
  const findMoney = (text: string) => /(?:USD|SGD|PHP|EUR|GBP|INR|AUD|NZD|CAD|JPY|KRW|MYR|IDR|THB|VND|CHF|SEK|BRL|MXN|AED|SAR|NGN|KES|ZAR|HKD|TWD|CNY|US\$|S\$|A\$|C\$|NZ\$|HK\$|NT\$|R\$|MX\$|\$|₱|€|£|₹|¥|₩|฿|₫|₦)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i.exec(text)
    ?? new RegExp(`\\b(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(?:${Array.from(SUPPORTED_CURRENCIES).join('|')})\\b`, 'i').exec(text)
  const fundingPresent = unmodeledFunding.length > 0
  const fundingClause = /\b(?:grants?|donations?|ad[- ]funded|ad revenue|advertising revenue|sponsorship revenue|funded by)\b/i
  const paidClause = /\b(?:we charge|priced at|customer price|users pay|subscription|commission|per[ -](?:seat|use|visit|order)|one[ -]time|paid tier)\b/i
  const priceText = fundingPresent
    ? (message.split(/\.(?=\s)|;|,\s+|\s+(?:plus|and)\s+/i).find(clause => !fundingClause.test(clause) && paidClause.test(clause) && findMoney(clause)) ?? '')
    : message
  const proposedMoney = proposedTerms ? findMoney(proposedTerms) : null
  const moneyMatch = proposedMoney ?? findMoney(priceText)
  const explicitCurrency = extractExplicitCurrencyFromText(proposedMoney ? proposedTerms! : priceText)
  if (explicitCurrency) {
    updates.currency = explicitCurrency
  }
  const rawTakeRateMatch =
    /(\d+(?:\.\d+)?)\s*%\s*(?:commission|take[\s-]*rate|platform\s+fee|marketplace\s+fee|transaction\s+fee|booking\s+fee|fee\b(?!\s+(?:for|on)\s+(?:late|cancel|no[\s-]*show|delivery|shipping|refund|restock)))/i.exec(message)
    ?? /(?:commission|take[\s-]*rate|platform\s+fee)\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*%/i.exec(message)
  const takeRateMatch =
    rawTakeRateMatch &&
    !/\b(?:cancellation|cancel|late|delivery|shipping|no[\s-]*show|restocking|penalty|overdraft|processing|card)\s+fee\b/i.test(
      message.slice(Math.max(0, rawTakeRateMatch.index - 25), rawTakeRateMatch.index + rawTakeRateMatch[0].length + 25),
    )
      ? rawTakeRateMatch
      : null
  const trialMatch = /(\d{1,3})\s*-?\s*day\s*(?:free\s*)?trial/i.exec(message)
  const hasVenueSeatContext =
    /\b\d{1,4}\s*seats?\s+(?:restaurant|cafe|bistro|diner|bar|lounge|cinema|theat(?:er|re)|stadium|venue|bus|van|car|shuttle|flight|auditorium|classroom|hall)\b/i.test(message) ||
    /\b(?:restaurant|cafe|bistro|diner|bar|lounge|cinema|theat(?:er|re)|stadium|venue|bus|van|shuttle|auditorium)\b[^.!?\n]{0,25}\b\d{1,4}\s*seats?\b/i.test(message)
  const hasSeatPricingContext =
    !hasVenueSeatContext &&
    /\b(per[\s-]*seat|\/seat|seat\s+licen[cs]e|licen[cs]ed?\s+seats?|user\s+seats?|team\s+seats?|priced?\s+(?:per\s+)?seat|seats?\s+(?:at|for)\s*(?:USD|SGD|PHP|EUR|GBP|INR|\$|₱|€|£|₹)|(?:USD|SGD|PHP|EUR|GBP|INR|\$|₱|€|£|₹)\s*\d+[^.!?\n]{0,30}\b\d{1,4}\s*seats?\b|\b\d{1,4}\s*seats?\b[^.!?\n]{0,20}\b(?:annual|monthly|\/mo|\/yr|per\s+month|per\s+year|plan|tier|licen[cs]e|subscription)\b)/i.test(message)
  const seatsMatch = hasSeatPricingContext ? /(\d{1,4})\s*(?:(?:user|team|licen[cs]ed?)\s+)?seats?\b/i.exec(message) : null
  const annualMatch = /\b(per\s+year|\/yr|\/year|yearly|annual(?:ly)?)\b/i.test(lower)
  const freeTrialMention = /\bfree\s+trial\b/i.test(lower)
  const mentionsTrial = Boolean(trialMatch || freeTrialMention)

  const existingModel = state.draft.coding.pricing.model
  const hasCapturedPricing = state.sections.marketPricing === 'captured'
  const hasCapturedSpecializedModel =
    hasCapturedPricing &&
    existingModel !== 'subscription' &&
    existingModel !== 'free'
  const isWorkaroundSpendContext =
    /\b(?:current(?:ly)?\s+(?:spend|pay|paying|cost)|workaround\s+(?:spend|cost|costs|is)|today\s+(?:they\s+)?(?:spend|pay)|spend(?:ing)?\s+(?:about\s+|around\s+|roughly\s+)?(?:USD|SGD|PHP|EUR|GBP|INR|AUD|CAD|\$|₱|€|£|₹)|existing\s+(?:spend|budget|agency|tool|setup)|on\s+(?:incumbents?|agencies|competitors?|workarounds?))\b/i.test(message)
  const mentionsExplicitPricing =
    /\b(?:we\s+charge|charge\s+(?:a\s+)?|priced?\s+at|pricing\s+is|our\s+price|subscription|commission|take[\s-]*rate|per[\s-]*seat|per[\s-]*use|one[\s-]*time|freemium|free\s+trial|order\s+value|aov)\b/i.test(lower)

  const demand = /\b(\d+(?:,\d{3})*)\s+(?:daily\s+(?:orders|bookings|jobs|requests)|(?:orders|bookings|jobs|requests)\s+(?:per day|daily))\s+at full adoption\b/i.exec(message)
  const buyerText = (demand ? message.replace(demand[0], '').toLowerCase() : lower)
    .replace(/(?:[a-z]{3}\s*|[$£€])\d[\d,.]*\s*(?:monthly|weekly|daily|per\s+(?:month|week|day)|\/(?:month|week|day))\b/gi, ' ')
  const explicitBuyer = /^(?:(?:buyer|payer)\s*[:=]\s*)?(consumer|smb|enterprise|developer)[.!]?$/i.exec(message.trim())
  if (explicitBuyer) updates.buyer = explicitBuyer[1].toLowerCase() as CrucibleBriefDraft['coding']['buyer']
  if (moneyMatch || takeRateMatch || trialMatch || /\b(free|freemium|subscription|commission|per[\s-]*seat|per[\s-]*use|one[\s-]*time|monthly|daily|weekly|rarely|consumer|smb|enterprise|developer)\b/i.test(buyerText)) {
    const workaroundSpendOnly = Boolean(moneyMatch) && !proposedMoney && isWorkaroundSpendContext && !mentionsExplicitPricing
    if (!workaroundSpendOnly) {
      if (lower.includes('commission') || takeRateMatch) updates.pricingModel = 'commission'
      else if (lower.includes('freemium')) updates.pricingModel = 'freemium'
      else if (/\bper[\s-]*seat\b|\/seat\b/i.test(lower) || seatsMatch) updates.pricingModel = 'per_seat'
      else if (/\bper[\s-]*use\b/i.test(lower) || /\bper[\s-]*(?:booking|visit|order|job|transaction)\b/i.test(lower)) updates.pricingModel = 'per_use'
      else if (/\bone[\s-]*time\b/i.test(lower)) updates.pricingModel = 'one_time'
      else if (mentionsTrial) {
        // A trial is a term of a paid plan, not a replacement for its billing model.
        if (lower.includes('subscription')) updates.pricingModel = 'subscription'
        else if (!hasCapturedPricing || !hasBillablePricing(state.draft)) updates.pricingModel = 'freemium'
      } else if (/\bfree\b/i.test(lower) && !moneyMatch) updates.pricingModel = 'free'
      else if (lower.includes('subscription')) updates.pricingModel = 'subscription'
      else if (moneyMatch && !hasCapturedSpecializedModel) updates.pricingModel = 'subscription'
    }

    if (moneyMatch) {
      const amt = Number(moneyMatch[1].replace(/,/g, ''))
      if (workaroundSpendOnly || (!proposedMoney && hasCapturedSpecializedModel && !updates.pricingModel && !mentionsExplicitPricing)) {
        updates.currentSpend = amt
      } else {
        updates.priceAmount = amt
        if (updates.pricingModel === 'commission') updates.orderValue = amt
      }
    }
    if (takeRateMatch) updates.takeRate = Math.min(100, Math.max(0, Number(takeRateMatch[1])))
    const billingText = proposedMoney ? proposedTerms! : lower
    if (proposedMoney ? /\b(?:per\s+year|yearly|annual(?:ly)?)\b|\/y(?:ea)?r\b/i.test(billingText) : annualMatch) updates.pricingPeriod = 'year'
    else if (moneyMatch && !workaroundSpendOnly && /(?:\/mo(?:nth)?|per month|monthly)\b/i.test(billingText)) updates.pricingPeriod = 'month'
    if (trialMatch) {
      updates.trialDays = Math.min(365, Math.max(1, Number(trialMatch[1])))
    }
    if (mentionsTrial) {
      updates.freeKind = 'trial'
    } else if (updates.pricingModel === 'freemium') {
      updates.freeKind = 'tier'
    }
    if (seatsMatch) updates.seats = Math.min(100000, Math.max(1, Number(seatsMatch[1])))
    if (updates.pricingModel === 'commission') {
      if (/\b(?:buyer|customer)\s*(?:pays|paid)\b|\bpaid\s+by\s+(?:the\s+)?(?:buyer|customer)\b/i.test(lower)) updates.feePaidBy = 'buyer'
      else if (/\b(?:provider|seller|merchant|cleaner|driver|partner)\s*(?:pays|paid|commission)\b|\bpaid\s+by\s+(?:the\s+)?(?:provider|seller|merchant|cleaner|driver|partner)\b/i.test(lower)) updates.feePaidBy = 'provider'
    }

    if (/\bsmbs?\b/.test(lower)) updates.buyer = 'smb'
    else if (/\benterprises?\b/.test(lower)) updates.buyer = 'enterprise'
    else if (/\bdevelopers?\b/.test(lower)) updates.buyer = 'developer'

    if (buyerText.includes('daily')) updates.frequency = 'daily'
    else if (buyerText.includes('monthly')) updates.frequency = 'monthly'
    else if (buyerText.includes('rarely')) updates.frequency = 'rarely'
    else if (buyerText.includes('weekly')) updates.frequency = 'weekly'
    captured.push('marketPricing')
  }

  // Two-sided supply extraction (e.g., "need 50 cleaners, starting with 10")
  const supplyNeededMatch = /\b(?:need(?:s|ed)?|require(?:s|d)?)\s+(\d{1,5})\s+(?:vetted\s+|active\s+|local\s+)?(?:providers?|cleaners?|techs?|technicians?|drivers?|sellers?|merchants?|vendors?|tutors?|sitters?|hosts?|contractors?|workers?|partners?)\b/i.exec(message)
  if (supplyNeededMatch) {
    const needed = Math.max(1, Number(supplyNeededMatch[1]))
    const atStartMatch =
      /\b(?:already\s+)?(?:have|signed|recruited|lined\s+up)\s+(\d{1,5})\s+(?:(?:vetted|active|local|signed|ready|initial|committed)\s+)?(?:providers?|cleaners?|techs?|technicians?|drivers?|sellers?|merchants?|vendors?|tutors?|sitters?|hosts?|contractors?|workers?|partners?|supply|onboarded|ready|signed|vetted)\b/i.exec(message)
      ?? /\b(?:start(?:ing)?\s+with|seed(?:ed|ing)?\s+with|onboarded)\s+(\d{1,5})\b(?!\s*(?:customers?|users?|buyers?|subscribers?|households?|clients?|days?|weeks?|months?|years?|cities|seats|%|percent))/i.exec(message)
    const priorSupply = state.draft.coding.supply
    const atStart = atStartMatch ? Math.min(needed * 3, Number(atStartMatch[1])) : priorSupply?.atStart ?? Math.round(needed * 0.25)
    const readiness: 'keen' | 'some' | 'hard' =
      /\b(?:hard|difficult|scarce|tough)\s+(?:to\s+)?(?:recruit|onboard|supply)/i.test(lower) ? 'hard'
      : /\b(?:keen|eager|ready|easy)\s+(?:to\s+)?(?:join|onboard|supply)/i.test(lower) ? 'keen' : priorSupply?.readiness ?? 'some'
    updates.supply = { needed, atStart, readiness }
    if (!atStartMatch && !priorSupply && !state.inputSources?.supply) assumedInputs.push('supply')
    captured.push('gtmFriction')
  }

  // Distinguish usage per buyer from the total demand used for SLA capacity.
  const usage = /\b(\d+(?:\.\d+)?)\s+(?:uses|bookings|orders|visits)\s+(?:per\s+buyer\s+)?(?:per\s+|a\s+|\/)month\b/i.exec(message)
  if (usage && Number(usage[1]) <= 10000) updates.perMonth = Number(usage[1])
  const supply = updates.supply ?? state.draft.coding.supply
  if (demand && supply) {
    const dailyDemandAtFullAdoption = Number(demand[1].replace(/,/g, ''))
    if (Number.isSafeInteger(dailyDemandAtFullAdoption) && dailyDemandAtFullAdoption > 0) {
      updates.supply = { ...supply, dailyDemandAtFullAdoption }
    }
  }

  // GTM & Friction
  const paidChannel = /\bpaid[ -](?:ads?|advertising|acquisition|search|social|marketing|traffic|media|campaigns?|channel)\b|\bchannel\s*(?:is|:|=)?\s*paid\b|^paid[.!]?$/i.test(lower.trim())
  if (paidChannel || /\b(warm|community|referral|sales|switching|trust|home|money|children|health|data|supply|marketplace)\b/i.test(lower)) {
    if (lower.includes('community')) updates.channel = 'community'
    else if (lower.includes('warm') || lower.includes('referral')) updates.channel = 'warm'
    else if (paidChannel) updates.channel = 'paid'
    else if (lower.includes('sales')) updates.channel = 'sales'
    if (lower.includes('hard to switch') || lower.includes('hard switching')) updates.switching = 'hard'
    else if (lower.includes('easy to switch') || lower.includes('easy switching')) updates.switching = 'easy'
    const tk: Array<'money' | 'home' | 'children' | 'health' | 'data'> = []
    if (lower.includes('money') || lower.includes('payment')) tk.push('money')
    if (lower.includes('home') || lower.includes('house')) tk.push('home')
    if (lower.includes('children') || lower.includes('kids')) tk.push('children')
    if (lower.includes('health') || lower.includes('medical')) tk.push('health')
    if (lower.includes('data') || lower.includes('privacy')) tk.push('data')
    if (tk.length > 0) updates.trustKinds = tk
    captured.push('gtmFriction')
  }

  // Viability
  if (/\b(pain|urgent|unit economics|margin|thin|competition|strong competitor|weak competitor|regulation|license|licence|subsidy)\b/i.test(lower)) {
    if (/\b(?:high pain|pain\s*(?:is\s+|[:=]\s*)?high|urgent)\b/.test(lower)) updates.pain = 'high'
    else if (/\b(?:low pain|pain\s*(?:is\s+|[:=]\s*)?low|mild)\b/.test(lower)) updates.pain = 'low'
    else if (/\b(?:medium pain|pain\s*(?:is\s+|[:=]\s*)?medium)\b/.test(lower)) updates.pain = 'medium'
    if (lower.includes('good margin') || lower.includes('covers the cost') || lower.includes('good unit')) updates.unitEconomics = 'good'
    else if (lower.includes('thin')) updates.unitEconomics = 'thin'
    if (lower.includes('strong comp')) updates.competition = 'strong'
    else if (lower.includes('no comp')) updates.competition = 'none'
    if (lower.includes('heavy reg') || lower.includes('licen')) updates.regulation = 'heavy'
    else if (lower.includes('some reg') || lower.includes('permit')) updates.regulation = 'some'
    if (lower.includes('subsidy')) updates.subsidy = !/\b(?:no subsidy|subsidy\s*[:=]\s*no)\b/.test(lower)
    captured.push('viability')
  }

  // Scale & Custom Total Population — supports BOTH "25k simulated customers" AND "25,000 profiles/users/households" (up to 50,000!)
  const isStudyCount = (match: RegExpExecArray) => {
    if (/\b(?:simulated|synthetic|modeled|virtual|study|profiles?|cohort)\b/i.test(match[0])) return true
    const prefix = message.slice(Math.max(0, match.index - 90), match.index).split(/[.!?;\n]|,\s+/).at(-1) ?? ''
    if (/\b(?:have|has|had|serves?|served|currently|already|actual|existing|active|paying|real|reach|reached|signed up)\b/i.test(prefix)) return false
    return firstMissing === 'scaleCustomization' || /\b(?:simulate|run|test|sample|scale|model)\b/i.test(prefix)
  }
  const cohortMatch = [...message.matchAll(/\b(\d+(?:\.\d+)?\s*k|\d{1,2},\d{3}|\d{3,5})\s*(?:simulated|synthetic|modeled|total|virtual|study)?\s*(?:customers?|profiles?|cohort|people|persons|users?|households?|respondents?|buyers?|agents?|consumers?|visitors?)\b/gi)].find(isStudyCount)
  if (cohortMatch?.[1].toLowerCase().endsWith('k')) {
    const parsedN = Math.round(Number.parseFloat(cohortMatch[1]) * 1000)
    updates.profileSize = Math.min(50000, Math.max(100, parsedN))
    captured.push('scaleCustomization')
  } else if (cohortMatch) {
    const parsedN = Number(cohortMatch[1].replace(/,/g, ''))
    if (parsedN >= 400 || /\b(simulated|synthetic|profiles?|cohort|study|households?|respondents?)\b/i.test(cohortMatch[0])) {
      updates.profileSize = Math.min(50000, Math.max(100, parsedN))
      captured.push('scaleCustomization')
    }
  }
  const writtenMatch = /(\d{2,3})\s*(?:written|personas?|customer\s+stories|interactions?|stories)/i.exec(message)
  if (writtenMatch) {
    updates.writtenProfileCount = Math.min(200, Math.max(10, Number(writtenMatch[1])))
    captured.push('scaleCustomization')
  }

  // Custom Time Horizon (e.g., "60 days", "90-day simulation", "2 weeks", "3 months")
  const daysMatch = /\b(\d{1,3})\s*-?\s*days?\b(?!\s*(?:free\s*)?trial\b)/i.exec(message)
  const monthsMatch = /\b([1-6])\s*-?\s*months?\b/i.exec(message)
  if (daysMatch && /\b(simulat\w*|horizon|window|run|over|track|retention|test|for)\b/i.test(lower)) {
    updates.days = Math.min(180, Math.max(7, Number(daysMatch[1])))
  } else if (monthsMatch && /\b(simulat|horizon|window|run|over|track|retention)\b/i.test(lower)) {
    updates.days = Math.min(180, Math.max(14, Number(monthsMatch[1]) * 30))
  }

  // Adaptive A/B Test & Custom Experiment Detection (pricing, channel, UX/payment/trust/switching/free-tier)
  if (/\b(a\/b\s*test|ab\s*test|variant\s*b|vs\.?|versus|compare\s+.*\s+(?:against|with|to)|experiment\s+with)\b/i.test(lower)) {
    const abPrice = /(?:USD|SGD|PHP|EUR|GBP|INR|\$|₱|€|£|₹)?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:vs\.?|versus)\s*(?:USD|SGD|PHP|EUR|GBP|INR|\$|₱|€|£|₹)?\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i.exec(message)
    if (abPrice) {
      const pA = Number(abPrice[1].replace(/,/g, ''))
      const pB = Number(abPrice[2].replace(/,/g, ''))
      updates.simulationType = 'ab_test'
      updates.priceAmount = pA
      updates.abTest = {
        enabled: true,
        name: `Pricing A/B Test (${pA} vs ${pB})`,
        variantALabel: `Variant A (${pA})`,
        variantBLabel: `Variant B (${pB})`,
        variantBOverrides: {
          pricing: {
            model: pB <= 0 ? 'free' : (updates.pricingModel ?? state.draft.coding.pricing.model ?? 'subscription'),
            amount: pB,
          },
        },
      }
      captured.push('scaleCustomization')
    } else if (/\b(warm|community|paid|sales)\b.*\b(?:vs\.?|versus)\b.*\b(warm|community|paid|sales)\b/i.test(lower)) {
      const mCh = /\b(warm|community|paid|sales)\b.*\b(?:vs\.?|versus)\b.*\b(warm|community|paid|sales)\b/i.exec(lower)
      if (mCh) {
        const chA = mCh[1] as 'warm' | 'community' | 'paid' | 'sales'
        const chB = mCh[2] as 'warm' | 'community' | 'paid' | 'sales'
        updates.simulationType = 'ab_test'
        updates.channel = chA
        updates.abTest = {
          enabled: true,
          name: `Channel A/B Test (${chA} vs ${chB})`,
          variantALabel: `Variant A (${chA})`,
          variantBLabel: `Variant B (${chB})`,
          variantBOverrides: { channel: chB },
        }
        captured.push('scaleCustomization')
      }
    } else if (/\b(free\s*tier|freemium|no\s*trust|easy\s*switch|gcash|maya|viber|onboarding|instant|guarantee|cashless)\b/i.test(lower) && /\b(a\/b|ab\s*test|variant|vs\.?|versus|experiment)\b/i.test(lower)) {
      updates.simulationType = 'ab_test'
      const isFreeVar = /\b(free\s*tier|freemium)\b/i.test(lower)
      updates.abTest = {
        enabled: true,
        name: isFreeVar ? 'Free Entry Tier A/B Test' : 'Friction & Trust Reduction A/B Test',
        variantALabel: 'Variant A (Baseline)',
        variantBLabel: isFreeVar ? 'Variant B (Free Entry Tier)' : 'Variant B (Lower Friction + Added Proof)',
        variantBOverrides: isFreeVar
          ? { pricing: { model: 'free', amount: 0 } }
          : { switching: 'easy', trustKinds: [] },
      }
      captured.push('scaleCustomization')
    }
  }
  if (/\b(no special requests|default scale|standard scale)\b/i.test(lower) || (firstMissing === 'scaleCustomization' && /^none[.!]?$/i.test(message.trim()))) {
    updates.specialRequests = state.draft.specialRequests || 'none'
    captured.push('scaleCustomization')
  }

  if (answeringFollowUp && firstMissing === 'followups' && !defaulted.includes('followups') && !noPricing && !newRevenueChoice && !pending) {
    if (/^(?:none|skip|n\/?a|not applicable)[.!]?$/i.test(message.trim())) {
      defaulted.push('followups')
      notApplicableInputs.push('adaptiveNotes')
    }
    else if (message.trim().length > 3 && !message.trim().endsWith('?') && !isExplicitLaunchConfirmation(message)) {
      updates.adaptiveNotes = message.trim().slice(0, 400)
      captured.push('followups')
    }
  }

  if (newRevenueChoice || pending && !noPricing) {
    for (const key of ['pricingModel', 'priceAmount', 'pricingPeriod', 'takeRate', 'orderValue', 'perMonth', 'feePaidBy', 'seats', 'freeKind', 'trialDays', 'currency', 'abTest'] as const) delete updates[key]
  }

  const userConfirmedLaunch =
    state.readyForConfirmation &&
    isExplicitLaunchConfirmation(message)

  return {
    capturedSections: Array.from(new Set(captured)),
    defaultedNaSections: Array.from(new Set(defaulted)),
    updates,
    userConfirmedLaunch,
    assumedInputs,
    notApplicableInputs,
    ...(newRevenueChoice ? { revenueChoice: newRevenueChoice } : noPricing && pending ? { revenueChoice: null, revenueScope: 'Adoption only; all stated revenue streams are excluded.' } : {}),
    unmodeledFunding,
  }
}
