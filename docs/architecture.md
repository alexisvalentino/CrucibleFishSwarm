# Architecture & Implementation Overview

[Back to README](<../README.md>)

CrucibleFishSwarm is a **local-first multi-agent simulation engine** combining a **Vite + React + TypeScript** dark studio console, an **Express 5** orchestration backend, an in-memory **hybrid BM25 + heading/tag RAG engine**, an SSRF-hardened **hybrid Playwright website inspector**, a **sandboxed deterministic Python quantitative engine**, and an optional **portable Windows Electron desktop packager**.

## Project Layout

```text
CrucibleFishSwarm/
├── .env.example                       # Server-side Gemini, inspector & sandbox config template
├── public/
│   ├── favicon.svg                    # Pixel-art CrucibleFish shark logo
│   └── avatars/                       # 11 pixel-art animal mascot PNGs
├── server/
│   ├── index.ts                       # Express 5 API routes, /api/runs/:id/workspace & SSE streams
│   ├── config.ts                      # Safe .env loader, defaults & secret redaction (APP-01, APP-11)
│   ├── geminiClient.ts                # @google/genai client, timeouts, model failover, JSON repair & streaming
│   ├── websiteInspector.ts            # 2-tier customer-eyes URL inspector (static + Playwright SPA / /walk)
│   ├── intake.ts                      # Adaptive 8-section intake, clean brand naming, scale/horizon & A/B parser
│   ├── chat.ts                        # Persistent per-session 11-agent threads, @delegation & scope guardrails
│   ├── orchestrator.ts                # Waves 0–6 DAG state machine, live web analogs, Wave 5 schemas & SSE
│   ├── sandbox.ts                     # Path-checked, regex + Python AST import-guarded, secret-stripped subprocess runner
│   ├── verify.ts                      # Automated APP-01..12, inspector & SIM-01..12B verification suite
│   ├── agents/                        # manifest.json + 11 system prompts + 40 modular SKILL.md files
│   ├── rag/                           # Local hybrid BM25 + heading/tag RAG (21 docs, 404 chunks)
│   └── engine/                        # Simulation, audit, charts, PDF and Bayesian pilot entry points; common and journey helpers
├── scripts/
│   ├── isolatedRuns.ts                # Disposable runs root for tests and verification
│   ├── expand_reference_cases.ts      # Stratified Google Search-grounded historical startup dataset expander
│   ├── calibrate_reference_model.py   # Re-fits Ridge logistic weights, 10×5-fold CV AUC, Brier & OOT backtests
│   └── generate_avatars.py            # Generates the 11 pixel-art agent PNG avatars
├── src/
│   ├── App.tsx                        # Live SSE sync, session switching, Results Workbench modal & agent streams
│   ├── api.ts                         # Frontend API, workspace loader & NDJSON streaming client
│   └── components/                    # Sidebar (Team/Runs), ChatPanel, ResultsWorkbench (9-tab modal), RightInspector, MarkdownView
├── tests/                             # server.test.ts, release.test.ts, test_engine.py and test_release.py
├── desktop/                           # Portable Windows Electron + PyInstaller packaging pipeline (zero changes to web app)
│   ├── main.cjs                       # Electron main process, AppData .env / DPAPI safeStorage & local server manager
│   ├── preload.cjs                    # Minimal IPC bridge isolated strictly to setup.html
│   ├── setup.html                     # First-run API key setup, live key tester & model configuration UI
│   ├── setup.js                       # Strict-CSP external setup & live model-probe script
│   ├── engine_runner.py               # PyInstaller dispatch for the five entry points and `-c` AST checks
│   ├── build_python_engine.py         # Builds standalone crucible-engine.exe (NumPy, Matplotlib, ReportLab, Pillow, fonts)
│   ├── build_icon.py                  # Generates icon.ico and icon.png
│   ├── stage_build.mjs                # Compiles TS server, stages assets + backend-only node_modules
│   └── electron-builder.json          # Portable Windows x64 .exe bundle config
└── runs/                              # Isolated per-run folders + _sessions/ history (gitignored)
```

## How It Is Built: Engine vs. LLM Boundary

CrucibleFishSwarm is engineered around a strict **separation of concerns**: the selected model provider handles structured intake, web-grounded market research, surface interpretation, customer storytelling, red-team critique, and action-plan synthesis. The deterministic Python engine handles quantitative arithmetic, simulation probabilities, audits, charts and PDFs. Models are not used as calculators or synthetic respondents.

Gemini is the recommended default and uses Google Search grounding. Direct OpenAI and Anthropic APIs can use their built-in web tools. Custom compatible gateways share the same run and report workflow, but web search on them is experimental: chat compatibility does not guarantee tool support or usable citations. Without usable web evidence, the run uses local research.

The product follows a quant-research loop: backtest against historical regimes, run seeded Monte Carlo-style customer simulations, isolate the single lever that moves the outcome most, and validate the scenario against source-linked live evidence and real pilot thresholds. That is why the Python engine is deterministic and why every report separates assumptions, modeled outcomes, public evidence, and written customer stories.

```text
User Prompt / URL / A/B Spec
        │
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Express 5 Orchestrator (TypeScript, server/orchestrator.ts)          │
│  ├─ Local Hybrid RAG (21 docs / 404 chunks, BM25 + heading/tag)      │
│  ├─ Hybrid Website Inspector (Static HTML → Playwright SPA / /walk)  │
│  ├─ Provider Specialist Layer (Gemini or compatible; Zod, failover, repair)│
│  └─ Isolated Subprocess Sandbox (server/sandbox.ts, no secrets)      │
│          │                                                           │
│          ▼                                                           │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Deterministic Python Engine (server/engine/)                   │  │
│  │  • crucible_simulate.py  → Models A, B, C (158 blind-coded     │  │
│  │                            Ridge fit + 711-case analog search) │  │
│  │  • crucible_audit.py     → Denominators, bounds, friction gap  │  │
│  │  • crucible_charts.py    → 22 light-editorial Matplotlib PNGs  │  │
│  │  • crucible_pdf.py       → Dual ReportLab book PDFs + TOC      │  │
│  │  • crucible_common.py / crucible_journey.py → Shared helpers   │  │
│  └────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
        │
        ▼
  9-Tab Results Workbench + Brief PDF + Full Simulation Report PDF
```

Python executions are logged in `exec_log.json` with arguments, exit code, duration, policy status and artifact hashes. Wave 6 reruns `simulate.py --check-seed` to compare the rounded Model A median (`delta <= 1e-9`); this does not establish bit-for-bit equivalence of every artifact. Percentage checks are a screen for drift, not a proof of prose accuracy.

## Core Subsystems

### 1. Local Hybrid RAG Engine (`server/rag/knowledgeBase.ts`)
- Indexes 20 documents from `server/rag/corpus/` plus `reference-model.json` (21 documents, 404 heading-aware chunks in the current corpus).
- Uses **BM25 lexical scoring combined with heading/section and domain-tag boosting** (`intake`, `surface`, `personas`, `rules-engine`, `adaptive-study`, `idea-check`, `charts-pdf`, `qa-audit`, `pilot-plan`, `limits-safety`) — returning grounded snippets in **< 2 ms** with zero external database.
- Retrieval is local BM25 with heading and tag boosts; it does not use Gemini embeddings.

### Pilot updates and chat approvals

Clients submit `sessionId` on session mutations. For Tin approval, include `confirmationId` (the displayed confirmation message's `id`) in `/api/chat/tin/message` or `/api/chat/tin/stream`. The server requires that exact latest gate and an unchanged draft. Missing or stale approvals get a fresh review rather than a launch. Mutations with an unknown session are rejected. Use one backend per runs directory; checkpoints left running by a stopped backend become resumable on reload.

`POST /api/runs/:runId/pilot-update` runs `server/engine/crucible_bayesian.py` against the run's simulation and observed pilot counts. Provide `invited` as the total cohort denominator. The route rejects overlapping updates to the same run. `GET /api/runs/:runId/pilot-update` reads the stored posterior. This updates reported stage estimates; it does not retrain transition rules or the historical model.

### 2. Sandboxed Deterministic Python Engine (`server/sandbox.ts` + `server/engine/`)
- **Strict isolation (`APP-03`, `APP-09`):** Every script is copied into `./runs/<run_id>/` and spawned via `child_process.spawn` without `shell: true`. `resolveSafeRunPath` blocks absolute paths, `..` traversal, and symlink escapes.
- **Static regex + Python AST policy:** Before execution, `checkPythonSandboxPolicy` runs both regex screening and a Python `ast` parse check (compatible with both system Python and packaged `crucible-engine.exe -c`) to reject direct or obfuscated networking/OS/secret patterns (`socket`, `requests`, `urllib`, `http`, `httpx`, `subprocess`, `multiprocessing`, `ctypes`, `importlib`, `__import__`, `eval`, `exec`, `compile`, `os.system`, `GEMINI_API_KEY`). Subprocesses receive a stripped environment with **zero API keys**.
- **Deterministic math:** Models A (7-state daily WOM rules with `mulberry32` CRN), B (vectorized NumPy customer journeys up to `50,000` profiles + paired CRN A/B, powered by `crucible_journey.py`), and C (**158 blind-coded curated launches** for L2-Ridge probability calibration / `heldOutAuc`, `fittedCases: 158`, paired with a **711-case historical corpus** for hybrid domain/geo/structural analog search) run exclusively in Python with shared utilities in `crucible_common.py`.

### 3. Hybrid Customer-Eyes Website Inspector (`server/websiteInspector.ts`)
When a user shares a public product URL during intake (or explicitly triggers `/walk`), CrucibleFishSwarm inspects the site **as a first-time customer**, using a fast 2-tier escalation strategy:
- **Tier 1 — Instant static HTML + key-page links (`static` / `static_plus_links`):** Fetches the landing page plus up to two high-signal internal pages (`pricing`/`plans`, `features`/`product`, `demo`/`faq`) in milliseconds to extract brand title, headings, CTAs, form hints, and visible copy.
- **Tier 2 — Single headless Chromium pass (`browser_rendered` / `browser_walk`):** Escalates to `playwright-core` using the user's already-installed **Microsoft Edge or Google Chrome** (zero bundled 300 MB browser download) **only** when Tier 1 detects a thin client-rendered SPA shell (`<div id="root">` with sparse text) or when the user opts into `/walk` to click 2–3 safe read-only CTAs and observe navigation, pricing reveals, or login walls.
- **SSRF & safety guarantees:** Enforces `http:`/`https:` only, resolves DNS and blocks loopback/private/link-local/metadata IP ranges on every redirect hop and Playwright network route, aborts images/media/fonts for speed, caps response bytes, and treats all scraped text strictly as untrusted data.

### 4. Self-Healing Multi-Agent Orchestrator (`server/orchestrator.ts` + provider adapters)
- **Failover, 404 circuit-breaker & repair:** Every specialist call enforces request timeouts, automatic backup model failover including public Gemini fallbacks (`primary → gemini-4-helium → gemini-3.8-flash → gemini-3.5-flash → gemini-2.5-pro → gemini-2.5-flash → gemini-2.5-flash-lite`, customizable via `GEMINI_FALLBACK_MODELS`), a session-level **404 / NOT_FOUND circuit-breaker** (skipping unavailable model IDs without caching transient 429/503 errors), 3-stage JSON extraction/repair, Zod schema normalization, and disclosed fallback recovery so runs complete cleanly instead of stalling.
- **Historical and live evidence stay separate:** Model C uses the offline calibration set and analog corpus. In Wave 1, Gemini uses Google grounding for market research and live analogs. Compatible providers can synthesize retrieved evidence (`APP_WEB_SEARCH`); if no usable evidence makes it into the run, research is labeled `LOCAL_RESEARCH`. Compatible-provider analogs, when available, are leads rather than verified outcomes.
- **Streaming UX & saved history (`APP-04`):** Chat uses single-call NDJSON streaming (`POST /api/chat/:agentId/stream`), Waves 1–6 stream live state and handoffs over SSE (`/api/runs/:runId/events`), and the 9-tab Results Workbench loads structured telemetry from `GET /api/runs/:runId/workspace`. Sessions persist locally in `./runs/_sessions/` with scoped per-run deletion.

### 5. Portable Windows Desktop Edition (`desktop/`)
Designed so the **exact same web codebase** runs as a single double-clickable Windows `.exe` with zero edits to `src/` or `server/`:
- **Runtime architecture:** Electron renders the UI and spawns the compiled Express server (`server-entry.mjs`) via `ELECTRON_RUN_AS_NODE=1` on `127.0.0.1` (auto-selecting a free port if `8000` is busy). `PYTHON_BIN` automatically points to the PyInstaller-bundled `crucible-engine.exe` inside `resources/python-engine/`.
- **Launch & config UX:** On first run, `setup.html` opens directly in the foreground so users can paste & verify `GEMINI_API_KEY` (stored by default in an editable plain `.env` at `%APPDATA%\CrucibleFishSwarm\.env`, or optionally encrypted via Windows DPAPI `safeStorage`). All runs and chat history write strictly to `%APPDATA%\CrucibleFishSwarm\runs`.
- **Electron security boundary:** Both windows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Privileged desktop IPC (`preload.cjs`) is attached **only** to `setup.html` (never to the main studio window) and every IPC handler validates the sender frame origin.
