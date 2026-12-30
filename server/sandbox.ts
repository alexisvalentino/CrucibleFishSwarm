import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, redactSecrets } from './config.js'

const FORBIDDEN_MODULES = new Set([
  'socket', 'requests', 'urllib', 'urllib3', 'http', 'httpx', 'aiohttp',
  'ftplib', 'smtplib', 'telnetlib', 'xmlrpc', 'subprocess', 'multiprocessing',
  'ctypes', 'winreg', 'pty', 'fcntl', 'importlib', 'webbrowser', 'ssl',
  'builtins', 'runpy', 'shutil', 'code',
])

const FORBIDDEN_IMPORT_PATTERNS = [
  /\b(?:import|from)\s+(?:socket|requests|urllib|urllib3|http|httpx|aiohttp|ftplib|smtplib|telnetlib|xmlrpc|webbrowser|ssl)\b/,
  /\b(?:import|from)\s+(?:subprocess|multiprocessing|ctypes|winreg|pty|fcntl|importlib|builtins|runpy|shutil|code)\b/,
  /\b__import__\s*\(/,
  /(?<!\.)\b(?:eval|exec|compile)\s*\(/,
  /\bos\.(?:system|popen|startfile|exec[lv]p?e?|spawn[lv]p?e?)\s*\(/,
  /\b__builtins__\b/,
  /\bGEMINI_API_KEY\b/,
]

function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    const until = Date.now() + ms
    while (Date.now() < until) {
      // brief spin fallback
    }
  }
}

export function atomicWriteFileSync(filePath: string, content: string): void {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmpPath, content, 'utf-8')
    const maxRenameAttempts = 4 // initial attempt + 3 Windows-safe retries
    for (let attempt = 0; attempt < maxRenameAttempts; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath)
        break
      } catch (renameErr) {
        const code = (renameErr as NodeJS.ErrnoException | undefined)?.code
        const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES'
        if (!retryable || attempt === maxRenameAttempts - 1) {
          throw renameErr
        }
        sleepSync(15 * (1 << attempt))
      }
    }
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
    } catch {
      // ignore cleanup error
    }
    throw err
  }
}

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

function buildCleanPythonEnv(runDir?: string): NodeJS.ProcessEnv {
  // Minimal stripped environment (APP-01: NEVER pass GEMINI_API_KEY or API tokens)
  const cleanEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '',
    TEMP: process.env.TEMP ?? runDir ?? '',
    TMP: process.env.TMP ?? runDir ?? '',
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    MPLBACKEND: 'Agg',
    CRUCIBLE_SANDBOX: '1',
  }
  if (runDir) cleanEnv.CRUCIBLE_RUN_DIR = path.resolve(runDir)
  if (process.env.SYSTEMROOT) cleanEnv.SYSTEMROOT = process.env.SYSTEMROOT
  if (process.env.HOME) cleanEnv.HOME = process.env.HOME
  if (process.env.USERPROFILE) cleanEnv.USERPROFILE = process.env.USERPROFILE
  if (process.env.APPDATA) cleanEnv.APPDATA = process.env.APPDATA
  if (process.env.LOCALAPPDATA) cleanEnv.LOCALAPPDATA = process.env.LOCALAPPDATA
  return cleanEnv
}

const PY_AST_CHECK_CODE = `
import ast, json, re, sys
src = sys.stdin.read()
forbidden_mods = set(json.loads(sys.argv[1])) | {"builtins", "runpy", "shutil", "code"}
forbidden_calls = {"__import__", "eval", "exec", "compile"}
forbidden_attr_calls = {"system", "popen", "import_module", "__import__", "startfile"}
forbidden_getattr_attrs = forbidden_attr_calls | {"eval", "exec", "compile"}
forbidden_dunders = {"__builtins__", "__subclasses__", "__globals__", "__import__", "__loader__", "__spec__"}
exec_spawn_rx = re.compile(r"^(?:exec[lv]p?e?|spawn[lv]p?e?)$")
def fail(reason):
    print(json.dumps({"ok": False, "reason": reason}))
    sys.exit(0)
try:
    tree = ast.parse(src)
except SyntaxError as e:
    fail(f"Python syntax error: {e.msg} (line {e.lineno})")
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        for alias in node.names:
            root = (alias.name or "").split(".")[0]
            if root in forbidden_mods:
                fail(f"AST sandbox blocked forbidden import: {alias.name}")
    elif isinstance(node, ast.ImportFrom):
        root = (node.module or "").split(".")[0]
        if root in forbidden_mods:
            fail(f"AST sandbox blocked forbidden from-import: {node.module}")
    elif isinstance(node, ast.Name):
        if node.id == "__builtins__":
            fail("AST sandbox blocked __builtins__ access")
    elif isinstance(node, ast.Attribute):
        if node.attr in forbidden_dunders:
            fail(f"AST sandbox blocked forbidden attribute access: .{node.attr}")
    elif isinstance(node, ast.Subscript):
        sl = node.slice
        if isinstance(sl, ast.Constant) and sl.value == "__builtins__":
            fail("AST sandbox blocked __builtins__ subscript access")
    elif isinstance(node, ast.Call):
        fn = node.func
        if isinstance(fn, ast.Name):
            if fn.id in forbidden_calls:
                fail(f"AST sandbox blocked forbidden builtin call: {fn.id}()")
            if fn.id in ("getattr", "setattr"):
                if len(node.args) < 2:
                    fail(f"AST sandbox blocked malformed {fn.id}() call")
                target = node.args[0]
                if isinstance(target, ast.Name) and target.id in ("os", "sys", "builtins", "__builtins__"):
                    fail(f"AST sandbox blocked {fn.id}() on sensitive module: {target.id}")
                attr_arg = node.args[1]
                if not (isinstance(attr_arg, ast.Constant) and isinstance(attr_arg.value, str)):
                    fail(f"AST sandbox blocked dynamic {fn.id}() with non-literal attribute")
                attr_name = attr_arg.value
                if attr_name.startswith("__") or attr_name in forbidden_getattr_attrs or exec_spawn_rx.match(attr_name):
                    fail(f"AST sandbox blocked forbidden {fn.id}(..., {attr_name!r})")
        elif isinstance(fn, ast.Attribute):
            if fn.attr in forbidden_attr_calls or exec_spawn_rx.match(fn.attr):
                fail(f"AST sandbox blocked forbidden attribute call: .{fn.attr}()")
print(json.dumps({"ok": True}))
`.trim()

export function checkPythonSandboxPolicy(source: string, runAstCheck = false): { ok: boolean; reason?: string } {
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
  if (runAstCheck) {
    try {
      const res = spawnSync(config.pythonBin, ['-c', PY_AST_CHECK_CODE, JSON.stringify(Array.from(FORBIDDEN_MODULES))], {
        input: source,
        encoding: 'utf-8',
        timeout: 4000,
        env: buildCleanPythonEnv(),
        windowsHide: true,
      })
      if (res.error) {
        const errCode = (res.error as NodeJS.ErrnoException).code
        console.warn(
          `[CrucibleFish] Python AST sandbox check skipped (binary "${config.pythonBin}" could not execute: ${errCode ?? res.error.message}); falling back to static regex policy.`,
        )
        return { ok: true }
      }
      if (res.status !== 0) {
        const errOut = redactSecrets((res.stderr || res.stdout || '').trim()).slice(0, 240)
        console.warn(
          `[CrucibleFish] Python AST sandbox check exited with status ${res.status}${errOut ? `: ${errOut}` : ''}`,
        )
        return {
          ok: false,
          reason: `AST sandbox check failed (exit ${res.status})${errOut ? `: ${errOut}` : ''}`,
        }
      }
      try {
        const parsed = JSON.parse((res.stdout || '').trim()) as { ok: boolean; reason?: string }
        if (typeof parsed?.ok !== 'boolean') {
          throw new Error('Missing boolean "ok" field in AST response')
        }
        if (!parsed.ok) return parsed
      } catch (parseErr) {
        const rawOut = redactSecrets((res.stdout || '').trim()).slice(0, 200)
        console.warn(
          `[CrucibleFish] Python AST sandbox check returned unparseable JSON (${parseErr instanceof Error ? parseErr.message : String(parseErr)}): ${rawOut}`,
        )
        return {
          ok: false,
          reason: 'AST sandbox check returned invalid JSON output',
        }
      }
    } catch (err) {
      console.warn(
        `[CrucibleFish] Python AST sandbox check threw unexpectedly (${err instanceof Error ? err.message : String(err)}); falling back to static regex policy.`,
      )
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
  atomicWriteFileSync(logPath, JSON.stringify(entries, null, 2))
}

/**
 * APP-01 & APP-09: Execute a Python script strictly inside runDir with secrets stripped,
 * regex + AST import policy verified, timeout enforced, and exec_log.json written atomically.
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
  const policy = checkPythonSandboxPolicy(source, true)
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

  const cleanEnv = buildCleanPythonEnv(runDir)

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
