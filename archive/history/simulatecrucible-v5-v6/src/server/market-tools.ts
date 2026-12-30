import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RunService } from '../core/service'
import { MarketRequestZ } from '../core/market-evidence'
import type { UiState } from './ui-state'

const json = (o: unknown, isError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(o, null, 1) }], ...(isError ? { isError: true } : {}) })
export function registerMarketTools(server: McpServer, svc: RunService, ui: UiState) {
 server.registerTool('market_prepare', {
  title: 'Prepare dated market evidence',
  description: 'Prepare dated evidence using research_read receipts {id,retrievalId,quote} or supplied source text. Quotes must match the extracted text. Receipts establish retrieval, not source truth. Review dates, relevance and limitations with the user before market_confirm. Unknown publication dates are ineligible for historical evidence. Survey demand is not observed conversion.',
  inputSchema: { runId: z.string(), ...MarketRequestZ.shape },
 }, async ({ runId, ...input }) => {
  try { return json({ ...svc.marketPrepare(runId, input), instruction: 'Show draft and ask user approval before confirming. Do not change baseline answers.' }) } catch (e) { return json({ error: String(e) }, true) }
 })
 server.registerTool('market_confirm', {
  title: 'Confirm reviewed market evidence', description: 'Call only after explicit user approval of the reviewed evidence draft. Appends approval; does not modify baseline inputs. Approval is not source truth or causal validation.',
  inputSchema: { runId: z.string(), evidenceId: z.string() },
 }, async ({ runId, evidenceId }) => {
  try { return json(svc.marketConfirm(runId, evidenceId)) } catch (e) { return json({ error: String(e) }, true) }
 })
 server.registerTool('market_summary', {
  title: 'Read market evidence and cited facts', description: 'Returns drafts, approval events and confirmed facts with ids. Drafts are not confirmed facts. No network verification or causal claims.',
  inputSchema: { runId: z.string() },
 }, async ({ runId }) => {
  try { return json(svc.marketSummary(runId)) } catch (e) { return json({ error: String(e) }, true) }
 })
 server.registerTool('market_rerun', {
  title: 'Create approved cited market scenario', description: 'Requires confirmed evidence AND caller obtaining explicit user approval of these specific answer changes and rationale first. Supply only allowed create_run answer fields, with a nonempty because rationale and findingIds mapping for each field. Competitor prices never automatically become user prices: proposed pricing requires explicit rationale and user approval. Creates a linked child, leaves baseline unchanged, does not copy fictional personas. A scenario is not causal validation; survey demand is not observed conversion.',
  inputSchema: { runId: z.string(), evidenceId: z.string(), answers: z.record(z.string(), z.unknown()), because: z.record(z.string(), z.string().trim().min(1)), mappings: z.record(z.string(), z.array(z.string()).min(1)) },
 }, async ({ runId, evidenceId, ...input }) => {
  try { const child = svc.marketRerun(runId, evidenceId, input); ui.show(child.id); return json({ runId: child.id, parent: child.parent, linkage: child.marketLink, notes: child.notes }) } catch (e) { return json({ error: String(e) }, true) }
 })
}
