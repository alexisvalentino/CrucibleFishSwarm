# Agents, Skills & Waves 0–6 Orchestration

[Back to README](<../README.md>)

CrucibleFishSwarm splits each simulation across **11 specialized agents** (1 lead orchestrator, 9 core specialists, and 1 optional GTM specialist) backed by **40 installed skill definitions** (`server/agents/skills/`).

## Roster & Roles

| Agent | Designation | Waves | Model Tier | Primary Deliverables |
|---|---|---|---|---|
| **Tin** | CrucibleFish Orchestrator (Lead) | 0–6 | Selected provider's primary model | `brief.json`, `exec_log.json`, confirmation blueprint, final synthesis |
| **Quinn** | CrucibleFish Market Researcher | 1 | Selected provider's primary model + configured web method | `research.json` + `live_analogs.json` (market benchmarks & same-industry historical startups) |
| **Milo** | CrucibleFish Surface & Calibration Lead | 1, 2 | Selected provider's primary model | `surface_map.json` (customer-eyes product/website teardown & end-to-end features), `blueprint.json` |
| **Edie** | CrucibleFish Persona & Copy Writer | 3, 5 | Selected provider's fast model or primary model | `personas.json`, `threads.json`, `report_copy.json` |
| **Ada** | CrucibleFish Simulation Engineer | 4, 5 | Selected provider's primary model + Sandbox | `simulate.py`, `sim_results.json`, `facts.json`, 22 charts, `<Idea>_Brief_Report.pdf` & `<Idea>_Full_Simulation_Report.pdf` |
| **Vera** | CrucibleFish Quantitative Auditor | 4, 5 | Selected provider's primary model + Sandbox | `audit_data.py`, `data_audit.json` (with clustered `frictionThemes`), `verified_tables.md` |
| **Sage** | CrucibleFish Red-Team Strategist | 5 | Selected provider's primary model | `red_team_audit.json` + `critique.md` (core bet, competing hypothesis, hidden assumptions, traps) |
| **Clem** | CrucibleFish Pilot & Ops Planner | 5 | Selected provider's fast model or primary model | `action_plan.json` + `pilot_plan.md` (canonical 4-phase pilot + Go/Revise/Stop scorecard + guardrails) |
| **Nico** | CrucibleFish Visual & PDF Designer | 5 | Selected provider's primary model | `PDF_LAYOUT_SPEC.md` (light-mode illustrated book layout, 11-agent cast cover, 2-pass TOC, right-edge thumb tabs, `CrucibleSans`) |
| **Tess** | CrucibleFish QA Release Gatekeeper | 6 | Selected provider's primary model | `qa_report.json` (`SIM-01..SIM-12B`, `SIM-09B`, `runCompletion`) |
| **Maya** | CrucibleFish GTM & Funnel Specialist *(Optional)* | 3, 5 | Selected provider's fast model or primary model | Parallel persona batches, `gtm_play.md` (aligned to Clem's 14-day pilot) |

## Wave Dependency Flow

- **Wave 0 (Tin):** Adaptive 8-section intake (`context`, `brief`, `geography`, `marketPricing`, `gtmFriction`, `viability`, `followups`, `scaleCustomization`) with clean adaptive brand naming (`deriveCleanIdeaName`), **Hybrid Customer-Eyes Website Inspection** (instant SSRF-guarded static + key-link fetch, escalating to a single headless Chromium pass via `playwright-core` for thin JS SPAs or when the user includes `/walk`), `25k`/`50k` shorthand scale parsing, custom `7–180` day horizons, and automatic `kind`, corridor, A/B, and scope-exclusion detection. Pauses at the **Pre-Run Confirmation Blueprint** until approved (supporting live pre-launch adjustments).
- **Wave 1 (Quinn + Milo, parallel):** Quinn gathers market evidence (`research.json`) and, when supported by evidence, comparison companies (`live_analogs.json`). Gemini uses Google grounding; compatible providers use configured search or fall back to local research. Milo inspects the product surface and maps feature and friction signals (`surface_map.json`).
- **Wave 2 (Milo):** Calibrates priority segments and simulation priors (`blueprint.json`) grounded in the local CrucibleFish RAG corpus and Wave 1 evidence.
- **Wave 3 (Edie + optional Maya, parallel 10-persona batches):** Generates `M` unique customer interaction profiles (`personas.json`, fuzzy-mapped cleanly across all 5 archetypes) plus substantive hyperlocal threads (`threads.json`), with per-batch fault isolation.
- **Wave 4 (Ada → Tin Sandbox → Vera → Tin Sandbox):** Runs Models A, B and C, including the 158-case calibration and 711-case analog search, geographic cohort counts, counterfactuals and monthly equivalent revenue sweeps. Vera checks counts and bounds, clusters friction and compares only matching Day-30 outcomes (`audit_data.py` → `verified_tables.md`).
- **Wave 5 (Sage + Clem + Nico + Edie + optional Maya, parallel → Ada Sandbox):** Produces structured `red_team_audit.json` (grounded in both `research.json` and `live_analogs.json`), canonical `action_plan.json`, plain-English `report_copy.json`, optional `gtm_play.md`, and dynamic `special_request_analysis.md`, renders up to **22 light-editorial charts**, and compiles **both** `<Idea>_Brief_Report.pdf` (~7–9 page CEO summary) and `<Idea>_Full_Simulation_Report.pdf` (complete hybrid tab-structured dossier).
- **Wave 6 (Tess → Tin):** Checks the seed median, selected prose percentages and artifacts, then renders the QA appendix. A failed final render stops delivery. A failed hard check produces `REWORK REQUIRED` with inspection-only drafts, not a success message. Start, Resume and Retry route the final report card to the owning chat.

## Live Inter-Agent Visibility, Saved Runs & Guardrails

- **Approval and follow-ups:** `/defaults` discloses unanswered sections. Approve the latest summary or send a short confirmation while that summary is current. An edit in another tab invalidates stale approvals. After completion, ask Tin questions or use `/interview #1 <question>`; explicitly request another run to review an updated brief. Editing the history label never renames report files.

- **Live Specialist Chats & Saved Runs:** Specialists open expanded by default on the **Team** tab (with a collapsible toggle), while the **Runs** tab stores every saved simulation and full 11-agent chat history so you can revisit, rename, continue, or delete any run individually.
- **Direct Chat & `@Mentions`:** Users can message any specialist directly or use `@AgentName` to trigger live delegation.
- **Hard Crucible-Only Guardrail:** A two-layer scope guardrail (instant pre-LLM filter in `server/chat.ts` + hard system-prompt refusal lock in `server/agents/registry.ts`) keeps all 11 agents strictly dedicated to CrucibleFish runs.
