import { GoogleGenAI } from '@google/genai'
import { z } from 'zod'
import { config, redactSecrets } from './config.js'

let client: GoogleGenAI | null = null

function getClient(): GoogleGenAI {
  if (!config.hasGeminiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Copy .env.example to .env, add your Gemini API key, and restart the backend.',
    )
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: config.geminiApiKey })
  }
  return client
}

export interface GeminiCallOptions {
  model: string
  systemInstruction: string
  prompt: string
  temperature?: number
  webGrounding?: boolean
  jsonMode?: boolean
  timeoutMs?: number
  signal?: AbortSignal
  budget?: { beforeRequest: () => void; recordUsage: (tokens: number) => void }
  onStatus?: (status: string) => void
}

export interface GeminiCallResult {
  text: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  model: string
  groundingSources?: Array<{ title: string; url: string }>
}

export class GeminiBillingError extends Error {
  constructor() {
    super('Gemini API credits are exhausted. Type /offline to continue without Gemini.')
  }
}

function isBillingFailure(error: unknown): boolean {
  const details = error as { status?: unknown; code?: unknown; statusCode?: unknown } | null
  return [details?.status, details?.code, details?.statusCode].some(code => code === 402 || code === '402') ||
    /prepayment credits are depleted|payment required/i.test(String(error))
}

export const PUBLIC_FALLBACK_MODELS = [
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
]

// Time-bounded circuit-breaker for 404 / NOT_FOUND model IDs (15-minute TTL; never caches transient 429/503 errors)
const UNAVAILABLE_MODEL_TTL_MS = 15 * 60 * 1000
const unavailableModels = new Map<string, number>()
const announcedUnavailable = new Set<string>()

function pruneExpiredUnavailableModels(now = Date.now()): void {
  for (const [model, recordedAt] of unavailableModels.entries()) {
    if (now - recordedAt >= UNAVAILABLE_MODEL_TTL_MS) {
      unavailableModels.delete(model)
      announcedUnavailable.delete(model)
    }
  }
}

function isModelUnavailable(model: string): boolean {
  const recordedAt = unavailableModels.get(model)
  if (recordedAt === undefined) return false
  if (Date.now() - recordedAt >= UNAVAILABLE_MODEL_TTL_MS) {
    unavailableModels.delete(model)
    announcedUnavailable.delete(model)
    return false
  }
  return true
}

export function resetUnavailableModels(): void {
  unavailableModels.clear()
  announcedUnavailable.clear()
}

export function getUnavailableModels(): string[] {
  pruneExpiredUnavailableModels()
  return Array.from(unavailableModels.keys())
}

export function isModelNotFoundError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; code?: unknown; statusCode?: unknown }
    if (rec.status === 404 || rec.code === 404 || rec.statusCode === 404) return true
    if (typeof rec.status === 'string' && rec.status.toUpperCase() === 'NOT_FOUND') return true
  }
  const msg = String(err ?? '').toLowerCase()
  return (
    /\bmodels\/[a-z0-9._-]+\s+is\s+not\s+found\b/.test(msg) ||
    /\bnot_found\b/.test(msg) ||
    msg.includes('is not found for api version') ||
    msg.includes('not supported for generatecontent') ||
    /(?:["']?(?:status|code)["']?\s*[:=]\s*404\b|\b(?:http|status|code|error)[\s:=]+404\b|\[404\b|^\s*404\b)/.test(msg)
  )
}

export function buildModelChain(primary: string): string[] {
  pruneExpiredUnavailableModels()
  const raw: string[] = [primary]
  if (config.models.fast && !raw.includes(config.models.fast)) {
    raw.push(config.models.fast)
  }
  for (const m of config.models.fallbackChain) {
    if (!raw.includes(m)) raw.push(m)
  }
  for (const m of PUBLIC_FALLBACK_MODELS) {
    if (!raw.includes(m)) raw.push(m)
  }
  const available = raw.filter((m) => !isModelUnavailable(m))
  return available.length > 0 ? available : raw
}

function noteModelUnavailable(model: string, onStatus?: (status: string) => void): void {
  unavailableModels.set(model, Date.now())
  if (!announcedUnavailable.has(model)) {
    announcedUnavailable.add(model)
    const msg = `Model ${model} unavailable for this key (404) — auto-routing to next available Gemini model.`
    console.warn(`[CrucibleFish] ${msg}`)
    onStatus?.(msg)
  }
}

function isRetryableError(err: unknown): boolean {
  if (isModelNotFoundError(err)) return true
  const msg = String(err ?? '').toLowerCase()
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('deadline') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('overloaded') ||
    msg.includes('empty response')
  )
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('Run cancelled by user.')
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('Run cancelled by user.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new Error('Run cancelled by user.')
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs)
        if (signal) {
          onAbort = () => reject(new Error('Run cancelled by user.'))
          signal.addEventListener('abort', onAbort, { once: true })
        }
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
    if (signal && onAbort) signal.removeEventListener('abort', onAbort)
  }
}

function extractGroundingSources(resp: unknown): Array<{ title: string; url: string }> | undefined {
  const groundingSources: Array<{ title: string; url: string }> = []
  const chunks = (resp as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>
      }
    }>
  })?.candidates?.[0]?.groundingMetadata?.groundingChunks
  if (Array.isArray(chunks)) {
    const seen = new Set<string>()
    for (const ch of chunks) {
      const uri = ch?.web?.uri?.trim()
      if (uri && !seen.has(uri)) {
        seen.add(uri)
        groundingSources.push({ title: ch?.web?.title?.trim() || uri, url: uri })
      }
    }
  }
  return groundingSources.length > 0 ? groundingSources : undefined
}

/**
 * Resilient Gemini call with per-request timeout, exponential backoff, and automatic
 * failover across healthy backup models (primary -> helium -> 3.8-flash -> 3.5-flash).
 */
export async function generateWithGemini(opts: GeminiCallOptions): Promise<GeminiCallResult> {
  const ai = getClient()
  const modelChain = buildModelChain(opts.model)
  const timeoutMs = opts.timeoutMs ?? (opts.webGrounding ? 45_000 : 65_000)
  let lastErr: unknown = null

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const activeModel = modelChain[mIdx]
    const attemptsForModel = mIdx === 0 ? 2 : 1

    for (let attempt = 1; attempt <= attemptsForModel; attempt++) {
      if (opts.signal?.aborted) throw new Error('Run cancelled by user.')
      opts.budget?.beforeRequest()
      try {
        if (mIdx > 0 || attempt > 1) {
          opts.onStatus?.(
            mIdx > 0
              ? `Switching to backup model ${activeModel} to finish cleanly...`
              : `Retrying on ${activeModel} (attempt ${attempt}/${attemptsForModel})...`,
          )
        }

        const reqConfig: Record<string, unknown> = {
          systemInstruction: opts.systemInstruction,
          temperature: opts.temperature ?? 0.3,
        }
        if (opts.jsonMode) {
          reqConfig.responseMimeType = 'application/json'
        }
        if (opts.webGrounding && !opts.jsonMode) {
          reqConfig.tools = [{ googleSearch: {} }]
        }

        const resp = await withTimeout(
          ai.models.generateContent({
            model: activeModel,
            contents: opts.prompt,
            config: reqConfig,
          }),
          timeoutMs,
          `Gemini ${activeModel}`,
          opts.signal,
        )

        const usage = resp.usageMetadata
        const inputTokens = usage?.promptTokenCount ?? 0
        const outputTokens = usage?.candidatesTokenCount ?? 0
        const totalTokens = usage?.totalTokenCount ?? inputTokens + outputTokens
        opts.budget?.recordUsage(totalTokens)
        const text = (resp.text ?? '').trim()
        if (!text) throw new Error(`Empty response returned by ${activeModel}`)

        return {
          text,
          inputTokens,
          outputTokens,
          totalTokens,
          model: activeModel,
          groundingSources: extractGroundingSources(resp),
        }
      } catch (err) {
        if (isBillingFailure(err)) throw new GeminiBillingError()
        if (opts.signal?.aborted) throw new Error('Run cancelled by user.')
        lastErr = err
        if (isModelNotFoundError(err)) {
          noteModelUnavailable(activeModel, opts.onStatus)
          break // skip second attempt on this 404 model and advance immediately
        }
        const shortErr = redactSecrets(err instanceof Error ? err.message : String(err)).slice(0, 140)
        opts.onStatus?.(`Issue on ${activeModel}: ${shortErr}`)

        const canRetry = isRetryableError(err) || opts.webGrounding
        if (!canRetry) {
          throw new Error(redactSecrets(err instanceof Error ? err.message : String(err)))
        }
        const waitMs = 900 * attempt + Math.floor(Math.random() * 450)
        await sleep(waitMs, opts.signal)
      }
    }
  }

  throw new Error(redactSecrets(lastErr instanceof Error ? lastErr.message : String(lastErr ?? 'Gemini request failed')))
}

/**
 * True real-time token streaming with automatic failover to backup models on transient errors.
 */
export async function generateStreamWithGemini(
  opts: GeminiCallOptions,
  onChunk: (delta: string) => void,
): Promise<GeminiCallResult> {
  const ai = getClient()
  const modelChain = buildModelChain(opts.model)
  const timeoutMs = opts.timeoutMs ?? 75_000
  let lastErr: unknown = null

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const activeModel = modelChain[mIdx]
    if (opts.signal?.aborted) throw new Error('Run cancelled by user.')
    opts.budget?.beforeRequest()
    let accountedTokens = 0
    let emittedAnyChunk = false
    try {
      if (mIdx > 0) {
        opts.onStatus?.(`Primary model stalled — switching live stream to ${activeModel}...`)
      }
      const reqConfig: Record<string, unknown> = {
        systemInstruction: opts.systemInstruction,
        temperature: opts.temperature ?? 0.3,
      }
      if (opts.webGrounding && !opts.jsonMode) {
        reqConfig.tools = [{ googleSearch: {} }]
      }

      const stream = await withTimeout(
        ai.models.generateContentStream({
          model: activeModel,
          contents: opts.prompt,
          config: reqConfig,
        }),
        30_000,
        `Gemini stream open (${activeModel})`,
        opts.signal,
      )

      let fullText = ''
      let inputTokens = 0
      let outputTokens = 0
      let totalTokens = 0
      const streamGroundingMap = new Map<string, { title: string; url: string }>()
      const deadline = Date.now() + timeoutMs

      for await (const chunk of stream) {
        if (opts.signal?.aborted) throw new Error('Run cancelled by user.')
        if (Date.now() > deadline) throw new Error(`Stream timed out on ${activeModel}`)
        const delta = chunk.text ?? ''
        if (delta) {
          emittedAnyChunk = true
          fullText += delta
          onChunk(delta)
        }
        const chunkSources = extractGroundingSources(chunk)
        if (chunkSources) {
          for (const src of chunkSources) {
            if (!streamGroundingMap.has(src.url)) streamGroundingMap.set(src.url, src)
          }
        }
        if (chunk.usageMetadata) {
          inputTokens = chunk.usageMetadata.promptTokenCount ?? inputTokens
          outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens
          totalTokens = chunk.usageMetadata.totalTokenCount ?? (inputTokens + outputTokens)
          const tokenDelta = Math.max(0, totalTokens - accountedTokens)
          if (tokenDelta > 0) opts.budget?.recordUsage(tokenDelta)
          accountedTokens += tokenDelta
        }
      }

      if (!fullText.trim()) throw new Error(`Empty response stream from ${activeModel}`)
      const groundingSources = streamGroundingMap.size > 0 ? Array.from(streamGroundingMap.values()) : undefined
      return { text: fullText.trim(), inputTokens, outputTokens, totalTokens, model: activeModel, groundingSources }
    } catch (err) {
      if (isBillingFailure(err)) throw new GeminiBillingError()
      if (opts.signal?.aborted) throw new Error('Run cancelled by user.')
      lastErr = err
      if (emittedAnyChunk) {
        // Never fail over to a backup stream after chunks were already emitted to the caller,
        // otherwise the fallback stream's output would be appended onto partial text and garble it.
        throw new Error(redactSecrets(err instanceof Error ? err.message : String(err)))
      }
      if (isModelNotFoundError(err)) {
        noteModelUnavailable(activeModel, opts.onStatus)
        if (mIdx + 1 < modelChain.length) continue
      }
      const shortErr = redactSecrets(err instanceof Error ? err.message : String(err)).slice(0, 140)
      opts.onStatus?.(`Stream issue on ${activeModel}: ${shortErr}`)
      if (mIdx + 1 < modelChain.length && isRetryableError(err)) {
        await sleep(800 + Math.floor(Math.random() * 350), opts.signal)
        continue
      }
      throw new Error(redactSecrets(err instanceof Error ? err.message : String(err)))
    }
  }

  throw new Error(redactSecrets(lastErr instanceof Error ? lastErr.message : String(lastErr ?? 'Gemini stream failed')))
}

/**
 * Robustly extracts valid JSON from LLM text even when surrounded by markdown fences or prose.
 */
export function extractJsonFromText(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed)
  if (fenced) return fenced[1].trim()

  const firstBrace = trimmed.indexOf('{')
  const firstBracket = trimmed.indexOf('[')
  let start = -1
  let endChar = '}'
  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)) {
    start = firstBrace
    endChar = '}'
  } else if (firstBracket >= 0) {
    start = firstBracket
    endChar = ']'
  }
  if (start >= 0) {
    const end = trimmed.lastIndexOf(endChar)
    if (end > start) return trimmed.slice(start, end + 1)
  }
  return trimmed
}

/**
 * 3-Stage Self-Healing Structured JSON Pipeline:
 * 1) Primary model JSON generation + optional normalizer + Zod validation
 * 2) Targeted schema-repair call with exact error message
 * 3) Clean retry on backup fast model (helium / 3.8-flash)
 */
export async function generateValidatedJson<T>(
  opts: Omit<GeminiCallOptions, 'jsonMode'> & { normalize?: (raw: unknown) => unknown },
  schema: z.ZodType<T>,
): Promise<{ data: T; tokens: number }> {
  let totalTokens = 0
  const parseAndValidate = (rawText: string): T => {
    const parsed = JSON.parse(extractJsonFromText(rawText))
    const normalized = opts.normalize ? opts.normalize(parsed) : parsed
    return schema.parse(normalized)
  }

  const first = await generateWithGemini({ ...opts, jsonMode: true })
  totalTokens += first.totalTokens
  try {
    return { data: parseAndValidate(first.text), tokens: totalTokens }
  } catch (err1) {
    const errMsg = err1 instanceof Error ? err1.message : String(err1)
    opts.onStatus?.('Schema mismatch detected — running self-healing JSON repair...')
    const repairPrompt =
      `Your previous JSON output failed strict schema validation.\n` +
      `Validation error:\n${errMsg.slice(0, 1200)}\n\n` +
      `Previous output:\n${first.text.slice(0, 5000)}\n\n` +
      `Return ONLY valid JSON fixing every validation issue above. No markdown fences or prose.`

    try {
      const repaired = await generateWithGemini({
        ...opts,
        model: config.models.fast,
        prompt: repairPrompt,
        temperature: 0.1,
        jsonMode: true,
      })
      totalTokens += repaired.totalTokens
      return { data: parseAndValidate(repaired.text), tokens: totalTokens }
    } catch (err2) {
      opts.onStatus?.('Repair retry needed — regenerating clean compact JSON on backup model...')
      const chain = buildModelChain(config.models.fast)
      const fallbackModel = chain.find((m) => m !== opts.model) ?? chain[0] ?? 'gemini-2.5-flash'
      const third = await generateWithGemini({
        ...opts,
        model: fallbackModel,
        prompt: `${opts.prompt}\n\nIMPORTANT: Keep strings concise and return ONLY strictly valid JSON matching all required fields.`,
        temperature: 0.1,
        jsonMode: true,
      })
      totalTokens += third.totalTokens
      return { data: parseAndValidate(third.text), tokens: totalTokens }
    }
  }
}
