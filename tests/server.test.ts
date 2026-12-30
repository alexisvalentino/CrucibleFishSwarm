import '../scripts/isolatedRuns.js'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { config } from '../server/config.js'
import {
  applyIntakeExtraction,
  createInitialIntakeState,
  deriveCleanCoreOffer,
  extractCustomLocationsFromText,
  heuristicExtractIntake,
  inferCurrencyFromRegion,
  IntakeExtractionSchema,
  isExplicitLaunchConfirmation,
  isReRunOrChangeRequest,
  sanitizeIntakePatch,
} from '../server/intake.js'
import {
  buildModelChain,
  isModelNotFoundError,
  PUBLIC_FALLBACK_MODELS,
  resetUnavailableModels,
} from '../server/geminiClient.js'
import { atomicWriteFileSync, checkPythonSandboxPolicy } from '../server/sandbox.js'
import { inspectPublicWebsite } from '../server/websiteInspector.js'
import {
  createNewSession,
  deleteSession,
  getChatBootstrap,
  handleChatMessage,
  renameSession,
  updateSessionSettings,
} from '../server/chat.js'
import {
  buildWave5PhysicsContext,
  extractStructuredAllowedPcts,
  normBlueprint,
  normalizeJourneyPlan,
  normLiveAnalogs,
  normResearch,
  resolveRunCorridors,
  selectDiverseThreadAuthors,
  stageWave4EngineHelpers,
} from '../server/orchestrator.js'
import { reconcileReportPercentages } from '../server/reportQa.js'

describe('T1-Alt: Gemini Model Routing & Public Fallback Chain', () => {
  it('keeps Neon/Helium primary and appends public Gemini fallbacks', () => {
    resetUnavailableModels()
    const chain = buildModelChain('gemini-4-neon')
    assert.equal(chain[0], 'gemini-4-neon')
    assert.ok(chain.includes('gemini-4-helium'))
    for (const pub of PUBLIC_FALLBACK_MODELS) {
      assert.ok(chain.includes(pub), `Expected public fallback ${pub} in chain`)
    }
    assert.equal(isModelNotFoundError(new Error('404 models/gemini-4-neon is not found')), true)
    assert.equal(isModelNotFoundError(new Error('429 RESOURCE_EXHAUSTED')), false)
  })
})

describe('T2 / T5 / T15: Intake Pricing, Supply, Cap Alignment & Global Corridors', () => {
  it('extracts commission takeRate, orderValue, feePaidBy, and marketplace supply', () => {
    const init = createInitialIntakeState()
    const msg =
      'Launching a local home repair marketplace in London, Manchester, and Bristol. ' +
      'We charge 15% commission paid by provider on £120 average order value, need 40 vetted techs, starting with 12.'
    const ext = heuristicExtractIntake(msg, init)
    const next = applyIntakeExtraction(init, ext)

    assert.equal(next.draft.coding.pricing.model, 'commission')
    assert.equal(next.draft.coding.pricing.takeRate, 15)
    assert.equal(next.draft.coding.pricing.orderValue, 120)
    assert.equal(next.draft.coding.pricing.feePaidBy, 'provider')
    assert.equal(next.draft.coding.currency, 'GBP')
    assert.deepEqual(next.draft.coding.supply, { needed: 40, atStart: 12, readiness: 'some' })
    assert.deepEqual(next.draft.customLocations, ['London', 'Manchester', 'Bristol'])
  })

  it('extracts freemium trialDays and per-seat seats without misclassifying free trial as free', () => {
    const init = createInitialIntakeState()
    const extTrial = heuristicExtractIntake('B2B SaaS with a 14-day free trial then $49/month', init)
    const stTrial = applyIntakeExtraction(init, extTrial)
    assert.equal(stTrial.draft.coding.pricing.model, 'freemium')
    assert.equal(stTrial.draft.coding.pricing.freeKind, 'trial')
    assert.equal(stTrial.draft.coding.pricing.trialDays, 14)
    assert.equal(stTrial.draft.coding.pricing.amount, 49)

    const extSeats = heuristicExtractIntake('Enterprise workflow tool priced per seat at $25/mo for 10 seats annual', init)
    const stSeats = applyIntakeExtraction(init, extSeats)
    assert.equal(stSeats.draft.coding.pricing.model, 'per_seat')
    assert.equal(stSeats.draft.coding.pricing.seats, 10)
    assert.equal(stSeats.draft.coding.pricing.period, 'year')
  })

  it('enforces consistent writtenProfileCount cap of 200', () => {
    const init = createInitialIntakeState()
    const ext = heuristicExtractIntake('Run with 300 written personas', init)
    assert.equal(ext.updates.writtenProfileCount, 200)
    const parsed = IntakeExtractionSchema.safeParse({ updates: { writtenProfileCount: 250 } })
    assert.equal(parsed.success, false)
  })

  it('extracts global multi-city corridors beyond SEA and ignores non-location comparisons like Stripe vs PayPal', () => {
    const usLocs = extractCustomLocationsFromText('Launch across Austin, Denver, and Seattle for small clinics')
    assert.deepEqual(usLocs, ['Austin', 'Denver', 'Seattle'])

    const notLocs = extractCustomLocationsFromText('Compare checkout conversion on Stripe vs PayPal for our SaaS buyers')
    assert.deepEqual(notLocs, [])
  })

  it('preserves commission pricing model on later dollar mentions', () => {
    const init = createInitialIntakeState()
    const turn1 = applyIntakeExtraction(
      init,
      heuristicExtractIntake('Marketplace charging 15% commission paid by provider on $120 average order value', init),
    )
    assert.equal(turn1.draft.coding.pricing.model, 'commission')
    assert.equal(turn1.draft.coding.pricing.takeRate, 15)

    const turn2 = applyIntakeExtraction(
      turn1,
      heuristicExtractIntake('Homeowners currently spend about $140/month on ad-hoc contractors and handymen.', turn1),
    )
    assert.equal(turn2.draft.coding.pricing.model, 'commission')
    assert.equal(turn2.draft.coding.pricing.takeRate, 15)
  })
})

describe('T3: Website Inspector Base64 HTML Truncation & IPv6-Mapped SSRF Regression', () => {
  it('strips huge inline Base64 data URIs before truncation so real product copy survives', async () => {
    const hugeBase64 = 'A'.repeat(600_000)
    const srv = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(
        `<!doctype html><html><head><title>CleanQuote — Upfront Pricing</title></head><body>` +
          `<img src="data:image/png;base64,${hugeBase64}" alt="hero" />` +
          `<h1>Transparent flat-rate repairs in 60 seconds</h1>` +
          `<p>Book background-checked local technicians with upfront fixed quotes and zero hidden dispatch fees across your city.</p>` +
          `<button>Get Instant Quote</button>` +
          `</body></html>`,
      )
    })
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve))
    try {
      const addr = srv.address() as { port: number }
      const snap = await inspectPublicWebsite(`http://127.0.0.1:${addr.port}/`, {
        allowLocalForTest: true,
        allowBrowser: false,
      })
      assert.ok(snap, 'Expected snapshot to succeed')
      assert.ok(!snap.extractedText.includes('AAAAAA'), 'Base64 payload leaked into extractedText')
      assert.ok(/Transparent flat-rate repairs/i.test(snap.extractedText), 'Expected real product copy after Base64 img')
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
  })

  it('blocks IPv6-mapped IPv4 loopback and link-local metadata SSRF URLs', async () => {
    const loopbackSnap = await inspectPublicWebsite('http://[::ffff:127.0.0.1]/', { allowBrowser: false })
    assert.equal(loopbackSnap, null)
    const metadataSnap = await inspectPublicWebsite('http://[::ffff:169.254.169.254]/latest/meta-data/', {
      allowBrowser: false,
    })
    assert.equal(metadataSnap, null)
  })
})

describe('T18 / T20: Session Isolation, Atomic Writes, Engine Runner & Setup CSP', () => {
  it('isolates concurrent chat sessions by sessionId without mutating sibling sessions', () => {
    const idA = createNewSession(undefined, { forceNew: true }).sessionId
    const idB = createNewSession(idA, { forceNew: true }).sessionId
    try {
      assert.notEqual(idA, idB)
      updateSessionSettings({ ephemeral: false, includeMaya: false }, idA)
      updateSessionSettings({ ephemeral: true, includeMaya: true }, idB)

      const bootA = getChatBootstrap(idA)
      const bootB = getChatBootstrap(idB)
      assert.equal(bootA.sessionId, idA)
      assert.equal(bootB.sessionId, idB)
      assert.equal(bootA.ephemeral, false)
      assert.equal(bootA.includeMaya, false)
      assert.equal(bootB.ephemeral, true)
      assert.equal(bootB.includeMaya, true)
    } finally {
      deleteSession(idA)
      deleteSession(idB)
    }
  })

  it('reuses a blank draft session when forceNew is omitted', () => {
    const first = createNewSession(undefined, { forceNew: true })
    try {
      const reused = createNewSession(first.sessionId)
      assert.equal(reused.sessionId, first.sessionId)
    } finally {
      deleteSession(first.sessionId)
    }
  })

  it('returns new sessionId and writes reset notice to the new session on /reset', async () => {
    const orig = createNewSession(undefined, { forceNew: true })
    let resetSid = ''
    try {
      const res = await handleChatMessage('tin', '/reset', undefined, orig.sessionId)
      resetSid = res.sessionId
      assert.ok(resetSid, 'Expected /reset to return a sessionId')
      assert.notEqual(resetSid, orig.sessionId, 'Expected /reset to allocate a fresh session')
      const freshBoot = getChatBootstrap(resetSid)
      assert.equal(freshBoot.sessionId, resetSid)
      const tinMsgs = freshBoot.threads.tin ?? []
      assert.ok(
        tinMsgs.some((m) => m.id === res.assistantMessage.id && /Intake reset/i.test(m.content)),
        'Expected reset notice to be stored in the new session thread',
      )
    } finally {
      if (resetSid && resetSid !== orig.sessionId) deleteSession(resetSid)
      deleteSession(orig.sessionId)
    }
  })

  it('preserves caller sessionId isolation on renameSession and deleteSession', () => {
    const idA = createNewSession(undefined, { forceNew: true }).sessionId
    const idB = createNewSession(idA, { forceNew: true }).sessionId
    const idC = createNewSession(idB, { forceNew: true }).sessionId
    try {
      const afterRename = renameSession(idC, 'Renamed Corridor Run', idA)
      assert.equal(afterRename.sessionId, idA)
      assert.equal(getChatBootstrap(idC).sessionTitle, 'Renamed Corridor Run')

      const afterDelete = deleteSession(idC, idA)
      assert.equal(afterDelete.sessionId, idA)
      assert.equal(getChatBootstrap(idB).sessionId, idB)
    } finally {
      deleteSession(idA)
      deleteSession(idB)
      deleteSession(idC)
    }
  })

  it('supports Python -c inline execution and AST checks via desktop/engine_runner.py', () => {
    const runnerPath = path.resolve('desktop/engine_runner.py')
    const argvCheck = spawnSync(
      config.pythonBin,
      [runnerPath, '-c', 'import json, sys; print(json.dumps(sys.argv))', 'foo', 'bar'],
      { encoding: 'utf-8', timeout: 5000, windowsHide: true },
    )
    assert.equal(argvCheck.status, 0, `engine_runner.py -c failed: ${argvCheck.stderr}`)
    assert.deepEqual(JSON.parse(argvCheck.stdout.trim()), ['-c', 'foo', 'bar'])

    const astCheck = spawnSync(
      config.pythonBin,
      [
        runnerPath,
        '-c',
        'import ast, json, sys; tree = ast.parse(sys.stdin.read()); print(json.dumps({"nodes": len(list(ast.walk(tree)))}))',
      ],
      { input: 'x = 1 + 2\nprint(x)\n', encoding: 'utf-8', timeout: 5000, windowsHide: true },
    )
    assert.equal(astCheck.status, 0, `engine_runner.py AST check failed: ${astCheck.stderr}`)
    const parsed = JSON.parse(astCheck.stdout.trim()) as { nodes: number }
    assert.ok(parsed.nodes > 0)
  })

  it('writes files atomically via temp file + rename without leaving stray .tmp files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-atomic-'))
    try {
      const target = path.join(tmpDir, 'state.json')
      atomicWriteFileSync(target, JSON.stringify({ ok: true, rev: 1 }))
      atomicWriteFileSync(target, JSON.stringify({ ok: true, rev: 2 }))
      assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf-8')), { ok: true, rev: 2 })
      const leftover = fs.readdirSync(tmpDir).filter((f) => f.includes('.tmp'))
      assert.deepEqual(leftover, [])
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('blocks direct and obfuscated dangerous imports/builtins while allowing NumPy/Matplotlib', () => {
    assert.equal(checkPythonSandboxPolicy('import numpy as np\nimport json\nprint(1)', true).ok, true)
    assert.equal(checkPythonSandboxPolicy('__import__("socket").socket()', true).ok, false)
    assert.equal(checkPythonSandboxPolicy('import importlib\nimportlib.import_module("urllib")', true).ok, false)
    assert.equal(checkPythonSandboxPolicy('eval("1+1")', true).ok, false)
    assert.equal(checkPythonSandboxPolicy('from requests import get', true).ok, false)
  })

  it('enforces strict script-src self CSP on desktop/setup.html with external setup.js', () => {
    const setupHtml = fs.readFileSync(path.resolve('desktop/setup.html'), 'utf-8')
    assert.ok(setupHtml.includes("script-src 'self'"), 'Expected strict script-src self CSP')
    assert.ok(!setupHtml.includes('unsafe-inline') || !/script-src[^;]*unsafe-inline/i.test(setupHtml), 'script-src must not allow unsafe-inline')
    assert.ok(setupHtml.includes('src="./setup.js"'), 'Expected external ./setup.js script reference')
    assert.ok(fs.existsSync(path.resolve('desktop/setup.js')), 'Expected desktop/setup.js to exist')
  })

  it('hides the desktop setup toast until an error and hides it again on dismissal', async (t) => {
    const { findSystemBrowserPath } = await import('../server/websiteInspector.js')
    const executablePath = findSystemBrowserPath()
    if (!executablePath) return t.skip('No system Chromium browser installed')
    const { chromium } = await import('playwright-core')
    const { pathToFileURL } = await import('node:url')
    const browser = await chromium.launch({ executablePath, headless: true })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.addInitScript(`window.crucibleDesktop = {
      getSettings: async () => ({ providerMode: 'gemini', hasApiKey: true, serverRunning: true, storageMode: 'env' }),
      testApiKey: async () => ({ ok: false, error: '' })
    }`)
    await page.goto(`${pathToFileURL(path.resolve('desktop/setup.html')).href}?mode=settings`)
    await page.getByText('Key saved', { exact: true }).waitFor()

    const toast = page.locator('#setupToast')
    const dismiss = page.getByRole('button', { name: 'Dismiss', exact: true })
    assert.equal(await toast.evaluate(node => (node as { hidden?: boolean }).hidden), true)
    assert.equal(await toast.isVisible(), false, 'A toast marked hidden must not render on open')
    assert.equal(await dismiss.count(), 0, 'The hidden dismiss button should not be available')

    await page.getByRole('button', { name: 'Test connection' }).click()
    const message = toast.getByRole('alert')
    await message.waitFor()
    assert.match(await message.innerText(), /connection test.*Check the API key and model IDs/)
    await dismiss.click()
    assert.equal(await toast.isVisible(), false, 'Dismiss must hide the toast again')
    assert.equal(await page.locator('#setupToastMessage').textContent(), '', 'Dismissing clears stale error text')
    await page.reload()
    await page.getByText('Key saved', { exact: true }).waitFor()
    assert.equal(await toast.isVisible(), false, 'Reopening settings starts with no error toast')
  })
})

describe('Live Search Verification, LaunchYear Hygiene & URL Location Stripping', () => {
  it('strips URL path segments so https://100xvc.io/OS/CIC/askjojo/ never leaks into customLocations', () => {
    const locs = extractCustomLocationsFromText(
      'Try this idea https://100xvc.io/OS/CIC/askjojo/ for upscale neighborhoods of metro manila',
    )
    assert.deepEqual(locs, [])
  })

  it('sanitizes launchYear=unverified, blocks stale seed-only scaled claims, and enforces grounding in normLiveAnalogs', () => {
    const groundingLinks = [
      { title: 'Super Series C', url: 'https://techcrunch.com/2021/05/19/super-series-c/' },
      { title: 'GoodWork Seed 2020', url: 'https://adb.org/goodwork-2020' },
      { title: 'Homejoy Shut Down', url: 'https://techcrunch.com/2015/07/31/homejoy-shuts-down/' },
      { title: 'Setter Acquired', url: 'https://techcrunch.com/2020/12/08/thumbtack-acquires-setter/' },
    ]
    const out = normLiveAnalogs(
      {
        vertical: 'Home Services',
        analogs: [
          {
            company: 'Super',
            launchYear: 'unverified',
            outcome: 'scaled',
            fundingOrScale: 'Raised $50M Series C in 2021 ($80M total)',
            outcomeSummary: 'Scaled subscription home warranty across US cities.',
            sourcePublisher: 'TechCrunch',
            sourceUrl: 'https://techcrunch.com/2021/05/19/super-series-c/',
            publishedDate: '2021-05-19',
          },
          {
            company: 'GoodWork.ph',
            launchYear: 'unverified',
            outcome: 'scaled',
            fundingOrScale: 'Raised $1.6M Seed round in May 2020.',
            outcomeSummary: 'Scaled home services in Metro Manila.',
            sourcePublisher: 'ADB',
            sourceUrl: 'https://adb.org/goodwork-2020',
            publishedDate: '2020-05-14',
          },
          {
            company: 'Homejoy',
            launchYear: '2012',
            outcome: 'scaled',
            fundingOrScale: 'Raised $40M before shutting down in 2015.',
            outcomeSummary: 'Shut down operations after unsustainable promo subsidies.',
            sourcePublisher: 'TechCrunch',
            sourceUrl: 'https://techcrunch.com/2015/07/31/homejoy-shuts-down/',
            publishedDate: '2015-07-31',
          },
          {
            company: 'Setter',
            launchYear: 'Unknown',
            outcome: 'acquired',
            fundingOrScale: 'Acquired by Thumbtack in Dec 2020.',
            outcomeSummary: 'Acquired by Thumbtack for home concierge scheduling.',
            sourcePublisher: 'TechCrunch',
            sourceUrl: 'https://techcrunch.com/2020/12/08/thumbtack-acquires-setter/',
            publishedDate: '2020-12-08',
          },
          {
            company: 'HallucinatedCo',
            launchYear: '2021',
            outcome: 'scaled',
            fundingOrScale: 'Fake scale',
            outcomeSummary: 'Not in grounding links.',
            sourcePublisher: 'FakeNews',
            sourceUrl: 'https://example.invalid/fake',
            publishedDate: '2024-01-01',
          },
        ],
      },
      groundingLinks,
    ) as {
      status: string
      analogs: Array<{ company: string; launchYear: string; outcome: string; direction: string; verifiedFromGrounding: boolean }>
    }

    // Verified entries (>=3) filter out HallucinatedCo and stale seed-only GoodWork.ph
    assert.equal(out.status, 'verified')
    assert.ok(out.analogs.every((a) => a.launchYear === '' || /^(19|20)\d{2}$/.test(a.launchYear)))
    assert.ok(!out.analogs.some((a) => a.company === 'HallucinatedCo'))
    const superRow = out.analogs.find((a) => a.company === 'Super')
    assert.equal(superRow?.launchYear, '')
    const homejoyRow = out.analogs.find((a) => a.company === 'Homejoy')
    assert.equal(homejoyRow?.outcome, 'shut_down')
    assert.equal(homejoyRow?.direction, 'negative')

    // Stale 2020 seed-only entry evaluated standalone must NOT be marked scaled/verified
    const staleOnly = normLiveAnalogs(
      {
        analogs: [
          {
            company: 'GoodWork.ph',
            launchYear: 'unverified',
            outcome: 'scaled',
            fundingOrScale: 'Raised $1.6M Seed round in May 2020.',
            outcomeSummary: 'Expanded home services in Metro Manila.',
            sourcePublisher: 'ADB',
            sourceUrl: 'https://adb.org/goodwork-2020',
            publishedDate: '2020-05-14',
          },
        ],
      },
      groundingLinks,
    ) as { analogs: Array<{ outcome: string; direction: string; verifiedFromGrounding: boolean }> }
    assert.notEqual(staleOnly.analogs[0].outcome, 'scaled')
    assert.equal(staleOnly.analogs[0].direction, 'negative')
    assert.equal(staleOnly.analogs[0].verifiedFromGrounding, false)
  })

  it('downgrades ungrounded verified URLs and avoids stamping today onto undated claims in normResearch', () => {
    const out = normResearch(
      {
        supportingEvidence: [
          {
            claim: 'Grounded pricing stat',
            sourceName: 'Teko',
            url: 'https://teko.ph/pricing/',
            date: '2026-03',
            confidence: 'verified',
            limitation: 'Metro Manila only',
          },
          {
            claim: 'Ungrounded URL marked verified',
            sourceName: 'Blog',
            url: 'https://random-ungrounded.example/stat',
            date: '',
            confidence: 'verified',
            limitation: 'Unverified',
          },
        ],
        contraryEvidence: [
          {
            claim: 'No URL claim',
            sourceName: 'Notes',
            url: 'unverified',
            date: 'not-a-date',
            confidence: 'estimated',
            limitation: 'None',
          },
        ],
      },
      [{ title: 'Teko Pricing', url: 'https://teko.ph/pricing/' }],
    ) as {
      supportingEvidence: Array<{ confidence: string; date: string }>
      contraryEvidence: Array<{ confidence: string; date: string }>
    }

    assert.equal(out.supportingEvidence[0].confidence, 'verified')
    assert.equal(out.supportingEvidence[0].date, '2026-03')
    assert.equal(out.supportingEvidence[1].confidence, 'estimated')
    assert.equal(out.supportingEvidence[1].date, 'Unknown')
    assert.equal(out.contraryEvidence[0].confidence, 'unverified_assumption')
    assert.equal(out.contraryEvidence[0].date, 'Unknown')
  })
})

describe('[B]/[C]/[E]/[F] Accuracy & Adaptive Global Hygiene Regressions', () => {
  it('[B] normBlueprint auto-normalizes over-allocated outgoing edges, drops dangling/self-loop edges & invalid when keys instead of dropping journeyPlan', () => {
    const rawBlueprint = {
      ideaName: 'ClinicFlow',
      marketSlice: 'Independent clinics in Berlin',
      prioritySegments: [
        { name: 'Busy Clinics', share: 0.4, archetype: 'Power User', painTrigger: 'No-shows', incumbentWorkaround: 'Phone calls', switchingBarrier: 'some' },
        { name: 'Solo Practices', share: 0.6, archetype: 'Budget', painTrigger: 'Admin load', incumbentWorkaround: 'Paper diary', switchingBarrier: 'easy' },
      ],
      calibratedAssumptions: [
        { parameter: 'daily_aware_rate', low: 0.04, base: 0.06, high: 0.09, confidence: 'assumption', basis: 'Prior' },
        { parameter: 'daily_try_rate', low: 0.03, base: 0.05, high: 0.08, confidence: 'assumption', basis: 'Prior' },
        { parameter: 'daily_adopt_rate', low: 0.07, base: 0.11, high: 0.15, confidence: 'assumption', basis: 'Prior' },
      ],
      cheapestRealityTest: 'Run a 14-day pilot with 20 clinics.',
      journeyPlan: {
        entry: 'visit_landing',
        stages: {
          landed: 'visit_landing',
          engaged: 'compare_plans',
          submitted: 'book_demo',
          returned: 'repeat_schedule',
        },
        attributes: {
          clinicSize: { solo: 60, multi: 40 },
        },
        nodes: [
          {
            id: 'visit_landing',
            label: 'Visit Landing Page',
            edges: [
              { to: 'compare_plans', probability: 0.7, marketDriver: 'aware', when: { clinicSize: 'solo', bogusAttr: 'nope' } },
              { to: 'browse_faq', probability: 0.5, marketDriver: 'aware' },
              { to: 'visit_landing', probability: 0.2 }, // self-loop -> drop
              { to: 'nonexistent_node', probability: 0.4 }, // dangling -> drop
            ],
          },
          {
            id: 'visit_landing', // duplicate id -> keep first
            label: 'Duplicate Should Be Ignored',
            edges: [{ to: 'book_demo', probability: 0.9 }],
          },
          {
            id: 'browse_faq',
            label: 'Browse FAQ',
            edges: [{ to: 'compare_plans', probability: 0.6, marketDriver: 'try' }],
          },
          {
            id: 'compare_plans',
            label: 'Compare Plans',
            edges: [{ to: 'book_demo', probability: 0.45, marketDriver: 'try' }],
          },
          {
            id: 'book_demo',
            label: 'Book Demo',
            edges: [{ to: 'repeat_schedule', probability: 0.35, delayDays: 7, marketDriver: 'adopt' }],
          },
          {
            id: 'repeat_schedule',
            label: 'Repeat Scheduling',
            edges: [],
          },
        ],
      },
    }

    const bp = normBlueprint(rawBlueprint) as {
      prioritySegments: Array<{ archetype?: string }>
      journeyPlan?: {
        nodes: Array<{ id: string; edges?: Array<{ to: string; probability: number; when?: Record<string, string> }> }>
      }
    }

    assert.equal(bp.prioritySegments[0].archetype, 'Power User')
    assert.equal(bp.prioritySegments[1].archetype, 'Budget')
    assert.ok(bp.journeyPlan, 'Expected journeyPlan to be preserved after auto-normalization')
    const landing = bp.journeyPlan.nodes.find((n) => n.id === 'visit_landing')!
    assert.equal(landing.edges?.length, 2, 'Expected self-loop and dangling edge to be dropped')
    const sum = (landing.edges ?? []).reduce((s, e) => s + e.probability, 0)
    assert.ok(sum <= 0.98 && sum >= 0.97, `Expected normalized outgoing probability sum <= 0.98, got ${sum}`)
    const toCompare = landing.edges!.find((e) => e.to === 'compare_plans')!
    const toFaq = landing.edges!.find((e) => e.to === 'browse_faq')!
    assert.ok(toCompare.probability > toFaq.probability, 'Expected relative edge weights to be preserved')
    assert.deepEqual(toCompare.when, { clinicSize: 'solo' }, 'Expected undeclared when attribute key to be stripped')

    // Also verify normalizeJourneyPlan returns a clear error string for an unfixable cycle
    const bad = normalizeJourneyPlan({
      entry: 'a',
      stages: { landed: 'a', engaged: 'b', submitted: 'c', returned: 'd' },
      nodes: [
        { id: 'a', label: 'A', edges: [{ to: 'b', probability: 0.5 }] },
        { id: 'b', label: 'B', edges: [{ to: 'c', probability: 0.5 }] },
        { id: 'c', label: 'C', edges: [{ to: 'd', probability: 0.5 }] },
        { id: 'd', label: 'D', edges: [{ to: 'a', probability: 0.5 }] },
      ],
    })
    assert.equal(bad.journeyPlan, undefined)
    assert.ok(bad.error && /cycle/i.test(bad.error), `Expected diagnostic cycle error, got: ${bad.error}`)
  })

  it('[C] infers global currencies from launch geography while explicit currency overrides always win, and marks excludePricing when marketPricing defaults to $0', () => {
    assert.equal(inferCurrencyFromRegion('Metro Manila'), 'PHP')
    assert.equal(inferCurrencyFromRegion('London'), 'GBP')
    assert.equal(inferCurrencyFromRegion('Tokyo'), 'JPY')
    assert.equal(inferCurrencyFromRegion('Berlin'), 'EUR')
    assert.equal(inferCurrencyFromRegion('Singapore'), 'SGD')
    assert.equal(inferCurrencyFromRegion('Global'), null)

    // Consumer idea in Metro Manila with no currency mentioned -> PHP
    const initPh = createInitialIntakeState()
    const extPh = heuristicExtractIntake('On-demand laundry pickup for condo residents in Metro Manila.', initPh)
    const stPh = applyIntakeExtraction(initPh, extPh)
    assert.equal(stPh.draft.coding.currency, 'PHP')
    const changeGeography = (state: typeof stPh, region: string) => applyIntakeExtraction(state, {
      capturedSections: ['geography'], defaultedNaSections: [], updates: { region }, userConfirmedLaunch: false,
    })
    const london = changeGeography(stPh, 'London')
    assert.equal(london.draft.coding.currency, 'GBP')
    assert.equal(changeGeography(london, 'Global').draft.coding.currency, 'USD')
    assert.equal(changeGeography(changeGeography(london, 'Global'), 'Tokyo').draft.coding.currency, 'JPY')

    // Explicit $49/mo in Metro Manila -> stays USD (explicit currency always wins!)
    const initUsd = createInitialIntakeState()
    const extUsd = heuristicExtractIntake('Philippine B2B SaaS in Metro Manila priced at $49/mo for finance teams.', initUsd)
    const stUsd = applyIntakeExtraction(initUsd, extUsd)
    assert.equal(stUsd.draft.coding.currency, 'USD')

    // Follow-up turn mentioning Cebu must NOT overwrite explicit USD
    const stUsdTurn2 = applyIntakeExtraction(stUsd, heuristicExtractIntake('Also expanding across Metro Manila and Cebu.', stUsd))
    assert.equal(stUsdTurn2.draft.coding.currency, 'USD')

    // defaultedNaSections includes marketPricing with amount === 0 and model !== free -> excludePricing = true
    const initNa = createInitialIntakeState()
    const stNa = applyIntakeExtraction(initNa, {
      capturedSections: ['brief'],
      defaultedNaSections: ['marketPricing'],
      updates: { ideaName: 'PilotTool' },
      userConfirmedLaunch: false,
    })
    assert.equal(stNa.draft.excludePricing, true)
  })

  it('[F] strips chat preambles & URLs from coreOffer on word boundary up to 500 chars and avoids hardcoded brief placeholders', () => {
    const longSuffix = 'helping busy condo homeowners book vetted electricians and plumbers on demand with upfront flat-rate pricing and verified arrival windows '.repeat(4)
    const msg = `Try this idea https://100xvc.io/OS/CIC/askjojo/ for busy condo homeowners in Metro Manila who currently book technicians via Facebook groups and Viber — ${longSuffix}`
    const init = createInitialIntakeState()
    const ext = heuristicExtractIntake(msg, init)
    const st = applyIntakeExtraction(init, ext)

    assert.ok(!/^try this idea/i.test(st.draft.coreOffer), `Expected preamble stripped, got: ${st.draft.coreOffer}`)
    assert.ok(!st.draft.coreOffer.includes('https://'), 'Expected raw URL stripped from coreOffer')
    assert.ok(st.draft.coreOffer.length > 260 && st.draft.coreOffer.length <= 500, `Expected coreOffer length in (260, 500], got ${st.draft.coreOffer.length}`)
    assert.ok(!/\btest i$/i.test(st.draft.coreOffer) && !st.draft.coreOffer.endsWith(' '), 'Expected clean word-boundary trim')
    assert.notEqual(st.draft.targetUsers, 'Extracted from user description')
    assert.ok(/busy condo homeowners/i.test(st.draft.targetUsers), `Expected real targetUsers extracted, got: ${st.draft.targetUsers}`)
    assert.notEqual(st.draft.currentWorkaround, 'Manual / incumbent alternative described in chat')
    assert.ok(/facebook groups|viber/i.test(st.draft.currentWorkaround), `Expected real workaround extracted, got: ${st.draft.currentWorkaround}`)

    const cleanShort = deriveCleanCoreOffer('Please simulate this idea https://example.org/demo — B2B cold-chain monitoring for pharmacies', null, 500)
    assert.equal(cleanShort, 'B2B cold-chain monitoring for pharmacies')
  })

  it('[E] selects 4 diverse-archetype thread authors grounded in real formatted corridors', () => {
    const corridors = resolveRunCorridors({ customLocations: ['bgc', 'makati', 'ortigas'], region: 'metro manila' })
    assert.deepEqual(corridors, ['BGC', 'Makati', 'Ortigas'])

    const mockPool = [
      { id: 1, name: 'Ana Reyes', archetype: 'HAIR_ON_FIRE_POWER_USER' as const, locationCity: 'metro manila', socialInfluenceRole: 'VOCAL_KOL' as const },
      { id: 2, name: 'Ben Lim', archetype: 'PRAGMATIC_URBAN_MAINSTREAM' as const, locationCity: 'metro manila', socialInfluenceRole: 'ACTIVE_COMMENTER' as const },
      { id: 3, name: 'Cara Tan', archetype: 'SKEPTICAL_INCUMBENT_LOYALIST' as const, locationCity: 'metro manila', socialInfluenceRole: 'ACTIVE_COMMENTER' as const },
      { id: 4, name: 'Dan Uy', archetype: 'PRICE_SENSITIVE_FREE_RIDER' as const, locationCity: 'metro manila', socialInfluenceRole: 'SILENT_LURKER' as const },
    ]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chosen = selectDiverseThreadAuthors(mockPool as any, corridors)
    assert.equal(chosen.length, 4)
    assert.deepEqual(
      chosen.map((c) => [c.threadId, c.targetSentiment, c.archetype]),
      [
        ['TH-01', 'VIRAL_PRAISE', 'HAIR_ON_FIRE_POWER_USER'],
        ['TH-02', 'SKEPTICAL_CRITIQUE', 'SKEPTICAL_INCUMBENT_LOYALIST'],
        ['TH-03', 'CHURN_CASCADE_TRIGGER', 'PRICE_SENSITIVE_FREE_RIDER'],
        ['TH-04', 'SKEPTICAL_CRITIQUE', 'PRAGMATIC_URBAN_MAINSTREAM'],
      ],
    )
    assert.deepEqual(chosen.map((c) => c.locationCity), ['BGC', 'Makati', 'Ortigas', 'BGC'])
  })
})

describe('Simulation Physics Wiring, Bayesian Sandbox Policy & SIM-09B Grounding', () => {
  it('grounds Ask Jojo usage, conversion and repeat visits against distinct figures', () => {
    const sim = { days: 30, modelA: { day30P50: .2013, day14P50: .0575 },
      modelC: { bandScaledRate: .3 }, modelB: { primaryCounts: { population: 400, engaged: 207, submitted: 74, returned: 17 } } }
    const check = (text: string) => reconcileReportPercentages([{ name: 'report_copy.json', strict: true, text }],
      sim, { writtenSummary: { total: 100, day30Active: 47 } }, '', [51.7, 18.5, 4.3, 20.1, 5.8, 47, 30]).hard
    assert.deepEqual(check('Initial curiosity is healthy, with 51.7% (207 of 400) engaging, but usage drops sharply to 18.5% (74 of 400) submitting a request and 4.3% (17 of 400) returning.'), [])
    assert.deepEqual(check('The simulation projects 20.1% Day-30 usage (81 of 400), our historical check compares similar past launches (where 15 of 50 scaled), and our written customer stories show stated interest at 47.0%.'), [])
    assert.deepEqual(check('Day-14 active usage stays around 5.8% (about 6 in 100) and repeat visits stall at 4.3% (about 4 in 100).'), [])
    assert.deepEqual(check('Day-14 active usage stays around 4.3% and repeat visits stall at 5.8%.'), ['report_copy.json:4.3%', 'report_copy.json:5.8%'])
    assert.deepEqual(check('51.7% engaging, but usage drops to 4.3% submitting a request and 18.5% returning.'), ['report_copy.json:4.3%', 'report_copy.json:18.5%'])
  })

  it('grounds the Rules forecast independently of the historical scale rate in the same sentence', () => {
    const sim = { days: 30, modelA: { day30P50: .205 }, modelC: { bandScaledRate: .3 } }
    const check = (active: string, scaled: string) => reconcileReportPercentages([{
      name: 'report_copy.json', strict: true,
      text: `Our what-if simulation projects ${active}% Day-30 active use (82 of 400 households), while our historical check finds ${scaled}% of similar past launches scaled.`,
    }], sim, {}, '', [20.5, 30])
    assert.deepEqual(check('20.5', '30').hard, [])
    assert.deepEqual(check('30', '20.5').hard, ['report_copy.json:30%', 'report_copy.json:20.5%'])
    assert.deepEqual(check('20.5', '56').hard, ['report_copy.json:56%'])
  })

  it('grounds each journey stage in a list against its own rate', () => {
    const sim = { modelB: { primaryCounts: { population: 400, engaged: 199, submitted: 65, returned: 22 } } }
    const check = (text: string) => reconcileReportPercentages([
      { name: 'pilot_plan.md', strict: false, text },
    ], sim, {}, '', [49.8, 16.3, 5.5, 84])
    assert.deepEqual(check('Benchmark the pilot against 49.8% engaged, 16.3% submitted, and 5.5% Day-14 return.').hard, [])
    assert.deepEqual(check('Benchmark pilot conversion and repeat rates against 49.8% engaged, 16.3% submitted, and 5.5% Day-14 return.').hard, [])
    assert.deepEqual(check('Nearly half of visitors engage (49.8%, or 199 of 400), yet activation drops to 16.3% (65 of 400) and Day-14 return falls to 5.5% (22 of 400), mirroring past launches.').hard, [])
    assert.deepEqual(check('Benchmark against 49.8% engaged and 16.3% submitted.').hard, [])
    assert.deepEqual(check('Benchmark against 16.3% engaged and 49.8% submitted.').hard, ['pilot_plan.md:16.3%', 'pilot_plan.md:49.8%'])
    assert.deepEqual(check('Benchmark against 49.8% engaged, 16.3% submitted, and 84% Day-14 return.').hard, ['pilot_plan.md:84%'])
  })

  it('keeps written and modeled activity separate in a comparison with journey rates', () => {
    const sim = { days: 30, modelA: { day30P50: .205 }, modelB: { primaryCounts: { population: 400, returned: 22, submitted: 65 } } }
    const audit = { writtenSummary: { total: 100, day30Active: 48 } }
    const check = (written: string, modeled: string) => reconcileReportPercentages([{
      name: 'critique.md', strict: false,
      text: `The funnel has 16.3% (about 16 in 100) activating and 5.5% (about 6 in 100) returning by Day 14, exposing a gap between stated Day-30 intent (${written}%, 48 in 100) and modeled Day-30 activity (${modeled}%, about 21 in 100).`,
    }], sim, audit, '', [16.3, 5.5, 48, 20.5])
    assert.deepEqual(check('48.0', '20.5').hard, [])
    assert.deepEqual(check('20.5', '48.0').hard, ['critique.md:20.5%', 'critique.md:48.0%'])
    assert.deepEqual(reconcileReportPercentages([{
      name: 'critique.md', strict: false,
      text: 'Do not mistake positive written feedback (48.0% Day-30 intent, 48 in 100) for follow-through when modeled Day-30 activity sits at 20.5% and Day-14 return sits at 5.5%.',
    }], sim, audit, '', [48, 20.5, 5.5]).hard, [])
  })

  it('does not treat explicitly proposed pilot thresholds as measured simulation claims', () => {
    const prose = [{
      name: 'pilot_plan.md',
      strict: false,
      text: [
        'Thresholds below are proposed management targets, not measured real-world facts.',
        '| Decision | Proposed Trigger Thresholds | Immediate Next Move | Owner & Horizon |',
        '|---|---|---|---|',
        '| **EXPAND** | Clears Day-14 activation & repeat bar with zero critical safety issues. |',
        '| **REVISE** | Day-14 activation is 12.5% to 28.6%: change one lever and re-test. |',
        '| **STOP** | Stop if fewer than 12.5% activate by Day 14. |',
      ].join('\n'),
    }]
    const result = reconcileReportPercentages(prose, {}, {}, '', [], undefined)
    assert.deepEqual(result.hard, [], 'proposed threshold percentages should not fail SIM-09B')
    assert.deepEqual(result.minor, [])
    const evidence = reconcileReportPercentages([{
      ...prose[0], text: `${prose[0].text}\nThe simulation found 28.6% of customers stayed active.`,
    }], {}, {}, '', [])
    assert.deepEqual(evidence.hard, ['pilot_plan.md:28.6%'], 'actual metric claims must remain grounded')
  })

  it('verifies crucible_bayesian.py passes Python AST sandbox policy and Wave 4 helper staging handles it cleanly', () => {
    const engineDir = path.resolve('server/engine')
    const bayesianPath = path.join(engineDir, 'crucible_bayesian.py')
    const hasBayesian = fs.existsSync(bayesianPath)

    if (hasBayesian) {
      const src = fs.readFileSync(bayesianPath, 'utf-8')
      const policy = checkPythonSandboxPolicy(src, true)
      assert.equal(policy.ok, true, `Expected crucible_bayesian.py to pass sandbox policy, got: ${policy.reason}`)
    }

    // Verify real engineDir staging copies required helpers + crucible_bayesian.py when present
    const stagedMap = new Map<string, string>()
    const stagedNames = stageWave4EngineHelpers(engineDir, (name, content) => {
      stagedMap.set(name, content)
    })
    assert.ok(stagedNames.includes('crucible_common.py'))
    assert.ok(stagedNames.includes('crucible_journey.py'))
    if (hasBayesian) {
      assert.ok(stagedNames.includes('crucible_bayesian.py'))
      assert.ok((stagedMap.get('crucible_bayesian.py') ?? '').length > 0)
    }

    // Verify backwards-compatible staging when optional crucible_bayesian.py is absent
    const tmpEngine = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-helpers-'))
    try {
      fs.writeFileSync(path.join(tmpEngine, 'crucible_common.py'), '# common\n', 'utf-8')
      fs.writeFileSync(path.join(tmpEngine, 'crucible_journey.py'), '# journey\n', 'utf-8')
      const minimalNames = stageWave4EngineHelpers(tmpEngine, () => {})
      assert.deepEqual(minimalNames, ['crucible_common.py', 'crucible_journey.py'])

      fs.writeFileSync(path.join(tmpEngine, 'crucible_bayesian.py'), '# bayesian\n', 'utf-8')
      const fullNames = stageWave4EngineHelpers(tmpEngine, () => {})
      assert.deepEqual(fullNames, ['crucible_common.py', 'crucible_journey.py', 'crucible_bayesian.py'])
    } finally {
      fs.rmSync(tmpEngine, { recursive: true, force: true })
    }
  })

  it('extracts SIM-09B allowed numbers and Wave 5 context from tacticalScenarios, strategyBundles, leverSweep CI95, and unitEconomicsSim', () => {
    const mockSimResults = {
      modelA: {
        payingOnlyDay30P50: 0.114,
        leverSweep: [
          { lever: 'Fix trust friction', day30: 0.342, delta: 0.068, ci95: [4.2, 9.4], winsOutOf12: 12 },
        ],
        drivers: [
          { driver: 'Trust barrier', impact: -0.055, ci95: [-7.1, -3.9] },
        ],
        tacticalScenarios: [
          {
            id: 'demand_surge_capacity',
            name: 'Demand Surge Capacity Stress',
            triggerDay: 10,
            day30: 0.215,
            delta: -0.059,
            ci95: [-8.3, -3.5],
            peakUtilization: 1.18,
            slaCongestionDays: 7,
          },
        ],
        strategyBundles: [
          {
            bundle: 'Fix trust friction + Lower switching friction',
            levers: ['Fix trust friction', 'Lower switching friction'],
            day30: 0.412,
            delta: 0.138,
            ci95: [10.6, 17.0],
            synergyPts: 2.35,
          },
        ],
      },
      unitEconomicsSim: {
        provenance: 'SIMULATED',
        buyer: 'smb',
        channel: 'community',
        arpuMonthlyUsd: 79,
        grossMargin: 0.74,
        cacUsd: 165,
        monthlyChurnRate: 0.085,
        ltvP10Usd: 380,
        ltvP50Usd: 688,
        ltvP90Usd: 1090,
        ltvToCacP10: 2.3,
        ltvToCacP50: 4.17,
        ltvToCacP90: 6.61,
        paybackMonths: 2.8,
        grossRevenue12mPer1000Usd: 54000,
        netRevenue12mPer1000Usd: 26500,
        viability: 'Healthy (>=3x LTV:CAC)',
        caveat: 'Synthetic unit-economics estimate.',
      },
    }

    const allowed = extractStructuredAllowedPcts(mockSimResults)
    const hasNear = (target: number) => allowed.some((v) => Math.abs(v - target) < 0.05)

    // Strategy bundles + lever CI95
    assert.ok(hasNear(41.2), 'Expected strategy bundle day30 %')
    assert.ok(hasNear(13.8), 'Expected strategy bundle delta pts')
    assert.ok(hasNear(10.6) && hasNear(17.0), 'Expected strategy bundle CI95 bounds')
    assert.ok(hasNear(2.35), 'Expected strategy bundle synergyPts')
    assert.ok(hasNear(4.2) && hasNear(9.4), 'Expected leverSweep CI95 bounds')

    // Tactical scenarios
    assert.ok(hasNear(21.5), 'Expected tactical scenario day30 %')
    assert.ok(hasNear(5.9), 'Expected tactical scenario abs delta pts')
    assert.ok(hasNear(8.3) && hasNear(3.5), 'Expected tactical scenario CI95 bounds')
    assert.ok(hasNear(118), 'Expected tactical scenario peakUtilization % (>100%)')

    // Unit economics
    assert.ok(hasNear(74), 'Expected grossMargin %')
    assert.ok(hasNear(8.5), 'Expected monthlyChurnRate %')
    assert.ok(hasNear(4.17), 'Expected LTV:CAC P50')
    assert.ok(hasNear(2.8), 'Expected paybackMonths')

    // Wave 5 context includes all three sections cleanly
    const ctx = buildWave5PhysicsContext(mockSimResults)
    assert.ok(ctx.includes('Demand Surge Capacity Stress'))
    assert.ok(ctx.includes('Fix trust friction + Lower switching friction'))
    assert.ok(ctx.includes('Healthy (>=3x LTV:CAC)'))
    assert.ok(ctx.includes('SIMULATED'))

    // Backwards compatibility with legacy sim_results lacking optional fields
    assert.equal(buildWave5PhysicsContext({ modelA: { day30P50: 0.25 } }), '')
    assert.deepEqual(extractStructuredAllowedPcts({ modelA: { day30P50: 0.25 } }), [])
  })

  it('unlocks confirmation gate on "use best defaults", launches on "go"/"okay launch", and salvages noisy intake_state patches', () => {
    // 1. Simulate 7/8 sections captured, only marketPricing missing
    let st = createInitialIntakeState()
    st = applyIntakeExtraction(st, {
      capturedSections: ['context', 'brief', 'geography', 'gtmFriction', 'viability', 'followups', 'scaleCustomization'],
      defaultedNaSections: [],
      updates: { ideaName: 'Ask Jojo', region: 'Metro Manila' },
      userConfirmedLaunch: false,
    })
    assert.equal(st.readyForConfirmation, false)

    // 2. Natural phrase "use best defaults" must unlock readyForConfirmation (8/8) without skipping review
    const defExt = heuristicExtractIntake('use best defaults', st)
    assert.ok(defExt.defaultedNaSections.includes('marketPricing'))
    assert.equal(defExt.userConfirmedLaunch, false)
    st = applyIntakeExtraction(st, defExt)
    assert.equal(st.readyForConfirmation, true)
    assert.equal(st.confirmed, false)

    // 3. Natural confirmation phrases ("go", "okay launch", "lets go", "confirm") trigger launch once ready
    for (const phrase of ['go', 'lets go', 'okay launch', 'confirm', 'approve', 'proceed', 'run it']) {
      assert.equal(isExplicitLaunchConfirmation(phrase), true, `Expected "${phrase}" to confirm launch`)
      const ext = heuristicExtractIntake(phrase, st)
      assert.equal(ext.userConfirmedLaunch, true, `Expected heuristicExtractIntake("${phrase}") to confirm launch`)
    }
    // Modification requests must NOT prematurely launch
    assert.equal(isExplicitLaunchConfirmation('wait change price to $20 first'), false)
    assert.equal(isExplicitLaunchConfirmation('go ahead and adjust days to 60 instead'), false)

    // 4. sanitizeIntakePatch salvages defaultedNaSections & valid fields even when Tin emits noisy/null update fields
    const noisy = sanitizeIntakePatch({
      capturedSections: ['brief', 'invalidSection'],
      defaultedNaSections: ['marketPricing'],
      userConfirmedLaunch: false,
      updates: {
        pricingModel: 'free',
        priceAmount: 'PHP 0',
        pricingPeriod: null,
        currentSpend: 'not-a-number',
        writtenProfileCount: 350,
      },
    })
    assert.deepEqual(noisy.capturedSections, ['brief'])
    assert.deepEqual(noisy.defaultedNaSections, ['marketPricing'])
    assert.equal(noisy.updates.pricingModel, 'free')
    assert.equal(noisy.updates.priceAmount, 0)
    assert.equal(noisy.updates.writtenProfileCount, 200)
  })

  it('distinguishes post-run continuous Q&A from explicit re-run / change requests cleanly', () => {
    // Normal post-run follow-up questions must NOT trigger re-run confirmation mode
    for (const qa of [
      'Why did Day-30 active come out at 15.4%?',
      'What if we lower the price?',
      'Yes, tell me more about the top friction themes',
      'Can you explain how Kaodim compares to our idea?',
      'Go deeper into the 14-day pilot thresholds',
      'What did the tactical stress tests show for incumbent retaliation?',
    ]) {
      assert.equal(isReRunOrChangeRequest(qa), false, `False re-run trigger on Q&A: "${qa}"`)
    }

    // Explicit re-run / try-again / parameter-change requests MUST open the re-run confirmation gate
    for (const rerun of [
      'run it again',
      'try again with 1000 users',
      'what if we lower price to $19 and test again',
      'change horizon to 60 days and re-run',
      'run an A/B test comparing warm vs community channel',
      'A/B test: free tier vs $19/mo',
      'Scale request: 10000 profiles',
    ]) {
      assert.equal(isReRunOrChangeRequest(rerun), true, `Expected re-run trigger on: "${rerun}"`)
    }
  })
})
