// Runs the same server without a window (for the Harness on a machine with no display, and for tests).
import path from 'node:path'
import { initializeDemos } from './demo-runs'
import { startAppServer } from '../src/server/app-server'

const ROOT = path.resolve(__dirname, '..')
const dataDir = process.env.SIMULATECRUCIBLE_DATA ?? path.join(ROOT, 'data')
initializeDemos(dataDir)
startAppServer({ dataDir, referenceFile: path.join(ROOT, 'data', 'reference', 'cases.json'), port: Number(process.env.SIMULATECRUCIBLE_PORT ?? 47321) }).then((s) => {
  console.log(`SimulateCrucible server on ${s.url}/mcp  (token in ${path.join(dataDir, 'secrets', 'token.txt')})`)
})
