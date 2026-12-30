const { app, BrowserWindow, Menu, ipcMain, safeStorage, shell, dialog } = require('electron')
const { spawn, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { randomBytes } = require('node:crypto')

// ---------------------------------------------------------------------------
// Paths & AppData bootstrap (must happen before app.whenReady)
// ---------------------------------------------------------------------------
app.setName('CrucibleFishSwarm')

const customUserData = (process.env.CRUCIBLE_DESKTOP_USER_DATA || '').trim()
const USER_DATA_DIR = customUserData
  ? path.resolve(customUserData)
  : path.join(app.getPath('appData'), 'CrucibleFishSwarm')
app.setPath('userData', USER_DATA_DIR)

const ENV_FILE_PATH = path.join(USER_DATA_DIR, '.env')
const SECRETS_FILE_PATH = path.join(USER_DATA_DIR, 'secrets.json')
const PROVIDER_FILE_PATH = path.join(USER_DATA_DIR, 'provider-settings.json')
const LOG_FILE_PATH = path.join(USER_DATA_DIR, 'desktop.log')
const DEFAULT_RUNS_DIR = path.join(USER_DATA_DIR, 'runs')

const isSmokeTest = process.argv.includes('--smoke-test')
const smokeTestOutArg = process.argv.find((a) => a.startsWith('--smoke-test-out='))
const smokeTestOutPath = smokeTestOutArg ? smokeTestOutArg.slice('--smoke-test-out='.length) : ''
const smokeTestKeepAliveMsArg = process.argv.find((a) => a.startsWith('--smoke-test-keepalive-ms='))
const smokeTestKeepAliveMs = smokeTestKeepAliveMsArg
  ? Number.parseInt(smokeTestKeepAliveMsArg.slice('--smoke-test-keepalive-ms='.length), 10) || 0
  : 0

// Enforce single instance for normal interactive launches
let hasSingleInstanceLock = true
if (!isSmokeTest) {
  hasSingleInstanceLock = app.requestSingleInstanceLock()
  if (!hasSingleInstanceLock) {
    app.quit()
  }
}

let mainWindow = null
let setupWindow = null
let serverProc = null
let serverPort = 8000
let serverReadyUrl = ''
let shutdownToken = ''
let serverLogTail = []
let activeApiKeyForRedaction = ''
let providerKeysForRedaction = []
let isQuitting = false

// ---------------------------------------------------------------------------
// Resource resolution (dev vs packaged)
// ---------------------------------------------------------------------------
function getResourcePaths() {
  if (app.isPackaged) {
    const serverRoot = path.join(process.resourcesPath, 'app-server')
    return {
      serverRoot,
      serverEntry: path.join(serverRoot, 'server-entry.mjs'),
      envExample: path.join(serverRoot, '.env.example'),
      pythonBin: path.join(process.resourcesPath, 'python-engine', 'crucible-engine.exe'),
      iconPath: path.join(__dirname, 'assets', 'icon.ico'),
    }
  }
  const serverRoot = path.join(__dirname, 'staged', 'app-server')
  return {
    serverRoot,
    serverEntry: path.join(serverRoot, 'server-entry.mjs'),
    envExample: path.join(serverRoot, '.env.example'),
    pythonBin: path.join(__dirname, 'build-python', 'dist', 'crucible-engine', 'crucible-engine.exe'),
    iconPath: path.join(__dirname, 'assets', 'icon.ico'),
  }
}

// ---------------------------------------------------------------------------
// Logging & redaction
// ---------------------------------------------------------------------------
function redact(input) {
  let out = String(input ?? '')
  if (activeApiKeyForRedaction && activeApiKeyForRedaction.length >= 8) {
    out = out.split(activeApiKeyForRedaction).join('[REDACTED_API_KEY]')
  }
  for (const key of providerKeysForRedaction) out = out.split(key).join('[REDACTED_API_KEY]')
  out = out.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_GEMINI_KEY]')
  out = out.replace(/(Authorization:\s*Bearer\s+)[^\s"']+/gi, '$1[REDACTED]')
  out = out.replace(/([?&](?:key|api_key|token)=)[^&\s"']+/gi, '$1[REDACTED]')
  return out
}

function appendLog(line) {
  const clean = redact(line)
  const stamped = `[${new Date().toISOString()}] ${clean}`
  serverLogTail.push(stamped)
  if (serverLogTail.length > 150) {
    serverLogTail = serverLogTail.slice(-150)
  }
  try {
    fs.mkdirSync(USER_DATA_DIR, { recursive: true })
    fs.appendFileSync(LOG_FILE_PATH, stamped + '\n', 'utf-8')
  } catch {
    // Ignore log write errors
  }
}

// ---------------------------------------------------------------------------
// .env & safeStorage management
// ---------------------------------------------------------------------------
function isPlaceholderKey(key) {
  const v = String(key || '').trim()
  return !v || v === 'your_gemini_api_key_here' || v.startsWith('your_')
}

function parseEnvContent(text) {
  const out = {}
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

function upsertEnvContent(existingText, updates) {
  const lines = String(existingText || '').split(/\r?\n/)
  const remaining = new Map(Object.entries(updates))
  const result = lines.map((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return line
    const eq = line.indexOf('=')
    if (eq <= 0) return line
    const key = line.slice(0, eq).trim()
    if (remaining.has(key)) {
      const val = remaining.get(key)
      remaining.delete(key)
      return `${key}=${val}`
    }
    return line
  })
  if (remaining.size > 0) {
    if (result.length > 0 && result[result.length - 1].trim() !== '') {
      result.push('')
    }
    for (const [k, v] of remaining.entries()) {
      result.push(`${k}=${v}`)
    }
  }
  return result.join('\n').replace(/\n*$/, '\n')
}

function ensureUserEnvFile() {
  fs.mkdirSync(USER_DATA_DIR, { recursive: true })
  fs.mkdirSync(DEFAULT_RUNS_DIR, { recursive: true })
  if (fs.existsSync(ENV_FILE_PATH)) return

  // If user placed a portable .env right next to the .exe, import it on first run
  const portableDir = (process.env.PORTABLE_EXECUTABLE_DIR || '').trim()
  if (portableDir) {
    const siblingEnv = path.join(portableDir, '.env')
    if (fs.existsSync(siblingEnv)) {
      try {
        fs.copyFileSync(siblingEnv, ENV_FILE_PATH)
        appendLog(`Imported initial .env from portable directory: ${siblingEnv}`)
        return
      } catch (err) {
        appendLog(`Failed to import sibling .env: ${err.message}`)
      }
    }
  }

  const { envExample } = getResourcePaths()
  let template = ''
  if (fs.existsSync(envExample)) {
    template = fs.readFileSync(envExample, 'utf-8')
  } else {
    template = [
      '# CrucibleFishSwarm Desktop Configuration (.env)',
      'GEMINI_API_KEY=your_gemini_api_key_here',
      'GEMINI_ORCHESTRATOR_MODEL=gemini-4-neon',
      'GEMINI_SPECIALIST_MODEL=gemini-4-neon',
      'GEMINI_FAST_MODEL=gemini-4-helium',
      'CRUCIBLE_EPHEMERAL_DEFAULT=true',
      'CRUCIBLE_AUTO_PURGE_ON_CLOSE=false',
      'HOST=127.0.0.1',
      'PORT=8000',
      '',
    ].join('\n')
  }
  fs.writeFileSync(ENV_FILE_PATH, template, 'utf-8')
}

function readEncryptedKey() {
  if (!fs.existsSync(SECRETS_FILE_PATH)) return ''
  try {
    const raw = JSON.parse(fs.readFileSync(SECRETS_FILE_PATH, 'utf-8'))
    if (!raw?.geminiApiKeyEnc) return ''
    if (!safeStorage.isEncryptionAvailable()) return ''
    return safeStorage.decryptString(Buffer.from(raw.geminiApiKeyEnc, 'base64')).trim()
  } catch (err) {
    appendLog(`Could not decrypt secrets.json: ${err.message}`)
    return ''
  }
}

function writeEncryptedKey(apiKey) {
  if (!apiKey) {
    if (fs.existsSync(SECRETS_FILE_PATH)) fs.unlinkSync(SECRETS_FILE_PATH)
    return
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows credential encryption (safeStorage) is unavailable on this machine.')
  }
  const enc = safeStorage.encryptString(apiKey).toString('base64')
  fs.writeFileSync(
    SECRETS_FILE_PATH,
    JSON.stringify({ version: 1, geminiApiKeyEnc: enc, updatedAt: new Date().toISOString() }, null, 2) + '\n',
    'utf-8',
  )
}

const COMPATIBLE_MODES = ['openai-compatible', 'anthropic-compatible']
const isCompatibleMode = mode => COMPATIBLE_MODES.includes(mode)

function readProviderSettings() {
  try {
    if (!fs.existsSync(PROVIDER_FILE_PATH)) return { profiles: {} }
    const stored = JSON.parse(fs.readFileSync(PROVIDER_FILE_PATH, 'utf-8'))
    const mode = ['gemini', 'offline'].includes(stored.mode) || isCompatibleMode(stored.mode) ? stored.mode : undefined
    const profiles = {}
    for (const apiMode of COMPATIBLE_MODES) {
      // The previous release saved one compatible profile in `backup`.
      const value = stored.profiles?.[apiMode] ?? (stored.backup?.mode === apiMode ? stored.backup : undefined)
      if (value?.mode !== apiMode || typeof value.baseUrl !== 'string' || typeof value.model !== 'string' || typeof value.encryptedKey !== 'string') continue
      profiles[apiMode] = { mode: apiMode, baseUrl: value.baseUrl, model: value.model, encryptedKey: value.encryptedKey,
        fastModel: typeof value.fastModel === 'string' ? value.fastModel : undefined,
        searchEnabled: value.searchEnabled === true || Boolean(value.encryptedSearchKey),
        nativeSearch: typeof value.nativeSearch === 'string' ? value.nativeSearch : undefined,
        encryptedSearchKey: typeof value.encryptedSearchKey === 'string' ? value.encryptedSearchKey : undefined,
        fallbackModel: typeof value.fallbackModel === 'string' ? value.fallbackModel : undefined }
    }
    return { mode, profiles }
  } catch {
    return { mode: 'offline', profiles: {} }
  }
}

function decryptProviderKey(ciphertext) {
  try {
    return ciphertext && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(ciphertext, 'base64')) : ''
  } catch {
    return ''
  }
}

function writeProviderSettings(mode, profiles) {
  const temporary = `${PROVIDER_FILE_PATH}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({ version: 2, mode, profiles }, null, 2) + '\n', { encoding: 'utf-8', mode: 0o600 })
  fs.renameSync(temporary, PROVIDER_FILE_PATH)
}

async function readCompatibleInput(payload, state) {
  const moduleUrl = pathToFileURL(path.join(getResourcePaths().serverRoot, 'server', 'compatibleProvider.js')).href
  const adapter = await import(moduleUrl).catch(() => { throw new Error('This desktop backend does not include compatible-provider support.') })
  const mode = payload.providerMode
  const saved = isCompatibleMode(mode) ? state.profiles[mode] : undefined
  const profile = adapter.resolveCompatibleProfile({ mode, baseUrl: payload.baseUrl, model: payload.model,
    fastModel: payload.fastModel, fallbackModel: payload.fallbackModel, apiKey: payload.apiKey,
    searchEnabled: payload.searchEnabled, searchApiKey: payload.searchApiKey, nativeSearch: payload.nativeSearch },
    saved && { ...saved, apiKey: state.providerKeys[mode], searchApiKey: state.searchKeys[mode] })
  if (profile.searchApiKey && [state.effectiveKey, ...Object.values(state.providerKeys)].includes(profile.searchApiKey)) {
    throw new Error('Use a separate Brave Search API key, not a saved model key.')
  }
  return { profile, adapter }
}

function readSettingsState() {
  ensureUserEnvFile()
  const rawEnvText = fs.readFileSync(ENV_FILE_PATH, 'utf-8')
  const envMap = parseEnvContent(rawEnvText)

  const envKey = (envMap.GEMINI_API_KEY || '').trim()
  const hasPlainEnvKey = !isPlaceholderKey(envKey)
  const encryptedKey = readEncryptedKey()
  const hasEncryptedKey = !isPlaceholderKey(encryptedKey)

  // Manual edits to .env always take precedence over encrypted cache
  const effectiveKey = hasPlainEnvKey ? envKey : hasEncryptedKey ? encryptedKey : ''
  const storageMode = hasPlainEnvKey ? 'env' : hasEncryptedKey ? 'safeStorage' : 'env'
  activeApiKeyForRedaction = effectiveKey
  const { mode: providerMode, profiles } = readProviderSettings()
  const providerKeys = Object.fromEntries(COMPATIBLE_MODES.map(mode => [mode, decryptProviderKey(profiles[mode]?.encryptedKey)]))
  const searchKeys = Object.fromEntries(COMPATIBLE_MODES.map(mode => [mode, decryptProviderKey(profiles[mode]?.encryptedSearchKey)]))
  providerKeysForRedaction = [...Object.values(providerKeys), ...Object.values(searchKeys)].filter(Boolean)

  const configuredRunsRoot = (envMap.RUNS_ROOT || '').trim()
  const resolvedRunsRoot =
    configuredRunsRoot && path.isAbsolute(configuredRunsRoot)
      ? configuredRunsRoot
      : path.resolve(USER_DATA_DIR, configuredRunsRoot || 'runs')

  return {
    envMap,
    effectiveKey,
    providerMode: providerMode ?? 'gemini',
    profiles,
    providerKeys,
    searchKeys,
    hasApiKey: !isPlaceholderKey(effectiveKey),
    storageMode,
    encryptionAvailable: safeStorage.isEncryptionAvailable(),
    envFilePath: ENV_FILE_PATH,
    userDataDir: USER_DATA_DIR,
    runsRoot: resolvedRunsRoot,
    models: {
      orchestrator: (envMap.GEMINI_ORCHESTRATOR_MODEL || 'gemini-4-neon').trim(),
      specialist: (envMap.GEMINI_SPECIALIST_MODEL || 'gemini-4-neon').trim(),
      fast: (envMap.GEMINI_FAST_MODEL || 'gemini-4-helium').trim(),
    },
    port: Number.parseInt(envMap.PORT || '8000', 10) || 8000,
    serverUrl: serverReadyUrl,
  }
}

function maskKey(key) {
  const k = String(key || '').trim()
  if (!k) return ''
  if (k.length <= 10) return '•'.repeat(k.length)
  return `${k.slice(0, 6)}••••••••${k.slice(-4)}`
}

// ---------------------------------------------------------------------------
// Port & Server lifecycle
// ---------------------------------------------------------------------------
function isPortAvailable(host, port) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.unref()
    srv.once('error', () => resolve(false))
    srv.listen(port, host, () => {
      srv.close(() => resolve(true))
    })
  })
}

function getEphemeralPort(host) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.once('error', reject)
    srv.listen(0, host, () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 8000
      srv.close(() => resolve(port))
    })
  })
}

async function chooseServerPort(preferredPort) {
  const port = Number.isFinite(preferredPort) && preferredPort > 1024 && preferredPort < 65535 ? preferredPort : 8000
  if (await isPortAvailable('127.0.0.1', port)) return port
  return getEphemeralPort('127.0.0.1')
}

function httpGetJson(url, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = ''
      res.setEncoding('utf-8')
      res.on('data', (chunk) => {
        body += chunk
      })
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(body), text: body })
          } catch {
            resolve({ status: res.statusCode, json: null, text: body })
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 200)}`))
        }
      })
    })
    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'))
    })
    req.on('error', reject)
  })
}

const DEFAULT_FALLBACK_MODELS = [
  'gemini-4-helium',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
]

function httpPostJson(url, timeoutMs = 1500, token = '') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        method: 'POST',
        timeout: timeoutMs,
        headers: { 'Content-Type': 'application/json', 'Content-Length': 2, 'X-Crucible-Shutdown-Token': token },
      },
      (res) => {
        let body = ''
        res.setEncoding('utf-8')
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode, text: body }))
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'))
    })
    req.on('error', reject)
    req.write('{}')
    req.end()
  })
}

async function stopBackendServer({ purge = false } = {}) {
  if (!serverProc) return
  const proc = serverProc
  const urlForShutdown = serverReadyUrl
  serverProc = null
  const pid = proc.pid
  if (proc.exitCode !== null || proc.killed) return

  // Trigger graceful ephemeral purge over localhost before SIGTERM (TerminateProcess on Windows)
  if (purge && urlForShutdown) {
    try {
      await httpPostJson(`${urlForShutdown}/api/admin/shutdown-purge`, 1500, shutdownToken)
    } catch {
      // Best-effort purge; never delay or block app exit
    }
  }

  await new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolve()
    }
    proc.once('exit', done)
    try {
      proc.kill('SIGTERM')
    } catch {
      done()
      return
    }
    setTimeout(() => {
      if (settled) return
      if (process.platform === 'win32' && pid) {
        try {
          execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          })
        } catch {
          // Process may have already exited
        }
      } else {
        try {
          proc.kill('SIGKILL')
        } catch {
          // ignore
        }
      }
      done()
    }, 2200)
  })
}

async function startBackendServer({ offline = false } = {}) {
  await stopBackendServer()

  const state = readSettingsState()
  const resources = getResourcePaths()
  const providerMode = offline ? 'offline' : state.providerMode
  const activeProfile = isCompatibleMode(providerMode) ? state.profiles[providerMode] : undefined

  if (!fs.existsSync(resources.serverEntry)) {
    throw new Error(`Bundled server entry missing: ${resources.serverEntry}`)
  }

  fs.mkdirSync(state.runsRoot, { recursive: true })
  serverPort = await chooseServerPort(state.port)
  serverReadyUrl = `http://127.0.0.1:${serverPort}`

  // Decide Python binary: explicit user override in .env if valid, else bundled crucible-engine.exe
  const customPython = (state.envMap.PYTHON_BIN || '').trim()
  const resolvedPythonBin =
    customPython && fs.existsSync(customPython)
      ? customPython
      : fs.existsSync(resources.pythonBin)
        ? resources.pythonBin
        : customPython || 'python'

  shutdownToken = randomBytes(32).toString('hex')
  const childEnv = {
    ...process.env,
    ...state.envMap,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    CRUCIBLE_DESKTOP: '1',
    CRUCIBLE_SHUTDOWN_TOKEN: shutdownToken,
    GEMINI_API_KEY: state.effectiveKey || '',
    CRUCIBLE_PROVIDER_MODE: providerMode,
    CRUCIBLE_PROVIDER_URL: activeProfile?.baseUrl ?? '',
    CRUCIBLE_PROVIDER_MODEL: activeProfile?.model ?? '',
    CRUCIBLE_PROVIDER_FAST_MODEL: activeProfile?.fastModel ?? '',
    CRUCIBLE_PROVIDER_FALLBACK_MODEL: activeProfile?.fallbackModel ?? '',
    CRUCIBLE_PROVIDER_KEY: activeProfile ? state.providerKeys[providerMode] : '',
    CRUCIBLE_PROVIDER_SEARCH_ENABLED: activeProfile?.searchEnabled ? '1' : '0',
    CRUCIBLE_PROVIDER_NATIVE_SEARCH: activeProfile?.nativeSearch ?? '',
    CRUCIBLE_PROVIDER_SEARCH_KEY: activeProfile ? state.searchKeys[providerMode] : '',
    HOST: '127.0.0.1',
    PORT: String(serverPort),
    RUNS_ROOT: state.runsRoot,
    PYTHON_BIN: resolvedPythonBin,
  }

  appendLog(
    `Starting local Crucible server on ${serverReadyUrl} | runsRoot=${state.runsRoot} | pythonBin=${resolvedPythonBin} | geminiKey=${state.hasApiKey ? 'CONFIGURED' : 'OFFLINE'}`,
  )

  const proc = spawn(process.execPath, [resources.serverEntry], {
    cwd: resources.serverRoot,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  serverProc = proc

  proc.stdout.on('data', (chunk) => {
    for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
      if (line.trim()) appendLog(`[server] ${line}`)
    }
  })
  proc.stderr.on('data', (chunk) => {
    for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
      if (line.trim()) appendLog(`[server:err] ${line}`)
    }
  })

  let earlyExitError = null
  proc.once('exit', (code, signal) => {
    appendLog(`[server] exited (code=${code}, signal=${signal})`)
    if (!isQuitting && serverProc === proc) {
      earlyExitError = new Error(`Local Crucible server exited unexpectedly (code=${code ?? 'null'})`)
    }
  })

  // Poll /api/health until ready (max 30 seconds)
  const deadline = Date.now() + 30_000
  let lastHealth = null
  while (Date.now() < deadline) {
    if (earlyExitError) throw earlyExitError
    try {
      const res = await httpGetJson(`${serverReadyUrl}/api/health`, 1500)
      if (res.json && res.json.ok) {
        lastHealth = res.json
        break
      }
    } catch {
      // Wait and retry
    }
    await new Promise((r) => setTimeout(r, 250))
  }

  if (!lastHealth) {
    throw new Error(
      `Timed out waiting for local Crucible server at ${serverReadyUrl}/api/health.\n\nRecent log:\n${serverLogTail.slice(-12).join('\n')}`,
    )
  }

  appendLog(`Local Crucible server ready: ${JSON.stringify(lastHealth)}`)
  return { url: serverReadyUrl, port: serverPort, health: lastHealth, pythonBin: resolvedPythonBin, runsRoot: state.runsRoot }
}

// ---------------------------------------------------------------------------
// Windows & Menu
// ---------------------------------------------------------------------------
function buildApplicationMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Provider & Settings...',
          accelerator: 'CmdOrCtrl+,',
          click: () => openSetupWindow('settings'),
        },
        { type: 'separator' },
        {
          label: 'Open .env File',
          click: () => {
            ensureUserEnvFile()
            shell.openPath(ENV_FILE_PATH)
          },
        },
        {
          label: 'Open Runs Folder',
          click: () => {
            const s = readSettingsState()
            fs.mkdirSync(s.runsRoot, { recursive: true })
            shell.openPath(s.runsRoot)
          },
        },
        {
          label: 'Open AppData Folder',
          click: () => {
            ensureUserEnvFile()
            shell.openPath(USER_DATA_DIR)
          },
        },
        { type: 'separator' },
        {
          label: 'Restart Local Engine',
          click: async () => {
            try {
              const info = await startBackendServer()
              if (mainWindow && !mainWindow.isDestroyed()) {
                await mainWindow.loadURL(info.url)
              }
            } catch (err) {
              dialog.showErrorBox('Restart Failed', redact(err.message || String(err)))
            }
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Open Current Studio in Default Browser',
          click: () => {
            if (serverReadyUrl) shell.openExternal(serverReadyUrl)
          },
        },
        {
          label: 'Open Desktop Log',
          click: () => {
            if (fs.existsSync(LOG_FILE_PATH)) shell.openPath(LOG_FILE_PATH)
            else shell.openPath(USER_DATA_DIR)
          },
        },
        { type: 'separator' },
        {
          label: 'About CrucibleFishSwarm',
          click: () => {
            const s = readSettingsState()
            dialog.showMessageBox({
              type: 'info',
              title: 'CrucibleFishSwarm Desktop',
              message: `CrucibleFishSwarm v${app.getVersion()}`,
              detail: [
                'Local multi-agent simulation studio (portable Windows desktop edition).',
                '',
                `Local URL: ${serverReadyUrl || 'Not started'}`,
                `Config (.env): ${s.envFilePath}`,
                `Runs folder: ${s.runsRoot}`,
                `Gemini API Key: ${s.hasApiKey ? `Configured (${s.storageMode})` : 'Offline Demo Mode'}`,
              ].join('\n'),
            })
          },
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function isSameLocalServerOrigin(url) {
  if (!serverReadyUrl || !url) return false
  try {
    return new URL(url).origin === new URL(serverReadyUrl).origin
  } catch {
    return false
  }
}

function attachExternalLinkHandlers(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Allow local PDFs and artifacts to open cleanly inside a native preview window
    if (isSameLocalServerOrigin(url)) {
      const { iconPath } = getResourcePaths()
      const previewWin = new BrowserWindow({
        width: 1120,
        height: 820,
        backgroundColor: '#0d0e10',
        icon: fs.existsSync(iconPath) ? iconPath : undefined,
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      })
      previewWin.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
        if (/^https?:\/\//i.test(nextUrl)) shell.openExternal(nextUrl)
        return { action: 'deny' }
      })
      previewWin.webContents.on('will-navigate', (event, nextUrl) => {
        if (isSameLocalServerOrigin(nextUrl)) return
        event.preventDefault()
        if (/^https?:\/\//i.test(nextUrl)) {
          shell.openExternal(nextUrl)
        }
      })
      previewWin.loadURL(url)
      return { action: 'deny' }
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    if (isSameLocalServerOrigin(url)) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url)
    }
  })
}

function bringWindowToFront(win) {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  // Briefly assert top-most on Windows so delayed NSIS portable extraction never opens hidden behind Explorer
  try {
    win.setAlwaysOnTop(true)
    win.focus()
    win.setAlwaysOnTop(false)
  } catch {
    win.focus()
  }
}

function assertSetupSender(event) {
  const url = event?.senderFrame?.url || ''
  if (!setupWindow || setupWindow.isDestroyed() || event.sender !== setupWindow.webContents || !url.startsWith('file://')) {
    throw new Error('Unauthorized IPC caller')
  }
}

async function openMainWindow(url) {
  const { iconPath } = getResourcePaths()
  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadURL(url)
    bringWindowToFront(mainWindow)
    return
  }

  mainWindow = new BrowserWindow({
    width: 1420,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'CrucibleFishSwarm — Multi-Agent Simulation Studio',
    backgroundColor: '#0d0e10',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: false,
    webPreferences: {
      // Main studio UI uses only local HTTP APIs; keep privileged desktop IPC isolated to setup.html
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  attachExternalLinkHandlers(mainWindow)

  let shown = false
  const showOnce = () => {
    if (shown) return
    shown = true
    bringWindowToFront(mainWindow)
  }
  mainWindow.once('ready-to-show', showOnce)
  setTimeout(showOnce, 2000).unref()

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  await mainWindow.loadURL(url)
}

function openSetupWindow(mode = 'first-run') {
  const { iconPath } = getResourcePaths()
  if (setupWindow && !setupWindow.isDestroyed()) {
    bringWindowToFront(setupWindow)
    return
  }

  const isSettingsModal = mode === 'settings' && mainWindow && !mainWindow.isDestroyed()

  setupWindow = new BrowserWindow({
    width: 600,
    height: 680,
    minWidth: 520,
    minHeight: 560,
    resizable: true,
    parent: isSettingsModal ? mainWindow : undefined,
    modal: Boolean(isSettingsModal),
    title: isSettingsModal ? 'CrucibleFishSwarm — Provider & Settings' : 'CrucibleFishSwarm — First-Time Setup',
    backgroundColor: '#0d0e10',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  setupWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  setupWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://') && url.toLowerCase().includes('setup.html')) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url)
    }
  })

  let shown = false
  const showOnce = () => {
    if (shown) return
    shown = true
    bringWindowToFront(setupWindow)
  }
  setupWindow.once('ready-to-show', showOnce)
  setTimeout(showOnce, 1500).unref()

  setupWindow.on('closed', () => {
    setupWindow = null
  })

  setupWindow.loadFile(path.join(__dirname, 'setup.html'), {
    query: { mode },
  })
}

// ---------------------------------------------------------------------------
// IPC Handlers (strictly restricted to setup.html)
// ---------------------------------------------------------------------------
ipcMain.handle('desktop:get-settings', async (event) => {
  assertSetupSender(event)
  const s = readSettingsState()
  return {
    hasApiKey: s.hasApiKey,
    maskedApiKey: maskKey(s.effectiveKey),
    providerMode: s.providerMode,
    savedProviders: COMPATIBLE_MODES.flatMap(mode => {
      const profile = s.profiles[mode]
      return profile ? [{ mode, baseUrl: profile.baseUrl, model: profile.model, fastModel: profile.fastModel, fallbackModel: profile.fallbackModel,
        hasKey: Boolean(s.providerKeys[mode]), searchConfigured: profile.searchEnabled,
        braveSearchConfigured: Boolean(s.searchKeys[mode]), nativeSearch: profile.nativeSearch }] : []
    }),
    storageMode: s.storageMode,
    encryptionAvailable: s.encryptionAvailable,
    envFilePath: s.envFilePath,
    userDataDir: s.userDataDir,
    runsRoot: s.runsRoot,
    models: s.models,
    port: s.port,
    serverRunning: Boolean(serverProc && serverProc.exitCode === null),
  }
})

ipcMain.handle('desktop:test-api-key', async (event, payload) => {
  assertSetupSender(event)
  const state = readSettingsState()
  if (isCompatibleMode(payload?.providerMode)) {
    try {
      const { profile, adapter } = await readCompatibleInput(payload, state)
      return await adapter.testCompatibleConnection(profile)
    } catch (err) {
      return { ok: false, error: redact(err.message) }
    }
  }
  const isObj = payload && typeof payload === 'object'
  const rawApiKey = isObj ? payload.apiKey : payload
  const formModels = isObj && payload.models && typeof payload.models === 'object' ? payload.models : {}
  const keyToTest = String(rawApiKey || '').trim() || state.effectiveKey
  if (isPlaceholderKey(keyToTest)) {
    return { ok: false, error: 'Please paste a Gemini API key first.' }
  }

  const redactWithInput = (msg) => {
    let out = redact(msg)
    if (keyToTest && keyToTest.length >= 8) {
      out = out.split(keyToTest).join('[REDACTED_API_KEY]')
    }
    return out
  }

  const primary = String(formModels.orchestrator || '').trim() || state.models.orchestrator
  const specialist = String(formModels.specialist || '').trim() || state.models.specialist
  const fast = String(formModels.fast || '').trim() || state.models.fast
  const configuredFallbacks = (state.envMap.GEMINI_FALLBACK_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
  const chain = [
    ...new Set(
      [primary, specialist, fast, ...configuredFallbacks, ...DEFAULT_FALLBACK_MODELS].filter(Boolean),
    ),
  ]

  let lastError = ''
  for (const model of chain) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6_000)
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`,
        {
          headers: { 'x-goog-api-key': keyToTest },
          signal: controller.signal,
        },
      )
      if (resp.status === 404) continue
      if (!resp.ok) {
        let detail = ''
        try {
          const errJson = await resp.json()
          if (errJson?.error?.message) detail = `: ${String(errJson.error.message)}`
        } catch {
          // non-JSON error body
        }
        return {
          ok: false,
          error: redactWithInput(`Gemini model check failed for ${model} (HTTP ${resp.status})${detail}`),
        }
      }
      const metadata = await resp.json()
      if (!metadata?.supportedGenerationMethods?.includes('generateContent')) continue
      return {
        ok: true,
        model,
        message:
          model === primary
            ? `Gemini API key verified successfully (${model})!`
            : `Key valid — available fallback model verified (${model}).`,
      }
    } catch (err) {
      lastError = redactWithInput(`Connection error checking ${model}: ${err.message || String(err)}`)
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    ok: false,
    error: lastError || 'No configured Gemini generation model was available to this key.',
  }
})

ipcMain.handle('desktop:check-provider-readiness', async (event, payload) => {
  assertSetupSender(event)
  if (!isCompatibleMode(payload?.providerMode)) return { ok: false, error: 'Select a compatible provider to check readiness.' }
  try {
    const { profile, adapter } = await readCompatibleInput(payload, readSettingsState())
    return { ok: true, ...await adapter.checkCompatibleReadiness(profile) }
  } catch (err) {
    return { ok: false, error: redact(err.message) }
  }
})

ipcMain.handle('desktop:test-web-search', async (event, payload) => {
  assertSetupSender(event)
  if (!isCompatibleMode(payload?.providerMode)) return { ok: false, error: 'Select a compatible provider first.' }
  try {
    const { profile, adapter } = await readCompatibleInput({ ...payload, searchEnabled: true }, readSettingsState())
    return await adapter.testCompatibleSearch(profile)
  } catch (err) {
    return { ok: false, error: redact(err.message) }
  }
})

ipcMain.handle('desktop:save-settings', async (event, payload = {}) => {
  assertSetupSender(event)
  ensureUserEnvFile()
  const current = readSettingsState()
  const providerMode = payload?.providerMode ?? 'gemini'
  if (!['gemini', 'offline'].includes(providerMode) && !isCompatibleMode(providerMode)) return { ok: false, error: 'Select a supported provider.' }
  if (payload.forgetProvider !== undefined && (!isCompatibleMode(payload.forgetProvider) || isCompatibleMode(providerMode))) {
    return { ok: false, error: 'Choose Gemini or Offline before removing a saved compatible provider.' }
  }
  const profiles = { ...current.profiles }
  if (isCompatibleMode(payload.forgetProvider)) delete profiles[payload.forgetProvider]
  else if (payload.forgetBackup === true && !isCompatibleMode(providerMode)) {
    if (isCompatibleMode(current.providerMode)) delete profiles[current.providerMode]
    else {
      const modes = Object.keys(profiles)
      if (modes.length === 1) delete profiles[modes[0]]
    }
  }
  if (serverProc && serverReadyUrl) {
    try {
      const result = await httpGetJson(`${serverReadyUrl}/api/runs`, 3000)
      if (result.json?.runs?.some(run => run.status === 'running')) {
        return { ok: false, error: 'Wait for the active simulation to finish before restarting the engine.' }
      }
    } catch {
      // If the local server is unavailable, allow settings to recover it.
    }
  }
  if (providerMode !== 'gemini') {
    try {
      if (isCompatibleMode(providerMode)) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows credential protection is unavailable; the provider key was not saved.')
        const { profile } = await readCompatibleInput(payload, current)
        providerKeysForRedaction.push(profile.apiKey)
        const { apiKey, searchApiKey, searchEnabled, ...settings } = profile
        if (searchApiKey) providerKeysForRedaction.push(searchApiKey)
        profiles[providerMode] = { ...settings, searchEnabled: Boolean(searchEnabled), encryptedKey: safeStorage.encryptString(apiKey).toString('base64'),
          encryptedSearchKey: searchEnabled && searchApiKey ? safeStorage.encryptString(searchApiKey).toString('base64') : undefined }
      }
      writeProviderSettings(providerMode, profiles)
      const info = await startBackendServer()
      await openMainWindow(info.url)
      if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: redact(err.message) }
    }
  }
  const rawInputKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : ''
  const clearKey = Boolean(payload.clearApiKey)
  const storageMode = payload.storageMode === 'safeStorage' && safeStorage.isEncryptionAvailable() ? 'safeStorage' : 'env'

  let finalKey = current.effectiveKey
  if (clearKey) {
    finalKey = ''
  } else if (rawInputKey) {
    finalKey = rawInputKey
  }

  const updates = {}
  if (payload.models?.orchestrator) updates.GEMINI_ORCHESTRATOR_MODEL = String(payload.models.orchestrator).trim()
  if (payload.models?.specialist) updates.GEMINI_SPECIALIST_MODEL = String(payload.models.specialist).trim()
  if (payload.models?.fast) updates.GEMINI_FAST_MODEL = String(payload.models.fast).trim()

  if (storageMode === 'safeStorage' && !isPlaceholderKey(finalKey)) {
    writeEncryptedKey(finalKey)
    updates.GEMINI_API_KEY = 'your_gemini_api_key_here'
  } else {
    writeEncryptedKey('')
    updates.GEMINI_API_KEY = isPlaceholderKey(finalKey) ? 'your_gemini_api_key_here' : finalKey
  }

  const existingText = fs.readFileSync(ENV_FILE_PATH, 'utf-8')
  const updatedText = upsertEnvContent(existingText, updates)
  fs.writeFileSync(ENV_FILE_PATH, updatedText, 'utf-8')
  activeApiKeyForRedaction = finalKey

  try {
    writeProviderSettings('gemini', profiles)
    const info = await startBackendServer()
    await openMainWindow(info.url)
    if (setupWindow && !setupWindow.isDestroyed()) {
      setupWindow.close()
    }
    return { ok: true, url: info.url, geminiConfigured: Boolean(info.health?.geminiConfigured) }
  } catch (err) {
    const message = redact(err.message || String(err))
    appendLog(`Failed to start server after saving settings: ${message}`)
    return { ok: false, error: message }
  }
})

ipcMain.handle('desktop:continue-offline', async (event) => {
  assertSetupSender(event)
  try {
    const info = await startBackendServer({ offline: true })
    await openMainWindow(info.url)
    if (setupWindow && !setupWindow.isDestroyed()) {
      setupWindow.close()
    }
    return { ok: true, url: info.url }
  } catch (err) {
    const message = redact(err.message || String(err))
    appendLog(`Failed to start offline server: ${message}`)
    return { ok: false, error: message }
  }
})

ipcMain.handle('desktop:open-env-file', async (event) => {
  assertSetupSender(event)
  ensureUserEnvFile()
  await shell.openPath(ENV_FILE_PATH)
  return { ok: true }
})

ipcMain.handle('desktop:open-appdata-folder', async (event) => {
  assertSetupSender(event)
  ensureUserEnvFile()
  await shell.openPath(USER_DATA_DIR)
  return { ok: true }
})

ipcMain.handle('desktop:open-runs-folder', async (event) => {
  assertSetupSender(event)
  const s = readSettingsState()
  fs.mkdirSync(s.runsRoot, { recursive: true })
  await shell.openPath(s.runsRoot)
  return { ok: true }
})

ipcMain.handle('desktop:close-settings-window', async (event) => {
  assertSetupSender(event)
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.close()
  }
  return { ok: true }
})

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
app.on('second-instance', () => {
  const target = mainWindow && !mainWindow.isDestroyed() ? mainWindow : setupWindow
  if (target && !target.isDestroyed()) {
    if (target.isMinimized()) target.restore()
    target.focus()
  }
})

app.on('window-all-closed', () => {
  if (!isSmokeTest) {
    app.quit()
  }
})

app.on('before-quit', async (event) => {
  if (isQuitting) return
  isQuitting = true
  if (serverProc && serverProc.exitCode === null) {
    event.preventDefault()
    await stopBackendServer({ purge: true })
    app.quit()
  }
})

async function runSmokeTest() {
  const report = {
    ok: false,
    isPackaged: app.isPackaged,
    userDataDir: USER_DATA_DIR,
    envFilePath: ENV_FILE_PATH,
    resources: getResourcePaths(),
    server: null,
    agentsCount: 0,
    indexHtmlOk: false,
    error: null,
  }
  try {
    ensureUserEnvFile()
    const info = await startBackendServer()
    report.server = info
    const agentsRes = await httpGetJson(`${info.url}/api/agents`, 5000)
    const agentsList = Array.isArray(agentsRes.json) ? agentsRes.json : agentsRes.json?.agents || []
    report.agentsCount = agentsList.length

    const indexRes = await httpGetJson(`${info.url}/`, 5000)
    report.indexHtmlOk = typeof indexRes.text === 'string' && indexRes.text.includes('CrucibleFishSwarm')

    report.ok = Boolean(info.health?.ok && report.agentsCount >= 10 && report.indexHtmlOk)

    if (smokeTestOutPath) {
      fs.mkdirSync(path.dirname(path.resolve(smokeTestOutPath)), { recursive: true })
      fs.writeFileSync(smokeTestOutPath, JSON.stringify(report, null, 2), 'utf-8')
    }
    if (smokeTestKeepAliveMs > 0) {
      await new Promise((r) => setTimeout(r, smokeTestKeepAliveMs))
    }
  } catch (err) {
    report.error = redact(err.message || String(err))
    if (smokeTestOutPath) {
      fs.mkdirSync(path.dirname(path.resolve(smokeTestOutPath)), { recursive: true })
      fs.writeFileSync(smokeTestOutPath, JSON.stringify(report, null, 2), 'utf-8')
    }
  } finally {
    isQuitting = true
    await stopBackendServer()
    app.exit(report.ok ? 0 : 1)
  }
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) {
    return
  }

  if (isSmokeTest) {
    await runSmokeTest()
    return
  }

  appendLog(`CrucibleFishSwarm Desktop starting (version=${app.getVersion()}, packaged=${app.isPackaged})`)
  buildApplicationMenu()
  const state = readSettingsState()

  if (state.providerMode === 'offline' || (isCompatibleMode(state.providerMode) ? Boolean(state.providerKeys[state.providerMode]) : state.hasApiKey)) {
    try {
      const info = await startBackendServer()
      await openMainWindow(info.url)
    } catch (err) {
      appendLog(`Startup error: ${err.message}`)
      dialog.showErrorBox(
        'CrucibleFishSwarm Startup Error',
        `Could not start the local Crucible engine.\n\n${redact(err.message || String(err))}`,
      )
      openSetupWindow('first-run')
    }
  } else {
    appendLog('No usable key for the selected provider; opening setup window.')
    openSetupWindow('first-run')
  }
})
