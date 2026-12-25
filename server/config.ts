import dotenv from 'dotenv'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const PROJECT_ROOT = path.resolve(__dirname, '..')

// Load .env from project root (server-side only, never exposed to browser)
const envPath = path.join(PROJECT_ROOT, '.env')
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath })
}

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === '') return fallback
  return v.toLowerCase() === 'true' || v === '1'
}

function parseIntSafe(v: string | undefined, fallback: number): number {
  const n = Number.parseInt(v ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

const rawKey = (process.env.GEMINI_API_KEY ?? '').trim()
const isPlaceholderKey = !rawKey || rawKey === 'your_gemini_api_key_here' || rawKey.startsWith('your_')

export const config = {
  geminiApiKey: isPlaceholderKey ? '' : rawKey,
  hasGeminiKey: !isPlaceholderKey,
  models: {
    orchestrator: (process.env.GEMINI_ORCHESTRATOR_MODEL || 'gemini-4-neon').trim(),
    specialist: (process.env.GEMINI_SPECIALIST_MODEL || 'gemini-4-neon').trim(),
    fast: (process.env.GEMINI_FAST_MODEL || 'gemini-4-helium').trim(),
    embedding: (process.env.GEMINI_EMBEDDING_MODEL || 'text-embedding-004').trim(),
  },
  ragUseGeminiEmbeddings: parseBool(process.env.RAG_USE_GEMINI_EMBEDDINGS, false),
  ephemeralDefault: parseBool(process.env.CRUCIBLE_EPHEMERAL_DEFAULT, true),
  autoPurgeOnClose: parseBool(process.env.CRUCIBLE_AUTO_PURGE_ON_CLOSE, false),
  sandbox: {
    enabled: parseBool(process.env.SANDBOX_ENABLED, true),
    timeoutSeconds: parseIntSafe(process.env.SANDBOX_TIMEOUT_SECONDS, 120),
    maxMemoryMb: parseIntSafe(process.env.SANDBOX_MAX_MEMORY_MB, 1024),
    allowNetwork: parseBool(process.env.SANDBOX_ALLOW_NETWORK, false),
  },
  websiteInspector: {
    hybridBrowserEnabled: parseBool(process.env.HYBRID_BROWSER_INSPECTOR, true),
    executablePath: (process.env.PLAYWRIGHT_EXECUTABLE_PATH || '').trim(),
    browserTimeoutMs: parseIntSafe(process.env.WEBSITE_INSPECTOR_TIMEOUT_MS, 20_000),
  },
  runsRoot: path.resolve(PROJECT_ROOT, process.env.RUNS_ROOT || './runs'),
  pythonBin: (process.env.PYTHON_BIN || 'python').trim(),
  host: (process.env.HOST || '127.0.0.1').trim(),
  port: parseIntSafe(process.env.PORT, 8000),
  maxParallelAgents: parseIntSafe(process.env.MAX_PARALLEL_AGENTS, 6),
  maxRunTokens: parseIntSafe(process.env.MAX_RUN_TOKENS, 1_500_000),
} as const

export function ensureRunsRoot(): void {
  if (!fs.existsSync(config.runsRoot)) {
    fs.mkdirSync(config.runsRoot, { recursive: true })
  }
}

/**
 * APP-11: Redact API keys, Bearer tokens, and query secrets from any log or UI string.
 */
export function redactSecrets(input: string): string {
  let out = input
  if (config.geminiApiKey && config.geminiApiKey.length >= 8) {
    out = out.split(config.geminiApiKey).join('[REDACTED_API_KEY]')
  }
  out = out.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_GEMINI_KEY]')
  out = out.replace(/(Authorization:\s*Bearer\s+)[^\s"']+/gi, '$1[REDACTED]')
  out = out.replace(/([?&](?:key|api_key|token)=)[^&\s"']+/gi, '$1[REDACTED]')
  return out
}

export function getHealthStatus() {
  return {
    ok: true,
    geminiConfigured: config.hasGeminiKey,
    models: {
      orchestrator: config.models.orchestrator,
      specialist: config.models.specialist,
      fast: config.models.fast,
    },
    ephemeralDefault: config.ephemeralDefault,
    sandboxEnabled: config.sandbox.enabled,
    sandboxTimeoutSeconds: config.sandbox.timeoutSeconds,
    maxParallelAgents: config.maxParallelAgents,
    maxRunTokens: config.maxRunTokens,
  }
}
