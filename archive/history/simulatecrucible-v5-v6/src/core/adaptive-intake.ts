import { z } from 'zod'
import { GEOGRAPHY_SCOPES } from '../engine/types'

export const IntakeZ = z.object({
  idea: z.string().trim().min(3).max(2000),
  kind: z.enum(['consumer', 'business', 'marketplace', 'service', 'education', 'other']),
  facts: z.record(z.string(), z.string().max(1000)).default({}),
  // The Harness records questions the user declined so they are not repeated.
  declined: z.array(z.string()).max(40).default([]),
})

export type IntakeSection = 'context' | 'brief' | 'geography' | 'market' | 'detail' | 'idea_check' | 'study'

export interface IntakeQuestion {
  id: string
  section: IntakeSection
  question: string
  options?: readonly string[]
}

const FACT_ALIASES: Record<string, readonly string[]> = {
  websiteUrl: ['websiteUrl', 'website', 'url'],
  target: ['target', 'targetUsers'],
  geography: ['geography', 'region'],
  offer: ['offer', 'coreOffer'],
  workaround: ['workaround', 'currentWorkaround'],
  buyer: ['buyer', 'payer'],
}

const opening: readonly IntakeQuestion[] = [
  {
    id: 'mode',
    section: 'context',
    question: 'What kind of thing is this (mode) — a new startup idea, a new product from an existing company, an initiative inside an existing business, or a change to something already live?',
    options: ['new_startup', 'new_product', 'existing_initiative', 'change'],
  },
  {
    id: 'websiteUrl',
    section: 'context',
    question: 'Is there a website or product page for this idea (websiteUrl, optional)? Share a public URL to prefill empty fields using only stated facts, or say none.',
  },
  {
    id: 'target',
    section: 'brief',
    question: 'Who will you reach first (targetUsers), and what situation are they in?',
  },
  {
    id: 'geography',
    section: 'geography',
    question: 'Where will you reach the first customers (region, geographyScope)? Name the launch place and area level (country, region, city, town, district, community, or neighborhood), or say global.',
  },
  {
    id: 'geographyScope',
    section: 'geography',
    question: 'What area does that place cover (geographyScope) — a country, region, city, town, district, community, or hyperlocal area?',
    options: GEOGRAPHY_SCOPES,
  },
  {
    id: 'offer',
    section: 'brief',
    question: 'What does the customer get or do with the product (coreOffer)?',
  },
]

const specific: Record<z.infer<typeof IntakeZ>['kind'], readonly IntakeQuestion[]> = {
  consumer: [],
  business: [
    {
      id: 'buyingProcess',
      section: 'detail',
      question: 'Who evaluates and approves this at the company (buyingProcess), and what steps are involved?',
    },
  ],
  marketplace: [
    {
      id: 'supply',
      section: 'detail',
      question: 'For this two-sided marketplace (supply), which providers are needed, roughly how many are needed for the first area (needed), how many are signed up at start (atStart), and how easy are they to sign up (readiness: keen, some, or hard)?',
      options: ['keen', 'some', 'hard'],
    },
  ],
  service: [
    {
      id: 'availability',
      section: 'detail',
      question: 'Where and when can the service actually be delivered (availability)?',
    },
  ],
  education: [
    {
      id: 'learnerContext',
      section: 'detail',
      question: 'What learner level, devices, or parent involvement matter (learnerContext)?',
    },
  ],
  other: [],
}

const afterBrief: readonly IntakeQuestion[] = [
  {
    id: 'workaround',
    section: 'brief',
    question: 'What do they do today to solve the problem (currentWorkaround)?',
  },
  {
    id: 'buyer',
    section: 'market',
    question: 'Who pays or approves the purchase (buyer) — Consumer, Small biz, Enterprise, or Developer?',
    options: ['consumer', 'smb', 'enterprise', 'developer'],
  },
  {
    id: 'frequency',
    section: 'market',
    question: 'How often does the problem come up (frequency) — Daily, Weekly, Monthly, or Rarely?',
    options: ['daily', 'weekly', 'monthly', 'rarely'],
  },
  {
    id: 'pricing',
    section: 'market',
    question: 'How do you charge (pricing, currency) — subscription, one-time, commission, pay per use, per seat, freemium/trial, or free/ads — in what currency, and at what amount or fee % (plus billing period or trial days if any)?',
    options: ['subscription', 'one_time', 'commission', 'per_use', 'per_seat', 'freemium', 'free'],
  },
]

const afterPricing: readonly IntakeQuestion[] = [
  {
    id: 'currentSpend',
    section: 'market',
    question: 'What do target users pay today per month for their current workaround (currentSpend, same currency, optional)? For a commission model, leave empty unless comparing total monthly order spend.',
  },
  {
    id: 'channel',
    section: 'detail',
    question: 'How will you reach the first users (channel) — Own network (warm), Communities (community), Paid ads (paid), Direct sales (sales) — plus any specific channels to model?',
    options: ['warm', 'community', 'paid', 'sales'],
  },
  {
    id: 'switching',
    section: 'detail',
    question: 'How much effort is it to switch from what they use now (switching) — Easy, Some effort, or Hard?',
    options: ['easy', 'some', 'hard'],
  },
  {
    id: 'trustKinds',
    section: 'detail',
    question: 'What do customers have to trust you with (trustKinds, optional) — Money, Home access, Children, Health, Personal data, or none?',
    options: ['money', 'home', 'children', 'health', 'data', 'none'],
  },
  {
    id: 'pain',
    section: 'idea_check',
    question: 'How painful is the problem (pain) — Mild (low), Real (medium), or Urgent (high)?',
    options: ['low', 'medium', 'high'],
  },
  {
    id: 'unitEconomics',
    section: 'idea_check',
    question: 'Does the fee cover the cost of serving each customer (unitEconomics) — Covers the cost (good), Thin (thin), or Not sure (unknown)?',
    options: ['good', 'thin', 'unknown'],
  },
  {
    id: 'competition',
    section: 'idea_check',
    question: 'Competitors with the same offer at launch (competition) — None (none), Weak or local (weak), or Strong (strong)?',
    options: ['none', 'weak', 'strong'],
  },
  {
    id: 'regulation',
    section: 'idea_check',
    question: 'Rules you must follow to operate (regulation) — None (none), Permits or rules (some), or Needs a licence (heavy) — and does it involve regulated goods (regulated: alcohol, tobacco/vapes, gambling, medicine, finance/loans, weapons, adult, or none)?',
    options: ['none', 'some', 'heavy'],
  },
  {
    id: 'subsidy',
    section: 'idea_check',
    question: 'Does the plan rely on discounts or paying providers more than it earns (subsidy: yes or no)?',
    options: ['yes', 'no'],
  },
  {
    id: 'specialRequests',
    section: 'study',
    question: 'Before we prepare the run: is there anything special you want to break down, compare, research, or measure for this idea (for example, specific cities/neighborhoods or a specific segment)? Say none if not.',
  },
]

function isFreePricing(text: string): boolean {
  const s = text.trim().toLowerCase()
  if (!s) return false
  if (/\bfreemium\b|\bfree\s+trial\b|\btrial\b|\bcommission\b|\bsubscription\b|\bper[\s_-]*(use|seat)\b|\bone[\s_-]*time\b/.test(s)) return false
  return /\bfree\b|\bno\s+(charge|fee|cost)\b|\bad[\s-]*supported\b|\bads?\s+only\b|^\$?0+(\.0+)?$/.test(s)
}

function pricingDetailQuestion(pricingText: string, facts: Record<string, string>): IntakeQuestion | null {
  const s = pricingText.trim().toLowerCase()
  if (!s) return null
  if (/\bcommission\b|\btake[\s_-]*rate\b|%/.test(s)) {
    const hasOrder = Boolean(facts.orderValue?.trim()) || /\border\s*value\b|\baverage\s+order\b|\baov\b/i.test(s)
    const hasPayer = Boolean(facts.feePaidBy?.trim()) || /\b(provider|merchant|seller|restaurant|buyer|customer)\s+pays\b/i.test(s)
    if (hasOrder && hasPayer) return null
    return {
      id: 'pricingDetails',
      section: 'market',
      question: 'For commission pricing, what is the typical order value (orderValue), roughly how many orders per buyer per month (perMonth), and who pays the fee (feePaidBy: provider or buyer)?',
      options: ['provider', 'buyer'],
    }
  }
  if (/\bper[\s_-]*use\b|\bpay[\s_-]*per[\s_-]*use\b/.test(s)) {
    if (facts.perMonth?.trim() || /\bper\s+month\b|\b\/\s*mo\b|\btimes\s+a\s+month\b/i.test(s)) return null
    return {
      id: 'pricingDetails',
      section: 'market',
      question: 'For pay-per-use pricing, roughly how many uses per buyer per month (perMonth) do you expect?',
    }
  }
  if (/\bper[\s_-]*seat\b/.test(s)) {
    if (facts.seats?.trim() || /\b\d+\s+seats?\b/i.test(s)) return null
    return {
      id: 'pricingDetails',
      section: 'market',
      question: 'For per-seat pricing, roughly how many seats per customer (seats), and is there a free trial (trialDays, optional)?',
    }
  }
  if (/\bfreemium\b/.test(s)) {
    if (facts.freeKind?.trim() || /\bfree\s+(tier|trial)\b/i.test(s)) return null
    return {
      id: 'pricingDetails',
      section: 'market',
      question: 'For freemium pricing, is the free part a permanent free tier (tier) or a time-limited free trial (trial)?',
      options: ['tier', 'trial'],
    }
  }
  return null
}

function buildAdaptiveHints(p: z.infer<typeof IntakeZ>): string[] {
  const hints: string[] = []
  const corpus = [p.idea, ...Object.values(p.facts)].join(' ').toLowerCase()
  const mode = (p.facts.mode ?? '').trim().toLowerCase()
  const website = (p.facts.websiteUrl ?? p.facts.website ?? p.facts.url ?? '').trim()

  const isExistingOrExpansion =
    mode === 'existing_initiative' ||
    mode === 'change' ||
    mode === 'new_product' ||
    /\b(existing|already\s+live|expand(?:ing|ed)?|expansion|launch\s+it\s+in|currently\s+(?:only\s+)?in|roll\s*out|new\s+market|cross[\s-]*border)\b/.test(corpus)
  if (isExistingOrExpansion) {
    hints.push('Existing product / expansion detected: ask what carries over vs changes for this launch (e.g., local payment norms, pricing/currency, local competitors, compliance/vetting, or current baseline traction if known).')
  }

  if (website && !/^(none|no|n\/a)$/i.test(website)) {
    hints.push('Website provided: prefill only explicitly stated facts, skip already-answered basics, and ask targeted clarifiers where the site context (e.g., current country, audience, or payment flow) may differ from this specific run.')
  }

  if (p.kind === 'marketplace') {
    hints.push('Two-sided marketplace: tailor questions to local supply density, provider onboarding friction, and which side must be seeded first in the launch area.')
  } else if (p.kind === 'business' || /\b(b2b|enterprise|smb|saas|developer|teams?)\b/.test(corpus)) {
    hints.push('Business/B2B context: tailor questions to champion vs budget approver, evaluation/security steps, and workflow integration friction.')
  } else if (p.kind === 'service') {
    hints.push('Service context: tailor questions to fulfillment capacity, service hours/coverage in the launch area, and what triggers repeat use.')
  } else if (p.kind === 'education') {
    hints.push('Education context: tailor questions to learner vs payer split, device/schedule constraints, and what keeps learners completing.')
  }

  if (/\b(home|house|condo|clean(?:ing|ers?)?|health(?:care)?|medical|clinic|child(?:ren|care)?|kids|financ(?:e|ial)|loans?|bank(?:ing)?|payments?|escrow|insur(?:ance|ed)?|legal|alcohol|gambl(?:e|ing)|vet(?:ted|ting)?|background\s+check)\b/.test(corpus)) {
    hints.push('Trust or compliance-sensitive domain: probe the main local trust, verification, or licensing hurdle customers expect in the launch geography.')
  }

  hints.push('Adapt every question’s phrasing and examples to this exact idea and launch place, and add 1–2 concise idea-specific follow-ups for any unique mechanic, constraint, or nuance raised by the user—never recite pretemplated wording verbatim.')
  return hints
}

/** Questions are suggestions for the Harness to use after extracting the idea. */
export function intakeQuestions(input: unknown) {
  const p = IntakeZ.parse(input)
  const rawAnswered = new Set([...Object.entries(p.facts).filter(([, v]) => v.trim()).map(([k]) => k), ...p.declined])
  const answered = new Set(rawAnswered)
  for (const [canonical, aliases] of Object.entries(FACT_ALIASES)) {
    if (aliases.some((alias) => rawAnswered.has(alias))) answered.add(canonical)
  }

  const place = (p.facts.geography ?? p.facts.region ?? '').trim()
  const scope = p.facts.geographyScope?.trim().toLowerCase() ?? ''
  if (scope && !GEOGRAPHY_SCOPES.some(s => s === scope)) answered.delete('geographyScope')
  const explicitScopes = new Set<string>()
  for (const value of GEOGRAPHY_SCOPES) if (new RegExp(`\\b${value}\\b`, 'i').test(place)) explicitScopes.add(value)
  if (/\b(barangay|neighborhood)\b/i.test(place)) explicitScopes.add('hyperlocal')
  // Only ask geographyScope as a separate follow-up when a place was given without a clear scope (or an invalid scope was supplied).
  if (!place && !scope) answered.add('geographyScope')
  if (explicitScopes.size === 1 || /^(unknown|unspecified|unsure|not sure|n\/a)$/i.test(place) || p.declined.includes('geography') || p.declined.includes('region')) answered.add('geographyScope')
  if (scope === 'global' || scope === 'unspecified') answered.add('geography')

  const pricingText = p.facts.pricing?.trim() ?? ''
  if (isFreePricing(pricingText)) answered.add('currentSpend')
  const detailQ = pricingText && !answered.has('pricingDetails') ? pricingDetailQuestion(pricingText, p.facts) : null

  const allQuestions: IntakeQuestion[] = [
    ...opening,
    ...specific[p.kind],
    ...afterBrief,
    ...(detailQ ? [detailQ] : []),
    ...afterPricing,
  ]
  const questions = allQuestions.filter((q) => !answered.has(q.id))
  return {
    questions: questions.slice(0, 4),
    remaining: questions.length,
    adaptiveHints: buildAdaptiveHints(p),
    note: 'Treat `questions` as a structured coverage checklist, NOT a fixed script. Rephrase and localize every question using the specific idea, industry, website details, and launch geography, and weave in 1–2 concise idea-specific follow-ups whenever the user’s context introduces decision-critical nuances beyond the baseline fields (e.g., cross-border expansion changes, live-product baselines, website-vs-launch differences, local norms, or operational constraints). Still let the simulation and adaptive study handle journey design and public geography research automatically. Group 2 to 3 natural questions per turn (~4–5 fast turns total), never repeat answered or declined items, and ask specialRequests last.',
  }
}
