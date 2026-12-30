import { z } from 'zod'
import { STATES, type ActivityBand, type CohortPriors, type FeatureBand, type State } from './types'

export const MIN_ROWS = 10
export const MAX_ROWS = 10_000
export const MAX_BYTES = 1_000_000
export const K_ANON = 5

/** Only these fields survive reduction. Anything else is dropped before simulation. */
export const ALLOWED_FIELDS = ['status', 'ageBand', 'region', 'activeDaysLast30', 'featuresUsed'] as const

const PII_KEY = /(^|_)(name|first|last|email|e-mail|phone|mobile|address|street|zip|postcode|id|uuid|user|customer|account|ip|message|note|comment|text|body|dob|birth|ssn)s?(_|$)/i

const Row = z.object({
  status: z.enum(STATES),
  ageBand: z.string().max(16).optional(),
  region: z.string().max(32).optional(),
  activeDaysLast30: z.number().int().min(0).max(30).optional(),
  featuresUsed: z.array(z.string().max(64)).max(100).optional(),
})

export interface ReduceReport {
  priors: CohortPriors
  rejectedRows: number
  droppedFields: string[]
  piiFields: string[]
  statusCounts: Record<State, number>
  /** 2-way and 3-way cells after k-anonymity roll-up; smaller groups appear as `Other`. */
  joint2: Array<{ status: State | 'Other'; activity: ActivityBand | 'Other'; count: number }>
}

export const activityBand = (d: number | undefined): ActivityBand =>
  d === undefined || d <= 0 ? '0' : d <= 7 ? '1-7' : d <= 15 ? '8-15' : '16-30'

export const featureBand = (f: string[] | undefined): FeatureBand =>
  !f || f.length === 0 ? '0' : f.length <= 2 ? '1-2' : '3+'

export class GroundingError extends Error {}

/** What each status means, for the template and the upload help. */
export const STATUS_HELP: Record<State, string> = {
  unaware: 'has not heard of the product',
  heard: 'knows about it but has not tried it',
  trying: 'signed up or on a trial, not yet a regular user',
  using: 'uses it regularly without paying',
  paying: 'pays for it',
  stopped: 'stopped using it but may come back',
  left: 'cancelled or gone for good',
}

/** A downloadable CSV with every allowed column, one example row per status. Fewer than MIN_ROWS rows, so it can't be uploaded unedited. */
export function customerCsvTemplate(): string {
  const examples: Array<[State, string, string, number, string]> = [
    ['heard', '25-34', 'US', 0, ''],
    ['trying', '35-44', 'EU', 3, 'board'],
    ['using', '25-34', 'APAC', 12, 'board;reports'],
    ['paying', '45-54', 'US', 22, 'board;reports;integrations'],
    ['stopped', '35-44', 'EU', 0, 'board'],
    ['left', '25-34', 'APAC', 0, ''],
  ]
  return [ALLOWED_FIELDS.join(','), ...examples.map((r) => r.join(','))].join('\n') + '\n'
}

/** Split one CSV line, honouring double quotes and "" escapes. */
function csvCells(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"'), i++
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') out.push(cur), (cur = '')
    else cur += ch
  }
  out.push(cur)
  return out.map((c) => c.trim())
}

/**
 * Turn customer CSV into the same row objects as the JSON format. The first line names the columns.
 * featuresUsed lists features separated by ; or |. Empty cells are left out. Quoted cells may not contain line breaks.
 */
export function parseCustomerCsv(text: string): Array<Record<string, unknown>> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) throw new GroundingError('The CSV needs a header row and at least one customer row.')
  const head = csvCells(lines[0])
  if (!head.includes('status')) throw new GroundingError('The CSV needs a "status" column. Download the template to see the format.')
  return lines.slice(1).map((line) => {
    const cells = csvCells(line)
    const row: Record<string, unknown> = {}
    head.forEach((k, i) => {
      const v = cells[i] ?? ''
      if (!k || v === '') return
      if (k === 'status') row[k] = v.toLowerCase()
      else if (k === 'activeDaysLast30') row[k] = Number(v)
      else if (k === 'featuresUsed') row[k] = v.split(/[;|]/).map((f) => f.trim()).filter(Boolean)
      else row[k] = v
    })
    return row
  })
}

/** Reduce an uploaded file, CSV or JSON, chosen by its name or, failing that, its first character. */
export function reduceCustomerFile(text: string, fileName = ''): ReduceReport {
  if (new Blob([text]).size >= MAX_BYTES) throw new GroundingError('File must be under 1 MB.')
  const json = /\.json$/i.test(fileName) || (!/\.csv$/i.test(fileName) && /^\s*[[{]/.test(text))
  return json ? reduceCustomerJson(text) : reduceRows(parseCustomerCsv(text))
}

/**
 * Reduce uploaded customer JSON to grouped counts. Runs in the browser; raw rows
 * never leave this function. Names, IDs, contacts and free text are stripped.
 */
export function reduceCustomerJson(text: string): ReduceReport {
  if (new Blob([text]).size >= MAX_BYTES) throw new GroundingError('File must be under 1 MB.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new GroundingError('File is not valid JSON.')
  }
  if (!Array.isArray(data)) throw new GroundingError('Expected a JSON array of customer rows.')
  return reduceRows(data)
}

function reduceRows(data: unknown[]): ReduceReport {
  if (data.length < MIN_ROWS || data.length > MAX_ROWS)
    throw new GroundingError(`Expected ${MIN_ROWS}–${MAX_ROWS.toLocaleString()} rows, found ${data.length}.`)

  const dropped = new Set<string>()
  const pii = new Set<string>()
  const rows: Array<{ status: State; activity: ActivityBand; features: FeatureBand }> = []
  let rejected = 0

  for (const raw of data) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      rejected++
      continue
    }
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(raw)) {
      if ((ALLOWED_FIELDS as readonly string[]).includes(k)) clean[k] = v
      else if (PII_KEY.test(k)) pii.add(k)
      else dropped.add(k)
    }
    const parsed = Row.safeParse(clean)
    if (!parsed.success) {
      rejected++
      continue
    }
    rows.push({
      status: parsed.data.status,
      activity: activityBand(parsed.data.activeDaysLast30),
      features: featureBand(parsed.data.featuresUsed),
    })
  }
  if (rows.length < MIN_ROWS) throw new GroundingError(`Only ${rows.length} rows passed validation; need at least ${MIN_ROWS}.`)

  const statusCounts = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<State, number>
  for (const r of rows) statusCounts[r.status]++

  const key3 = (r: (typeof rows)[number]) => `${r.status}|${r.activity}|${r.features}`
  const cells3 = new Map<string, number>()
  for (const r of rows) cells3.set(key3(r), (cells3.get(key3(r)) ?? 0) + 1)
  const joint3: CohortPriors['joint3'] = []
  let suppressed = 0
  for (const [k, count] of cells3) {
    if (count < K_ANON) {
      suppressed += count
      continue
    }
    const [status, activity, features] = k.split('|') as [State, ActivityBand, FeatureBand]
    joint3.push({ status, activity, features, count })
  }
  // A fixed order, so the same customers in a different row order give the same run. Profiles pick
  // a cell by position in this list; in file order, re-sorting an export changed the forecast.
  const ACT: ActivityBand[] = ['0', '1-7', '8-15', '16-30']
  const FEAT: FeatureBand[] = ['0', '1-2', '3+']
  joint3.sort((a, b) => STATES.indexOf(a.status) - STATES.indexOf(b.status) || ACT.indexOf(a.activity) - ACT.indexOf(b.activity) || FEAT.indexOf(a.features) - FEAT.indexOf(b.features))

  const cells2 = new Map<string, number>()
  for (const r of rows) cells2.set(`${r.status}|${r.activity}`, (cells2.get(`${r.status}|${r.activity}`) ?? 0) + 1)
  const joint2: ReduceReport['joint2'] = []
  let other2 = 0
  for (const [k, count] of cells2) {
    if (count < K_ANON) other2 += count
    else {
      const [status, activity] = k.split('|') as [State, ActivityBand]
      joint2.push({ status, activity, count })
    }
  }
  if (other2 > 0) joint2.push({ status: 'Other', activity: 'Other', count: other2 })

  // Marginal shares with small statuses rolled into the largest group so no <5 group is exposed.
  const shares = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<State, number>
  const largest = STATES.reduce((a, s) => (statusCounts[s] > statusCounts[a] ? s : a), STATES[0])
  for (const s of STATES) {
    const c = statusCounts[s]
    if (c >= K_ANON) shares[s] += c / rows.length
    else shares[largest] += c / rows.length
  }
  const safeCounts = Object.fromEntries(
    STATES.map((s) => [s, statusCounts[s] >= K_ANON ? statusCounts[s] : 0]),
  ) as Record<State, number>

  return {
    priors: { rowCount: rows.length, stateShares: shares, joint3, suppressedRows: suppressed },
    rejectedRows: rejected,
    droppedFields: [...dropped].sort(),
    piiFields: [...pii].sort(),
    statusCounts: safeCounts,
    joint2,
  }
}
