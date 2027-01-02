// Update the saved Ask Jojo run without replacing its baseline history.
import path from 'node:path'
import { RunService } from '../src/core/service'
import { updateAskJojoRun } from './ask-jojo-update'

const ROOT = path.resolve(__dirname, '..')
const dataDir = process.env.SIMULATECRUCIBLE_DATA ?? path.join(ROOT, 'data')
const svc = new RunService(path.join(dataDir, 'runs'), path.join(ROOT, 'data', 'reference', 'cases.json'))
const runId = process.argv[2]
if (!runId) throw new Error('Pass the saved Ask Jojo run ID to update it')
const run = updateAskJojoRun(svc, runId)
console.log(`Updated ${run.title} (${run.id}): ${run.adaptiveStudy?.profiles.length} synthetic profiles, ${run.adaptiveStudy?.journeys.length} simulated journeys.`)

