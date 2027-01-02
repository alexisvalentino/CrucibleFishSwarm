import type { Deps } from './http'
import { HttpError } from './http'

/**
 * Two model tiers. `fast` is the cheap default (Run Guide, auto-fill). `strong` is for the calls whose
 * judgement shapes what the founder sees: the AI review, market evidence and AI suggestions.
 * Both can be changed on the server with OPENAI_MODEL and OPENAI_STRONG_MODEL.
 */
export type ModelTier = 'fast' | 'strong'
export const DEFAULT_MODELS: Record<ModelTier, string> = { fast: 'gpt-4.1-mini', strong: 'gpt-6-luna' }
export const modelFor = (deps: Deps, tier: ModelTier = 'fast') =>
  (tier === 'strong' ? deps.env.OPENAI_STRONG_MODEL : deps.env.OPENAI_MODEL)?.trim() || DEFAULT_MODELS[tier]

/**
 * Reasoning models (gpt-5 and later, o-series) reject `max_tokens` and any temperature but 1, and
 * their hidden reasoning counts against the output limit.
 */
export const isReasoningModel = (model: string) => /^(gpt-[5-9]|o\d)/i.test(model)
/** Extra output room for a reasoning model's hidden reasoning at low effort. */
export const REASONING_TOKEN_ALLOWANCE = 4000

/** Minimal Chat Completions call with a strict JSON schema response. */
export async function openaiJson<T>(
  deps: Deps,
  opts: {
    key: string
    system: string
    user: string
    schemaName: string
    schema: Record<string, unknown>
    model?: string
    /** Which model tier to use when `model` is not given. Defaults to `fast`. */
    tier?: ModelTier
    /** Hard ceiling on output tokens for this call. */
    maxTokens?: number
    /** Earlier turns, sent between the system prompt and the new user message. */
    history?: Array<{ role: 'user' | 'assistant'; content: string }>
    /** Abort the call after this long. Defaults to 45 seconds. */
    timeoutMs?: number
  },
): Promise<T> {
  const model = opts.model ?? modelFor(deps, opts.tier)
  const reasoning = isReasoningModel(model)
  let res: Response
  try {
    res = await deps.fetch('https://api.openai.com/v1/chat/completions', {
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    method: 'POST',
    headers: { authorization: `Bearer ${opts.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      ...(reasoning
        ? {
            reasoning_effort: 'low',
            ...(opts.maxTokens ? { max_completion_tokens: opts.maxTokens + REASONING_TOKEN_ALLOWANCE } : {}),
          }
        : { temperature: 0.2, ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}) }),
      messages: [{ role: 'system', content: opts.system }, ...(opts.history ?? []), { role: 'user', content: opts.user }],
      response_format: { type: 'json_schema', json_schema: { name: opts.schemaName, strict: true, schema: opts.schema } },
    }),
    })
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new HttpError(504, 'The AI provider did not answer in time. Try again.')
    throw e
  }
  if (!res.ok) {
    if (res.status === 401) throw new HttpError(502, 'OpenAI rejected the server API key. Check it on the server.')
    if (res.status === 429) throw new HttpError(429, 'OpenAI is rate limiting requests or the account is out of credit. Try again shortly.')
    throw new Error(`OpenAI ${res.status}`)
  }
  const raw = await res.text()
  if (raw.length > 1_000_000) throw new HttpError(502, 'The AI provider returned more data than this app accepts.')
  let body: { choices?: Array<{ message?: { content?: string }; finish_reason?: string }> }
  try {
    body = JSON.parse(raw)
  } catch {
    throw new HttpError(502, 'The AI provider returned malformed JSON.')
  }
  const content = body.choices?.[0]?.message?.content
  if (!content && body.choices?.[0]?.finish_reason === 'length') throw new HttpError(502, 'The AI model ran out of room before answering. Try again.')
  if (!content) throw new HttpError(502, 'The AI provider returned an empty response.')
  try {
    return JSON.parse(content) as T
  } catch {
    throw new HttpError(502, 'The AI provider returned malformed JSON.')
  }
}
