import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RunService } from '../core/service'
import { ReplayStore, replayTargetSchema } from '../quant/replay'

export function registerReplayTools(server: McpServer, svc: RunService) {
  // Lazy creation: merely listing tools must not create benchmark records.
  const store = () => new ReplayStore(svc.replayDirectory)
  const json = (value: unknown, isError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 1) }], ...(isError ? { isError: true } : {}) })
  server.registerTool('replay_freeze', {
    title: 'Freeze a historical replay',
    description: 'Research a generic pre-cutoff brief and dated feature sources without using target outcomes. Excludes same company group and temporally ineligible references. Existing reference metadata may be insufficient: abstention is expected, never invent dates to obtain a prediction. This is historical replay, not prospective proof. Cannot establish source truth or model amnesia.',
    inputSchema: { target: replayTargetSchema },
  }, async ({ target }) => {
    try { return json(store().freeze(target, svc.referenceCases)) } catch (e) { return json({ error: String(e) }, true) }
  })
  server.registerTool('replay_reveal', {
    title: 'Record an outcome after freezing',
    description: 'Record a separately sourced historical outcome only after a frozen target exists. Outcomes cannot change the prediction. Require user authorization before recording benchmark outcomes; do not treat buyer activity as startup survival.',
    inputSchema: { caseId: z.string(), outcome: z.object({ direction: z.enum(['positive', 'negative']), publishedAt: z.string(), url: z.string(), quote: z.string() }).strict() },
  }, async ({ caseId, outcome }) => {
    try { return json(store().reveal(caseId, outcome)) } catch (e) { return json({ error: String(e) }, true) }
  })
  server.registerTool('replay_report', {
    title: 'Read frozen replay evaluation',
    description: 'Report coverage, abstentions, Brier, prevalence baseline, accuracy and AUC by domain with insufficient-data flags. Historical replay is not a prospective validation; AUC is not percent accuracy.',
    inputSchema: {},
  }, async () => {
    try { return json(store().report()) } catch (e) { return json({ error: String(e) }, true) }
  })
}