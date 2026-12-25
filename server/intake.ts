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
    pricing?: { model: 'subscription' | 'one_time' | 'commission' | 'per_use' | 'per_seat' | 'freemium' | 'free'; amount: number }
    channel?: 'unsure' | 'warm' | 'community' | 'paid' | 'sales'
    switching?: 'easy' | 'some' | 'hard'
    trustKinds?: Array<'money' | 'home' | 'children' | 'health' | 'data'>
    pain?: 'low' | 'medium' | 'high'
    frequency?: 'daily' | 'weekly' | 'monthly' | 'rarely'
    buyer?: 'consumer' | 'smb' | 'enterprise' | 'developer'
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
    supply?: { needed: number; atStart: number; readiness: 'keen' | 'some' | 'hard' } | null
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
  customLocations?: string[]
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
  urlPreviewSnippet?: string
  websiteSnapshot?: WebsiteInspectionSnapshot | null
  walkLiveFlow?: boolean
}

export interface IntakeState {
  sections: Record<IntakeSectionKey, SectionStatus>
  draft: CrucibleBriefDraft
  turnsCompleted: number
  readyForConfirmation: boolean
  confirmed: boolean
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
    priceAmount: z.number().optional(),
    currency: z.string().optional(),
    currentSpend: z.number().nullable().optional(),
    channel: z.enum(['unsure', 'warm', 'community', 'paid', 'sales']).optional(),
    switching: z.enum(['easy', 'some', 'hard']).optional(),
    trustKinds: z.array(z.enum(['money', 'home', 'children', 'health', 'data'])).optional(),
    pain: z.enum(['low', 'medium', 'high']).optional(),
    unitEconomics: z.enum(['good', 'thin', 'unknown']).optional(),
    competition: z.enum(['none', 'weak', 'strong']).optional(),
    regulation: z.enum(['none', 'some', 'heavy']).optional(),
    subsidy: z.boolean().optional(),
    kindSpecificNotes: z.string().optional(),
    adaptiveNotes: z.string().optional(),
    specialRequests: z.string().optional(),
    profileSize: z.number().int().min(100).max(50000).optional(),
    rulesProfiles: z.number().int().min(100).max(5000).optional(),
    writtenProfileCount: z.number().int().min(10).max(300).optional(),
    days: z.number().int().min(7).max(180).optional(),
    seed: z.number().int().optional(),
    simulationType: z.enum(['standard', 'website_teardown', 'ab_test', 'population_scale']).optional(),
    abTest: z.object({
      enabled: z.boolean().default(true),
      name: z.string(),
      variantALabel: z.string(),
      variantBLabel: z.string(),
      variantBOverrides: z.object({
        pricing: z.object({
          model: z.enum(['subscription', 'one_time', 'commission', 'per_use', 'per_seat', 'freemium', 'free']),
          amount: z.number(),
        }).optional(),
        channel: z.enum(['unsure', 'warm', 'community', 'paid', 'sales']).optional(),
        switching: z.enum(['easy', 'some', 'hard']).optional(),
        trustKinds: z.array(z.enum(['money', 'home', 'children', 'health', 'data'])).optional(),
        pain: z.enum(['low', 'medium', 'high']).optional(),
        frequency: z.enum(['daily', 'weekly', 'monthly', 'rarely']).optional(),
        buyer: z.enum(['consumer', 'smb', 'enterprise', 'developer']).optional(),
      }).default({}),
    }).nullable().optional(),
    customSegmentWeights: z.record(z.string(), z.number().positive()).nullable().optional(),
  }).default({}),
  userConfirmedLaunch: z.boolean().default(false),
})

export type IntakeExtraction = z.infer<typeof IntakeExtractionSchema>

const NOISY_IDEA_PREFIX_RX =
  /^(?:hey\s+tin[,!:\s-]*|hi\s+tin[,!:\s-]*|please\s+|can\s+(?:we|you)\s+|let'?s\s+)?(?:try\s+this\s+idea|test\s+this\s+idea|try\s+this|test\s+this|simulate\s+this\s+idea|simulate\s+this|simulate|analyze\s+this\s+website|analyze\s+this|evaluate\s+this|i\s+want\s+to\s+(?:build|test|launch|simulate|validate|try)|we\s+want\s+to\s+(?:build|test|launch|simulate|validate)|what\s+if\s+we\s+(?:build|launch|test)|check\s+out|proposed\s+product|idea)[:\s,-]*/i

export function isNoisyIdeaName(name: string): boolean {
  const s = (name || '').trim()
  if (!s) return true
  if (s.length > 52) return true
  if (/^(?:try\s+this|test\s+this|i\s+want\s+to|simulate|analyze|can\s+(?:we|you)|let'?s\s+)/i.test(s)) return true
  if (/\([A-Za-z0-9\s-]{3,}$/.test(s) && !s.includes(')')) return true
  return false
}

export function deriveCleanIdeaName(rawText: string, snap?: WebsiteInspectionSnapshot | null): string {
  // 1. Prefer verified website brand title/H1 when a URL was inspected (e.g., "FIXFINDER — Home Repairs · v1.9" -> "Fixfinder")
  if (snap) {
    const candidates = [snap.title, ...(snap.headings ?? []).slice(0, 2)].filter(Boolean)
    for (const c of candidates) {
      let brand = String(c)
        .split(/[—–|·]/)[0]
        .replace(/\bv\d+(?:\.\d+)*\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (brand.length >= 2 && brand.length <= 42 && !/^(home|welcome|index|untitled|404)$/i.test(brand)) {
        if (brand === brand.toUpperCase() && brand.length > 4) {
          brand = brand
            .toLowerCase()
            .replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
        }
        return brand
      }
    }
  }

  // 2. Otherwise clean the user's message: strip URLs, conversational prefixes & clip cleanly at word boundaries
  let clean = (rawText || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const namedMatch = /\b(?:called|named|brand(?:ed)?|product\s+name\s+is)\s+["']?([A-Z][A-Za-z0-9&\-\s]{1,34})["']?/i.exec(clean)
  if (namedMatch) {
    const nm = namedMatch[1].split(/[,.;!?\n]/)[0].trim()
    if (nm.length >= 2 && nm.length <= 40) return nm
  }

  for (let pass = 0; pass < 3; pass++) {
    const stripped = clean.replace(NOISY_IDEA_PREFIX_RX, '').trim()
    if (stripped === clean || stripped.length < 3) break
    clean = stripped
  }

  const parenMatch = /\(([A-Z][A-Za-z0-9&\-\s]{2,42})\)/.exec(clean)
  if (parenMatch) {
    return parenMatch[1].trim()
  }

  const firstClause = clean.split(/[.!?\n;]|(?:\s+(?:for\s+existing|targeting|in\s+metro|in\s+singapore|test\s+it|where\s+users))/i)[0].trim()
  const base = (firstClause || clean).replace(/^(?:a|an|the)\s+/i, '').trim()
  if (base.length <= 44) return base.replace(/\s*\([^)]*$/, '').trim() || 'Crucible Idea'
  const cut = base.slice(0, 44).replace(/\s+\S*$/, '').replace(/[,;:\-(]+$/, '').trim()
  return cut || base.slice(0, 40).trim()
}

export function applyIntakeExtraction(state: IntakeState, ext: IntakeExtraction): IntakeState {
  const next: IntakeState = structuredClone(state)
  const u = ext.updates

  if (u.mode) next.draft.mode = u.mode
  if (u.websiteUrl !== undefined) next.draft.websiteUrl = u.websiteUrl
  if (u.simulationFrame) next.draft.simulationFrame = u.simulationFrame
  if (typeof u.walkLiveFlow === 'boolean') next.draft.walkLiveFlow = u.walkLiveFlow
  if (u.ideaName) {
    const cleaned = deriveCleanIdeaName(u.ideaName, next.draft.websiteSnapshot)
    if (!isNoisyIdeaName(cleaned) || isNoisyIdeaName(next.draft.ideaName)) {
      next.draft.ideaName = cleaned
    }
  } else if (next.draft.websiteSnapshot && isNoisyIdeaName(next.draft.ideaName)) {
    next.draft.ideaName = deriveCleanIdeaName(next.draft.ideaName || next.draft.coreOffer, next.draft.websiteSnapshot)
  }
  if (u.coreOffer) next.draft.coreOffer = u.coreOffer
  if (u.targetUsers) next.draft.targetUsers = u.targetUsers
  if (u.currentWorkaround) next.draft.currentWorkaround = u.currentWorkaround
  if (u.region) next.draft.region = u.region
  if (u.geographyScope) next.draft.geographyScope = u.geographyScope
  if (u.buyer) next.draft.coding.buyer = u.buyer
  if (u.frequency) next.draft.coding.frequency = u.frequency
  if (u.pricingModel) next.draft.coding.pricing.model = u.pricingModel
  if (typeof u.priceAmount === 'number') next.draft.coding.pricing.amount = u.priceAmount
  if (u.currency) next.draft.coding.currency = u.currency.toUpperCase()
  if (u.currentSpend !== undefined) next.draft.coding.currentSpend = u.currentSpend
  if (u.channel) next.draft.coding.channel = u.channel
  if (u.switching) next.draft.coding.switching = u.switching
  if (u.trustKinds) next.draft.coding.trustKinds = u.trustKinds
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
  if (u.writtenProfileCount) next.draft.writtenProfileCount = u.writtenProfileCount
  if (u.days) next.draft.days = u.days
  if (u.seed) next.draft.seed = u.seed
  if (u.simulationType) next.draft.simulationType = u.simulationType
  if (u.abTest !== undefined) next.draft.abTest = u.abTest
  if (u.customSegmentWeights !== undefined) next.draft.customSegmentWeights = u.customSegmentWeights
  const reqCorpus = `${next.draft.specialRequests} ${next.draft.adaptiveNotes} ${next.draft.coreOffer}`.toLowerCase()
  if (/\b(exclude\s+(?:all\s+)?(?:pricing|monetization)|no\s+pricing|no\s+monetization|without\s+pricing|pricing\s+excluded)\b/i.test(reqCorpus)) {
    next.draft.excludePricing = true
    next.draft.coding.pricing = { model: 'free', amount: 0 }
  }
  if (!next.draft.customLocations || next.draft.customLocations.length === 0) {
    const locHints = ['Makati', 'BGC', 'Rockwell', 'Ortigas', 'Quezon City', 'Alabang', 'Cebu', 'Davao', 'Manila', 'Singapore', 'Jakarta', 'Bangkok']
    const matchedLocs = locHints.filter((loc) => new RegExp(`\\b${loc}\\b`, 'i').test(`${next.draft.region} ${next.draft.specialRequests} ${next.draft.adaptiveNotes}`))
    if (matchedLocs.length >= 2) next.draft.customLocations = matchedLocs
  }
  if (next.draft.abTest?.enabled) next.draft.simulationType = 'ab_test'
  else if (next.draft.websiteUrl) next.draft.simulationType = 'website_teardown'
  else if (next.draft.profileSize >= 5000) next.draft.simulationType = 'population_scale'

  for (const k of ext.capturedSections) next.sections[k] = 'captured'
  for (const k of ext.defaultedNaSections) {
    if (next.sections[k] === 'missing') next.sections[k] = 'defaulted_na'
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

  if (/\b(marketplace|two-sided|providers?|technicians?|drivers?|sellers?|matching|commission|cleaners?)\b/.test(corpus)) {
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
  next.readyForConfirmation = missing.length === 0
  if (next.readyForConfirmation && ext.userConfirmedLaunch) {
    next.confirmed = true
  }
  next.lastUpdatedAt = new Date().toISOString()
  return next
}

export function getMissingSections(state: IntakeState): IntakeSectionDef[] {
  return INTAKE_SECTIONS.filter((s) => state.sections[s.key] === 'missing')
}

/**
 * Deterministic regex/heuristic intake extractor used as fast baseline & offline fallback.
 */
export function heuristicExtractIntake(message: string, state: IntakeState): IntakeExtraction {
  const lower = message.toLowerCase()
  const captured: IntakeSectionKey[] = []
  const defaulted: IntakeSectionKey[] = []
  const updates: IntakeExtraction['updates'] = {}

  // Explicit "use defaults / NA for the rest"
  if (/\b(use defaults|na for the rest|skip the rest|defaults for everything)\b/i.test(message)) {
    for (const sec of getMissingSections(state)) {
      defaulted.push(sec.key)
    }
  }

  // URL extraction + optional Customer-Eyes Live Flow Walk opt-in
  const urlMatch = /https?:\/\/[^\s)>"']+/i.exec(message)
  if (urlMatch) {
    updates.websiteUrl = urlMatch[0]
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

  // Brief (clean adaptive naming using websiteSnapshot + prefix stripping!)
  if (message.trim().length > 15 && (state.sections.brief === 'missing' || isNoisyIdeaName(state.draft.ideaName))) {
    const clean = message.replace(/https?:\/\/\S+/g, '').trim()
    if (!state.draft.ideaName || isNoisyIdeaName(state.draft.ideaName)) {
      updates.ideaName = deriveCleanIdeaName(clean, state.draft.websiteSnapshot)
      if (!state.draft.coreOffer) updates.coreOffer = clean.slice(0, 260)
    }
    if (/\b(workaround|instead|currently|today they|target|users|customers|households|smbs|developers|teams)\b/i.test(lower)) {
      updates.targetUsers = updates.targetUsers || 'Extracted from user description'
      updates.currentWorkaround = updates.currentWorkaround || 'Manual / incumbent alternative described in chat'
      captured.push('brief')
    }
  }

  // Geography
  const geoMatch = /\b(?:in|across|for)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2})\b/.exec(message)
  if (geoMatch || /\b(singapore|manila|cebu|philippines|us|usa|uk|london|india|global|apac|southeast asia|jakarta|bangkok|tokyo|new york|sf|bay area)\b/i.test(lower)) {
    updates.region = geoMatch ? geoMatch[1] : (/\b(singapore|metro manila|manila|cebu|philippines|usa|uk|india|global|apac|southeast asia)\b/i.exec(message)?.[0] ?? 'Specified region')
    captured.push('geography')
  }

  // Pricing & Market
  const moneyMatch = /(?:USD|SGD|PHP|EUR|GBP|INR|\$|₱|€|£|₹)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i.exec(message)
  if (moneyMatch || /\b(free|freemium|subscription|commission|per seat|per use|one-time|monthly|daily|weekly|rarely|consumer|smb|enterprise|developer)\b/i.test(lower)) {
    if (lower.includes('free') && !lower.includes('freemium')) updates.pricingModel = 'free'
    else if (lower.includes('freemium')) updates.pricingModel = 'freemium'
    else if (lower.includes('commission')) updates.pricingModel = 'commission'
    else if (lower.includes('per seat')) updates.pricingModel = 'per_seat'
    else if (lower.includes('per use')) updates.pricingModel = 'per_use'
    else if (lower.includes('one-time')) updates.pricingModel = 'one_time'
    else if (lower.includes('subscription') || moneyMatch) updates.pricingModel = 'subscription'

    if (moneyMatch) updates.priceAmount = Number(moneyMatch[1].replace(/,/g, ''))
    if (message.includes('₱') || /\bphp\b/i.test(message)) updates.currency = 'PHP'
    else if (message.includes('S$') || /\bsgd\b/i.test(message)) updates.currency = 'SGD'
    else if (message.includes('€') || /\beur\b/i.test(message)) updates.currency = 'EUR'
    else if (message.includes('₹') || /\binr\b/i.test(message)) updates.currency = 'INR'

    if (lower.includes('smb')) updates.buyer = 'smb'
    else if (lower.includes('enterprise')) updates.buyer = 'enterprise'
    else if (lower.includes('developer')) updates.buyer = 'developer'

    if (lower.includes('daily')) updates.frequency = 'daily'
    else if (lower.includes('monthly')) updates.frequency = 'monthly'
    else if (lower.includes('rarely')) updates.frequency = 'rarely'
    else if (lower.includes('weekly')) updates.frequency = 'weekly'
    captured.push('marketPricing')
  }

  // GTM & Friction
  if (/\b(warm|community|paid ads|paid|sales|switching|trust|home|money|children|health|data|supply|marketplace)\b/i.test(lower)) {
    if (lower.includes('community')) updates.channel = 'community'
    else if (lower.includes('warm') || lower.includes('referral')) updates.channel = 'warm'
    else if (lower.includes('paid')) updates.channel = 'paid'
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
    if (lower.includes('high pain') || lower.includes('urgent')) updates.pain = 'high'
    else if (lower.includes('low pain') || lower.includes('mild')) updates.pain = 'low'
    if (lower.includes('good margin') || lower.includes('covers the cost') || lower.includes('good unit')) updates.unitEconomics = 'good'
    else if (lower.includes('thin')) updates.unitEconomics = 'thin'
    if (lower.includes('strong comp')) updates.competition = 'strong'
    else if (lower.includes('no comp')) updates.competition = 'none'
    if (lower.includes('heavy reg') || lower.includes('licen')) updates.regulation = 'heavy'
    else if (lower.includes('some reg') || lower.includes('permit')) updates.regulation = 'some'
    if (lower.includes('subsidy') && !lower.includes('no subsidy')) updates.subsidy = true
    captured.push('viability')
  }

  // Scale & Custom Total Population — supports BOTH "25k simulated customers" AND "25,000 profiles/users/households" (up to 50,000!)
  const cohortKMatch = /(\d+(?:\.\d+)?)\s*k\b\s*(?:simulated|synthetic|modeled|total|virtual|study)?\s*(?:customers?|profiles?|cohort|people|persons|users?|households?|respondents?|buyers?|agents?|consumers?|visitors?)/i.exec(message)
  const cohortFullMatch = /(\d{1,2},\d{3}|\d{3,5})\s*(?:simulated|synthetic|modeled|total|virtual|study)?\s*(?:customers?|profiles?|cohort|people|persons|users?|households?|respondents?|buyers?|agents?|consumers?|visitors?)/i.exec(message)
  if (cohortKMatch) {
    const parsedN = Math.round(Number(cohortKMatch[1]) * 1000)
    updates.profileSize = Math.min(50000, Math.max(100, parsedN))
    captured.push('scaleCustomization')
  } else if (cohortFullMatch) {
    const parsedN = Number(cohortFullMatch[1].replace(/,/g, ''))
    if (parsedN >= 400 || /\b(simulated|synthetic|profiles?|cohort|study|households?|respondents?)\b/i.test(cohortFullMatch[0])) {
      updates.profileSize = Math.min(50000, Math.max(100, parsedN))
      captured.push('scaleCustomization')
    }
  }
  const writtenMatch = /(\d{2,3})\s*(?:written|personas?|customer\s+stories|interactions?|stories)/i.exec(message)
  if (writtenMatch) {
    updates.writtenProfileCount = Math.min(300, Math.max(10, Number(writtenMatch[1])))
    captured.push('scaleCustomization')
  }

  // Custom Time Horizon (e.g., "60 days", "90-day simulation", "2 weeks", "3 months")
  const daysMatch = /\b(\d{1,3})\s*-?\s*days?\b/i.exec(message)
  const monthsMatch = /\b([1-6])\s*-?\s*months?\b/i.exec(message)
  if (daysMatch && /\b(simulat|horizon|window|run|over|track|retention|test|for)\b/i.test(lower)) {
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
  if (/\b(no special requests|default scale|standard scale)\b/i.test(lower)) {
    captured.push('scaleCustomization')
  }

  // If answering follow-up turn when only followups/scale remain
  const missing = getMissingSections(state).map((s) => s.key)
  if (missing.includes('followups') && state.turnsCompleted >= 2 && message.trim().length > 15) {
    updates.adaptiveNotes = message.trim().slice(0, 400)
    captured.push('followups')
  }

  const userConfirmedLaunch =
    state.readyForConfirmation &&
    /\b(approve|approved|confirm|confirmed|launch|run it|go ahead|start the simulation|yes)\b/i.test(lower)

  return {
    capturedSections: Array.from(new Set(captured)),
    defaultedNaSections: Array.from(new Set(defaulted)),
    updates,
    userConfirmedLaunch,
  }
}
