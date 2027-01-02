import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { countryIndicator, readResearch, searchResearch } from '../core/research'

export function registerResearchTools(server: McpServer) {
  const call = async (fn: () => Promise<unknown>) => {
    try { return { content: [{ type: 'text' as const, text: JSON.stringify(await fn()) }] } }
    catch (e) { return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] } }
  }
  server.registerTool('research_search', {
    description: 'Find focused source leads. Auto uses web search when configured and Crossref scholarly metadata otherwise. Search snippets are not verified evidence. Read original sources with research_read.',
    inputSchema: { query: z.string().trim().min(3).max(600), provider: z.enum(['auto', 'web', 'scholarly']).default('auto'), count: z.number().int().min(1).max(20).default(8) },
  }, async ({ query, provider, count }) => call(() => searchResearch(query, provider, count)))
  server.registerTool('research_read', {
    description: 'Read a public HTML, PDF, JSON or text source. Returns extracted text, retrieval date and a receipt ID for market_prepare. Check original tables, coverage and publication dates. Scanned PDFs may need separate extraction.',
    inputSchema: { url: z.url() },
  }, async ({ url }) => call(() => readResearch(url)))
  server.registerTool('research_indicator', {
    description: 'Read a World Bank country indicator series with its definition, units, years and source URLs. Missing observations remain null. National figures do not establish local customer behavior.',
    inputSchema: {
      country: z.string().regex(/^[A-Za-z]{2,3}$/), indicator: z.string().regex(/^[A-Z0-9.]{3,40}$/),
      from: z.number().int().min(1960).max(2100), to: z.number().int().min(1960).max(2100),
    },
  }, async ({ country, indicator, from, to }) => call(() => {
    if (to < from || to - from > 59) throw new Error('Choose an ordered range of at most 60 years.')
    return countryIndicator(country, indicator, from, to)
  }))
}
