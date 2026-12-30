// Import before any module that initializes config, the orchestrator or chat.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-check-'))
process.env.RUNS_ROOT = root
process.env.CRUCIBLE_AUTO_PURGE_ON_CLOSE = 'false'
if (process.env.NODE_TEST_CONTEXT || process.argv.includes('--offline') || process.env.CRUCIBLE_VERIFY_LIVE !== '1') {
  process.env.GEMINI_API_KEY = 'your_gemini_api_key_here'
}
process.once('exit', () => {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
})