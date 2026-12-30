// Chart specs. The agent (or a pinned dashboard) names a chart type and a few options. It never passes data:
// buildChart reads every plotted value from the stored run. Unknown types or options are errors, not guesses.
import { z } from 'zod'

export const CHART_TYPES = [
  'study_metrics', 'study_paths', 'study_locations', 'study_segments', 'study_channels', 'study_timing', 'study_topics',
  // run overview (rules simulation)
  'fan', 'states_area', 'net_flow', 'state_funnel', 'driver_bars', 'rate_tornado', 'segment_bars', 'lever_bars', 'trait_radar', 'wom_network',
  // customers (written personas)
  'dot_grid', 'persona_sankey', 'archetype_retention', 'archetype_sunburst', 'churn_reasons', 'churn_heatmap', 'age_strip', 'city_bars', 'crowd_vs_rules',
  // validation and quant
  'roc', 'reliability', 'case_map', 'analog_bars', 'mc_hist', 'idea_weights', 'domain_auc', 'oot_bars',
] as const
export type ChartType = (typeof CHART_TYPES)[number]

export const CHART_INFO: Record<ChartType, { group: 'overview' | 'customers' | 'validation'; title: string; question: string; needs: 'run' | 'personas' | 'validation'; badge: 'SIMULATED' | 'WRITTEN' | 'FITTED' | 'MEASURED' }> = {
  study_metrics: { group: 'overview', title: 'Customer outcomes', question: 'How often does each modeled outcome occur within its eligible group?', needs: 'run', badge: 'SIMULATED' },
  study_paths: { group: 'overview', title: 'Customer journey paths', question: 'Where do simulated customers move through the journey?', needs: 'run', badge: 'SIMULATED' },
  study_locations: { group: 'overview', title: 'Outcomes by location', question: 'How does the selected outcome vary by location?', needs: 'run', badge: 'SIMULATED' },
  study_segments: { group: 'customers', title: 'Outcomes by customer group', question: 'How does the selected outcome vary by customer attributes?', needs: 'run', badge: 'SIMULATED' },
  study_channels: { group: 'customers', title: 'Outcomes by channel', question: 'How does the selected outcome vary by discovery channel?', needs: 'run', badge: 'SIMULATED' },
  study_timing: { group: 'overview', title: 'Journey completion timing', question: 'When do simulated journeys end?', needs: 'run', badge: 'SIMULATED' },
  study_topics: { group: 'customers', title: 'Contact topics', question: 'Which topics appear in simulated journeys?', needs: 'run', badge: 'SIMULATED' },
  fan: { group: 'overview', title: 'Active share over time', question: 'How many simulated customers are still using it, day by day, and how sure is the model?', needs: 'run', badge: 'SIMULATED' },
  states_area: { group: 'overview', title: 'Where customers are each day', question: 'How does the mix of unaware, trying, using, paying and stopped customers change?', needs: 'run', badge: 'SIMULATED' },
  net_flow: { group: 'overview', title: 'New active vs stopped per day', question: 'On which days do people start and stop?', needs: 'run', badge: 'SIMULATED' },
  state_funnel: { group: 'overview', title: 'How far customers got', question: 'How many ever heard, tried, used and paid?', needs: 'run', badge: 'SIMULATED' },
  driver_bars: { group: 'overview', title: 'What moves the result', question: 'Which drivers help or drag the day-30 active share?', needs: 'run', badge: 'SIMULATED' },
  rate_tornado: { group: 'overview', title: 'Which guesses matter most', question: 'Which hand-set rate moves the result most when it is wrong?', needs: 'run', badge: 'SIMULATED' },
  segment_bars: { group: 'overview', title: 'Active share by rules group', question: 'Which of the four rules groups holds on best?', needs: 'run', badge: 'SIMULATED' },
  lever_bars: { group: 'overview', title: 'What would change the result', question: 'Which single change gives the best day-30 active share?', needs: 'run', badge: 'SIMULATED' },
  trait_radar: { group: 'overview', title: 'Who the simulated customers are', question: 'What do the four rules groups look like on need, price, trust, reach and engagement?', needs: 'run', badge: 'SIMULATED' },
  wom_network: { group: 'overview', title: 'Word-of-mouth network', question: 'Who is connected to whom, and who ended up active?', needs: 'run', badge: 'SIMULATED' },
  dot_grid: { group: 'customers', title: '100 written customers', question: 'Who stayed, who left, by archetype and day?', needs: 'personas', badge: 'WRITTEN' },
  persona_sankey: { group: 'customers', title: 'Day 1 to Day 14 to Day 30 flow', question: 'Where do customers drop off between checkpoints?', needs: 'personas', badge: 'WRITTEN' },
  archetype_retention: { group: 'customers', title: 'Retention by archetype', question: 'Which archetypes hold on at day 1, 14 and 30?', needs: 'personas', badge: 'WRITTEN' },
  archetype_sunburst: { group: 'customers', title: 'Archetype to outcome', question: 'How does each archetype split between staying and leaving?', needs: 'personas', badge: 'WRITTEN' },
  churn_reasons: { group: 'customers', title: 'What customers liked least', question: 'Which feature or step do customers name most as the worst?', needs: 'personas', badge: 'WRITTEN' },
  churn_heatmap: { group: 'customers', title: 'Worst feature by archetype', question: 'Who is bothered by what?', needs: 'personas', badge: 'WRITTEN' },
  age_strip: { group: 'customers', title: 'Age and outcome by archetype', question: 'Do older or younger customers drop off?', needs: 'personas', badge: 'WRITTEN' },
  city_bars: { group: 'customers', title: 'Where the customers are', question: 'How are the written customers spread across places, and who stayed?', needs: 'personas', badge: 'WRITTEN' },
  crowd_vs_rules: { group: 'customers', title: 'Written customers vs rules', question: 'Do the written customers and the rules simulation agree?', needs: 'personas', badge: 'WRITTEN' },
  roc: { group: 'validation', title: 'Idea check: ROC curve', question: 'How well does the idea check rank past launches it has not seen?', needs: 'validation', badge: 'FITTED' },
  reliability: { group: 'validation', title: 'Idea check: reliability', question: 'When it says 70%, do about 70% of past launches scale?', needs: 'validation', badge: 'FITTED' },
  case_map: { group: 'validation', title: 'Where this idea sits among 158 past launches', question: 'Which past launches are most like this one?', needs: 'validation', badge: 'FITTED' },
  analog_bars: { group: 'validation', title: 'Nearest past launches', question: 'Which past launches are closest in answers, and how did they end?', needs: 'run', badge: 'MEASURED' },
  mc_hist: { group: 'validation', title: 'Spread over random reruns', question: 'How much does chance alone move the day-30 active share?', needs: 'run', badge: 'SIMULATED' },
  idea_weights: { group: 'validation', title: 'What the idea check weighs', question: 'Which answers raise or lower the idea check?', needs: 'validation', badge: 'FITTED' },
  domain_auc: { group: 'validation', title: 'Where the idea check works', question: 'In which kinds of business does the idea check rank launches well?', needs: 'validation', badge: 'FITTED' },
  oot_bars: { group: 'validation', title: 'Train on earlier, test on later', question: 'Does the idea check hold up on launches from after the ones it learned from?', needs: 'validation', badge: 'FITTED' },
}

export const ChartSpecZ = z.object({
  type: z.enum(CHART_TYPES),
  title: z.string().max(120).optional(),
  options: z
    .object({
      /** dot_grid and others: which day's outcome colours the dots. */
      day: z.union([z.literal(1), z.literal(14), z.literal(30)]).optional(),
      /** Show only one archetype (customers charts). */
      archetype: z.enum(['HAIR_ON_FIRE_POWER_USER', 'PRAGMATIC_URBAN_MAINSTREAM', 'SKEPTICAL_INCUMBENT_LOYALIST', 'PRICE_SENSITIVE_FREE_RIDER', 'B2B_SUPPLY_SIDE_PARTNER']).optional(),
      /** states_area: show shares of everyone (false) or stack to 100% of those reached (true). */
      percent: z.boolean().optional(),
      /** fan: also draw each seed? Not stored per seed, so this only toggles the range band. */
      band: z.boolean().optional(),
      /** Top N bars for ranked charts. */
      top: z.number().int().min(3).max(30).optional(),
      /** Study charts: select a metric or a segment field from the study plan. */
      metric: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/).optional(),
      field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/).optional(),
    })
    .strict()
    .default({}),
})
export type ChartSpec = z.infer<typeof ChartSpecZ>

export interface ChartResult {
  type: ChartType
  title: string
  question: string
  badge: 'SIMULATED' | 'WRITTEN' | 'FITTED' | 'MEASURED'
  /** An ECharts option. Plain JSON: no functions, so it can cross the MCP boundary and be stored. */
  option: Record<string, unknown>
  /** The stored fields this chart read. Shown under the chart. */
  source: string[]
  /** One honest sentence about what the chart does not show. */
  caveat: string
  /** The plotted values as rows, for CSV export and for the agent to quote. */
  table: { columns: string[]; rows: Array<Array<string | number>> }
}
