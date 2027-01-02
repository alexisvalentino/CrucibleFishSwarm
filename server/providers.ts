import { createHash } from 'node:crypto'
import { config } from './config.js'
import { COMPATIBLE_MODES, generateCompatible, generateCompatibleJson, isCompatibleMode, nativeSearchFor, parseCompatibleProvider, resolveCompatibleProfile, retrieveNativeResearch, testCompatibleSearch, usesBrowserHarness, type CompatibleMode, type CompatibleProvider } from './compatibleProvider.js'
import { generateStreamWithGemini, generateValidatedJson, generateWithGemini } from './geminiClient.js'
import { retrieveResearchExcerpts, searchCredential, testWebSearch, type SearchConfig, type SearchExcerpt } from './webSearch.js'
import { retrieveBrowserResearch } from './browserResearch.js'

export type ProviderMode = 'gemini' | 'offline' | CompatibleMode
export type RunProviderMode = 'gemini' | 'byok' | 'deterministic_offline'
export type RunProviderBinding = {
  revision: string
  mode: ProviderMode
  model?: string
  webResearch: boolean
  searchLabel?: string
}
const defaultMode = (): ProviderMode => config.hasGeminiKey ? 'gemini' : 'offline'
let selected: ProviderMode | undefined
const profiles = new Map<CompatibleMode, CompatibleProvider>()
let geminiModels = { orchestrator: config.models.orchestrator, fast: config.models.fast }
const nativeLabels = { 'browser-harness': 'Managed browser harness', 'openai-responses': 'OpenAI web search', 'anthropic-server-tool': 'Anthropic web search', 'openrouter-plugin': 'OpenRouter web search' }

// Only Electron supplies saved credentials at startup. Web credentials never leave memory locally.
if (process.env.CRUCIBLE_DESKTOP === '1') {
  const mode = process.env.CRUCIBLE_PROVIDER_MODE
  if (mode === 'offline') selected = 'offline'
  if (isCompatibleMode(mode)) {
    try {
      profiles.set(mode, parseCompatibleProvider({ mode, baseUrl: process.env.CRUCIBLE_PROVIDER_URL,
        model: process.env.CRUCIBLE_PROVIDER_MODEL, apiKey: process.env.CRUCIBLE_PROVIDER_KEY,
         fastModel: process.env.CRUCIBLE_PROVIDER_FAST_MODEL, fallbackModel: process.env.CRUCIBLE_PROVIDER_FALLBACK_MODEL,
         searchEnabled: process.env.CRUCIBLE_PROVIDER_SEARCH_ENABLED === '1', searchApiKey: process.env.CRUCIBLE_PROVIDER_SEARCH_KEY,
         nativeSearch: process.env.CRUCIBLE_PROVIDER_NATIVE_SEARCH }))
      selected = mode
    } catch {
      // Do not send to Gemini if the explicitly selected profile could not be loaded.
      selected = 'offline'
    }
  }
}

export function providerStatus() {
  return {
    providerMode: selected ?? defaultMode(),
    providerSettings: process.env.CRUCIBLE_DESKTOP === '1' ? 'desktop' as const :
      ['127.0.0.1', 'localhost', '::1'].includes(config.host) ? 'web' as const : 'disabled' as const,
    savedProviders: COMPATIBLE_MODES.flatMap(mode => {
      const profile = profiles.get(mode)
      if (!profile) return []
      return [{ mode, baseUrl: profile.baseUrl, model: profile.model, fastModel: profile.fastModel, fallbackModel: profile.fallbackModel,
        ...(profile.searchEnabled ? { searchConfigured: true } : {}), ...(profile.searchApiKey ? { braveSearchConfigured: true } : {}),
        ...(profile.nativeSearch ? { nativeSearch: profile.nativeSearch } : {}) }]
    }),
    geminiModels,
  }
}

export function compatibleSettings(input: Record<string, unknown>) {
  return resolveCompatibleProfile(input, isCompatibleMode(input.mode) ? profiles.get(input.mode) : undefined)
}

export function webSearchKey(input: Record<string, unknown>) {
  if (!isCompatibleMode(input.mode)) throw new Error('Select a compatible provider first.')
  const key = searchCredential(input.searchApiKey)
  const profile = profiles.get(input.mode)
  const suppliedModelKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  const effective = key || profile?.searchApiKey || ''
  if (effective && (effective === suppliedModelKey || [...profiles.values()].some(saved => saved.apiKey === effective) || effective === config.geminiApiKey)) {
    throw new Error('Use a separate Brave Search API key, not a saved model key.')
  }
  return effective
}

export async function testProviderSearch(input: Record<string, unknown>) {
  // Preserve the standalone Brave probe for older clients.
  if (input.baseUrl === undefined) return testWebSearch(webSearchKey(input))
  const profile = compatibleSettings({ ...input, searchEnabled: true })
  if (profile.searchApiKey) webSearchKey({ ...input, searchApiKey: profile.searchApiKey })
  return testCompatibleSearch(profile)
}

export function selectProvider(input: Record<string, unknown>) {
  const mode = input.mode
  if (mode === 'gemini' && !config.hasGeminiKey) throw new Error('There is no configured Gemini key. Configure it in the backend or choose another mode.')
  if (input.forgetProvider !== undefined && (!isCompatibleMode(input.forgetProvider) || isCompatibleMode(mode))) {
    throw new Error('Choose Gemini or Offline before removing a saved compatible provider.')
  }
  if (isCompatibleMode(mode)) {
    const settings = compatibleSettings(input)
    if (settings.searchApiKey) webSearchKey({ ...input, searchApiKey: settings.searchApiKey })
    profiles.set(mode, settings)
  }
  if (mode === 'gemini' && input.models && typeof input.models === 'object') {
    const models = input.models as Record<string, unknown>
    const valid = (value: unknown, fallback: string) => typeof value === 'string' && /^[!-~]{1,256}$/.test(value.trim()) ? value.trim() : fallback
    geminiModels = { orchestrator: valid(models.orchestrator, geminiModels.orchestrator), fast: valid(models.fast, geminiModels.fast) }
  }
  else if (mode !== 'gemini' && mode !== 'offline' && !isCompatibleMode(mode)) throw new Error('Select a supported provider.')
  if (isCompatibleMode(input.forgetProvider)) profiles.delete(input.forgetProvider)
  else if (input.forgetBackup === true && !isCompatibleMode(mode)) {
    if (isCompatibleMode(selected)) profiles.delete(selected)
    else if (profiles.size === 1) profiles.clear()
  }
  selected = mode
  return providerStatus()
}

export function getModelProvider() {
  // Capture one profile for the whole turn or execution; changing Settings cannot change an in-flight request.
  const mode = selected ?? defaultMode()
  const profile = isCompatibleMode(mode) ? profiles.get(mode) : undefined
  if (!profile) {
    const gemini = mode === 'gemini' ? { model: geminiModels.orchestrator } : {}
    const generateGemini: typeof generateWithGemini = opts => generateWithGemini({ ...opts, model: geminiModels.orchestrator })
    const generateFastGemini: typeof generateWithGemini = opts => generateWithGemini({ ...opts, model: geminiModels.fast })
    const streamGemini: typeof generateStreamWithGemini = (opts, onChunk) => generateStreamWithGemini({ ...opts, model: geminiModels.orchestrator }, onChunk)
    const jsonGemini: typeof generateValidatedJson = (opts, schema) => generateValidatedJson({ ...opts, model: geminiModels.orchestrator }, schema)
    return { mode, live: mode === 'gemini', grounded: mode === 'gemini', ...gemini,
      generate: generateGemini,
      generateFast: generateFastGemini,
      stream: streamGemini,
      json: jsonGemini,
      researchSearch: undefined as ResearchSearch | undefined, profile: undefined as CompatibleProvider | undefined }
  }

  const generate: typeof generateWithGemini = opts => generateCompatible(profile, opts)
  const generateFast: typeof generateWithGemini = opts => {
    if (!profile.fastModel || profile.fastModel === profile.model) return generate(opts)
    return generateCompatible({ ...profile, model: profile.fastModel,
      fallbackModel: profile.fallbackModel !== profile.fastModel ? profile.fallbackModel ?? profile.model : profile.model }, opts)
  }
  const stream: typeof generateStreamWithGemini = (opts, onChunk) => generateCompatible(profile, opts, onChunk)
  const json: typeof generateValidatedJson = (opts, schema) => generateCompatibleJson(profile, opts, schema)
  const researchSearch: ResearchSearch | undefined = profile.searchEnabled ? async (offer, region, options, onFallback) => {
    const redact = [config.geminiApiKey, ...[...profiles.values()].flatMap(p => [p.apiKey, p.searchApiKey ?? ''])]
    const brave: SearchConfig | undefined = profile.searchApiKey ? { apiKey: profile.searchApiKey, redact } : undefined
    let tokens = 0
    if (usesBrowserHarness(profile)) {
      try {
        const result = await retrieveBrowserResearch(offer, region, options.signal)
        if (result.sources.length || !brave) return result
      } catch (error) {
        if (options.signal?.aborted || !brave) throw error
      }
      onFallback?.()
    }
    else if (nativeSearchFor(profile)) {
      try {
        const result = await retrieveNativeResearch(profile, offer, region, options, redact)
        tokens = result.tokens
        if (result.sources.length || !brave) return result
      } catch (error) {
        if (options.signal?.aborted || !brave) throw error
      }
      onFallback?.()
    }
    const sources = brave ? await retrieveResearchExcerpts(brave, offer, region, options.signal) : []
    return { sources, tokens }
  } : undefined
  return { mode, live: true, grounded: false, generate, generateFast, stream, json, researchSearch, profile }
}

type ResearchSearch = (offer: string, region: string, options: Pick<Parameters<typeof generateWithGemini>[0], 'signal' | 'budget'>,
  onFallback?: () => void) => Promise<{ sources: SearchExcerpt[]; tokens: number }>

export function runProviderBinding(offlineMode: boolean, provider = getModelProvider()): RunProviderBinding {
  const mode = offlineMode || !provider.live ? 'offline' : provider.mode
  const profile = mode !== 'offline' ? provider.profile : undefined
  const native = profile && nativeSearchFor(profile)
  const searchLabel = native ? `${nativeLabels[native]}${profile?.searchApiKey ? ' with Brave Search fallback' : ''}`
    : profile?.searchApiKey ? 'Brave Search enabled' : undefined
  // Only the routing and search policy is fingerprinted. Key rotation does not invalidate a checkpoint.
  const identity = mode === 'gemini' ? [mode, config.models.orchestrator, config.models.specialist, config.models.fast, config.models.fallbackChain]
    : profile ? [mode, profile.baseUrl, profile.model, profile.fastModel ?? null, profile.fallbackModel ?? null, Boolean(profile.searchEnabled),
      ...(native ? [native, Boolean(profile.searchApiKey)] : [])] : [mode]
  return {
    mode, model: mode === 'gemini' ? config.models.orchestrator : profile?.model,
    webResearch: mode === 'gemini' || Boolean(profile?.searchEnabled),
    ...(searchLabel ? { searchLabel } : {}),
    revision: createHash('sha256').update(JSON.stringify(identity)).digest('hex'),
  }
}

export function runModeFor(binding: RunProviderBinding): RunProviderMode {
  return binding.mode === 'offline' ? 'deterministic_offline' : binding.mode === 'gemini' ? 'gemini' : 'byok'
}

export function describeRunProvider(binding: RunProviderBinding) {
  if (binding.mode === 'offline') return 'Offline (local engine; no model requests)'
  if (binding.mode === 'gemini') return `Gemini (${binding.model}; Google Search grounding)`
  return `${binding.mode === 'openai-compatible' ? 'OpenAI-compatible' : 'Anthropic-compatible'} (${binding.model}; ${binding.searchLabel ?? (binding.webResearch ? 'web research requested' : 'local research')})`
}