// Merges blind coder output (backtest/blind/<n>.coded.json) into backtest/coded.json by case id,
// using the private key. Checks every value against the CODING.md tables and stops on anything else.
import fs from 'node:fs'
import path from 'node:path'

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
const key = read(path.join(DIR, 'blind-key.json'))
const ALLOWED = {
  buyer: ['consumer', 'smb', 'enterprise', 'developer'],
  frequency: ['daily', 'weekly', 'monthly', 'rarely'],
  pain: ['low', 'medium', 'high'],
  switching: ['easy', 'some', 'hard'],
  channel: ['unsure', 'warm', 'community', 'paid', 'sales'],
  competition: ['none', 'weak', 'strong'],
  regulation: ['none', 'some', 'heavy'],
  unitEconomics: ['good', 'thin', 'unknown'],
}
const TRUST = ['money', 'home', 'children', 'health', 'data']

const coded = []
const problems = []
for (const [n, caseId] of Object.entries(key)) {
  const f = path.join(DIR, 'blind', `${String(n).padStart(3, '0')}.coded.json`)
  if (!fs.existsSync(f)) {
    problems.push(`${n}: not coded`)
    continue
  }
  const c = read(f)
  const inp = c.inputs ?? {}
  for (const [k, vs] of Object.entries(ALLOWED)) if (!vs.includes(inp[k])) problems.push(`${n}: ${k}=${inp[k]}`)
  if (!Array.isArray(inp.trustKinds) || inp.trustKinds.some((k) => !TRUST.includes(k))) problems.push(`${n}: trustKinds=${JSON.stringify(inp.trustKinds)}`)
  if (typeof inp.free !== 'boolean' || typeof inp.subsidy !== 'boolean') problems.push(`${n}: free/subsidy not boolean`)
  if (typeof inp.pricePerMonth !== 'number' || inp.pricePerMonth < 0) problems.push(`${n}: pricePerMonth=${inp.pricePerMonth}`)
  coded.push({ caseId, inputs: inp, why: c.why ?? {} })
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
fs.writeFileSync(path.join(DIR, 'coded.json'), JSON.stringify({ note: 'Blind-coded inputs: each coder saw only the anonymised brief in blind/<n>.json (no id, brand or outcome). See CODING.md.', coded }, null, 2) + '\n')
console.log(`coded.json: ${coded.length} cases`)
