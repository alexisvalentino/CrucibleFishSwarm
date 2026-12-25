# Agents, Skills & Waves 0–6 Orchestration

[Back to README](<../README.md>)

CrucibleFishSwarm splits each simulation across **11 specialized agents** (1 lead orchestrator, 9 core specialists, and 1 optional GTM specialist) backed by **40 installed skill definitions** (`server/agents/skills/`).

## Roster & Roles

| Agent | Designation | Waves | Model Tier | Primary Deliverables |
|---|---|---|---|---|
| **Tin** | CrucibleFish Orchestrator (Lead) | 0–6 | `GEMINI_ORCHESTRATOR_MODEL` | `brief.json`, `exec_log.json`, confirmation blueprint, final synthesis |
| **Quinn** | CrucibleFish Market Researcher | 1 | `GEMINI_SPECIALIST_MODEL` + Search | `research.json` + `live_analogs.json` (parallel Gemini Google Search grounding for market benchmarks & same-industry historical startups) |
| **Milo** | CrucibleFish Surface & Calibration Lead | 1, 2 | `GEMINI_SPECIALIST_MODEL` | `surface_map.json` (customer-eyes product/website teardown & end-to-end features), `blueprint.json` |
| **Edie** | CrucibleFish Persona & Copy Writer | 3, 5 | `GEMINI_FAST_MODEL` | `personas.json`, `threads.json`, `report_copy.json` |
| **Ada** | CrucibleFish Simulation Engineer | 4, 5 | `GEMINI_SPECIALIST_MODEL` + Sandbox | `simulate.py`, `sim_results.json`, `facts.json`, 22 charts, `<Idea>_Brief_Report.pdf` & `<Idea>_Full_Simulation_Report.pdf` |
| **Vera** | CrucibleFish Quantitative Auditor | 4, 5 | `GEMINI_SPECIALIST_MODEL` + Sandbox | `audit_data.py`, `data_audit.json` (with clustered `frictionThemes`), `verified_tables.md` |
| **Sage** | CrucibleFish Red-Team Strategist | 5 | `GEMINI_SPECIALIST_MODEL` | `red_team_audit.json` + `critique.md` (core bet, competing hypothesis, hidden assumptions, traps) |
| **Clem** | CrucibleFish Pilot & Ops Planner | 5 | `GEMINI_FAST_MODEL` | `action_plan.json` + `pilot_plan.md` (canonical 4-phase pilot + Go/Revise/Stop scorecard + guardrails) |
| **Nico** | CrucibleFish Visual & PDF Designer | 5 | `GEMINI_SPECIALIST_MODEL` | `PDF_LAYOUT_SPEC.md` (light-mode illustrated book layout, 11-agent cast cover, 2-pass TOC, right-edge thumb tabs, `CrucibleSans`) |
| **Tess** | CrucibleFish QA Release Gatekeeper | 6 | `GEMINI_SPECIALIST_MODEL` | `qa_report.json` (`SIM-01..SIM-12B`, `SIM-09B`, `runCompletion`) |
| **Maya** | CrucibleFish GTM & Funnel Specialist *(Optional)* | 3, 5 | `GEMINI_FAST_MODEL` | Parallel persona batches, `gtm_play.md` (aligned to Clem's 14-day pilot) |

## Wave Dependency Flow

- **Wave 0 (Tin):** Adaptive 8-section intake (`context`, `brief`, `geography`, `marketPricing`, `gtmFriction`, `viability`, `followups`, `scaleCustomization`) with clean adaptive brand naming (`deriveCleanIdeaName`), **Hybrid Customer-Eyes Website Inspection** (instant SSRF-guarded static + key-link fetch, escalating to a single headless Chromium pass via `playwright-core` for thin JS SPAs or when the user includes `/walk`), `25k`/`50k` shorthand scale parsing, custom `7–180` day horizons, and automatic `kind`, corridor, A/B, and scope-exclusion detection. Pauses at the **Pre-Run Confirmation Blueprint** until approved (supporting live pre-launch adjustments).
- **Wave 1 (Quinn + Milo, parallel):** Parallel live Gemini Google Search grounding for both dated market benchmarks (`research.json`) and 6–8 same-industry historical startup winners & failures across Bloomberg, Forbes, Reuters, TechCrunch, FT, Crunchbase, and post-mortems (`live_analogs.json`, provenance `LIVE_WEB_ANALOG`), plus Milo's customer-eyes website/product surface teardown with end-to-end feature & friction extraction (`surface_map.json`).
- **Wave 2 (Milo):** Calibrates priority segments and simulation priors (`blueprint.json`) grounded in the local CrucibleFish RAG corpus and Wave 1 evidence.
- **Wave 3 (Edie + optional Maya, parallel 10-persona batches):** Generates `M` unique customer interaction profiles (`personas.json`, fuzzy-mapped cleanly across all 5 archetypes) plus substantive hyperlocal threads (`threads.json`), with per-batch fault isolation.
- **Wave 4 (Ada → Tin Sandbox → Vera → Tin Sandbox):** Runs deterministic Models A, B, C (including hybrid domain + structural analog matching across the 711-launch curated startup corpus, 200-draw Ridge bootstrap, and ROC/OOT/PCA validation), reconciled corridor breakdowns, and 7-price sweep (`simulate.py`), followed by denominator, bounds, feature-usage, thematic friction clustering, and written-vs-rules audits (`audit_data.py` → `verified_tables.md`).
- **Wave 5 (Sage + Clem + Nico + Edie + optional Maya, parallel → Ada Sandbox):** Produces structured `red_team_audit.json` (grounded in both `research.json` and `live_analogs.json`), canonical `action_plan.json`, plain-English `report_copy.json`, optional `gtm_play.md`, and dynamic `special_request_analysis.md`, renders up to **22 light-editorial charts**, and compiles **both** `<Idea>_Brief_Report.pdf` (~7–9 page CEO summary) and `<Idea>_Full_Simulation_Report.pdf` (complete hybrid tab-structured dossier).
- **Wave 6 (Tess → Tin):** Runs automated `SIM-01..SIM-12B` checks (including `--check-seed` determinism, Smart-Warn prose grounding, and plain-English wording/dual-PDF integrity), stamps Appendix A into the PDF, and delivers the final summary + **Open Results Workbench** + dual adaptive PDF buttons in Tin's chat.

## Live Inter-Agent Visibility, Saved Runs & Guardrails

- **Live Specialist Chats & Saved Runs:** Specialists open expanded by default on the **Team** tab (with a collapsible toggle), while the **Runs** tab stores every saved simulation and full 11-agent chat history so you can revisit, rename, continue, or delete any run individually.
- **Direct Chat & `@Mentions`:** Users can message any specialist directly or use `@AgentName` to trigger live delegation.
- **Hard Crucible-Only Guardrail:** A two-layer scope guardrail (instant pre-LLM filter in `server/chat.ts` + hard system-prompt refusal lock in `server/agents/registry.ts`) keeps all 11 agents strictly dedicated to CrucibleFish runs.
