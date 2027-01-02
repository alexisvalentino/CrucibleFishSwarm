// Starts the Electron window. A shell with ELECTRON_RUN_AS_NODE set makes Electron behave as plain Node and crash
// on startup, so this removes it. The window stays attached to this terminal; close the window or press Ctrl+C to stop.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'

const electron = createRequire(import.meta.url)('electron')
if (typeof electron !== 'string' || !fs.existsSync(electron)) { console.error('Electron is not installed. Run: npm install'); process.exit(1) }
if (!fs.existsSync('dist-electron/main.cjs') || !fs.existsSync('dist-ui/index.html')) { console.error('Not built yet. Run: npm run build'); process.exit(1) }

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, ['.'], { stdio: 'inherit', env })
child.on('exit', (code) => process.exit(code ?? 0))