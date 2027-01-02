import '../scripts/isolatedRuns.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { PROJECT_ROOT, config, redactSecrets } from './config.js'
import { extractJsonFromText } from './geminiClient.js'
import { loadAgents } from './agents/registry.js'
import { crucibleRag } from './rag/knowledgeBase.js'
import { checkPythonSandboxPolicy, resolveSafeRunPath } from './sandbox.js'
import { getChatBootstrap, handleChatMessage, resetIntakeSession, setActiveRun } from './chat.js'
import { applyIntakeExtraction, createInitialIntakeState } from './intake.js'
import { orchestrator } from './orchestrator.js'
import {
  findSystemBrowserPath,
  inspectPublicWebsite,
  sanitizeCustomerEyesText,
} from './websiteInspector.js'

async function main() {
  console.log('=== Crucible Multi-Agent Studio Verification Suite ===\n')
  if (process.env.CRUCIBLE_VERIFY_LIVE === '1' && !process.argv.includes('--offline') && !config.hasGeminiKey) {
    throw new Error('Live verification requested without a configured Gemini key.')
  }
  console.log(`Verification mode: ${config.hasGeminiKey ? 'live Gemini' : 'offline fixtures'}; isolated temporary storage.`)

  // 1. Agents, Skills & Avatars
  const agents = loadAgents()
  assert.equal(agents.length, 11, `Expected 11 agents, got ${agents.length}`)
  const totalSkills = agents.reduce((s, a) => s + a.skills.length, 0)
  assert.equal(totalSkills, 40, `Expected 40 skills, got ${totalSkills}`)
  for (const a of agents) {
    assert.ok(a.systemPrompt.length > 100, `Missing prompt for ${a.id}`)
    const avatarPath = path.join(PROJECT_ROOT, 'public', 'avatars', `${a.id}.png`)
    assert.ok(fs.existsSync(avatarPath), `Missing pixel avatar: ${avatarPath}`)
  }
  console.log('[PASS] Roster & Skills: 11 agents, 40 skills, 11 pixel-art animal PNG avatars verified.')

  // 2. Crucible Fish RAG Knowledge Base (V4 + V5/V6 full corpus)
  const ragStats = crucibleRag.getStats()
  assert.ok(ragStats.documentCount >= 19, `Expected >=19 RAG docs (V4+V6), got ${ragStats.documentCount}`)
  assert.ok(ragStats.chunkCount >= 350, `Expected >=350 RAG chunks, got ${ragStats.chunkCount}`)
  for (const q of [
    'Phase 1 intake hard gate 8 sections confirmation gate',
    'Historical Reference Model Model C held-out AUC Promising',
    'SIM-08 written-vs-rules gap check 42-49%',
    'mulberry32 7-state log-odds marketOffsets',
    'adaptiveHints study_review run_completion founderCompletion',
  ]) {
    const hits = crucibleRag.query(q, { topK: 3 })
    assert.ok(hits.length > 0 && hits[0].score > 1.0, `Weak RAG hit for "${q}"`)
  }
  console.log(`[PASS] Crucible Fish V4+V6 RAG: ${ragStats.documentCount} docs, ${ragStats.chunkCount} chunks, semantic/BM25 retrieval verified.`)

  // 3. APP-02 Git Hygiene, APP-03 Path Traversal, APP-09 Sandbox Policy, APP-11 Secret Redaction
  const gitignore = fs.readFileSync(path.join(PROJECT_ROOT, '.gitignore'), 'utf-8')
  assert.ok(gitignore.includes('.env') && gitignore.includes('!.env.example') && gitignore.includes('runs/'), 'APP-02 gitignore check failed')
  assert.ok(fs.existsSync(path.join(PROJECT_ROOT, '.env.example')), 'Missing .env.example')

  let traversalBlocked = false
  try {
    resolveSafeRunPath(path.join(config.runsRoot, 'smoke'), '../../.env')
  } catch {
    traversalBlocked = true
  }
  assert.ok(traversalBlocked, 'APP-03 path traversal guard failed')

  assert.equal(checkPythonSandboxPolicy('import requests\nrequests.get("http://x")').ok, false, 'APP-09 requests block failed')
  assert.equal(checkPythonSandboxPolicy('import socket').ok, false, 'APP-09 socket block failed')
  assert.equal(checkPythonSandboxPolicy('import os\nprint(os.environ["GEMINI_API_KEY"])').ok, false, 'APP-09 key reference block failed')
  assert.equal(checkPythonSandboxPolicy('import numpy as np\nimport matplotlib.pyplot as plt').ok, true, 'APP-09 valid imports rejected')

  const redacted = redactSecrets('Authorization: Bearer secret123 ?key=AIzaSyTestFakeKey1234567890123456789')
  assert.ok(!redacted.includes('secret123') && !redacted.includes('AIzaSyTestFakeKey'), 'APP-11 redaction failed')
  assert.deepEqual(JSON.parse(extractJsonFromText('Here is the JSON:\n{"ok":true,"n":42}\nHope this helps!')), { ok: true, n: 42 }, 'extractJsonFromText prose wrapper failed')
  console.log('[PASS] Security Gates (APP-02, APP-03, APP-09, APP-11) + Resilient JSON extraction verified.')

  // 4. Hard Off-Topic Guardrail + Intake Hard Gate + Inter-Agent Delegation
  resetIntakeSession(false)
  const blocked1 = await handleChatMessage('tin', "who's the president of the philippines?")
  assert.ok(/strictly dedicated|CrucibleFish simulations/i.test(blocked1.assistantMessage.content), 'Guardrail failed to block trivia question')
  const blocked2 = await handleChatMessage('quinn', "what's an apple?")
  assert.ok(/strictly dedicated|CrucibleFish simulations/i.test(blocked2.assistantMessage.content), 'Guardrail failed to block definition question on specialist')

  resetIntakeSession(false)
  const turn1 = await handleChatMessage('tin', 'I want to build an organic apple delivery startup in Cebu. @Quinn check local context.')
  assert.ok(!/can't help with general questions/i.test(turn1.assistantMessage.content), 'Guardrail falsely blocked a real startup idea mentioning apples')
  assert.equal(turn1.intake.readyForConfirmation, false, 'Intake hard gate should NOT unlock after 1 sentence')
  assert.ok((turn1.assistantMessage.delegations?.length ?? 0) >= 1, 'Expected live @Quinn delegation')
  assert.equal(turn1.assistantMessage.delegations?.[0].toAgentId, 'quinn')
  const quinnMsgs = getChatBootstrap().threads['quinn'] ?? []
  assert.ok(quinnMsgs.length >= 3, 'Delegation should also appear in Quinn thread')
  console.log('[PASS] Off-topic guardrail, initial intake gate and @Quinn delegation verified.')

  // 4b. Lightweight Hybrid Website Inspector (Option 2: SSRF + Static Links + SPA Browser Fallback + Walk)
  const sanitized = sanitizeCustomerEyesText('Built with React and Tailwind; DOM console.error on HTTP 500 — Pricing is hidden behind sign-up.')
  assert.ok(!/\b(react|tailwind|dom|console\.error|http\s*500)\b/i.test(sanitized), `Tech noise leaked: ${sanitized}`)
  assert.ok(/pricing is hidden behind sign-up/i.test(sanitized), `Expected customer friction preserved: ${sanitized}`)

  const ssrfLocal = await inspectPublicWebsite('http://127.0.0.1:8000/')
  assert.equal(ssrfLocal, null, 'SSRF guard must block 127.0.0.1')
  const ssrfMeta = await inspectPublicWebsite('http://169.254.169.254/latest/meta-data/')
  assert.equal(ssrfMeta, null, 'SSRF guard must block cloud metadata IP')

  const testServer = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (req.url === '/static') {
      res.end(`<!doctype html><html><head><title>SteadyClean — Home Cleaning</title><meta name="description" content="Trusted condo cleaning in Singapore"></head><body>
        <h1>Book verified home cleaners in 60 seconds</h1>
        <p>${'Transparent fixed rates, background-checked local crews, and instant weekend slots across Singapore HDB and condo neighborhoods. '.repeat(5)}</p>
        <a href="/pricing">See Pricing</a>
        <a href="/features">Features</a>
        <button>Book Now</button>
      </body></html>`)
    } else if (req.url === '/pricing') {
      res.end(`<!doctype html><html><head><title>Pricing — SteadyClean</title></head><body>
        <h2>Simple flat pricing</h2>
        <p>Standard 3-hour condo clean starts at SGD 79 per visit with zero hidden fees and a satisfaction guarantee.</p>
      </body></html>`)
    } else if (req.url === '/spa') {
      res.end(`<!doctype html><html><head><title>PulseFlow App</title></head><body>
        <div id="root"></div>
        <script type="module">
          const root = document.getElementById('root');
          root.innerHTML = '<h1>Automated cashflow alerts for small cafes</h1>'
            + '<p>Connect daily sales once and spot supplier price spikes before month end. Trusted by 40 local bakery owners.</p>'
            + '<button id="btn-pricing">See Pricing</button>'
            + '<button id="btn-demo">Try Demo</button>'
            + '<div id="panel"></div>';
          document.getElementById('btn-pricing').addEventListener('click', () => {
            document.getElementById('panel').innerHTML = '<h2>Starter Plans</h2><p>Monthly plan is USD 29/mo with a 14-day free trial.</p>';
          });
          document.getElementById('btn-demo').addEventListener('click', () => {
            document.getElementById('panel').innerHTML = '<h2>Create an account to try the demo</h2><input type="password" placeholder="Password" /><button>Sign In</button>';
          });
        </script>
      </body></html>`)
    } else {
      res.statusCode = 404
      res.end('Not found')
    }
  })
  await new Promise<void>((resolve) => testServer.listen(0, '127.0.0.1', () => resolve()))
  try {
    const addr = testServer.address()
    assert.ok(addr && typeof addr === 'object', 'Expected ephemeral test server address')
    const baseUrl = `http://127.0.0.1:${addr.port}`

    // Static fast path follows /pricing without launching browser
    const staticSnap = await inspectPublicWebsite(`${baseUrl}/static`, { allowLocalForTest: true, allowBrowser: false })
    assert.ok(staticSnap, 'Expected static snapshot')
    assert.equal(staticSnap.inspectionMode, 'static_plus_links', `Expected static_plus_links, got ${staticSnap.inspectionMode}`)
    assert.ok(staticSnap.extractedText.includes('SGD 79'), 'Expected linked /pricing content merged into static snapshot')
    assert.equal(staticSnap.browserEscalationReason, 'none')

    // Browser escalation + live customer-eyes walk on JS-only SPA
    const browserBin = findSystemBrowserPath()
    if (browserBin) {
      const spaSnap = await inspectPublicWebsite(`${baseUrl}/spa`, { allowLocalForTest: true })
      assert.ok(spaSnap, 'Expected browser-rendered SPA snapshot')
      assert.equal(spaSnap.inspectionMode, 'browser_rendered', `Expected browser_rendered, got ${spaSnap.inspectionMode}`)
      assert.equal(spaSnap.browserEscalationReason, 'thin_spa_shell')
      assert.ok(spaSnap.headings.some((h) => /automated cashflow alerts/i.test(h)), 'Expected JS-rendered heading')

      const walkSnap = await inspectPublicWebsite(`${baseUrl}/spa`, { allowLocalForTest: true, walkFlow: true })
      assert.ok(walkSnap, 'Expected walked SPA snapshot')
      assert.equal(walkSnap.inspectionMode, 'browser_walk', `Expected browser_walk, got ${walkSnap.inspectionMode}`)
      assert.ok((walkSnap.walkedActions?.length ?? 0) >= 2, 'Expected at least 2 safe CTAs clicked')
      assert.ok(
        walkSnap.walkedActions!.some((w) => /account|sign-in|sign-up/i.test(w.outcome)),
        `Expected login-wall friction observed on Try Demo: ${JSON.stringify(walkSnap.walkedActions)}`,
      )
      assert.ok(walkSnap.extractedText.includes('USD 29/mo'), 'Expected pricing revealed after clicking See Pricing')
      console.log(`[PASS] Hybrid Website Inspector (Option 2): SSRF guard, static+links, SPA auto-render & live customer-eyes walk verified (${path.basename(browserBin)}).`)
    } else {
      console.log('[PASS] Hybrid Website Inspector (Option 2): SSRF guard, sanitizer & static+links verified (no system browser installed for SPA check).')
    }
  } finally {
    await new Promise<void>((resolve) => testServer.close(() => resolve()))
  }

  // 5. Full End-to-End Waves 0-6 Smoke Run (SIM-01..SIM-12) + Ephemeral Purge (APP-04)
  const base = createInitialIntakeState(true, true)
  const ready = applyIntakeExtraction(base, {
    capturedSections: ['context', 'brief', 'geography', 'marketPricing', 'gtmFriction', 'viability', 'followups', 'scaleCustomization'],
    defaultedNaSections: [],
    updates: {
      mode: 'new_startup',
      ideaName: 'FixFinder Singapore Smoke',
      coreOffer: 'Verified on-demand home repair marketplace in Singapore with transparent fixed quotes.',
      targetUsers: 'HDB and condo households in Singapore',
      currentWorkaround: 'Carousell and WhatsApp contractor referrals',
      region: 'Singapore',
      buyer: 'consumer',
      frequency: 'monthly',
      pricingModel: 'commission',
      priceAmount: 120,
      currency: 'SGD',
      currentSpend: 140,
      channel: 'community',
      switching: 'some',
      trustKinds: ['home', 'money'],
      pain: 'high',
      unitEconomics: 'good',
      competition: 'weak',
      regulation: 'some',
      subsidy: false,
      profileSize: 1000,
      writtenProfileCount: 20,
      seed: 42,
    },
    userConfirmedLaunch: true,
  })
  ready.draft.coding.pricing = { model: 'commission', amount: 120, takeRate: 15, orderValue: 120, perMonth: 1, feePaidBy: 'provider' }
  ready.draft.coding.supply = { needed: 25, atStart: 8, readiness: 'some' }
  ready.draft.abTest = {
    enabled: true,
    name: 'Trust Removal & Easy Switch A/B Test',
    variantALabel: 'Variant A (Baseline)',
    variantBLabel: 'Variant B (Verified Guarantee + Easy Switch)',
    variantBOverrides: { switching: 'easy', trustKinds: [] },
  }

  const run = orchestrator.createRun(ready.draft)
  setActiveRun(run.runId, getChatBootstrap().sessionId)
  const finished = await orchestrator.executeRun(run.runId)
  assert.equal(finished.status, 'completed', `Run failed: ${finished.logs.slice(-3).map((l) => l.message).join(' | ')}`)
  assert.ok(finished.qaVerdict === 'PASS (SHIP)' || finished.qaVerdict === 'PASS WITH CAVEATS', `Unexpected QA verdict: ${finished.qaVerdict}`)

  const runDir = path.join(config.runsRoot, finished.runId)
  for (const rel of [
    'brief.json', 'research.json', 'surface_map.json', 'blueprint.json',
    'personas.json', 'threads.json', 'sim_results.json', 'facts.json',
    'data_audit.json', 'verified_tables.md', 'critique.md', 'pilot_plan.md',
    'gtm_play.md', 'PDF_LAYOUT_SPEC.md', 'report_copy.json', 'qa_report.json',
    'exec_log.json', 'charts/fan.png', 'charts/states_area.png', 'charts/net_flow.png',
    'charts/state_funnel.png', 'charts/price_sweep.png', 'charts/rate_tornado.png',
    'charts/lever_bars.png', 'charts/driver_bars.png', 'charts/segment_bars.png',
    'charts/surface_clicks.png', 'charts/feature_usage_and_friction.png', 'charts/ab_comparison.png',
    'charts/archetype_retention.png', 'charts/crowd_vs_rules.png', 'charts/dot_grid.png',
    'charts/churn_heatmap.png', 'charts/idea_weights.png', 'charts/analog_bars.png',
    'charts/mc_hist.png', 'charts/roc_and_reliability.png', 'charts/case_map.png',
    'charts/oot_and_domain_auc.png', finished.pdfFilename,
  ]) {
    const fp = path.join(runDir, rel)
    assert.ok(fs.existsSync(fp) && fs.statSync(fp).size > 0, `Missing artifact: ${rel}`)
  }
  assert.equal(finished.pdfFilename, 'FixFinder_Singapore_Smoke_Full_Simulation_Report.pdf', 'Expected adaptive full simulation report PDF filename')
  assert.equal(finished.briefPdfFilename, 'FixFinder_Singapore_Smoke_Brief_Report.pdf', 'Expected adaptive brief report PDF filename')
  assert.ok(fs.existsSync(path.join(runDir, finished.briefPdfFilename!)), 'Expected brief report PDF artifact on disk')

  const simOut = JSON.parse(fs.readFileSync(path.join(runDir, 'sim_results.json'), 'utf-8'))
  assert.ok(simOut.modelC.cases >= 650, `Expected expanded historical corpus (>=650 cases), got ${simOut.modelC.cases}`)
  assert.equal(simOut.modelC.analogs.length, 5, 'Expected 5 nearest historical analogs from curated dataset')
  assert.ok(
    simOut.modelC.analogs.some((a: { matchScope?: string }) => a.matchScope === 'domain_and_model'),
    'Expected at least one domain+model matched historical analog for FixFinder home-repair marketplace',
  )
  assert.equal(simOut.modelC.bootstrap90.length, 2, 'Expected 200-draw Ridge bootstrap 90% CI')
  assert.equal(simOut.monteCarlo.draws, 40, 'Expected 40-draw Monte Carlo distribution')
  assert.ok((simOut.modelB.featureUsage?.length ?? 0) >= 3, 'Expected end-to-end feature usage telemetry')
  assert.ok(simOut.abComparison && typeof simOut.abComparison.day30DeltaPts === 'number', 'Expected paired CRN A/B comparison output')
  assert.ok(simOut.validationSuite?.roc?.length > 10 && simOut.validationSuite?.outOfTime?.length >= 2, 'Expected full ROC/OOT/PCA validationSuite')
  assert.ok((simOut.priceSweep?.length ?? 0) >= 5, 'Expected 7-price elasticity & revenue sweep')
  assert.ok(simOut.workbenchChecks?.thresholdNotes?.length >= 1, 'Expected exact threshold distance & redraw stability checks')

  const qa = JSON.parse(fs.readFileSync(path.join(runDir, 'qa_report.json'), 'utf-8'))
  const failedChecks = qa.checks.filter((c: { passed: boolean }) => !c.passed)
  assert.equal(failedChecks.length, 0, `Failed QA checks: ${JSON.stringify(failedChecks)}`)
  assert.equal(qa.runCompletion?.ready, true, 'V6 runCompletion.ready should be true')
  assert.equal(qa.runCompletion?.pdfGenerated, true, 'Adaptive PDF must be generated')
  const pdfBytes = fs.statSync(path.join(runDir, finished.pdfFilename)).size
  assert.ok(pdfBytes > 40000, `Expected rich multi-page PDF (>40KB), got ${pdfBytes} bytes`)
  console.log(`[PASS] Waves 0-6 Smoke Simulation (${finished.runId}): Action=${finished.verdict}, QA=${finished.qaVerdict}, PDF=${finished.pdfFilename} (${(pdfBytes / 1024).toFixed(1)} KB), ${finished.artifacts.length} artifacts.`)

  assert.ok(finished.handoffs.length >= 10, `Expected >=10 agent-to-agent handoffs, got ${finished.handoffs.length}`)
  const threadsAfter = getChatBootstrap().threads
  for (const botId of ['quinn', 'milo', 'edie', 'ada', 'vera', 'sage', 'clem', 'nico', 'tess', 'maya']) {
    assert.ok(
      (threadsAfter[botId]?.length ?? 0) >= 3,
      `Expected live Wave 1-6 dispatch & deliverable messages in ${botId}'s chat thread, got ${threadsAfter[botId]?.length ?? 0}`,
    )
  }
  console.log(`[PASS] Grokbot Inter-Agent Chatter: ${finished.handoffs.length} live handoffs & all 10 specialist chat threads populated!`)

  // Verify APP-04 Ephemeral Purge removes 100% of run files
  orchestrator.purgeRun(finished.runId)
  assert.equal(fs.existsSync(runDir), false, 'APP-04 purgeRun left files behind')
  console.log('[PASS] Ephemeral Hygiene (APP-04): Purge Run Folder removed 100% of run files.')

  // APP-01 Check built dist bundle for zero GEMINI_API_KEY references (if dist exists)
  const distDir = path.join(PROJECT_ROOT, 'dist')
  if (fs.existsSync(distDir)) {
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name)
        if (e.isDirectory()) walk(full)
        else if (/\.(js|html|css)$/.test(e.name)) {
          const body = fs.readFileSync(full, 'utf-8')
          assert.ok(!body.includes('GEMINI_API_KEY'), `Unexpected GEMINI_API_KEY in ${e.name}`)
        }
      }
    }
    walk(distDir)
    console.log('[PASS] APP-01 Frontend Build Check: dist/ verified clean.')
  }

  console.log('\nALL VERIFICATION GATES PASSED!')
}

main().catch((err) => {
  console.error('\n[FAIL]', err)
  process.exit(1)
})
