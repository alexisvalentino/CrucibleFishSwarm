// Calibration run: npm run calibrate
// Loads the reference set, makes engine predictions from the blind-coded inputs, freezes them,
// then opens the outcome key and scores every model on held-out folds (CODING.md section 5).
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { runEnsemble } from '../src/engine/simulate'
import { defaultSensitivity } from '../src/engine/drivers'
import type { MarketInputs, TrustKind } from '../src/engine/market'
import { ENGINE } from './backtest'
import { CHECK_FEATURES, checkVector, referenceFeatures } from '../src/engine/reference'
import { ANSWERS, auc, bootstrapAuc, calibrationTable, crossValidate, CV, featureNames, fitLogistic, features, passesGate, toCheck, type CodedInputs, type Row } from './calibrate'

const DIR = path.resolve(import.meta.dirname)
const RESULTS = path.join(DIR, 'results')
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))

interface Coded {
  caseId: string
  inputs: CodedInputs & { pricePerMonth: number }
}

/** Every case file in the set: the original 34 and each batch-3 domain file. */
function load() {
  const caseFiles = [path.join(DIR, 'cases.json'), ...fs.readdirSync(path.join(DIR, 'batch-3')).filter((f) => f.endsWith('-cases.json')).map((f) => path.join(DIR, 'batch-3', f))]
  const ids = caseFiles.flatMap((f) => (readJson(f).cases as Array<{ id: string }>).map((c) => c.id))
  const coded: Coded[] = readJson(path.join(DIR, 'coded.json')).coded
  return { ids, coded: new Map(coded.map((c) => [c.caseId, c])) }
}

const toMarket = (c: Coded['inputs'], ref?: CodedInputs): MarketInputs => ({
  buyer: c.buyer,
  pricePerMonth: c.free ? 0 : c.pricePerMonth,
  frequency: c.frequency,
  trustRisk: c.trustKinds.length > 0,
  trustKinds: c.trustKinds as TrustKind[],
  pain: c.pain,
  switching: c.switching,
  channel: c.channel,
  ...(ref ? { reference: { competition: ref.competition, regulation: ref.regulation, subsidy: ref.subsidy, unitEconomics: ref.unitEconomics } } : {}),
})

it('predicts from coded inputs, freezes, then scores on held-out folds', () => {
  const { ids, coded } = load()
  const missing = ids.filter((id) => !coded.has(id))
  if (missing.length) throw new Error(`Not coded yet: ${missing.join(', ')}`)
  fs.mkdirSync(RESULTS, { recursive: true })

  // 1. Engine predictions from the coded inputs, frozen before the outcome key is opened.
  const predFile = path.join(RESULTS, 'calibration-predictions.json')
  const frozen: Record<string, number> = fs.existsSync(predFile) ? readJson(predFile).p50 : {}
  for (const id of ids) {
    if (frozen[id] !== undefined) continue
    const r = runEnsemble({ ...ENGINE, market: toMarket(coded.get(id)!.inputs), sensitivity: defaultSensitivity() })
    frozen[id] = r.final.p50
  }
  fs.writeFileSync(predFile, JSON.stringify({ engine: ENGINE, p50: frozen }, null, 2) + '\n')

  // 2. Open the outcome key.
  const outFiles = [path.join(DIR, 'outcomes.json'), ...fs.readdirSync(path.join(DIR, 'batch-3')).filter((f) => f.endsWith('-outcomes.json')).map((f) => path.join(DIR, 'batch-3', f))]
  const outcome = new Map<string, string>(outFiles.flatMap((f) => (readJson(f).outcomes as Array<{ caseId: string; direction: string }>).map((o) => [o.caseId, o.direction] as [string, string])))
  const rows: Row[] = ids.map((id) => {
    const d = outcome.get(id)
    if (!d) throw new Error(`No outcome for ${id}`)
    return { caseId: id, p50: frozen[id], inputs: coded.get(id)!.inputs, y: d === 'positive' ? 1 : 0 }
  })
  const y = rows.map((r) => r.y)

  // 3. Score each model on held-out folds.
  const models = (['engine-raw', 'engine-calibrated', 'inputs', 'answers'] as const).map((m) => {
    const cv = crossValidate(rows, m)
    const interval = bootstrapAuc(cv.heldOut, y)
    return { ...cv, interval }
  })
  // Section 7: the answers model is primary from 2026-12-14; the inputs model stays as context.
  const primary = models.find((m) => m.model === 'answers')!
  // Fitted on everything, for reading which inputs matter. Not used to score.
  const full = fitLogistic(rows.map((r) => features(r, 'inputs')), y, CV.lambda)
  const weights = Object.fromEntries(featureNames().map((n, j) => [n, Number(full.w[j].toFixed(3))]))
  const answersFull = fitLogistic(rows.map((r) => checkVector(toCheck(r.inputs))), y, ANSWERS.lambda)
  const r3 = (v: number) => Number(v.toFixed(3))

  // Held-out record of each verdict, at the cut-offs fixed in section 7.
  const [lo, hi] = ANSWERS.cuts
  const band = (a: number, b: number) => {
    const idx = primary.heldOut.map((p, i) => (p >= a && p < b ? i : -1)).filter((i) => i >= 0)
    return { cases: idx.length, good: idx.reduce((s, i) => s + y[i], 0) }
  }
  const bands = [band(-1, lo), band(lo, hi), band(hi, 2)]
  // Held-out AUC inside each domain, to show where the check is weak.
  const domainOf = new Map(caseDomains().map((c) => [c.id, c.domain]))
  const byDomain: Record<string, { n: number; auc: number | null }> = {}
  for (const d of new Set(domainOf.values())) {
    const idx = rows.map((r, i) => (domainOf.get(r.caseId) === d ? i : -1)).filter((i) => i >= 0)
    const a = auc(idx.map((i) => primary.heldOut[i]), idx.map((i) => y[i]))
    byDomain[d] = { n: idx.length, auc: a === null ? null : r3(a) }
  }

  const report = {
    scoredAt: new Date().toISOString(),
    n: rows.length,
    positives: y.filter((v) => v === 1).length,
    distinctEnginePredictions: new Set(rows.map((r) => r.p50.toFixed(6))).size,
    cv: CV,
    answers: ANSWERS,
    models: models.map((m) => ({ model: m.model, auc: r3(m.auc), auc90: m.interval.map(r3), brier: m.brier === null ? null : r3(m.brier), baseRateBrier: r3(m.baseRateBrier) })),
    calibration: calibrationTable(primary.heldOut, y),
    verdictBands: { weak: bands[0], tossup: bands[1], promising: bands[2] },
    byDomain,
    gate: { model: 'answers', passes: passesGate(primary.interval), rule: 'Show a verdict only if the held-out AUC 90% interval is above 0.5.' },
    weightsFittedOnAll: weights,
    answersWeights: Object.fromEntries(CHECK_FEATURES.map((f, j) => [f.name, r3(answersFull.w[j])])),
    heldOut: Object.fromEntries(rows.map((r, i) => [r.caseId, { p: r3(primary.heldOut[i]), y: r.y }])),
  }
  fs.writeFileSync(path.join(RESULTS, 'calibration.json'), JSON.stringify(report, null, 2) + '\n')

  // 4. The app's model: fitted on every case, with each verdict's held-out record. Written only when the gate passes.
  const modelFile = path.resolve(DIR, '../src/engine/reference-model.json')
  const am = report.models.find((m) => m.model === 'answers')!
  if (report.gate.passes) {
    const model = {
      note: 'Generated by npm run calibrate from backtest/. Do not edit by hand.',
      version: 2,
      fittedAt: report.scoredAt,
      cases: rows.length,
      positives: report.positives,
      heldOutAuc: am.auc,
      heldOutAuc90: am.auc90,
      heldOutBrier: am.brier,
      baseRateBrier: am.baseRateBrier,
      features: CHECK_FEATURES.map((f) => f.name),
      b: answersFull.b,
      w: answersFull.w,
      mean: answersFull.mean,
      sd: answersFull.sd,
      cuts: ANSWERS.cuts,
      bands,
    }
    fs.writeFileSync(modelFile, JSON.stringify(model, null, 2) + '\n')
  } else if (fs.existsSync(modelFile)) {
    fs.unlinkSync(modelFile)
  }
  console.log(JSON.stringify({ n: report.n, positives: report.positives, models: report.models, gate: report.gate.passes, verdictBands: report.verdictBands, byDomain }, null, 1))
  expect(rows.length).toBe(ids.length)
  // The app's feature builder must give the same vectors as the harness for every case.
  for (const r of rows) {
    const c = coded.get(r.caseId)!.inputs
    // A case coded as paid with no stated price gets a nominal price, so the app reads it as paid too.
    const m = toMarket(!c.free && c.pricePerMonth <= 0 ? { ...c, pricePerMonth: 1 } : c, c)
    const app = referenceFeatures(m)
    const harness = checkVector(toCheck(r.inputs))
    CHECK_FEATURES.forEach((f, j) => expect(app[f.name], `${r.caseId} ${f.name}`).toBeCloseTo(harness[j], 9))
  }
})

function caseDomains(): Array<{ id: string; domain: string }> {
  const files = [path.join(DIR, 'cases.json'), ...fs.readdirSync(path.join(DIR, 'batch-3')).filter((f) => f.endsWith('-cases.json')).map((f) => path.join(DIR, 'batch-3', f))]
  return files.flatMap((f) => (readJson(f).cases as Array<{ id: string; domain?: string }>).map((c) => ({ id: c.id, domain: c.domain ?? 'southeast-asia' })))
}
