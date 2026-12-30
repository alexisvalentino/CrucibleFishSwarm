import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { compareStudies, StudyPlanZ } from '../core/adaptive-study'
import { IntakeZ, intakeQuestions } from '../core/adaptive-intake'
import { askJojoStudyPlan } from '../core/ask-jojo-study'
import { comparisonTemplate, SyntheticComparisonInputZ } from '../core/synthetic-comparison'
import type { RunService } from '../core/service'
import type { UiState } from './ui-state'
import { GEOGRAPHY_SCOPES } from '../engine/types'

export function registerAdaptiveTools(server: McpServer, service: RunService, ui: UiState) {
  const result = (fn: () => unknown) => {
    try { return { content: [{ type: 'text' as const, text: JSON.stringify(fn()) }] } }
    catch (e) { return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] } }
  }
  server.registerTool('synthetic_comparison_template', {
    description: 'Read an editable first-use comparison plan for a saved run. All weights are assumptions. This does not change the run.',
    inputSchema: { runId: z.string() },
  }, async ({ runId }) => result(() => {
    const run = service.get(runId)
    if (!run) throw new Error('No such run')
    return comparisonTemplate(run)
  }))
  server.registerTool('synthetic_comparison_run', {
    description: 'After the user reviews the assumptions, append a paired synthetic comparison to the same run. One transition weight changes in B. The reviewed plan may also select a country, region, city or specific locations (for example Manila and Cebu City); allocate the requested profile population across those saved locations and report the exact geography. Results depend on assumptions and cannot establish real customer behavior. Never change the baseline run silently.',
    inputSchema: { runId: z.string(), comparison: SyntheticComparisonInputZ },
  }, async ({ runId, comparison }) => result(() => {
    const out = service.saveSyntheticComparison(runId, comparison); ui.show(runId); return out
  }))
  server.registerTool('synthetic_comparison_list', {
    description: 'Read the saved synthetic comparisons for a run.',
    inputSchema: { runId: z.string() },
  }, async ({ runId }) => result(() => {
    const run = service.get(runId)
    if (!run) throw new Error('No such run')
    return run.syntheticComparisons ?? []
  }))
  server.registerTool('study_intake', {
    description: 'Suggest missing hybrid end-to-end input questions plus idea-specific adaptiveHints: business mode, optional websiteUrl, brief, launch geography/scope (disambiguating scope only when unclear), V4 market inputs (workaround, buyer, frequency, pricing & model details, currentSpend), detail (channel, switching, trustKinds, kind-specific supply), V4 idea-check inputs (pain, unitEconomics, competition, regulation/regulated, subsidy), and final specialRequests. Treat returned questions as a coverage checklist—adapt wording and examples to the specific idea, website, and launch place, and ask 1–2 contextual follow-ups for decision-critical nuances beyond the template. Let the simulation handle journey design and public geography research automatically.',
    inputSchema: IntakeZ.shape,
  }, async args => result(() => intakeQuestions(args)))

  server.registerTool('study_preset', {
    description: 'Read the Ask Jojo support study plan. Supply the saved brief’s target, region, geographic scope and sample size when available. Population and behavior include assumptions.',
    inputSchema: { preset: z.literal('ask_jojo'), target: z.string().max(400).optional(), region: z.string().max(120).optional(),
      scope: z.enum(GEOGRAPHY_SCOPES).optional(), days: z.number().int().min(0).max(3650).optional(), profiles: z.number().int().min(100).max(500).optional() },
  }, async args => result(() => askJojoStudyPlan(args)))

  server.registerTool('study_prepare', {
    description: 'Attach or revise a draft adaptive study. Copy the selected brief place into geography.place and scope into geography.scope. Review geographic relationships and weights, customer attributes, channels, journey and metric denominators. Cite sources for supported weights and label assumptions.',
    inputSchema: { runId: z.string(), seed: z.number().int().min(0).max(0xffffffff), plan: StudyPlanZ },
  }, async ({ runId, seed, plan }) => result(() => {
    const out = service.studyPrepare(runId, plan, seed); ui.show(runId); return out
  }))

  server.registerTool('study_review', {
    description: 'Read the saved study plan, assumptions, report and a page of synthetic profiles and journeys. Use offset to inspect further profiles.',
    inputSchema: { runId: z.string(), offset: z.number().int().min(0).default(0) },
  }, async ({ runId, offset }) => result(() => {
    const view = service.studyView(runId)
    if (!view) throw new Error('No adaptive study on this run')
    return { status: view.study.status, seed: view.study.seed, plan: view.study.plan, report: view.report, geographyReview: view.geographyReview,
      profiles: view.study.profiles.slice(offset, offset + 20), journeys: view.study.journeys.filter(j => j.profileId > offset && j.profileId <= offset + 20) }
  }))

  server.registerTool('study_approve', {
    description: 'Call only after the user explicitly approves the specific population, journey and assumptions. Then call study_run. Approval freezes the study.',
    inputSchema: { runId: z.string() },
  }, async ({ runId }) => result(() => { const out = service.studyApprove(runId); ui.show(runId); return out }))

  server.registerTool('study_run', {
    description: 'Compute a seeded journey for each approved profile and 12-seed repeatability under the same assumptions. Counts use explicit denominators. Repeatability measures simulation variation, not accuracy against real customers.',
    inputSchema: { runId: z.string() },
  }, async ({ runId }) => result(() => { const out = service.studyRun(runId); ui.show(runId); return out }))

  server.registerTool('study_repeat', {
    description: 'Check a completed study across repeated seeds using the same assumptions. The primary profiles and journeys stay unchanged. Ranges describe simulation variation only.',
    inputSchema: { runId: z.string(), repetitions: z.number().int().min(2).max(30).default(12) },
  }, async ({ runId, repetitions }) => result(() => { const out = service.studyRepeat(runId, repetitions); ui.show(runId); return out }))

  server.registerTool('study_fork', {
    description: 'Create a linked draft with the same baseline and a revised study plan or seed. The original remains unchanged. Review and approve the new study before running it.',
    inputSchema: { runId: z.string(), title: z.string().min(2).max(120), plan: StudyPlanZ.optional(), seed: z.number().int().min(0).max(0xffffffff).optional() },
  }, async ({ runId, title, plan, seed }) => result(() => {
    const view = service.studyView(runId)
    if (!view) throw new Error('No study to fork')
    const child = service.forkStudy(runId, title, plan ?? view.study.plan, seed ?? view.study.seed)
    ui.show(child.id); return { runId: child.id, parentId: runId, status: child.adaptiveStudy?.status }
  }))

  server.registerTool('study_compare', {
    description: 'Compare completed studies of the same idea. Changes are reported only for matching metric definitions and windows. Differences reflect assumptions and seeded paths.',
    inputSchema: { beforeId: z.string(), afterId: z.string() },
  }, async ({ beforeId, afterId }) => result(() => {
    const a = service.studyView(beforeId), b = service.studyView(afterId)
    if (!a || !b) throw new Error('Both runs need an adaptive study')
    return { beforeId, afterId, metrics: compareStudies(a.study, b.study) }
  }))
}
