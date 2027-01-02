const params = new URLSearchParams(window.location.search)
const mode = params.get('mode') || 'first-run'

const apiKeyInput = document.getElementById('apiKey')
const toggleVisBtn = document.getElementById('toggleVisBtn')
const testBtn = document.getElementById('testBtn')
const saveBtn = document.getElementById('saveBtn')
const secondaryBtn = document.getElementById('secondaryBtn')
const statusMsg = document.getElementById('statusMsg')
const setupToast = document.getElementById('setupToast')
const setupToastMessage = document.getElementById('setupToastMessage')
document.getElementById('dismissSetupToast').addEventListener('click', () => { setStatus(''); providerMode.focus() })
const keyStatusPill = document.getElementById('keyStatusPill')
const providerMode = document.getElementById('providerMode')
const baseUrl = document.getElementById('providerBaseUrl')
const providerModel = document.getElementById('providerModel')
const fastModel = document.getElementById('fastModel')
const fallbackModel = document.getElementById('fallbackModel')
const fallbackDetails = document.getElementById('fallbackDetails')
const forgetProvider = document.getElementById('forgetProvider')
const searchApiKey = document.getElementById('searchApiKey')
const nativeSearch = document.getElementById('nativeSearch')
const searchTestBtn = document.getElementById('searchTestBtn')
const geminiPrimaryModel = document.getElementById('geminiPrimaryModel')
const geminiFastModel = document.getElementById('geminiFastModel')

let currentSettings = null
let formEdited = false
let loadVersion = 0
let busy = false
let displayedProvider = providerMode.value
const drafts = new Map()
const saveLabel = mode === 'settings' ? 'Save & Restart Engine' : 'Save & Launch Studio'
const controls = [providerMode, baseUrl, providerModel, fastModel, fallbackModel, nativeSearch, searchApiKey, searchTestBtn, forgetProvider, apiKeyInput, geminiPrimaryModel, geminiFastModel, toggleVisBtn, testBtn, saveBtn, secondaryBtn]

for (const field of [providerMode, baseUrl, providerModel, fastModel, fallbackModel, nativeSearch, searchApiKey, forgetProvider, apiKeyInput]) {
  field.addEventListener('input', () => {
    formEdited = true
    setStatus('')
  if ([baseUrl, nativeSearch, searchApiKey].includes(field)) displayProvider()
  })
}

function normalizeUrl(value) {
  try { return new URL(value.trim()).href.replace(/\/+$/, '') } catch { return value.trim() }
}

function displayProvider(resetFields = false) {
  const selected = providerMode.value
  const gemini = selected === 'gemini'
  const offline = selected === 'offline'
  const compatible = !gemini && !offline
  const profiles = currentSettings?.savedProviders ?? []
  const stored = compatible ? profiles.find(profile => profile.mode === selected) : undefined
  if (resetFields) {
    const draft = drafts.get(selected)
    apiKeyInput.value = draft?.apiKey ?? ''
    apiKeyInput.type = 'password'
    toggleVisBtn.textContent = 'Show'
    toggleVisBtn.setAttribute('aria-label', 'Show API key')
    baseUrl.value = draft?.baseUrl ?? stored?.baseUrl ?? ''
    providerModel.value = draft?.model ?? stored?.model ?? ''
    fastModel.value = draft?.fastModel ?? stored?.fastModel ?? ''
    fallbackModel.value = draft?.fallbackModel ?? stored?.fallbackModel ?? ''
    geminiPrimaryModel.value = currentSettings?.models?.orchestrator ?? 'gemini-4-neon'
    geminiFastModel.value = currentSettings?.models?.fast ?? 'gemini-4-helium'
    for (const option of nativeSearch.options) {
      option.disabled = !['auto', 'brave', 'browser-harness'].includes(option.value) && (option.value === 'anthropic-server-tool') !== (selected === 'anthropic-compatible')
      option.hidden = option.disabled
    }
    nativeSearch.value = draft?.nativeSearch ?? stored?.nativeSearch ?? 'auto'
    if (!nativeSearch.value || nativeSearch.selectedOptions[0]?.disabled) nativeSearch.value = 'auto'
    searchApiKey.value = draft?.searchApiKey ?? ''
    fallbackDetails.open = false
    const keep = new Option('Keep all saved providers', '')
    forgetProvider.replaceChildren(keep, ...profiles.map(profile => {
      const label = providerMode.querySelector(`option[value="${profile.mode}"]`)?.textContent ?? profile.mode
      return new Option(`Remove ${label} and its key`, profile.mode)
    }))
  }
  const changedDestination = stored?.hasKey && normalizeUrl(baseUrl.value) !== stored.baseUrl
  const hasKey = gemini ? currentSettings?.hasApiKey : stored?.hasKey && !changedDestination
  baseUrl.required = compatible
  providerModel.required = compatible
  apiKeyInput.required = !offline && !hasKey
  document.getElementById('keyHint').hidden = !changedDestination
  if (changedDestination) apiKeyInput.setAttribute('aria-describedby', 'keyHint')
  else apiKeyInput.removeAttribute('aria-describedby')
  baseUrl.placeholder = selected === 'anthropic-compatible' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1'
  apiKeyInput.placeholder = hasKey ? 'Saved key — leave blank to keep it' : gemini ? 'Paste your Gemini key' : 'Paste your provider key'
  document.getElementById('keyLabel').textContent = gemini ? 'Gemini API key' : 'API key'
  keyStatusPill.textContent = hasKey ? 'Key saved' : changedDestination ? 'Key required' : 'No key saved'
  keyStatusPill.className = hasKey ? 'pill ok' : 'pill'
  document.getElementById('backupFields').hidden = !compatible
  document.getElementById('geminiHint').hidden = !gemini
  document.getElementById('geminiModelDetails').hidden = !gemini
  document.getElementById('backupHint').hidden = !compatible
  document.getElementById('offlineHint').hidden = !offline
  document.getElementById('keyHeading').hidden = offline
  document.getElementById('keyFields').hidden = offline
  document.getElementById('compatibleOptions').hidden = !compatible
  document.getElementById('searchFields').hidden = !compatible
  document.getElementById('searchSummary').textContent = compatible ? 'Web research (required)' : 'Web research'
  const savedSearchKey = stored?.braveSearchConfigured && normalizeUrl(baseUrl.value) === stored.baseUrl
  const braveSelected = nativeSearch.value === 'brave'
  if (resetFields || document.getElementById('braveOptions').dataset.method !== nativeSearch.value) {
    document.getElementById('braveOptions').open = braveSelected
    document.getElementById('braveOptions').dataset.method = nativeSearch.value
  }
  document.getElementById('braveSummary').textContent = braveSelected ? 'Brave credentials (required)' : savedSearchKey ? 'Brave options · key saved' : 'Brave options (optional)'
  document.getElementById('braveHint').textContent = braveSelected ? 'Use a separate key from Brave, not your model provider key.' : nativeSearch.value === 'auto' ? 'Automatic prefers Brave when a key is saved.' : 'A saved Brave key can be used if the selected search fails.'
  searchApiKey.placeholder = savedSearchKey ? 'Leave blank to keep your saved search key' : ''
  searchTestBtn.disabled = busy
  document.getElementById('searchMethodHint').textContent = {
    auto: 'Uses Brave if a Brave key is saved or entered. Otherwise detects native search on official OpenAI, Anthropic, and OpenRouter endpoints. For other gateways, choose a method explicitly.',
    brave: 'Searches independently of your model provider. Requires a separate Brave Search API key.',
    'browser-harness': 'Uses installed Chromium to read public pages. Experimental; no separate search key required.',
    'openrouter-plugin': 'Requires an endpoint that supports the OpenRouter web plugin.',
    'anthropic-server-tool': 'Requires Anthropic Messages web-search access for your endpoint and model.',
    'openai-responses': 'Requires an endpoint and model that support Responses API web search.',
  }[nativeSearch.value] ?? ''
  document.getElementById('forgetProviderRow').hidden = compatible || profiles.length === 0
  testBtn.hidden = offline
  testBtn.textContent = 'Test connection'
  secondaryBtn.hidden = mode !== 'settings' && offline
  displayedProvider = selected
}

providerMode.addEventListener('change', () => {
  formEdited = true
  drafts.set(displayedProvider, { baseUrl: baseUrl.value, model: providerModel.value, fastModel: fastModel.value, fallbackModel: fallbackModel.value,
    apiKey: apiKeyInput.value, searchApiKey: searchApiKey.value, nativeSearch: nativeSearch.value })
  displayProvider(true)
  setStatus('')
})

function validateVisibleFields() {
  if (providerMode.value === 'offline') return true
  for (const field of [apiKeyInput, ...(providerMode.value === 'gemini' ? [geminiPrimaryModel, geminiFastModel] : [baseUrl, providerModel, fastModel])]) {
    if (field.closest('[hidden]')) continue
    field.setCustomValidity(field.required && !field.value.trim() ? 'Fill in this field.' : '')
    if (!field.reportValidity()) return false
  }
  return true
}

function formPayload() {
  return {
    providerMode: providerMode.value,
    baseUrl: baseUrl.value.trim(),
    model: providerModel.value.trim(),
    fastModel: fastModel.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    fallbackModel: fallbackModel.value.trim(),
    searchEnabled: providerMode.value !== 'gemini' && providerMode.value !== 'offline',
    nativeSearch: nativeSearch.value,
    searchApiKey: searchApiKey.value.trim(),
    forgetProvider: document.getElementById('forgetProviderRow').hidden ? undefined : forgetProvider.value || undefined,
    storageMode: geminiStorageMode(),
    models: { orchestrator: geminiPrimaryModel.value.trim(), fast: geminiFastModel.value.trim() },
  }
}

function setStatus(text, kind = 'info') {
  const isError = kind === 'err'
  const message = typeof text === 'string' ? text.trim() : ''
  setupToast.hidden = !isError
  setupToastMessage.textContent = isError ? message || 'Couldn’t complete this action. Try again.' : ''
  statusMsg.textContent = isError ? '' : message
  statusMsg.className = `status ${kind}`
}

function geminiStorageMode() {
  // Do not silently migrate a Gemini credential that was saved using a different method.
  if (currentSettings?.hasApiKey) return currentSettings.storageMode
  return currentSettings?.encryptionAvailable ? 'safeStorage' : 'env'
}

function setBusy(next, label) {
  busy = next
  for (const control of controls) control.disabled = busy
  if (!busy) displayProvider()
  if (label) saveBtn.textContent = label
  if (busy && statusMsg.textContent) statusMsg.focus()
}

async function load() {
  if (formEdited || busy) return
  const version = ++loadVersion
  const settings = await window.crucibleDesktop.getSettings()
  if (formEdited || busy || version !== loadVersion) return
  currentSettings = settings
  document.getElementById('geminiStorageHint').textContent = geminiStorageMode() === 'safeStorage'
    ? 'Your key is encrypted on this PC.'
    : 'Your key is saved in the local settings file on this PC without encryption.'

  providerMode.value = currentSettings.providerMode || 'gemini'
  displayProvider(true)

  if (mode === 'settings') {
    const current = currentSettings.serverRunning && (currentSettings.providerMode === 'offline' ||
      (currentSettings.providerMode === 'gemini' ? currentSettings.hasApiKey
        : currentSettings.savedProviders?.some(profile => profile.mode === currentSettings.providerMode && profile.hasKey)))
      ? providerMode.selectedOptions[0]?.textContent : 'Offline'
    document.getElementById('providerSummary').textContent = `Active provider: ${current}`
    secondaryBtn.textContent = 'Cancel'
  }
  saveBtn.textContent = saveLabel
}

document.addEventListener('keydown', (event) => {
  if (busy) return
  if (event.key === 'Escape' && mode === 'settings') secondaryBtn.click()
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement && ['text', 'url', 'password'].includes(event.target.type)) {
    event.preventDefault()
    saveBtn.click()
  }
})

toggleVisBtn.addEventListener('click', () => {
  const isPassword = apiKeyInput.type === 'password'
  apiKeyInput.type = isPassword ? 'text' : 'password'
  toggleVisBtn.textContent = isPassword ? 'Hide' : 'Show'
  toggleVisBtn.setAttribute('aria-label', isPassword ? 'Hide API key' : 'Show API key')
})

testBtn.addEventListener('click', async () => {
  if (busy || !validateVisibleFields()) return
  setStatus(providerMode.value === 'gemini' ? 'Testing Gemini API key…' : 'Testing the selected endpoint and model…', 'info')
  setBusy(true)
  try {
    const res = await window.crucibleDesktop.testApiKey({ ...formPayload(), searchEnabled: false, searchApiKey: '' })
    if (res.ok) {
      setStatus(res.message || 'Connection successful. Settings have not been saved yet.', 'ok')
    } else {
      setStatus('The connection test didn’t pass. Check the API key and model IDs, then try again.', 'err')
    }
  } catch {
    setStatus('Couldn’t test the connection. Check your internet connection and provider settings.', 'err')
  } finally {
    setBusy(false)
    testBtn.focus()
  }
})

searchTestBtn.addEventListener('click', async () => {
  if (busy || !validateVisibleFields()) return
  setStatus('Testing web search…')
  setBusy(true)
  try {
    const res = await window.crucibleDesktop.testWebSearch(formPayload())
    setStatus(res.ok ? `Web search returned ${res.count} usable source${res.count === 1 ? '' : 's'}. Settings weren’t changed.` : 'The web-search test didn’t pass. Check the selected search method and any key it requires.', res.ok ? 'ok' : 'err')
  } catch { setStatus('Couldn’t test web search. Check your connection and search settings.', 'err') }
  finally { setBusy(false); searchTestBtn.focus() }
})

saveBtn.addEventListener('click', async () => {
  if (busy || !validateVisibleFields()) return
  const payload = formPayload()

  setStatus('Saving configuration and starting CrucibleFishSwarm...', 'info')
  setBusy(true, 'Starting engine…')
  try {
    const res = await window.crucibleDesktop.saveSettings(payload)
    if (!res.ok) {
      setStatus(/active simulation/i.test(res.error ?? '') ? 'Wait for the current simulation to finish before changing provider settings.' : 'Couldn’t save or start the studio. Check the provider settings and try again.', 'err')
      setBusy(false, saveLabel)
    }
  } catch {
    setStatus('Couldn’t save or start the studio. Check the provider settings and try again.', 'err')
    setBusy(false, saveLabel)
  }
})

secondaryBtn.addEventListener('click', async () => {
  if (busy) return
  if (mode === 'settings') {
    try { await window.crucibleDesktop.closeSettingsWindow() } catch { setStatus('Couldn’t close settings. Use the window’s Close button.', 'err') }
    return
  }
  setStatus('Starting CrucibleFishSwarm in Offline Demo Mode...', 'info')
  setBusy(true, 'Launching Offline…')
  try {
    const res = await window.crucibleDesktop.continueOffline()
    if (!res.ok) {
      setStatus('Couldn’t start the offline engine. Try reopening the desktop app.', 'err')
      setBusy(false, 'Save & Launch Studio')
    }
  } catch {
    setStatus('Couldn’t start the offline engine. Try reopening the desktop app.', 'err')
    setBusy(false, 'Save & Launch Studio')
  }
})

// Refresh status when returning from external .env editor
window.addEventListener('focus', () => {
  load().catch(() => {})
})

load().catch(() => setStatus('Couldn’t load your settings. Try reopening the desktop app.', 'err'))
