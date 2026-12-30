import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DESKTOP_DIR = __dirname
const BUILD_SERVER_DIR = path.join(DESKTOP_DIR, 'build-server')
const STAGED_ROOT = path.join(DESKTOP_DIR, 'staged')
const APP_SERVER_DIR = path.join(STAGED_ROOT, 'app-server')
const PYTHON_ENGINE_EXE = path.join(DESKTOP_DIR, 'build-python', 'dist', 'crucible-engine', 'crucible-engine.exe')

const BACKEND_DEP_NAMES = [
  '@google/genai',
  'cors',
  'dotenv',
  'express',
  'playwright-core',
  'zod',
]

function run(cmd, args, cwd) {
  console.log(`[stage] > ${cmd} ${args.join(' ')} (cwd=${cwd})`)
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required source directory: ${src}`)
  }
  fs.mkdirSync(dest, { recursive: true })
  fs.cpSync(src, dest, { recursive: true, force: true })
}

function copyFile(src, dest) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required source file: ${src}`)
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
}

function main() {
  if (!fs.existsSync(PYTHON_ENGINE_EXE)) {
    throw new Error(`Bundled Python engine not found at ${PYTHON_ENGINE_EXE}. Run "npm run build:python" first.`)
  }

  // 1. Build frontend SPA (dist/) without modifying web source
  console.log('[stage] Building Vite frontend...')
  run('npm', ['run', 'build'], ROOT)

  // 2. Compile Express backend TypeScript into desktop/build-server/
  console.log('[stage] Compiling backend TypeScript...')
  if (fs.existsSync(BUILD_SERVER_DIR)) {
    fs.rmSync(BUILD_SERVER_DIR, { recursive: true, force: true })
  }
  run('npx', ['tsc', '-p', path.join('desktop', 'tsconfig.server.build.json')], ROOT)

  const compiledServerDir = path.join(BUILD_SERVER_DIR, 'server')
  if (!fs.existsSync(path.join(compiledServerDir, 'index.js'))) {
    throw new Error(`Expected compiled server at ${path.join(compiledServerDir, 'index.js')}`)
  }

  // 3. Stage clean app-server/ directory
  console.log('[stage] Assembling desktop/staged/app-server...')
  if (fs.existsSync(APP_SERVER_DIR)) {
    fs.rmSync(APP_SERVER_DIR, { recursive: true, force: true })
  }
  fs.mkdirSync(APP_SERVER_DIR, { recursive: true })

  // Compiled JS server + entry script
  copyDir(compiledServerDir, path.join(APP_SERVER_DIR, 'server'))
  copyFile(path.join(DESKTOP_DIR, 'server-entry.mjs'), path.join(APP_SERVER_DIR, 'server-entry.mjs'))

  // Built frontend + public avatars (needed by orchestrator for PDF agent badges)
  copyDir(path.join(ROOT, 'dist'), path.join(APP_SERVER_DIR, 'dist'))
  copyDir(path.join(ROOT, 'public', 'avatars'), path.join(APP_SERVER_DIR, 'public', 'avatars'))

  // Read-only server assets (agents, prompts, skills, engine scripts & reference data, RAG corpus)
  copyFile(
    path.join(ROOT, 'server', 'agents', 'manifest.json'),
    path.join(APP_SERVER_DIR, 'server', 'agents', 'manifest.json'),
  )
  copyDir(
    path.join(ROOT, 'server', 'agents', 'prompts'),
    path.join(APP_SERVER_DIR, 'server', 'agents', 'prompts'),
  )
  copyDir(
    path.join(ROOT, 'server', 'agents', 'skills'),
    path.join(APP_SERVER_DIR, 'server', 'agents', 'skills'),
  )
  copyDir(
    path.join(ROOT, 'server', 'rag', 'corpus'),
    path.join(APP_SERVER_DIR, 'server', 'rag', 'corpus'),
  )

  const engineFiles = [
    'crucible_simulate.py',
    'crucible_journey.py',
    'crucible_common.py',
    'crucible_bayesian.py',
    'crucible_audit.py',
    'crucible_charts.py',
    'crucible_pdf.py',
    'reference-model.json',
    'reference-cases.json',
  ]
  for (const file of engineFiles) {
    copyFile(
      path.join(ROOT, 'server', 'engine', file),
      path.join(APP_SERVER_DIR, 'server', 'engine', file),
    )
  }

  // Copy .env.example as template (NEVER copy .env)
  copyFile(path.join(ROOT, '.env.example'), path.join(APP_SERVER_DIR, '.env.example'))

  // 4. Write minimal backend package.json and install only backend runtime deps
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'))
  const backendDeps = {}
  for (const name of BACKEND_DEP_NAMES) {
    if (!rootPkg.dependencies?.[name]) {
      throw new Error(`Expected dependency "${name}" in root package.json`)
    }
    backendDeps[name] = rootPkg.dependencies[name]
  }

  const stagedPkg = {
    name: 'cruciblefish-swarm-server',
    version: rootPkg.version || '1.0.0',
    private: true,
    type: 'module',
    dependencies: backendDeps,
  }
  fs.writeFileSync(
    path.join(APP_SERVER_DIR, 'package.json'),
    JSON.stringify(stagedPkg, null, 2) + '\n',
    'utf-8',
  )

  console.log('[stage] Installing production backend dependencies into staged/app-server...')
  run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], APP_SERVER_DIR)

  // Keep upstream licenses, notices and attributions (including .md/.txt files).
  const nmDir = path.join(APP_SERVER_DIR, 'node_modules')
  const PRUNE_DIRS = new Set(['@types', 'undici-types', 'test', 'tests', '__tests__', 'example', 'examples'])
  const PRUNE_EXTS = ['.d.ts', '.d.mts', '.d.cts', '.map', '.flow', '.tsbuildinfo']
  let prunedCount = 0
  const pruneWalk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const lower = entry.name.toLowerCase()
      if (entry.isDirectory()) {
        if (PRUNE_DIRS.has(lower)) {
          fs.rmSync(full, { recursive: true, force: true })
          prunedCount++
          continue
        }
        pruneWalk(full)
      } else if (
        PRUNE_EXTS.some((ext) => lower.endsWith(ext)) ||
        lower === 'changelog' ||
        lower === 'history' ||
        lower === '.npmignore' ||
        lower === '.eslintrc' ||
        lower === '.prettierrc'
      ) {
        fs.unlinkSync(full)
        prunedCount++
      }
    }
  }
  if (fs.existsSync(nmDir)) {
    pruneWalk(nmDir)
    console.log(`[stage] Pruned ${prunedCount} non-runtime files/dirs from staged node_modules.`)
  }

  copyFile(path.join(ROOT, 'LICENSE'), path.join(APP_SERVER_DIR, 'LICENSE'))
  for (const dep of BACKEND_DEP_NAMES) {
    const dir = path.join(nmDir, dep)
    if (!fs.readdirSync(dir).some((name) => /^licen[sc]e(?:[.\-_]|$)/i.test(name))) {
      throw new Error(`Missing staged license for ${dep}; check third-party notices before packaging.`)
    }
  }

  // Verify no accidental .env leaked into staged directory
  const leakedEnv = path.join(APP_SERVER_DIR, '.env')
  if (fs.existsSync(leakedEnv)) {
    fs.unlinkSync(leakedEnv)
  }

  console.log('[stage] Done! Staged server ready at:', APP_SERVER_DIR)
}

main()
