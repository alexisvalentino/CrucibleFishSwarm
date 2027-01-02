// Run service: the one place that creates, stores and reads runs. The MCP tools and the UI both call it.
// Node only (uses fs). No model calls: the Harness model supplies briefs, personas and audit text through tools.
import { prepareScenario } from './scenario'
import { planExperiment, observeExperiment, experimentSummary } from './experiment'
import { prepareEvidence, confirmEvidence, summarizeEvidence } from './realworld'
import { prepareMarket, approvedMarket, marketFacts, hash } from './market-evidence'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { runEnsemble } from '../engine/simulate'
import { actionChanges } from '../engine/levers'
import { defaultSensitivity } from '../engine/drivers'
import { BASE_SEED, CURRENCIES, isFree, priceText, withPricing, type Currency, type MarketInputs, type Pricing } from '../engine/market'
import { checkAnswers } from '../engine/reference'
import type { Brief, RunConfig } from '../engine/types'
import { GEOGRAPHY_SCOPES } from '../engine/types'
import { buildQuant, type RefCase } from '../quant/quant'
import { validatePersonaSet, validateThreads, telemetry as telemetryOf, crowdVsRules } from './personas'
import type { Audit, ChatTurn, CodedAnswer, Mode, Persona, RunRecord, RunSummary, Thread } from './types'
import { validateFounderPlan, founderCompletion, type SpecialRequestResolutionStatus } from './founder-plan'
import { StudyPlanZ, approveStudy, compareStudies, prepareStudy, repeatStudy, runStudy, studyReport } from './adaptive-study'
import { runSyntheticComparison } from './synthetic-comparison'
import { assertStudyGeography, reviewStudyGeography } from './study-geography'
import { checkStudySources } from './study-sources'

export const BuyerZ = z.enum(['consumer', 'smb', 'enterprise', 'developer'])

export const PricingZ = z.object({
  model: z.enum(['subscription', 'one_time', 'commission', 'per_use', 'per_seat', 'freemium', 'free']),
  amount: z.number().min(0).max(1e9).default(0),
  period: z.enum(['month', 'year']).optional(),
  takeRate: z.number().min(0).max(100).optional(),
  orderValue: z.number().min(0).max(1e9).optional(),
  perMonth: z.number().min(0).max(10000).optional(),
  feePaidBy: z.enum(['buyer', 'provider']).optional(),
  seats: z.number().int().min(1).max(100000).optional(),
  freeKind: z.enum(['tier', 'trial']).optional(),
  trialDays: z.number().min(0).max(365).optional(),
  revenuePerUser: z.number().min(0).max(1e9).optional(),
})

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/
function isPublicWebUrl(raw: string): boolean {
  if (!raw) return true
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    if (u.username || u.password) return false
    const host = u.hostname.toLowerCase().replace(/\.+$/, '')
    if (!host.includes('.') || host.startsWith('[') || host.includes(':') || IPV4.test(host)) return false
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false
    return true
  } catch {
    return false
  }
}

/** What the agent sends to start a run. Every answer carries the sentence that justifies it. */
export const CreateRunZ = z.object({
  reviewDepth: z.enum(['standard', 'deep']).optional().describe('Use deep for a full Harness study and evidence review. This does not select a model or change simulation rates.'),
  study: z.object({ seed: z.number().int().min(0).max(0xffffffff), plan: StudyPlanZ }).optional(),
  title: z.string().min(2).max(120),
  mode: z.enum(['new_startup', 'new_product', 'existing_initiative', 'change']),
  brief: z.object({
    identity: z.object({
      jobToBeDone: z.string().max(600).optional(),
      productCategory: z.string().max(600).optional(),
      userProblem: z.string().max(600).optional(),
      userMoment: z.string().max(600).optional(),
      behaviorReplaced: z.string().max(600).optional(),
      valueMechanism: z.string().max(600).optional(),
      deliverySurface: z.string().max(600).optional(),
      acquisitionContext: z.string().max(600).optional(),
      monetizationMechanism: z.string().max(600).optional(),
      geography: z.string().max(600).optional(),
    }).optional(),
    ideaName: z.string().min(2).max(120),
    targetUsers: z.string().min(2).max(400),
    coreOffer: z.string().min(10).max(1500),
    currentWorkaround: z.string().max(600).default(''),
    websiteUrl: z.string().trim().max(300).refine(isPublicWebUrl, 'Use a public http:// or https:// website address, or leave empty.').optional(),
    region: z.string().max(120).default(''),
    geographyScope: z.enum(GEOGRAPHY_SCOPES).optional(),
    /** Optional final intake request for run-specific views, research or outcomes. It does not change model rates by itself. */
    specialRequests: z.string().trim().max(4000).optional(),
    notes: z.string().max(4000).optional(),
  }),
  // An answer left out, or null, means "NA": the model uses its middle answer and the idea check lists it as unanswered.
  answers: z.object({
    buyer: BuyerZ.nullish(),
    frequency: z.enum(['daily', 'weekly', 'monthly', 'rarely']).nullish(),
    pain: z.enum(['low', 'medium', 'high']).nullish(),
    switching: z.enum(['easy', 'some', 'hard']).nullish(),
    channel: z.enum(['unsure', 'warm', 'community', 'paid', 'sales']).nullish(),
    trustKinds: z.array(z.enum(['money', 'home', 'children', 'health', 'data'])).nullish(),
    competition: z.enum(['none', 'weak', 'strong']).nullish(),
    regulation: z.enum(['none', 'some', 'heavy']).nullish(),
    unitEconomics: z.enum(['good', 'thin', 'unknown']).nullish(),
    subsidy: z.boolean().nullish(),
    /** How the product charges, in `currency`. When given it replaces free and pricePerMonthUsd. */
    pricing: PricingZ.nullish(),
    currency: z.enum(CURRENCIES as [Currency, ...Currency[]]).nullish(),
    /** What target users pay today per month for the workaround, in `currency`. */
    currentSpend: z.number().min(0).max(1e9).nullish(),
    /** Two-sided marketplaces: the providers side. */
    supply: z.object({ needed: z.number().int().min(1).max(1e6), atStart: z.number().int().min(0).max(1e6), readiness: z.enum(['keen', 'some', 'hard']) }).nullish(),
    /** Regulated goods the idea sells or advertises. Shown in the audit, never changes the numbers. */
    regulated: z.array(z.enum(['tobacco', 'alcohol', 'gambling', 'medicine', 'finance', 'weapons', 'adult'])).nullish(),
    /** Older form of pricing: price per buyer per month in USD, with free=true when it costs the user nothing. */
    pricePerMonthUsd: z.number().min(0).max(100000).default(0),
    free: z.boolean().default(false),
  }),
  /** One entry per answered field: the value and the sentence that justifies it. Unanswered fields are listed as "default". */
  because: z.record(z.string(), z.string()).default({}),
  settings: z.object({ seeds: z.number().int().min(2).max(12).default(12), profiles: z.number().int().min(10).max(400).default(400), days: z.number().int().min(7).max(30).default(30) }).default({ seeds: 12, profiles: 400, days: 30 }),
})
export type CreateRun = z.infer<typeof CreateRunZ>

/** Every input asked in the intake, in the order it is asked. Each gets a row in the run's coding table, NA included. */
export const CODED_FIELDS = ['buyer', 'frequency', 'pricing', 'currency', 'currentSpend', 'pain', 'unitEconomics', 'competition', 'regulation', 'subsidy', 'switching', 'channel', 'trustKinds', 'supply', 'regulated'] as const

export class RunService {
  private cases: RefCase[]
  constructor(private dir: string, referenceFile: string) {
    fs.mkdirSync(dir, { recursive: true })
    this.cases = JSON.parse(fs.readFileSync(referenceFile, 'utf8').replace(/^\uFEFF/, ''))
  }

  get referenceCases() { return this.cases }
  get replayDirectory() { return path.join(this.dir, '..', 'replays') }

  private file = (id: string) => path.join(this.dir, `${id}.json`)
  private static valid = (id: string) => /^[a-zA-Z0-9-]{6,64}$/.test(id)

  list(includeArchive = false): RunSummary[] {
    return fs
      .readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f): RunSummary | null => {
        try {
          const r = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) as RunRecord
          if (r.archived || (r.inArchive && !includeArchive)) return null
          return { id: r.id, title: r.title, mode: r.mode, createdAt: r.createdAt, action: r.result.verdict.action, p50: r.result.final.p50, verdict: r.quant.idea.verdict, personas: r.personas.length,
            favorite: r.favorite, inArchive: r.inArchive, duplicateOf: r.duplicateOf,
            ...(r.adaptiveStudy ? { studyProfiles: r.adaptiveStudy.profiles.length, studyStatus: r.adaptiveStudy.status } : {}) }
        } catch {
          return null
        }
      })
      .filter((x): x is RunSummary => x !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  get(id: string): RunRecord | null {
    if (!RunService.valid(id)) return null
    const f = this.file(id)
    if (!fs.existsSync(f)) return null
    try { return JSON.parse(fs.readFileSync(f, 'utf8')) as RunRecord } catch { return null }
  }

  private save(r: RunRecord) {
    r.updatedAt = new Date().toISOString()
    fs.writeFileSync(this.file(r.id), JSON.stringify(r))
    return r
  }

  /** Append a reproducible comparison without changing the saved baseline or study. */
  saveSyntheticComparison(id: string, input: unknown) {
    const run = this.must(id)
    const comparison = { ...runSyntheticComparison(run, input), id: randomUUID(), createdAt: new Date().toISOString() }
    run.syntheticComparisons = [...(run.syntheticComparisons ?? []), comparison]
    this.save(run)
    return comparison
  }

  create(input: unknown, parent?: { id: string; changes: string }, priors?: import('../engine/types').CohortPriors): RunRecord {
    const p = CreateRunZ.parse(input)
    const a = p.answers
    // buyer and frequency have no safe "unknown" in the simulation, so NA falls back to V4's defaults (consumer, weekly).
    const pricing: Pricing = a.pricing
      ? { ...a.pricing, amount: a.pricing.amount ?? 0 }
      : a.free ? { model: 'free', amount: 0, revenuePerUser: 0 } : { model: 'subscription', amount: a.pricePerMonthUsd, revenuePerUser: a.pricePerMonthUsd }
    const ref = { competition: a.competition ?? undefined, regulation: a.regulation ?? undefined, subsidy: a.subsidy ?? undefined, unitEconomics: a.unitEconomics ?? undefined }
    const market: MarketInputs = withPricing(
      {
        buyer: a.buyer ?? 'consumer',
        pricePerMonth: 0,
        frequency: a.frequency ?? 'weekly',
        trustRisk: (a.trustKinds ?? []).length > 0,
        ...(a.trustKinds ? { trustKinds: a.trustKinds } : {}),
        ...(a.pain ? { pain: a.pain } : {}),
        ...(a.switching ? { switching: a.switching } : {}),
        ...(a.channel ? { channel: a.channel } : {}),
        ...(a.currency ? { currency: a.currency } : {}),
        ...(a.currentSpend ? { currentSpend: a.currentSpend } : {}),
        ...(a.supply ? { supply: a.supply } : {}),
        ...(a.regulated?.length ? { regulated: a.regulated } : {}),
        ...(Object.values(ref).some((v) => v !== undefined) ? { reference: Object.fromEntries(Object.entries(ref).filter(([, v]) => v !== undefined)) } : {}),
      } as MarketInputs,
      pricing,
    )
    const brief: Brief = { ...p.brief, market }
    const config: RunConfig = { mode: 'rule', depth: 10, seeds: p.settings.seeds, profiles: p.settings.profiles, days: p.settings.days, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market }
    config.priors = priors ?? (parent ? this.get(parent.id)?.populationConfig : undefined)
    const base = runEnsemble(config)
    // As in V4's worker: the change options are computed after the main run, on the same seeds.
    const result = { ...base, changes: actionChanges(config, base) }
    const quant = buildQuant(market, config, this.cases, 40, brief)
    const shown = (field: string): string => {
      const v = (p.answers as Record<string, unknown>)[field]
      if (field === 'pricing') return a.pricing || a.free || a.pricePerMonthUsd > 0 ? priceText(market) : 'NA'
      if (v === undefined || v === null) return 'NA'
      if (Array.isArray(v)) return v.join(', ') || 'none'
      if (typeof v === 'object') return Object.entries(v as object).map(([k, x]) => `${k} ${x}`).join(', ')
      return String(v)
    }
    const coding: CodedAnswer[] = CODED_FIELDS.map((field) => {
      const value = shown(field)
      return { field, value, because: p.because[field] ?? (value === 'NA' ? 'default: NA, left unanswered' : 'default (not answered)') }
    })
    const now = new Date().toISOString()
    const rec: RunRecord = {
      reviewDepth: p.reviewDepth,
      populationConfig: config.priors, id: randomUUID(), title: p.title, mode: p.mode as Mode, createdAt: now, updatedAt: now, brief, input: input, coding,
      answers: checkAnswers(market), settings: p.settings, result, quant, ...(parent ? { parent } : {}), personas: [], threads: [], chat: [], pinned: [], notes: [],
    }
    if (p.study && !parent) {
      if (p.study.plan.ideaName.toLowerCase() !== brief.ideaName.toLowerCase()) throw new Error('Study idea name must match the run')
      assertStudyGeography(brief, p.study.plan.geography)
      checkStudySources(p.study.plan)
      rec.adaptiveStudy = prepareStudy(p.study.plan, p.study.seed)
    }
    return this.save(rec)
  }

  studyPrepare(id: string, input: unknown, seed: number) {
    const r = this.must(id)
    if (r.adaptiveStudy && r.adaptiveStudy.status !== 'draft') throw new Error('Approved studies are frozen. Create a linked run to change assumptions.')
    const study = prepareStudy(input, seed)
    if (study.plan.ideaName.toLowerCase() !== r.brief.ideaName.toLowerCase()) throw new Error('Study idea name must match the run')
    const geographyReview = assertStudyGeography(r.brief, study.plan.geography)
    checkStudySources(study.plan, r.adaptiveStudy?.plan)
    r.adaptiveStudy = study
    this.save(r)
    return { status: study.status, geographyReview, ...studyReport(study) }
  }

  studyApprove(id: string, approval: 'user' | 'demo_preset' | 'run_update' = 'user') {
    const r = this.must(id)
    if (!r.adaptiveStudy) throw new Error('Prepare a study first')
    assertStudyGeography(r.brief, r.adaptiveStudy.plan.geography)
    r.adaptiveStudy = approveStudy(r.adaptiveStudy, approval)
    this.save(r)
    return { status: r.adaptiveStudy.status }
  }

  studyRun(id: string) {
    const r = this.must(id)
    if (!r.adaptiveStudy) throw new Error('Prepare a study first')
    assertStudyGeography(r.brief, r.adaptiveStudy.plan.geography)
    r.adaptiveStudy = repeatStudy(runStudy(r.adaptiveStudy))
    this.save(r)
    return { status: r.adaptiveStudy.status, ...studyReport(r.adaptiveStudy) }
  }

  studyRepeat(id: string, repetitions = 12) {
    const r = this.must(id)
    if (!r.adaptiveStudy) throw new Error('No study to repeat')
    r.adaptiveStudy = repeatStudy(r.adaptiveStudy, repetitions)
    this.save(r)
    return r.adaptiveStudy.repeatability
  }

  /** Recompute the study on an existing run for an explicitly requested run update. */
  updateStudyInPlace(id: string, input: unknown, seed: number, refreshComparisonIds: string[] = []) {
    const r = this.must(id)
    const draft = prepareStudy(input, seed)
    if (draft.plan.ideaName.toLowerCase() !== r.brief.ideaName.toLowerCase()) throw new Error('Study idea name must match the run')
    assertStudyGeography(r.brief, draft.plan.geography)
    checkStudySources(draft.plan, r.adaptiveStudy?.plan)
    const completed = repeatStudy(runStudy(approveStudy(draft, 'run_update')))
    if (refreshComparisonIds.some(key => !r.syntheticComparisons?.some(c => c.id === key))) throw new Error('Unknown comparison to refresh')
    const comparisons = r.syntheticComparisons?.map(c => refreshComparisonIds.includes(c.id)
      ? { ...runSyntheticComparison(r, { ...c.spec, plan: completed.plan }), id: c.id, createdAt: new Date().toISOString() } : c)
    r.adaptiveStudy = completed
    if (comparisons) r.syntheticComparisons = comparisons
    delete (r as RunRecord & { studyHistory?: unknown }).studyHistory
    this.save(r)
    return { status: completed.status, ...studyReport(completed) }
  }

  /** Recover the behavior breakdown from an identical replay of a legacy rules run. */
  refreshRulesBehavior(id: string) {
    const r = this.must(id)
    if (r.result.behavior) return false
    const { hasPriors: _hasPriors, ...config } = r.result.config
    const replay = runEnsemble({ ...config, ...(r.populationConfig ? { priors: r.populationConfig } : {}) })
    if (JSON.stringify(replay.series) !== JSON.stringify(r.result.series)
      || JSON.stringify(replay.profiles) !== JSON.stringify(r.result.profiles)
      || JSON.stringify(replay.final) !== JSON.stringify(r.result.final) || !replay.behavior)
      throw new Error('Rules replay differs from the saved baseline')
    r.result.behavior = replay.behavior
    this.save(r)
    return true
  }

  studyView(id: string) {
    const run = this.must(id), study = run.adaptiveStudy
    if (!study) return null
    const parent = run.parent ? this.get(run.parent.id)?.adaptiveStudy : undefined
    const comparison = parent?.status === 'complete' && study.status === 'complete' && parent.plan.ideaName.toLowerCase() === study.plan.ideaName.toLowerCase()
      ? { parentId: run.parent!.id, metrics: compareStudies(parent, study) } : null
    return { study, report: studyReport(study), comparison, geographyReview: reviewStudyGeography(run.brief, study.plan.geography) }
  }

  recordLiveStudyUpdate(id: string) {
    const r = this.must(id)
    r.operationalContext = { status: 'live', basis: 'user_reported', recordedAt: new Date().toISOString() }
    return this.save(r)
  }

  /** Keep the exact saved baseline before an in-place study update. */
  snapshotBeforeStudy(id: string) {
    this.must(id)
    const dir = path.join(this.dir, 'history', id)
    fs.mkdirSync(dir, { recursive: true })
    const destination = path.join(dir, 'before-customer-study.json')
    if (!fs.existsSync(destination)) fs.copyFileSync(this.file(id), destination, fs.constants.COPYFILE_EXCL)
  }

  /** Preserve the exact saved run before an explicitly requested study update. */
  snapshotBeforeStudyUpdate(id: string) {
    this.must(id)
    const dir = path.join(this.dir, 'history', id)
    fs.mkdirSync(dir, { recursive: true })
    const destination = path.join(dir, `before-study-update-${randomUUID()}.json`)
    fs.copyFileSync(this.file(id), destination, fs.constants.COPYFILE_EXCL)
    return destination
  }

  /** Copy the unchanged baseline into a linked study without overwriting its history. */
  forkStudy(id: string, title: string, plan: unknown, seed: number, includeBaselineNarrative = false) {
    const base = this.must(id)
    const study = prepareStudy(plan, seed)
    if (study.plan.ideaName.toLowerCase() !== base.brief.ideaName.toLowerCase()) throw new Error('Study idea name must match the run')
    assertStudyGeography(base.brief, study.plan.geography)
    checkStudySources(study.plan, base.adaptiveStudy?.plan)
    const now = new Date().toISOString()
    const child: RunRecord = {
      id: randomUUID(), title, mode: base.mode, createdAt: now, updatedAt: now, reviewDepth: base.reviewDepth,
      brief: structuredClone(base.brief), input: structuredClone(base.input), coding: structuredClone(base.coding),
      answers: structuredClone(base.answers), settings: structuredClone(base.settings),
      result: structuredClone(base.result), quant: structuredClone(base.quant), populationConfig: structuredClone(base.populationConfig),
      personas: structuredClone(base.personas), threads: structuredClone(base.threads),
      parent: { id: base.id, changes: 'Adaptive customer behavior study using the unchanged baseline' },
      adaptiveStudy: study, chat: [], pinned: [], notes: ['Linked adaptive study. The baseline simulation and written customers are preserved from the parent.'],
    }
    if (includeBaselineNarrative && !base.adaptiveStudy) {
      if (base.audit) child.audit = structuredClone(base.audit)
      if (base.founderPlan) {
        try { validateFounderPlan(base.founderPlan.sections, child); child.founderPlan = structuredClone(base.founderPlan) } catch { /* Baseline evidence may not be present on the child. */ }
      }
    }
    return this.save(child)
  }

  /** Add personas in any batch. Rejects invalid ones with the reasons; keeps valid ones. */
  addPersonas(id: string, list: unknown[], threads: unknown[] = []): { added: number; total: number; errors: string[]; run: RunRecord } {
    const r = this.must(id)
    const paid = r.brief.market ? !isFree(r.brief.market) : false
    const { ok, errors } = validatePersonaSet(list, { paid })
    const byId = new Map<number, Persona>(r.personas.map((p) => [p.id, p]))
    ok.forEach((p) => byId.set(p.id, p))
    r.personas = [...byId.values()].sort((a, b) => a.id - b.id)
    if (threads.length) {
      const t = validateThreads(threads)
      errors.push(...t.errors)
      const m = new Map<string, Thread>(r.threads.map((x) => [x.threadId, x]))
      t.ok.forEach((x) => m.set(x.threadId, x))
      r.threads = [...m.values()]
    }
    this.save(r)
    return { added: ok.length, total: r.personas.length, errors, run: r }
  }

  setAudit(id: string, audit: Omit<Audit, 'writtenAt'>) {
    const r = this.must(id)
    r.audit = { ...audit, writtenAt: new Date().toISOString() }
    return this.save(r)
  }

  logChat(id: string, turn: Omit<ChatTurn, 'at'>) {
    const r = this.must(id)
    r.chat.push({ ...turn, at: new Date().toISOString() })
    this.save(r)
  }

  pin(id: string, spec: unknown) {
    const r = this.must(id)
    r.pinned.push(spec)
    return this.save(r)
  }

  updateHistory(id: string, input: unknown) {
    const patch = z.object({ title: z.string().trim().min(1).max(120).optional(), favorite: z.boolean().optional(), inArchive: z.boolean().optional() }).strict().parse(input)
    const run = this.must(id)
    // Preserve the original model input and its evidence hashes across renames.
    this.save({ ...run, ...patch, title: patch.title ?? run.title })
  }

  duplicate(id: string) {
    const source = this.must(id)
    const copy = { ...source, id: randomUUID(), duplicateOf: id, title: `${source.title.slice(0, 113)} (copy)`, createdAt: new Date().toISOString(), chat: [] }
    delete copy.favorite
    delete copy.inArchive
    delete copy.archived
    delete copy.scenarioDrafts
    return this.save(copy).id
  }

  delete(id: string) {
    if (!RunService.valid(id)) return false
    const f = this.file(id)
    if (!fs.existsSync(f)) return false
    fs.unlinkSync(f)
    return true
  }

  telemetry(id: string) {
    const r = this.must(id)
    if (!r.personas.length) return null
    const t = telemetryOf(r.personas)
    return { telemetry: t, compare: crowdVsRules(r.personas, r.result.final.p50) }
  }

  realworldPrepare(id: string, input: unknown) {
    const r = this.must(id)
    const result = prepareEvidence(r, input)
    if (!result.duplicate) this.save(r)
    return result
  }

  /** Call only after the user explicitly approves the reviewed draft. */
  realworldConfirm(id: string, evidenceId: string) {
    const r = this.must(id)
    const already = r.realworld?.confirmations.some(c => c.evidenceId === evidenceId)
    const result = confirmEvidence(r, evidenceId)
    if (!already) this.save(r)
    return result
  }

  realworldSummary(id: string) { return summarizeEvidence(this.must(id)) }

  marketPrepare(id: string, input: unknown) {
    const r = this.must(id); const result = prepareMarket(r, input)
    if (!result.duplicate) this.save(r)
    return result
  }

  /** Caller must obtain explicit user approval of the draft first. */
  marketConfirm(id: string, evidenceId: string) {
    const r = this.must(id)
    const e = r.marketEvidence?.drafts.find(d => d.id === evidenceId)
    if (!e) throw new Error('Unknown market evidence')
    if (hash(r.input) !== e.snapshotHash) throw new Error('Baseline changed since draft')
    if (!r.marketEvidence!.confirmations.some(c => c.evidenceId === evidenceId)) {
      r.marketEvidence!.confirmations.push({ evidenceId, at: new Date().toISOString() }); this.save(r)
    }
    return { evidence: e, confirmed: true }
  }

  marketSummary(id: string) {
    const r = this.must(id)
    return { evidence: r.marketEvidence ?? { drafts: [], confirmations: [] }, facts: marketFacts(r), note: 'Supplied text verified locally only; no network verification or causal validation.' }
  }

  /** Call only after user approval of these specific changes and rationale. */
  marketRerun(id: string, evidenceId: string, input: unknown) {
    const r = this.must(id); const e = approvedMarket(r, evidenceId)
    const p = z.object({ answers: z.record(z.string(), z.unknown()), because: z.record(z.string(), z.string().trim().min(1)), mappings: z.record(z.string(), z.array(z.string()).min(1)) }).strict().parse(input)
    const keys = Object.keys(p.answers)
    if (!keys.length || [p.because, p.mappings].some(o => Object.keys(o).length !== keys.length || keys.some(k => !Object.hasOwn(o, k)))) throw new Error('Every changed field needs exactly one rationale and finding mapping')
    const parsed = CreateRunZ.shape.answers.partial().strict().parse(p.answers)
    const changes: Record<string, unknown> = {}
    for (const k of keys) {
      // Select only caller-supplied fields: schema defaults must never change other answers.
      const value = (parsed as Record<string, unknown>)[k]
      if (value === undefined || hash(value) !== hash(p.answers[k])) throw new Error('Answer must exactly match the allowed schema without implicit defaults')
      if (p.mappings[k].some(fid => !e.findings.some(f => f.id === fid))) throw new Error('Unknown mapped finding')
      changes[k] = value
    }
    const baseline = CreateRunZ.parse(r.input)
    const link = { runId: id, evidenceId, mappings: p.mappings, because: p.because }
    const child = this.create({ ...baseline, answers: { ...baseline.answers, ...changes }, because: { ...baseline.because, ...p.because } }, { id, changes: JSON.stringify(link) })
    child.marketLink = link
    child.notes.push(`Approved linked market scenario, not causal validation: ${JSON.stringify(link)}. Citations: ${e.findings.filter(f => Object.values(p.mappings).flat().includes(f.id)).map(f => `${f.id}: ${e.sources.find(s => s.id === f.sourceId)!.url}; ${f.locator}; ${f.limitations}`).join(' | ')}`)
    return this.save(child)
  }

  /** Caller must obtain approval of the specific plan before precommitment. */
  experimentPlan(id: string, input: unknown) {
    const r = this.must(id); const before = hash(r.experiments)
    const result = planExperiment(r, input)
    if (hash(r.experiments) !== before) this.save(r)
    return result
  }

  /** Record user-approved observations without changing baseline or fitted model. */
  experimentObserve(id: string, input: unknown) {
    const r = this.must(id); const before = hash(r.experiments)
    const result = observeExperiment(r, input)
    if (hash(r.experiments) !== before) this.save(r)
    return result
  }

  experimentSummary(id: string) { return experimentSummary(this.must(id)) }

  evidenceScenarioPrepare(id: string, input: unknown) {
    const r = this.must(id)
    const draft = prepareScenario(r, input)
    r.scenarioDrafts ??= []; r.scenarioDrafts.push(draft); this.save(r)
    return draft
  }

  evidenceScenarioRun(id: string, draftId: string, approval: unknown) {
    z.literal('explicit_user_approval').parse(approval)
    const r = this.must(id); const d = r.scenarioDrafts?.find(d => d.id === draftId)
    if (!d || hash(r.input) !== d.baselineHash) throw new Error('Unknown draft or changed baseline')
    const checked = prepareScenario(r, { evidenceId: d.evidenceId, reportContext: d.reportContext, contextualRelevance: d.contextualRelevance, mappings: d.mappings, completeness: d.completeness, population: d.population })
    if (checked.evidenceHash !== d.evidenceHash) throw new Error('Evidence changed')
    const baseline = CreateRunZ.parse(r.input)
    const child = this.create({ ...baseline, answers: { ...baseline.answers, ...d.answers }, because: { ...baseline.because, ...d.because } }, { id, changes: `Approved evidence scenario ${draftId}` }, d.priors)
    child.notes.push(JSON.stringify({ parentId: id, draft: d }))
    return this.save(child)
  }

  setFounderPlan(id: string, input: unknown) {
    const r = this.must(id)
    // Validate the complete candidate before mutating or writing: failures cannot partially persist.
    const sections = validateFounderPlan(input, r)
    const serialized = JSON.stringify(sections)
    if (serialized.length > 120000) throw new Error('founder plan exceeds 120000 characters')
    r.founderPlan = { writtenAt: new Date().toISOString(), writer: 'Harness', sections }
    return this.save(r)
  }

  resolveSpecialRequest(id: string, status: SpecialRequestResolutionStatus, note: string) {
    const r = this.must(id)
    if (!r.brief.specialRequests?.trim()) throw new Error('This run has no special request to resolve')
    const clean = note.trim()
    if (clean.length < 3 || clean.length > 2000) throw new Error('Resolution note must be 3 to 2000 characters')
    r.specialRequestResolution = { status, note: clean, updatedAt: new Date().toISOString() }
    return this.save(r)
  }

  runCompletion(id: string) { return founderCompletion(this.must(id)) }

  private must(id: string): RunRecord {
    const r = this.get(id)
    if (!r) throw new Error(`No run with id ${id}`)
    return r
  }
}



