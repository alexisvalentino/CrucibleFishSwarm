# <img src="public/favicon.svg" width="24" height="24" alt="" style="vertical-align: middle" /> CrucibleFishSwarm (Multi-Agent Simulation Studio)

**A local-first, chat-driven multi-agent simulation studio — backed by a deterministic Python math engine, a 711-launch historical benchmark, local RAG, a Playwright website inspector, and an optional standalone Windows `.exe`.**

[CrucibleFish](https://github.com/alexisvalentino/CrucibleFish) pioneered a disciplined workbench for stress-testing startup, product, and service ideas before building. **CrucibleFishSwarm** turns that methodology into a coordinated **11-agent, 40-skill studio** powered by the Gemini API — while keeping **every number, probability, cohort journey, bootstrap CI, chart, and PDF** computed deterministically inside an isolated Python sandbox. Talk naturally with **Tin (Orchestrator)**, watch the specialist squad collaborate across Waves 0–6, inspect results in the **interactive 9-tab Results Workbench**, and download **two illustrated light-mode PDFs per run** (`<Idea>_Brief_Report.pdf` and `<Idea>_Full_Simulation_Report.pdf`).

<p align="center">
  <img src="docs/screenshots/studio-overview.png" alt="CrucibleFishSwarm Multi-Agent Studio" width="900" />
  <br />
  <sub>CrucibleFishSwarm studio: Tin (Orchestrator), Team &amp; Saved Runs switcher, specialist roster, adaptive starters &amp; clean <code>@ Team</code> / <code>/</code> slash composer</sub>
</p>

## System architecture: an engine, not a prompt wrapper

CrucibleFishSwarm separates **qualitative reasoning** (handled by the specialist agents) from **deterministic computation** (executed in sandboxed Python and statistical models) across six core layers:

| Layer | Implementation | What it does |
|---|---|---|
| **Deterministic Python Engine** | `server/engine/` (`crucible_simulate.py`, `crucible_audit.py`, `crucible_charts.py`, `crucible_pdf.py`) | Pure Python + NumPy computes 7-state daily WOM rules (`mulberry32` CRN), vectorized adaptive journeys (up to `50,000` simulated customers), 12-seed repeatability, 24 assumption redraws, 40-draw Monte Carlo, 7-price elasticity, paired CRN A/B deltas, 22 charts, and dual Unicode PDFs. Verified by `--check-seed` (`delta <= 1e-9`) and SHA-256 artifact hashes. |
| **711-Launch Historical Model** | `reference-cases.json` + `reference-model.json` | Offline L2-regularized Ridge logistic regression fitted on **711 curated launches** (`2005–2024`, 5-fold CV **AUC 0.735**, Brier **0.207** vs **0.249** base rate) with 200-draw bootstrap CIs, out-of-time backtests, 2D PCA map, and hybrid TF-IDF + vertical synonym + structural analog matching. |
| **Local Hybrid RAG** | `server/rag/knowledgeBase.ts` | Indexes **21 CrucibleFish specification & methodology documents** into **404 heading-aware chunks** in memory using BM25 + heading/tag boosting (< 2 ms retrieval, zero external vector DB, optional Gemini embeddings) so every agent follows exact math and provenance rules. |
| **Hybrid Website Inspector** | `server/websiteInspector.ts` | Customer-eyes public URL inspection: instant SSRF-guarded static HTML + key-page fetch (`pricing`/`features`/`demo`), escalating to a single headless Chromium pass via `playwright-core` (auto-detecting local Edge/Chrome) **only** for JS-only SPAs or explicit `/walk` flow walks. |
| **Sandboxed Subprocess Runner** | `server/sandbox.ts` | Executes Python scripts strictly inside `./runs/<run_id>/` with path-traversal & symlink-escape guards, forbidden-import blocking (`socket`, `requests`, `urllib`, `subprocess`, `GEMINI_API_KEY`), secret-stripped env, timeouts, and `exec_log.json` auditing. |
| **11-Agent Wave Orchestrator** | `server/orchestrator.ts` + `server/agents/` | DAG state machine across Waves 0–6 with Zod schema validation, request timeouts, multi-tier model failover, 3-stage JSON repair, live SSE streaming, and Tess's automated `SIM-01..12B` QA release gate. |

## The specialist swarm

<p align="center">
  <img src="docs/screenshots/agent-squad.png" alt="11 Pixel-Art CrucibleFish Agents" width="680" />
  <br />
  <sub>11 dedicated CrucibleFish agents (Tin + 9 core specialists + optional Maya) backed by 40 modular skills</sub>
</p>

## How it works

```mermaid
flowchart LR
  A["Prompt Tin like ChatGPT<br/>(idea, URL, /walk, or A/B test)"] --> B["Adaptive 8-section intake<br/>(2–3 questions per turn)"]
  B --> C{"Pre-run blueprint<br/>approved?"}
  C -->|Adjust| B
  C -->|Approve| D["Waves 1–3: Research, website<br/>teardown, calibration & personas"]
  D --> E["Wave 4: Sandboxed Python math<br/>(Models A, B, C + Vera audit)"]
  E --> F["Wave 5: Structured audit & plan,<br/>22 charts & dual adaptive PDFs"]
  F --> G["Wave 6: Tess QA gate (SIM-01..12B)<br/>→ Results Workbench & PDFs"]
```

- **Intake-first hard gate & hybrid URL inspection:** Tin extracts whatever you already shared — including clean brand titles, headings, CTAs, form hints, and login-wall friction from any public website URL (with optional `/walk` headless Playwright walkthrough), shorthand scales like `25k simulated customers`, custom `7–180` day horizons, and paired A/B experiments — and asks only the missing structured prerequisites before showing a full **Pre-Run Confirmation Blueprint**.
- **Interactive 9-Tab Results Workbench + Dual Adaptive PDFs:** Every completed run unlocks a full-screen modal **Results Workbench** (`Overview`, `Summary`, `Customers`, `Behavior`, `Experiments`, `Validation`, `Charts`, `Plan`, `Audit` — with instant customer search, click-to-filter friction themes, and fullscreen chart lightbox) alongside two cleanly named PDFs: **`<Run>_Brief_Report.pdf`** (~7–9 page shareable executive brief) and **`<Run>_Full_Simulation_Report.pdf`** (complete hybrid dossier with all 22 charts, statistical validation, and the full named customer roster).
- **Strict provenance separation & plain-English verdicts:** Results from different evidence types are **never** blended into a single fake success percentage. Rules outcomes map to a clear verdict ladder (**`GO — READY TO PILOT`** / **`MIXED SIGNALS — TEST LEAN FIRST`** / **`GAINING TRACTION`** / **`TOO UNCERTAIN`** / **`STALLED — FIX FIRST`** / **`WEAK — RETHINK`**):

| Layer | Badge | What it computes | Honest limit |
|---|---|---|---|
| **Historical idea check** | `HISTORY` / `FITTED` | L2-regularized Ridge logistic regression on **711 curated real launches** (`2005–2024`, 373 scaled / 338 failed across 27 verticals & regional cohorts), 200-draw bootstrap 90% CI, ROC/calibration, out-of-time backtest (`<2015`–`<2023`), 2D PCA map, hybrid domain + structural Top 5 analogs, label hinges | Held-out 5-fold CV **AUC 0.735** (`90% CI 0.705–0.768`), Brier **0.207** vs **0.249** base rate. Directional structural outside-view rank, not a launch probability. |
| **Live web industry peers** | `LIVE_WEB_ANALOG` | Parallel Wave 1 Gemini Google Search grounding across Bloomberg, Forbes, Reuters, TechCrunch, FT, Crunchbase & post-mortems for 6–8 real same-vertical winners and failures (`live_analogs.json`) | Separate provenance — never blended into the offline Ridge score. Depends on public reporting; verify primary links before making capital commitments. |
| **Daily rules & WOM engine** | `RULES` | `7–180` day (default `30`) 7-state model (`unaware → heard → trying → using → paying → stopped/left`), 15 drivers, 6-neighbor contact ring, 12 seeds, 24 assumption redraws (`±0.4` log-odds), 7-price elasticity, tornado & lever sweeps | Hand-set rules scored at chance historically (`AUC 0.48`). Use for bottleneck sensitivity and lever testing, not forecasting. |
| **Adaptive journey, surface & A/B DAG** | `JOURNEYS` / `A/B` | Vectorized NumPy cohort (`400`–`50,000` simulated customers, 12-seed repeatability), website feature usage ranking, reconciled corridor breakdowns, and paired CRN A/B comparisons | Scenario probe under explicit assumptions; does not replace real user testing. |
| **Written customer interactions** | `STORIES` | `M` authored customer profiles (default `100`, up to `300`) across 5 archetypes + dot grid + archetype×friction heatmap + hyperlocal threads + clustered friction themes | LLM narratives tend to cluster near **42–49%** Day-30 active regardless of the idea; read the objections and Vera's `written-vs-rules` gap check. |

## Quick start (Web Studio)

Requires **Node.js 20+** (tested on Node 24) and **Python 3.10+** (`pip install -r requirements.txt`).

```bash
cp .env.example .env
# Add your GEMINI_API_KEY in .env (server-side only, never exposed to the browser)
pip install -r requirements.txt
npm install
npm run dev
```

Open **http://127.0.0.1:5173**.

- **Privacy & API key isolation:** `.env` stays strictly server-side, is stripped from Python sandbox subprocesses, and is never bundled into `dist/`. CrucibleFishSwarm includes zero analytics or tracking; when `GEMINI_API_KEY` is configured, only your simulation prompts, optional public page excerpts, and search queries are sent to the Google Gemini API.
- **Offline Demo Mode:** You can launch and explore the studio, deterministic Python engine, charts, and PDFs even without a Gemini key — live LLM reasoning and web grounding activate automatically once `GEMINI_API_KEY` is set.
- **Saved run history & scoped delete:** Clicking `+` preserves your current chat and simulation in the **Runs** tab (`./runs/_sessions/`, gitignored) so you can revisit or continue any past run; deleting a run removes only that selected session and its folder.
- **Verification suite:** Run `npm run typecheck`, `npm run build`, and `npm run verify` to test all `APP-01..12`, hybrid website inspector SSRF/Playwright, and `SIM-01..12B` gates end to end.

## Windows Desktop Edition (`.exe`)

CrucibleFishSwarm also ships with a self-contained packaging pipeline in [`desktop/`](<desktop/package.json>) that builds standalone Windows x64 executables with **zero cloud hosting, zero Python install, and zero Node.js install** required for end users:

- **`CrucibleFishSwarm-Setup-1.0.0.exe` *(Recommended)*:** Single-file one-click user installer (no admin required, native install progress bar, installs once to `%LOCALAPPDATA%\Programs\CrucibleFishSwarm`, creates Desktop & Start Menu shortcuts, and launches in `< 1s` on every subsequent run).
- **`CrucibleFishSwarm-Portable-1.0.0.exe`:** Zero-install portable executable (unpacks its ~2,260-file runtime into `%TEMP%` on each launch; allow ~25–35s on first run while Windows Defender scans the extracted Python/Electron runtime).
- **What's inside:** Electron desktop shell + compiled Express backend (run via `ELECTRON_RUN_AS_NODE=1`) + built React SPA + all 11 agents, 40 skills, 21 RAG docs, and 711-case benchmark + a PyInstaller-bundled Python engine (`crucible-engine.exe` with NumPy, Matplotlib, DejaVuSans fonts, ReportLab, and Pillow).
- **Local config & storage:** On first launch, a setup dialog lets users paste and test their own `GEMINI_API_KEY`, saved either to an editable plain `.env` file in `%APPDATA%\CrucibleFishSwarm\.env` (default) or encrypted via Windows DPAPI (`safeStorage`). All runs and chats live locally in `%APPDATA%\CrucibleFishSwarm\runs`.
- **Build from source (Windows):**
  ```powershell
  cd desktop
  npm install
  node node_modules/electron/install.js   # if npm install-scripts were skipped
  npm run build:icon
  npm run build:python                    # requires PyInstaller (pip install pyinstaller)
  npm run build:stage
  $env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
  npm run build:exe
  ```
  Outputs: `desktop/release/CrucibleFishSwarm-Setup-1.0.0.exe` and `desktop/release/CrucibleFishSwarm-Portable-1.0.0.exe` (both gitignored; distribute via GitHub Releases rather than committing binaries).

## Documentation

| Topic | Document |
|---|---|
| System architecture, engine internals, local RAG, Playwright inspector & portable desktop | [docs/architecture.md](<docs/architecture.md>) |
| 11-agent roster, 40 skills, Waves 0–6 handoffs & guardrails | [docs/agents-and-waves.md](<docs/agents-and-waves.md>) |
| Deterministic quantitative models, A/B testing, 22 charts, dual PDFs & QA gates | [docs/models-and-qa.md](<docs/models-and-qa.md>) |
| Security model, SSRF/Playwright, Python sandbox & Electron isolation | [SECURITY.md](<SECURITY.md>) |
| Local setup, desktop `.exe` builds, dataset recalibration & PR guidelines | [CONTRIBUTING.md](<CONTRIBUTING.md>) |

## License

MIT License — Copyright (c) 2026 **Alexis Valentino** ([LICENSE](<LICENSE>)).
