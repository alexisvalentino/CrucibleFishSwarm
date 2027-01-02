import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RunService } from '../core/service'
import { ExperimentPlanZ, ExperimentObserveZ } from '../core/experiment'
const json = (value: unknown, isError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 1) }], ...(isError ? { isError: true } : {}) })
/** Parent tool registry calls this explicitly. No UI or live experiment execution. */
export function registerExperimentTools(server: McpServer, svc: RunService) {
 server.registerTool('experiment_plan', {
  title: 'Precommit approved experiment plan',
  description: 'Review population, eligibility, success definition, horizon, minimum sample and directional thresholds with the user. Call only after explicit approval and before collecting outcomes. Freezes baseline result and input hash. Unsupported metrics have null model predictions. No live experiment is launched; no scientific validation or power claim.',
  inputSchema: { runId: z.string(), ...ExperimentPlanZ.shape },
 }, async ({ runId, ...input }) => { try { return json(svc.experimentPlan(runId, input)) } catch (e) { return json({ error: String(e) }, true) } })
 server.registerTool('experiment_observe', {
  title: 'Append approved observed experiment counts',
  description: 'After user reviews and approves actual counts and supplied source locator, exact quote and extracted text, append observations against a precommitted plan. Never invent customer results. Definitions must exactly match the plan. Supplied text is checked locally, not independently verified. Does not train or refit the model. Idempotent retries; conflicting ids are refused.',
  inputSchema: { runId: z.string(), ...ExperimentObserveZ.shape },
 }, async ({ runId, ...input }) => { try { return json(svc.experimentObserve(runId, input)) } catch (e) { return json({ error: String(e) }, true) } })
 server.registerTool('experiment_summary', {
  title: 'Read experiment plans and observations',
  description: 'Read frozen plans and separate observed counts with descriptive go/fix/stop/insufficient decisions. Not confidence intervals, statistical power, causal proof or automatic scientific validation. Never use observed outcomes as fitted training.',
  inputSchema: { runId: z.string() },
 }, async ({ runId }) => { try { return json(svc.experimentSummary(runId)) } catch (e) { return json({ error: String(e) }, true) } })
}
