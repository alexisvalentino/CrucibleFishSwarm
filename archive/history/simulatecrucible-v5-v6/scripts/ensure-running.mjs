// Makes sure the SimulateCrucible window and server are up, starting them if not, then exits 0.
// The /runcrucible skill runs this first, so "/runcrucible start" opens the app by itself.
//
//   node scripts/ensure-running.mjs
//
// It never touches any other project: everything is resolved from this file's own location.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA = process.env.SIMULATECRUCIBLE_DATA ?? path.join(ROOT, 'data')
const CONN = path.join(DATA, 'connection.json')
const say = (m) => console.log(m)

async function alive() {
  if (!fs.existsSync(CONN)) return false
  try {
    const c = JSON.parse(fs.readFileSync(CONN, 'utf8'))
    const res = await fetch(`${c.apiUrl}/ui`, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(2000) })
    return res.ok
  } catch { return false }
}

if (await alive()) { say(`already running (${path.basename(ROOT)})`); process.exit(0) }

// Not running. A stale connection file would make the check above pass for a dead app, so remove it.
try { fs.rmSync(CONN, { force: true }) } catch { /* ignore */ }

if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
  say('installing packages (first run only)...')
  await new Promise((res, rej) => spawn('npm', ['install'], { cwd: ROOT, stdio: 'inherit', shell: true }).on('exit', (c) => (c === 0 ? res() : rej(new Error('npm install failed')))))
}
if (!fs.existsSync(path.join(ROOT, 'dist-electron', 'main.cjs')) || !fs.existsSync(path.join(ROOT, 'dist-ui', 'index.html'))) {
  say('building (first run only)...')
  await new Promise((res, rej) => spawn('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: true }).on('exit', (c) => (c === 0 ? res() : rej(new Error('npm run build failed')))))
}

// Detached, so the window outlives this script and the chat command that started it.
const env = { ...process.env, SIMULATECRUCIBLE_DATA: DATA }
delete env.ELECTRON_RUN_AS_NODE
const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, ['.'], { cwd: ROOT, env, detached: true, stdio: 'ignore', windowsHide: false })
child.unref()
say('Starting Crucible Fish...')

for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 500))
  if (await alive()) { say('running'); process.exit(0) }
}
console.error('The app did not come up within 20 seconds. Run "npm run electron" in the project folder to see the error.')
process.exit(1)
