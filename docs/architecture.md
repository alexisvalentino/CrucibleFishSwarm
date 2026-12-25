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
│   ├── sandbox.ts                     # Path-checked, import-guarded, secret-stripped Python subprocess runner
│   ├── verify.ts                      # Automated APP-01..12, inspector & SIM-01..12B verification suite
│   ├── agents/                        # manifest.json + 11 system prompts + 40 modular SKILL.md files
│   ├── rag/                           # Local hybrid BM25 + heading/tag RAG (21 docs, 404 chunks)
│   └── engine/                        # Deterministic Python engine (Models A/B/C, 711-case corpus, audit, 22 charts, dual PDFs)
├── scripts/
│   ├── expand_reference_cases.ts      # Stratified Google Search-grounded historical startup dataset expander
│   ├── calibrate_reference_model.py   # Re-fits Ridge logistic weights, 10×5-fold CV AUC, Brier & OOT backtests
│   └── generate_avatars.py            # Generates the 11 pixel-art agent PNG avatars
├── src/
│   ├── App.tsx                        # Live SSE sync, session switching, Results Workbench modal & agent streams
│   ├── api.ts                         # Frontend API, workspace loader & NDJSON streaming client
│   └── components/                    # Sidebar (Team/Runs), ChatPanel, ResultsWorkbench (9-tab modal), RightInspector, MarkdownView
├── desktop/                           # Portable Windows Electron + PyInstaller packaging pipeline (zero changes to web app)
│   ├── main.cjs                       # Electron main process, AppData .env / DPAPI safeStorage & local server manager
│   ├── preload.cjs                    # Minimal IPC bridge isolated strictly to setup.html
│   ├── setup.html                     # First-run API key setup, live key tester & model configuration UI
│   ├── engine_runner.py               # PyInstaller entry dispatching simulate/audit/charts/pdf scripts
│   ├── build_python_engine.py         # Builds standalone crucible-engine.exe (NumPy, Matplotlib, ReportLab, Pillow, fonts)
│   ├── build_icon.py                  # Generates icon.ico and icon.png
│   ├── stage_build.mjs                # Compiles TS server, stages assets + backend-only node_modules
│   └── electron-builder.json          # Portable Windows x64 .exe bundle config
└── runs/                              # Isolated per-run folders + _sessions/ history (gitignored)
```

## How It Is Built: Engine vs. LLM Boundary

CrucibleFishSwarm is engineered around a strict **separation of concerns**: LLMs handle structured intake, web-grounded market research, surface interpretation, customer storytelling, red-team critique, and action-plan synthesis — **never quantitative arithmetic**.

```text
User Prompt / URL / A/B Spec
        │
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Express 5 Orchestrator (TypeScript, server/orchestrator.ts)          │
│  ├─ Local Hybrid RAG (21 docs / 404 chunks, BM25 + heading/tag)      │
│  ├─ Hybrid Website Inspector (Static HTML → Playwright SPA / /walk)  │
│  ├─ Gemini Specialist Layer (Zod schemas, failover, 3-stage repair)  │
│  └─ Isolated Subprocess Sandbox (server/sandbox.ts, no secrets)      │
│          │                                                           │
│          ▼                                                           │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Deterministic Python Engine (server/engine/)                   │  │
│  │  • crucible_simulate.py  → Models A, B, C + 711-case Ridge     │  │
│  │  • crucible_audit.py     → Denominators, bounds, friction gap  │  │
│  │  • crucible_charts.py    → 22 light-editorial Matplotlib PNGs  │  │
│  │  • crucible_pdf.py       → Dual ReportLab book PDFs + TOC      │  │
│  └────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
        │
        ▼
  9-Tab Results Workbench + Brief PDF + Full Simulation Report PDF
```

Every Python run is recorded in `exec_log.json` with command arguments, exit code, wall-clock duration, policy status, and **SHA-256 hashes of every output artifact**. Wave 6 (`Tess`) re-runs `simulate.py --check-seed` to prove bit-level reproducibility (`delta <= 1e-9`) and reconciles every prose percentage back to verified `facts.json` and `data_audit.json` numbers.

## Core Subsystems

### 1. Local Hybrid RAG Engine (`server/rag/knowledgeBase.ts`)
- Indexes **21 authoritative CrucibleFish methodology & parity documents** (`server/rag/corpus/`) plus `reference-model.json` into **404 heading-aware chunks** (~345 KB) directly in server memory at startup.
- Uses **BM25 lexical scoring combined with heading/section and domain-tag boosting** (`intake`, `surface`, `personas`, `rules-engine`, `adaptive-study`, `idea-check`, `charts-pdf`, `qa-audit`, `pilot-plan`, `limits-safety`) — returning grounded snippets in **< 2 ms** with zero external database.
- Optionally supports Gemini vector embeddings (`RAG_USE_GEMINI_EMBEDDINGS=true`) and degrades seamlessly to local BM25 + TF-IDF when disabled or offline.

### 2. Sandboxed Deterministic Python Engine (`server/sandbox.ts` + `server/engine/`)
- **Strict isolation (`APP-03`, `APP-09`):** Every script is copied into `./runs/<run_id>/` and spawned via `child_process.spawn` without `shell: true`. `resolveSafeRunPath` blocks absolute paths, `..` traversal, and symlink escapes.
- **Static import & secret policy:** Before execution, `checkPythonSandboxPolicy` rejects forbidden networking/OS/secret patterns (`socket`, `requests`, `urllib`, `http`, `httpx`, `subprocess`, `multiprocessing`, `ctypes`, `os.system`, `GEMINI_API_KEY`). Subprocesses receive a stripped environment with **zero API keys**.
- **Deterministic math:** Models A (7-state daily WOM rules with `mulberry32` CRN), B (vectorized NumPy customer journeys up to `50,000` profiles + paired CRN A/B), and C (711-launch L2-Ridge regression + hybrid domain/structural analog matching) run exclusively in Python.

### 3. Hybrid Customer-Eyes Website Inspector (`server/websiteInspector.ts`)
When a user shares a public product URL during intake (or explicitly triggers `/walk`), CrucibleFishSwarm inspects the site **as a first-time customer**, using a fast 2-tier escalation strategy:
- **Tier 1 — Instant static HTML + key-page links (`static` / `static_plus_links`):** Fetches the landing page plus up to two high-signal internal pages (`pricing`/`plans`, `features`/`product`, `demo`/`faq`) in milliseconds to extract brand title, headings, CTAs, form hints, and visible copy.
- **Tier 2 — Single headless Chromium pass (`browser_rendered` / `browser_walk`):** Escalates to `playwright-core` using the user's already-installed **Microsoft Edge or Google Chrome** (zero bundled 300 MB browser download) **only** when Tier 1 detects a thin client-rendered SPA shell (`<div id="root">` with sparse text) or when the user opts into `/walk` to click 2–3 safe read-only CTAs and observe navigation, pricing reveals, or login walls.
- **SSRF & safety guarantees:** Enforces `http:`/`https:` only, resolves DNS and blocks loopback/private/link-local/metadata IP ranges on every redirect hop and Playwright network route, aborts images/media/fonts for speed, caps response bytes, and treats all scraped text strictly as untrusted data.

### 4. Self-Healing Multi-Agent Orchestrator (`server/orchestrator.ts` + `server/geminiClient.ts`)
- **Failover & repair:** Every specialist call enforces request timeouts, automatic backup model failover (`primary → gemini-4-helium → gemini-3.8-flash → gemini-3.5-flash`), 3-stage JSON extraction/repair, Zod schema normalization, and disclosed fallback recovery so runs complete cleanly instead of stalling.
- **Hybrid historical + live web evidence:** Wave 1 (`Quinn`) runs parallel Google Search grounding for dated market benchmarks (`research.json`) and 6–8 real same-vertical winners and failures (`live_analogs.json`, provenance `LIVE_WEB_ANALOG`) alongside Model C's offline 711-case benchmark — always keeping offline and live provenance strictly separated.
- **Streaming UX & saved history (`APP-04`):** Chat uses single-call NDJSON streaming (`POST /api/chat/:agentId/stream`), Waves 1–6 stream live state and handoffs over SSE (`/api/runs/:runId/events`), and the 9-tab Results Workbench loads structured telemetry from `GET /api/runs/:runId/workspace`. Sessions persist locally in `./runs/_sessions/` with scoped per-run deletion.

### 5. Portable Windows Desktop Edition (`desktop/`)
Designed so the **exact same web codebase** runs as a single double-clickable Windows `.exe` with zero edits to `src/` or `server/`:
- **Runtime architecture:** Electron renders the UI and spawns the compiled Express server (`server-entry.mjs`) via `ELECTRON_RUN_AS_NODE=1` on `127.0.0.1` (auto-selecting a free port if `8000` is busy). `PYTHON_BIN` automatically points to the PyInstaller-bundled `crucible-engine.exe` inside `resources/python-engine/`.
- **Launch & config UX:** On first run, `setup.html` opens directly in the foreground so users can paste & verify `GEMINI_API_KEY` (stored by default in an editable plain `.env` at `%APPDATA%\CrucibleFishSwarm\.env`, or optionally encrypted via Windows DPAPI `safeStorage`). All runs and chat history write strictly to `%APPDATA%\CrucibleFishSwarm\runs`.
- **Electron security boundary:** Both windows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Privileged desktop IPC (`preload.cjs`) is attached **only** to `setup.html` (never to the main studio window) and every IPC handler validates the sender frame origin.
