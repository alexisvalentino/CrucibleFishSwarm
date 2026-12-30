// Builds the blind briefs a coder sees: brief text and facts only, with no id, brand, outcome or
// earlier coding. Writes backtest/blind/<n>.json, numbered in a shuffled order, and a private
// key file mapping numbers to case ids that the coder never reads.
import fs from 'node:fs'
import path from 'node:path'

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const files = [path.join(DIR, 'cases.json'), ...fs.readdirSync(path.join(DIR, 'batch-3')).filter((f) => f.endsWith('-cases.json')).map((f) => path.join(DIR, 'batch-3', f))]
const cases = files.flatMap((f) => read(f).cases)

const out = path.join(DIR, 'blind')
fs.mkdirSync(out, { recursive: true })
const keyFile = path.join(DIR, 'blind-key.json')
const key = fs.existsSync(keyFile) ? read(keyFile) : {}
const known = new Set(Object.values(key))
let next = Math.max(0, ...Object.keys(key).map(Number)) + 1

// Seeded shuffle so the order doesn't follow domains or outcomes.
let s = 20261213
const r = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
const fresh = cases.filter((c) => !known.has(c.id)).map((c) => [r(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1])
for (const c of fresh) {
  const b = c.brief
  // The first 34 cases have no facts list; their price note is the one pre-launch fact they record.
  const facts = b.facts ?? c.facts ?? (c.coding?.pricePerMonth ? [`Price at launch: ${c.coding.pricePerMonth}`] : [])
  const blind = { n: next, market: c.market, launchYear: String(c.launch).slice(0, 4), idea: b.ideaName, targetUsers: b.targetUsers, coreOffer: b.coreOffer, currentWorkaround: b.currentWorkaround, facts }
  fs.writeFileSync(path.join(out, `${String(next).padStart(3, '0')}.json`), JSON.stringify(blind, null, 2) + '\n')
  key[next] = c.id
  next++
}
fs.writeFileSync(keyFile, JSON.stringify(key, null, 2) + '\n')
console.log(`${fresh.length} new blind briefs, ${Object.keys(key).length} in total`)
