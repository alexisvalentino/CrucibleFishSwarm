import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, redactSecrets } from './config.js'

const FORBIDDEN_IMPORT_PATTERNS = [
  /\b(?:import|from)\s+(?:socket|requests|urllib|urllib3|http|httpx|aiohttp|ftplib|smtplib|telnetlib|xmlrpc)\b/,
  /\b(?:import|from)\s+(?:subprocess|multiprocessing|ctypes|winreg|pty|fcntl)\b/,
  /\bos\.system\s*\(/,
  /\bos\.popen\s*\(/,
  /\bGEMINI_API_KEY\b/,
]

export interface SandboxExecEntry {
  timestamp: string
  script: string
  args: string[]
  exitCode: number
  durationMs: number
  timedOut: boolean
  policyBlocked: boolean
  policyReason?: string
  stdout: string
  stderr: string
  outputHashes: Record<string, string>
}

/**
 * APP-03: Strict path-traversal guard. Ensures target stays inside runDir and RUNS_ROOT.
 */
export function resolveSafeRunPath(runDir: string, relativePath: string): string {
  if (!relativePath || relativePath.includes('\0')) {
    throw new Error('Invalid artifact path.')
  }
  if (path.isAbsolute(relativePath)) {
    throw new Error('Absolute paths are forbidden inside run directory.')
  }
  const normalizedRun = path.resolve(runDir)
  const normalizedRoot = path.resolve(config.runsRoot)
  if (
    normalizedRun !== normalizedRoot &&
    !normalizedRun.startsWith(normalizedRoot + path.sep)
  ) {
    throw new Error('Run directory escapes RUNS_ROOT.')
  }
  const resolved = path.resolve(normalizedRun, relativePath)
  if (
    resolved !== normalizedRun &&
    !resolved.startsWith(normalizedRun + path.sep)
  ) {
    throw new Error(`Path traversal blocked: ${relativePath}`)
  }
  // If path already exists, also verify realpath against symlink escapes
  if (fs.existsSync(resolved)) {
    const realRun = fs.realpathSync(normalizedRun)
    const realTarget = fs.realpathSync(resolved)
    if (realTarget !== realRun && !realTarget.startsWith(realRun + path.sep)) {
      throw new Error(`Symlink escape blocked: ${relativePath}`)
    }
  }
  return resolved
}

export function checkPythonSandboxPolicy(source: string): { ok: boolean; reason?: string } {
  if (!config.sandbox.enabled) return { ok: true }
  for (const rx of FORBIDDEN_IMPORT_PATTERNS) {
    const m = rx.exec(source)
    if (m) {
      return {
        ok: false,
        reason: `Sandbox policy blocked forbidden pattern: "${m[0].trim()}"`,
      }
    }
  }
  return { ok: true }
}

function hashRunOutputs(runDir: string): Record<string, string> {
  const hashes: Record<string, string> = {}
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const rel = path.relative(runDir, full).replace(/\\/g, '/')
      if (entry.isDirectory()) {
        if (entry.name === '__pycache__') continue
        walk(full)
      } else if (entry.isFile() && rel !== 'exec_log.json') {
        const buf = fs.readFileSync(full)
        hashes[rel] = crypto.createHash('sha256').update(buf).digest('hex')
      }
    }
  }
  walk(runDir)
  return hashes
}

function appendExecLog(runDir: string, entry: SandboxExecEntry): void {
  const logPath = resolveSafeRunPath(runDir, 'exec_log.json')
  let entries: SandboxExecEntry[] = []
  if (fs.existsSync(logPath)) {
    try {
      entries = JSON.parse(fs.readFileSync(logPath, 'utf-8'))
    } catch {
      entries = []
    }
  }
  entries.push(entry)
  fs.writeFileSync(logPath, JSON.stringify(entries, null, 2), 'utf-8')
}

/**
 * APP-01 & APP-09: Execute a Python script strictly inside runDir with secrets stripped,
 * import policy verified, timeout enforced, and exec_log.json written.
 */
export async function runPythonInSandbox(
  runDir: string,
  scriptRelPath: string,
  args: string[] = [],
  signal?: AbortSignal,
): Promise<SandboxExecEntry> {
  const start = Date.now()
  const scriptPath = resolveSafeRunPath(runDir, scriptRelPath)
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Script not found: ${scriptRelPath}`)
  }

  const source = fs.readFileSync(scriptPath, 'utf-8')
  const policy = checkPythonSandboxPolicy(source)
  if (!policy.ok) {
    const blocked: SandboxExecEntry = {
      timestamp: new Date().toISOString(),
      script: scriptRelPath,
      args,
      exitCode: 126,
      durationMs: Date.now() - start,
      timedOut: false,
      policyBlocked: true,
      policyReason: policy.reason,
      stdout: '',
      stderr: policy.reason ?? 'Blocked by sandbox policy',
      outputHashes: hashRunOutputs(runDir),
    }
    appendExecLog(runDir, blocked)
    return blocked
  }

  // Minimal stripped environment (APP-01: NEVER pass GEMINI_API_KEY or API tokens)
  const cleanEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '',
    TEMP: process.env.TEMP ?? runDir,
    TMP: process.env.TMP ?? runDir,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    MPLBACKEND: 'Agg',
    CRUCIBLE_SANDBOX: '1',
    CRUCIBLE_RUN_DIR: path.resolve(runDir),
  }
  if (process.env.SYSTEMROOT) cleanEnv.SYSTEMROOT = process.env.SYSTEMROOT
  if (process.env.HOME) cleanEnv.HOME = process.env.HOME
  if (process.env.USERPROFILE) cleanEnv.USERPROFILE = process.env.USERPROFILE
  if (process.env.APPDATA) cleanEnv.APPDATA = process.env.APPDATA
  if (process.env.LOCALAPPDATA) cleanEnv.LOCALAPPDATA = process.env.LOCALAPPDATA

  return new Promise<SandboxExecEntry>((resolve) => {
    const child = spawn(config.pythonBin, [scriptPath, ...args], {
      cwd: path.resolve(runDir),
      env: cleanEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false
    const MAX_CAPTURE = 64_000

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_CAPTURE) stdout += chunk.toString('utf-8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_CAPTURE) stderr += chunk.toString('utf-8')
    })

    const timeoutMs = config.sandbox.timeoutSeconds * 1000
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)

    const onAbort = () => {
      child.kill('SIGKILL')
    }
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }

    child.on('close', (code) => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
      const entry: SandboxExecEntry = {
        timestamp: new Date().toISOString(),
        script: scriptRelPath,
        args,
        exitCode: timedOut ? 124 : (code ?? 1),
        durationMs: Date.now() - start,
        timedOut,
        policyBlocked: false,
        stdout: redactSecrets(stdout.trim()),
        stderr: redactSecrets(stderr.trim()),
        outputHashes: hashRunOutputs(runDir),
      }
      appendExecLog(runDir, entry)
      resolve(entry)
    })

    child.on('error', (err) => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
      const entry: SandboxExecEntry = {
        timestamp: new Date().toISOString(),
        script: scriptRelPath,
        args,
        exitCode: 1,
        durationMs: Date.now() - start,
        timedOut: false,
        policyBlocked: false,
        stdout: '',
        stderr: redactSecrets(String(err)),
        outputHashes: hashRunOutputs(runDir),
      }
      appendExecLog(runDir, entry)
      resolve(entry)
    })
  })
}
