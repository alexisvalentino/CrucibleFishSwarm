import fs from 'node:fs'
import path from 'node:path'
import rikonaSnapshot from '../data/demos/rikona.json'
import expeditionSnapshot from '../data/demos/100x-os.json'
import { approveStudy, prepareStudy, runStudy, type AdaptiveStudy } from '../src/core/adaptive-study'

function hydrateStudy(study: AdaptiveStudy | undefined): AdaptiveStudy | undefined {
  if (!study || study.profiles.length === study.plan.profileSize) return study
  const computed = runStudy(approveStudy(prepareStudy(study.plan, study.seed), study.approval ?? 'user'))
  return { ...computed, ...(study.repeatability ? { repeatability: study.repeatability } : {}) }
}

/** Copy bundled examples once into an empty workspace. Ordinary run edits and deletions never touch the fixtures. */
export function initializeDemos(dataDir: string) {
  const runs = path.join(dataDir, 'runs')
  const marker = path.join(dataDir, '.demos-initialized')
  if (fs.existsSync(marker)) return
  fs.mkdirSync(runs, { recursive: true })
  if (!fs.readdirSync(runs).length) {
    const { rikona } = rikonaSnapshot
    const { expedition } = expeditionSnapshot
    const demos = [
      { ...rikona, id: 'demo-rikona', title: 'RIKONA (Demo)', reviewDepth: 'deep', chat: [], notes: [], pinned: [],
        adaptiveStudy: hydrateStudy(rikona.adaptiveStudy as AdaptiveStudy | undefined) },
      { ...expedition, id: 'demo-100x-os', title: '100XVC - Expedition 2027 (100X OS) (Demo)', reviewDepth: 'deep', chat: [], notes: [], pinned: [],
        adaptiveStudy: hydrateStudy(expedition.adaptiveStudy as AdaptiveStudy | undefined) },
    ]
    for (const demo of demos) {
      fs.writeFileSync(path.join(runs, `${demo.id}.json`), JSON.stringify(demo), { flag: 'wx' })
    }
  }
  fs.writeFileSync(marker, '1\n')
}