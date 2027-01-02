import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Cpu, Settings, X } from 'lucide-react'
import { api } from '../api'
import { actionFeedback } from '../actionFeedback'
import { ActionToast } from './ActionFeedback'
import type { CompatibleProviderMode, HealthResponse, ProviderMode, ProviderStatus } from '../types'

const names: Record<ProviderMode, string> = {
  gemini: 'Gemini', offline: 'Offline',
  'openai-compatible': 'OpenAI-compatible', 'anthropic-compatible': 'Anthropic-compatible',
}

const fieldClass = 'w-full min-w-0 rounded-lg border border-[#303541] bg-[#0d0e11] px-3 py-2.5 text-sm font-normal text-[#eceef2] placeholder:text-[#959daf] focus-visible:outline-2 focus-visible:outline-emerald-400 [color-scheme:dark]'
const labelClass = 'grid min-w-0 gap-1.5 text-sm font-medium text-[#d4d8e2]'
const buttonClass = 'min-h-10 rounded-lg border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-emerald-400 disabled:opacity-50'
const secondaryButton = `${buttonClass} border-[#303541] text-[#d4d8e2] enabled:hover:bg-[#22252e]`
const primaryButton = `${buttonClass} border-emerald-400/35 bg-emerald-400/10 text-emerald-300 enabled:hover:bg-emerald-400/20`

type NativeSearchMode = NonNullable<import('../types').SavedProviderProfile['nativeSearch']>
type Draft = { baseUrl: string; model: string; apiKey: string; fastModel: string; fallbackModel: string; searchEnabled: boolean; searchApiKey: string; nativeSearch: NativeSearchMode }
type Feedback = { text: string; tone: 'pending' | 'success' | 'error' }
const emptyDraft: Draft = { baseUrl: '', model: '', apiKey: '', fastModel: '', fallbackModel: '', searchEnabled: true, searchApiKey: '', nativeSearch: 'auto' }

function normalizeUrl(value: string) {
  try { return new URL(value.trim()).href.replace(/\/+$/, '') } catch { return value.trim() }
}

function validateModelFields(form: HTMLFormElement | null) {
  if (!form) return false
  return [...form.querySelectorAll<HTMLInputElement>('input:not([data-search-key])')].every(field => field.reportValidity())
}

export function ProviderSettings({ health, offlineMode, onChange }: {
  health: HealthResponse | null
  offlineMode: boolean
  onChange: (status: ProviderStatus) => void
}) {
  const id = useId()
  const active = health?.providerMode ?? (health?.geminiConfigured ? 'gemini' : 'offline')
  const current = offlineMode ? 'offline' : active
  const dialogRef = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const feedbackRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<ProviderMode>('offline')
  const [drafts, setDrafts] = useState<Partial<Record<CompatibleProviderMode, Draft>>>({})
  const [forgetProvider, setForgetProvider] = useState<CompatibleProviderMode | ''>('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Feedback>()
  const [geminiModels, setGeminiModels] = useState({ orchestrator: health?.geminiModels?.orchestrator ?? 'gemini-4-neon', fast: health?.geminiModels?.fast ?? 'gemini-4-helium' })
  const settings = health?.providerSettings
  const compatible = mode !== 'offline' && mode !== 'gemini'
  const savedProfiles = health?.savedProviders ?? []
  const saved = savedProfiles.find(profile => profile.mode === mode)
  const draft = (compatible ? drafts[mode] : undefined) ?? (saved ? { ...emptyDraft, ...saved, fastModel: saved.fastModel ?? '', fallbackModel: saved.fallbackModel ?? '', searchEnabled: Boolean(saved.searchConfigured), searchApiKey: '', nativeSearch: saved.nativeSearch ?? 'auto' } : emptyDraft)
  const canReuseKey = Boolean(saved && normalizeUrl(draft.baseUrl) === saved.baseUrl)
  const removeProfile = !compatible && forgetProvider && savedProfiles.some(profile => profile.mode === forgetProvider) ? forgetProvider : undefined
  const hasChanges = mode !== active || Boolean(removeProfile) || (mode === 'gemini' &&
    (geminiModels.orchestrator.trim() !== health?.geminiModels?.orchestrator || geminiModels.fast.trim() !== health?.geminiModels?.fast)) || compatible &&
    (!canReuseKey || draft.model.trim() !== saved?.model || draft.fastModel.trim() !== (saved?.fastModel ?? '') ||
      draft.fallbackModel.trim() !== (saved?.fallbackModel ?? '') || Boolean(draft.apiKey.trim()) ||
      draft.searchEnabled !== Boolean(saved?.searchConfigured) || draft.nativeSearch !== (saved?.nativeSearch ?? 'auto') || Boolean(draft.searchApiKey.trim()))

  useEffect(() => {
    if (busy) feedbackRef.current?.focus()
  }, [busy])

  function choose(next: ProviderMode) {
    setMode(next)
    setForgetProvider('')
    setStatus(undefined)
  }

  function updateDraft<K extends keyof Draft>(field: K, value: Draft[K]) {
    if (!compatible) return
    setDrafts(previous => ({ ...previous, [mode]: { ...draft, [field]: value } }))
    setStatus(undefined)
  }

  function openSettings() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    setDrafts({})
    setGeminiModels(health?.geminiModels ?? { orchestrator: 'gemini-4-neon', fast: 'gemini-4-helium' })
    choose(active)
    dialog.showModal()
    dialog.querySelector('select')?.focus()
  }

  async function apply(action: 'test' | 'search' | 'save') {
    if (busy || (action !== 'save' ? !compatible : !hasChanges)) return
    setBusy(true)
    setStatus({ tone: 'pending', text: action === 'test' ? 'Testing connection…' : action === 'search' ? 'Testing web search…' : 'Applying settings…' })
    try {
    const input = { mode, baseUrl: draft.baseUrl.trim(), model: draft.model.trim(), apiKey: draft.apiKey.trim(), models: mode === 'gemini' ? geminiModels : undefined,
        fastModel: draft.fastModel.trim(), fallbackModel: draft.fallbackModel.trim(), nativeSearch: draft.nativeSearch, searchEnabled: compatible && draft.searchEnabled }
      if (action === 'search') {
        const result = await api.testWebSearch({ ...input, searchApiKey: draft.searchApiKey.trim() })
        setStatus({ tone: 'success', text: `Web search returned ${result.count} usable source${result.count === 1 ? '' : 's'}. Settings weren’t changed.` })
      } else if (action === 'test') {
        await api.testProvider({ ...input, searchEnabled: false })
        setStatus({ tone: 'success', text: hasChanges ? 'Connection successful. Apply changes to use these settings.' : 'Connection successful.' })
      } else {
        const updated = await api.saveProvider(compatible ? { ...input,
          searchApiKey: draft.searchApiKey.trim() } : { mode, models: input.models, forgetProvider: removeProfile })
        onChange(updated)
        if (compatible) setDrafts(previous => ({ ...previous, [mode]: undefined }))
        if (removeProfile) setDrafts(previous => ({ ...previous, [removeProfile]: undefined }))
        setForgetProvider('')
        setStatus({ tone: 'success', text: removeProfile ? 'Saved provider removed. Settings applied.' : 'Settings applied to new requests.' })
      }
    } catch (err) {
      setStatus({ tone: 'error', text: actionFeedback(action === 'test' ? 'test connection' : action === 'search' ? 'test search' : 'save provider', err) })
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void apply('save')
  }

  return (
    <div className="border-t border-[#1e2129] p-3">
      <button ref={triggerRef} type="button" aria-haspopup="dialog" aria-controls={`${id}-settings`}
        className="flex w-full items-center gap-2 rounded-xl border border-[#22252e] bg-[#16181d] px-3 py-2 text-left text-xs font-medium text-[#d4d8e2] hover:border-[#3d4352] focus-visible:outline-2 focus-visible:outline-emerald-400"
        onClick={openSettings}>
        <Cpu aria-hidden="true" className={`h-4 w-4 shrink-0 ${current === 'offline' ? 'text-amber-400' : 'text-emerald-400'}`} />
        <span className="min-w-0 flex-1 truncate">Provider: {names[current]}</span>
        <Settings aria-hidden="true" className="h-4 w-4 shrink-0 text-[#a4adbd]" />
      </button>
      <dialog ref={dialogRef} id={`${id}-settings`} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-xl border border-[#303541] bg-[#16181d] text-[#eceef2] backdrop:bg-black/70"
        onCancel={event => { if (busy) event.preventDefault() }}
      onClose={() => { setDrafts({}); setStatus(undefined); triggerRef.current?.focus() }}>
        <div className="flex max-h-[calc(100dvh-2rem-2px)] flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#303541] px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-start gap-3">
            <img src="/favicon.svg?v=4" alt="" width={28} height={28} className="pixel-art mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h2 id={`${id}-title`} className="text-lg font-semibold">Provider settings</h2>
              <p id={`${id}-description`} className="mt-1 text-sm text-[#a4adbd]">
                {settings === 'web' ? <>Active provider: <strong className="inline-block font-medium text-[#eceef2]">{names[active]}</strong></> : settings === 'desktop'
                  ? 'To change providers, open Provider & Settings from the desktop menu.'
                  : 'Provider settings are available when running the studio locally.'}
              </p>
            </div>
          </div>
          <button type="button" aria-label="Close provider settings" disabled={busy}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#d4d8e2] hover:bg-[#22252e] focus-visible:outline-2 focus-visible:outline-emerald-400 disabled:opacity-50"
            onClick={() => dialogRef.current?.close()}>
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </header>
        {settings === 'web' && (
          <form className="flex min-h-0 flex-col" onSubmit={submit}>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
            <fieldset disabled={busy} className="grid min-w-0 gap-3.5">
              <label className={labelClass}>
                <span>Model provider</span>
                <select value={mode} onChange={event => choose(event.target.value as ProviderMode)} className={fieldClass}>
                  <option value="gemini" disabled={!health?.geminiConfigured}>Gemini{!health?.geminiConfigured ? ' (key not configured)' : ''}</option>
                  <option value="openai-compatible">OpenAI-compatible · experimental</option>
                  <option value="anthropic-compatible">Anthropic-compatible · experimental</option>
                  <option value="offline">Offline</option>
                </select>
              </label>
              {mode === 'gemini' && <div className="text-sm text-[#d4d8e2]">
                <p className="mb-3 text-xs text-[#a4adbd]">API key: configured on the local server.</p>
                <h3 className="font-medium">Model selection</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#a4adbd]">Use the models available to your Gemini account. If you only have one model, enter it in both fields.</p>
                <label className={`${labelClass} mt-2`}><span>Primary model</span>
                  <input required pattern="\s*\S+\s*" maxLength={256} className={fieldClass} value={geminiModels.orchestrator} onChange={event => { setGeminiModels(previous => ({ ...previous, orchestrator: event.target.value })); setStatus(undefined) }} />
                </label>
                <label className={`${labelClass} mt-2`}><span>Fast / utility model</span>
                  <input required pattern="\s*\S+\s*" maxLength={256} className={fieldClass} value={geminiModels.fast} onChange={event => { setGeminiModels(previous => ({ ...previous, fast: event.target.value })); setStatus(undefined) }} />
                </label>
              </div>}
              {compatible && <>
                <div className="rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2.5 text-xs leading-relaxed text-amber-100">
                  <strong className="font-semibold">Experimental provider path.</strong> Gemini is the recommended choice for the most complete, predictable CrucibleFish runs. OpenAI-compatible and Anthropic-compatible providers remain available for testing and ongoing fixes.
                </div>
                <label className={labelClass}><span>API key</span>
                  <input type="password" autoComplete="off" required={!canReuseKey} maxLength={4096} className={fieldClass}
                    placeholder={canReuseKey ? 'Leave blank to keep your saved key' : ''}
                    aria-describedby={saved && !canReuseKey ? `${id}-key-hint` : undefined}
                    value={draft.apiKey} onChange={event => updateDraft('apiKey', event.target.value)} />
                </label>
                {saved && !canReuseKey && <p id={`${id}-key-hint`} className="text-xs text-amber-200">Changing the base URL requires re-entering the API key.</p>}
                <label className={labelClass}><span>Base URL</span>
                  <input type="url" autoComplete="off" spellCheck={false} required maxLength={2048} className={fieldClass}
                    placeholder={mode === 'anthropic-compatible' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1'}
                    value={draft.baseUrl} onChange={event => updateDraft('baseUrl', event.target.value)} />
                </label>
                <div className="text-sm text-[#d4d8e2]">
                  <h3 className="font-medium">Model selection</h3>
                  <label className={`${labelClass} mt-2`}><span>Primary model</span>
                  <input autoComplete="off" spellCheck={false} required maxLength={256} className={fieldClass}
                    value={draft.model} onChange={event => updateDraft('model', event.target.value)} />
                  </label>
                  <label className={`${labelClass} mt-2`}><span>Fast / utility model</span>
                    <input autoComplete="off" spellCheck={false} required maxLength={256} className={fieldClass}
                      value={draft.fastModel} onChange={event => updateDraft('fastModel', event.target.value)} />
                  </label>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#a4adbd]">Both model IDs are required. Use the same model in both fields if your provider gives you only one suitable model.</p>
                </div>
                <details className="text-sm text-[#d4d8e2]">
                  <summary className="cursor-pointer rounded py-1 font-medium focus-visible:outline-2 focus-visible:outline-emerald-400">Fallback models (optional)</summary>
                  <label className={`${labelClass} mt-2`}><span>Recovery model</span>
                    <input autoComplete="off" spellCheck={false} maxLength={256} className={fieldClass}
                      value={draft.fallbackModel} onChange={event => updateDraft('fallbackModel', event.target.value)} />
                  </label>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#a4adbd]">Optional recovery model on the same endpoint and API key.</p>
                </details>
                <section className="space-y-2 text-sm text-[#d4d8e2]">
                  <label className="flex items-center gap-2 font-medium">
                    <input type="checkbox" className="size-4 accent-emerald-400" checked={draft.searchEnabled}
                      onChange={event => updateDraft('searchEnabled', event.target.checked)} />
                    Use provider web search
                  </label>
                  <p className="text-xs leading-relaxed text-[#a4adbd]">Recognized providers use built-in search with your model key. Custom gateways must support the selected web tool. Without usable sources, runs use local research.</p>
                  {draft.searchEnabled && <>
                    <button type="button" className={secondaryButton} onClick={event => { if (validateModelFields(event.currentTarget.form)) void apply('search') }}>Test web search</button>
                    <details className="text-sm text-[#d4d8e2]">
                      <summary className="cursor-pointer rounded py-1 font-medium focus-visible:outline-2 focus-visible:outline-emerald-400">Advanced search options</summary>
                    <label className={`${labelClass} mt-2`}><span>Search method</span>
                      <select className={fieldClass} value={draft.nativeSearch} onChange={event => updateDraft('nativeSearch', event.target.value as Draft['nativeSearch'])}>
                        <option value="auto">Automatic</option>
                        <option value="brave">Brave Search</option>
                        <option value="browser-harness">Managed browser harness (any model)</option>
                        {mode === 'openai-compatible' && <option value="openrouter-plugin">OpenRouter web plugin</option>}
                        {mode === 'anthropic-compatible' && <option value="anthropic-server-tool">Anthropic web search tool</option>}
                        {mode === 'openai-compatible' && <option value="openai-responses">OpenAI Responses web search</option>}
                      </select>
                    </label>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#a4adbd]">{{ auto: 'Uses built-in search on official OpenAI, Anthropic, and OpenRouter endpoints. A Brave key is optional. For other gateways, confirm tool support before choosing a method.', brave: 'Searches independently of your model provider. Requires a separate Brave Search API key.', 'browser-harness': 'Uses installed Chromium to read public pages. Experimental; no separate search key required.', 'openrouter-plugin': 'Uses the OpenRouter web plugin. Requires an endpoint that supports that plugin.', 'anthropic-server-tool': 'Uses Anthropic’s Messages web-search tool. Requires tool access for your endpoint and model.', 'openai-responses': 'Uses the Responses API web-search tool. Requires an endpoint and model that support it.' }[draft.nativeSearch]}</p>
                    <details key={draft.nativeSearch} open={draft.nativeSearch === 'brave'} className="mt-2">
                      <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400">{draft.nativeSearch === 'brave' ? 'Brave credentials (required)' : `Brave options${saved?.braveSearchConfigured && canReuseKey ? ' · key saved' : ' (optional)'}`}</summary>
                    <label className={`${labelClass} mt-2`}><span>Brave Search API key</span>
                      <input data-search-key type="password" autoComplete="off" maxLength={4096} className={fieldClass}
                        placeholder={saved?.braveSearchConfigured && canReuseKey ? 'Leave blank to keep your saved search key' : ''}
                        value={draft.searchApiKey} onChange={event => updateDraft('searchApiKey', event.target.value)} />
                    </label>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#a4adbd]">{draft.nativeSearch === 'brave' ? 'Use a separate key from Brave, not your model provider key.' : 'A saved Brave key can be used when provider search is unavailable.'}</p>
                    </details>
                    </details>
                  </>}
                </section>
              </>}
              <p className="text-xs leading-relaxed text-[#a4adbd]">{compatible
                ? 'Keys stay in local server memory until restart or removal. Enable web research for source-linked runs.'
                : mode === 'gemini' ? 'Use the studio’s configured Gemini key and Google Search grounding.'
                  : 'Use the local simulation engine without sending prompts to a model provider.'}</p>
              {!compatible && savedProfiles.length > 0 && (
                <label className={labelClass}>
                  <span>Remove saved provider on apply</span>
                  <select className={fieldClass} value={forgetProvider}
                    onChange={event => { setForgetProvider(event.target.value as CompatibleProviderMode | ''); setStatus(undefined) }}>
                    <option value="">Keep all saved providers</option>
                    {savedProfiles.map(profile => <option key={profile.mode} value={profile.mode}>Remove {names[profile.mode]} and its key</option>)}
                  </select>
                </label>
              )}
              {offlineMode && <p className="rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs leading-relaxed text-amber-200">This conversation stays offline. Use <code>/online</code> to use a live provider in this conversation.</p>}
            </fieldset>
            </div>
            <footer className="shrink-0 border-t border-[#303541] bg-[#16181d] px-4 py-3 sm:px-5">
              <div ref={feedbackRef} tabIndex={-1} role="status" aria-live="polite"
                 className={`max-h-[26dvh] overflow-y-auto break-words text-xs leading-4 focus:outline-none ${status && status.tone !== 'error' ? 'mb-2' : ''} ${status?.tone === 'success' ? 'text-emerald-300' : 'text-[#a4adbd]'}`}>
                {status?.tone !== 'error' && status?.text}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {compatible && <button type="button" className={secondaryButton} disabled={busy}
                  onClick={event => { if (validateModelFields(event.currentTarget.form)) void apply('test') }}>Test connection</button>}
                <button type="submit" className={primaryButton} disabled={busy || !hasChanges}>Apply changes</button>
              </div>
            </footer>
          </form>
        )}
        </div>
        {status?.tone === 'error' && <ActionToast inDialog text={status.text} onDismiss={() => { setStatus(undefined); dialogRef.current?.querySelector('select')?.focus() }} />}
      </dialog>
    </div>
  )
}