import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { addJourneys, approveTraction, createTraction, JourneyZ, summarizeTraction, type TractionBrief, type TractionStudy } from '../core/traction'

export class TractionStore {
  constructor(private dir: string) {}

  private file(seed: number) { return path.join(this.dir, `${z.number().int().min(0).max(0xffffffff).parse(seed)}.json`) }

  get(seed: number): TractionStudy | null {
    const file = this.file(seed)
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) as TractionStudy : null
  }

  list() {
    return fs.existsSync(this.dir) ? fs.readdirSync(this.dir).filter(f => /^\d+\.json$/.test(f)).map(f => Number(f.slice(0, -5))).sort((a, b) => a - b) : []
  }

  private save(study: TractionStudy) {
    const file = this.file(study.seed)
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(study))
    fs.renameSync(`${file}.tmp`, file)
    return study
  }

  private must(seed: number) {
    const study = this.get(seed)
    if (!study) throw new Error('No traction study with this seed')
    return study
  }

  create(brief: TractionBrief, seed: number) {
    const existing = this.get(seed)
    if (existing && (existing.brief.ideaName !== brief.ideaName || existing.brief.profileSize !== brief.profileSize)) throw new Error('Choose a new seed for a different idea or cohort size')
    return existing ?? this.save(createTraction(brief, seed))
  }

  approve(seed: number) { return this.save(approveTraction(this.must(seed))) }
  append(seed: number, journeys: unknown) { return this.save(addJourneys(this.must(seed), journeys)) }
  page(seed: number, after: number) {
    const study = this.must(seed)
    const logged = new Set(study.journeys.map(j => j.profileId))
    return { approved: study.approved, ...summarizeTraction(study), profiles: study.profiles.filter(p => p.id > after).slice(0, 20).map(p => ({ ...p, journeyLogged: logged.has(p.id) })) }
  }
}

export function registerTractionTools(server: McpServer, store: TractionStore) {
  const seed = z.number().int().min(0).max(0xffffffff)
  const tool = (fn: () => unknown) => {
    try { return { content: [{ type: 'text' as const, text: JSON.stringify(fn()) }] } }
    catch (e) { return { isError: true, content: [{ type: 'text' as const, text: String(e) }] } }
  }
  server.registerTool('traction_create', {
    description: 'Generate a reviewable, synthetic customer cohort for any idea. Include explicit target geography (global, country, region, city, district, or community), profile fields, channels, behaviors, and topics. Ask the user to review and approve before role-playing outcomes.',
    inputSchema: { brief: z.object({ ideaName: z.string().min(2), targetUsers: z.string().min(2), geography: z.object({ scope: z.enum(['global', 'country', 'region', 'city', 'district', 'community']), locations: z.array(z.string().min(1)).min(1), source: z.string().optional() }), profileSize: z.number().int().min(100).max(500).default(100), profileFields: z.array(z.string().min(1)).min(1), channelOptions: z.array(z.string().min(1)).min(1), behaviorOptions: z.array(z.string().min(1)).min(1), topicOptions: z.array(z.string().min(1)) }), seed },
  }, async ({ brief, seed }) => tool(() => { store.create(brief, seed); return store.page(seed, 0) }))
  server.registerTool('traction_review', {
    description: 'Read population metrics, approval status, results when complete, and up to 20 profiles after the supplied ID. Use the frozen profile context, exact outreach copy and the prototype snapshot. Do not target desired adoption or topic counts.',
    inputSchema: { seed, after: z.number().int().min(0).default(0) },
  }, async ({ seed, after }) => tool(() => store.page(seed, after)))
  server.registerTool('traction_add_journeys', {
    description: 'After UI approval, save fictional first-contact role-plays (one per profile including ignored). Assume one exposure per profile. Classify the first landing route; asked means a concern was entered in the simulated prototype, not that it was answered. Why is a hypothesis. Do not contact real people or submit to the live website.',
    inputSchema: { seed, journeys: z.array(JourneyZ).min(1).max(20) },
  }, async ({ seed, journeys }) => tool(() => { const study = store.append(seed, journeys); return { logged: study.journeys.length, ...summarizeTraction(study) } }))
}