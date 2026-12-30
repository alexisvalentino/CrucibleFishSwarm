# Product Audit, Benchmarks & Startup Roadmap

[Back to README](<../README.md>) · [Architecture](<./architecture.md>) · [Models & QA](<./models-and-qa.md>) · [Agents & Waves](<./agents-and-waves.md>)

This document captures an end-to-end audit of the **current CrucibleFishSwarm build** against predictive simulation startups (**[Aaru](https://aaru.com)**, **MiroFish**, **51folds** / synthetic-audience tools), **quantitative funds**, **Tier-1 VCs**, and **enterprise product teams**, followed by an ordered implementation roadmap for evolving CrucibleFishSwarm into a defensible niche startup.

---

## 1. Current Build Audit: Strengths vs. Structural Ceilings

### Where CrucibleFishSwarm Already Wins
Most open-source multi-agent swarms and LLM focus-group tools suffer from pure-LLM hallucination theater (invented probabilities, sycophantic `42–49%` adoption regardless of idea quality, and zero statistical calibration). The current build already has four rare foundations:

1. **Strict Separation of Math vs. Prose:** Every probability, bootstrap CI, funnel, chart, and PDF is computed deterministically in sandboxed Python (`server/engine/crucible_simulate.py`, `crucible_journey.py`, `crucible_audit.py`), audited by `SIM-01..12B` QA release gates (`server/orchestrator.ts`).
2. **Epistemic Honesty & Provenance Badges:** Distinct evidence types (`HISTORY`, `RULES`, `JOURNEYS`, `STORIES`, `LIVE_WEB_ANALOG`) are never blended into a single fake success score, and `SIM-08` explicitly flags the written-vs-rules optimism gap.
3. **Hybrid Outside View:** Blind-coded 158-case L2-Ridge calibration (`0.699` held-out 5-fold CV AUC, monotonic `30.0% / 55.8% / 67.9%` band hit rates) paired with adaptive 711-case domain+structural+geo analog retrieval and parallel Wave 1 live anti-survivorship web search (`live_analogs.json` requiring both winners and failures).
4. **Real Product Surface Inspection:** Playwright `/walk` customer-eyes flow inspection (`server/websiteInspector.ts`) grounds simulation friction in actual live pages rather than founder descriptions alone.

### The 6 Structural Ceilings vs. Paid Startup / Enterprise Requirements

| Dimension | Current CrucibleFishSwarm Build | Paid Startup / Enterprise Gap |
|---|---|---|
| **1. Grounding Data** | Founder chat + public URL inspection + live web search. | **No Bring Your Own Data (BYOD).** Real teams have Intercom/Zendesk tickets, Gong/sales call transcripts, Mixpanel/GA4 funnels, Stripe churn CSVs, or Figma screens. Without ingesting their real customer data, synthetic personas remain generic averages rather than a digital twin of *their* market. |
| **2. Financial & VC Rigor** | Price sweep and 12-month modeled cohort economics, including CAC, LTV, margin and payback. | Longer-horizon cash flow, NDR, burn multiple, bottom-up market sizing and interactive sensitivities remain open. |
| **3. Behavioral Realism** | Model A includes a heterogeneous social graph, timed shocks, reactive competition and optional marketplace congestion. | Selectable graphs, two-sided matching and B2B buying committees remain open. |
| **4. Calibration Loop** | 158 blind-coded calibration cases and a Bayesian pilot-update API for observed stage counts. | A Workbench input flow, prospective prediction ledger and broader blind-coded data remain open. |
| **5. Interactivity** | Batch pipeline (`Approve → wait 2–4 min → read Workbench/PDF`). | **No Live Counterfactual "War Room".** Model A & Model B run in milliseconds in Python; users should be able to drag sliders (price, trust, channel, supply, shock events) and see counterfactual updates in `< 1s` without re-running LLMs. |
| **6. Multi-Tenant SaaS Readiness** | Local-first file store (`./runs/_sessions/`), single-user auth-less Express, regex + Python AST sandbox (not OS container). | Strong for local/desktop `.exe`, but cloud B2B SaaS requires Postgres + object storage, real container/microVM isolation (Docker/E2B/gVisor), RBAC/workspaces, billing, and API/SDK access. |

---

## 2. Playbook Benchmarks: What to Borrow

### Quantitative Funds (The Calibration Moat)
- **Bayesian Pilot Updating (backend shipped):** Add a Workbench workflow on top of the existing pilot-update API. The current updater combines cohort-level counts with simulation priors to report stage posteriors and a decision; it does not rewrite Model A/B transition logits.
- **Prospective Prediction Ledger & Live Brier Score:** Log every timestamped forecast (`p_active_d30`, `p_scale`, `top_bottleneck`) and prompt users 30/90 days later to record actual outcomes so empirical Brier score becomes an auditable accuracy moat.
- **Post-2021 Vertical Blind-Coded Corpora & Hierarchical Model C:** Address the pre-2021 consumer skew in the 158 blind-coded cases by curating post-2021 blind-coded launches (AI SaaS, B2B workflow, fintech, CPG) strictly from launch-day records and fitting domain-conditioned hierarchical / Bayesian logistic models.

### Aaru & MiroFish (Population Grounding & Swarm Dynamics)
- **Census-Anchored Populations (Aaru pattern):** Anchor agent demographic/firmographic distributions to real marginals (e.g., US Census ACS, Eurostat, Philippine PSA, Crunchbase/NAICS) using **Iterative Proportional Fitting (IPF / raking)**.
- **Discrete-Choice / Conjoint Experiments (Replacing Raw Stated WTP):** Show synthetic personas concrete bundles (`Your Product @ $X` vs. `Incumbent @ $Y` vs. `Do Nothing`) with randomized pricing/features and fit a **Multinomial Logit (MNL) / Hierarchical Bayes** choice model in Python to curb LLM sycophancy.
- **Selectable Social Graphs & Two-Sided Matching:** Extend the current heterogeneous graph and modeled congestion with selectable network topologies and explicit buyer–provider matching.
- **Interactive Shock and Competitor Controls:** Expose existing timed shocks, reactive competition and tactical stress tests in the Workbench; richer competitor behavior remains future work.
- **Persistent Persona Memory Across Variants:** Let `/interview #ID` and Variant B re-runs query the same synthetic cohort with memory to observe exactly *who flipped from No → Yes and why*.

### Tier-1 VCs (Financial & Structural Diligence)
- **24-Month Unit Economics & Cashflow Simulator:** Pair Model A/B retention curves with channel-saturated CAC, COGS / AI inference cost per active user, gross margin, take rate / ARPU, and fixed burn to compute **LTV:CAC (P10/P50/P90)**, **CAC Payback Months**, **12-Month Net Dollar Retention (NDR)**, **Break-Even Volume**, and a financial sensitivity tornado.
- **Bottom-Up Market Sizing (TAM / SAM / SOM):** Tie market sizing directly to real population/firm counts × reachable channel share × Model B conversion × ARPU.
- **B2B Buying-Committee Mode:** For SMB and enterprise buyers, model multi-stakeholder veto dynamics (*End-User Champion*, *Budget Owner / CFO*, *Security / IT Gatekeeper*, *Executive Sponsor*) rather than a single decision-maker.

### Enterprise Product & GTM Teams
- **BYOD Digital Twin Ingestion:** Ingest CSV/PDF/JSON artifacts (Intercom/Zendesk support tickets, churn exit surveys, sales call transcripts, GA4/PostHog funnel exports, Stripe churn CSVs) to extract real friction themes and calibrate Model B's baseline DAG edges before counterfactual A/B testing.
- **Instant Counterfactual "War Room":** Add a live sliders tab in `ResultsWorkbench.tsx` backed by a lightweight Python-only endpoint (`POST /api/runs/:runId/what-if`, `< 400 ms`) for instant re-simulation of price, trial length, trust friction, channel mix, supply readiness, and shocks.
- **Multimodal Design & Messaging A/B Testing:** Use Gemini vision to test pairs of landing page screenshots, pricing pages, ad creatives, or Figma mocks via paired CRN experiments.

---

## 3. Open-Source Projects to Study / Integrate

| Project | What to Borrow | What to Skip |
|---|---|---|
| **Microsoft TinyTroupe** (`microsoft/TinyTroupe`) | Persona factory, structured focus-group / interview protocols, behavioral trait grounding. | Pure-LLM quantitative projections (keep CrucibleFish's deterministic Python engine). |
| **CAMEL-AI OASIS** (`camel-ai/oasis`) | Scalable social-network simulation patterns (feeds, repost/reply cascades, influence graphs). | Uncalibrated social counts without statistical grounding. |
| **Mesa / AgentPy** (`projectmesa/mesa`) | Agent-based abstractions for two-sided marketplace matching and spatial/queueing congestion. | Rewriting fast vectorized NumPy loops where aggregate arrays already suffice. |
| **PyMC / NumPyro** | Lightweight Bayesian posterior updating when users feed real pilot/funnel data back into Model A/B priors. | Heavy MCMC overhead on interactive `< 1s` slider runs. |
| **E2B / Modal / gVisor** | Production microVM/container sandboxing for multi-tenant cloud SaaS Python execution. | Replacing lightweight local execution for the standalone Windows `.exe` edition. |

---

## 4. Niche Startup Positioning Wedges

Rather than competing head-on with Aaru on broad macro/enterprise population sims or selling one-off idea checks to low-retention solo founders, target one repeatable high-frequency niche:

1. **Pricing, Packaging & Paywall Simulator for B2B SaaS / AI Apps** *(Strongest recurring revenue)* — Combine URL/pricing `/walk` + BYOD Stripe/churn CSV + Conjoint Choice Experiment + 24-Month LTV:CAC / Revenue Sweep + Instant What-If Sliders.
2. **VC / Accelerator / Corporate Venture Studio Diligence Copilot** — Repeatable Outside-View + Live Anti-Survivorship Analogs + B2B Buying Committee + Unit Economics Stress-Test + 14-Day Pilot Scorecard + IC Memo PDF + Portfolio Calibration Ledger.
3. **Pre-Launch GTM, Ad Creative & Landing-Page Testing for E-Commerce / Consumer / CPG Brands** — Multimodal Screenshot/URL A/B + Census-Calibrated Synthetic Audience + Conjoint Pricing + KOL/Social Cascade Simulation.

---

## 5. Ordered Implementation Roadmap

### Phase 1 — Quick High-ROI Wins (1–2 Weeks)
1. **Instant "What-If" War Room:** Add a Python-only `POST /api/runs/:runId/what-if` endpoint and interactive sliders tab in `ResultsWorkbench.tsx` (price, trial length, trust friction, supply readiness, channel mix, shock toggle) running in `< 400 ms` with zero LLM calls.
2. **Extend the 12-Month Cohort Model:** Add 24-month cash flow, NDR, burn multiple, bottom-up SOM and interactive financial sensitivity analysis.
3. **B2B Buying-Committee Mode:** Extend `crucible_journey.py` for `buyer = smb | enterprise` with multi-stakeholder veto modeling (*Champion*, *CFO*, *IT/Security*, *Executive Sponsor*).

### Phase 2 — Grounding & Behavioral Accuracy (3–6 Weeks)
4. **BYOD Digital Twin Ingestion:** Support CSV/PDF/JSON uploads (support tickets, churn surveys, sales call transcripts, GA4/PostHog funnels, Stripe churn data) to extract empirical friction themes and anchor Model B's baseline DAG edges.
5. **Discrete-Choice Conjoint Engine:** Replace raw LLM stated WTP with randomized paired bundle choice experiments (`Your Product` vs. `Incumbent` vs. `Do Nothing`) fitted via Multinomial Logit (MNL) / Hierarchical Bayes in Python.
6. **Workbench Pilot Results:** Add entry, validation and posterior display on top of the shipped pilot-update API.

### Phase 3 — Swarm Depth & Calibration Moat (6–12 Weeks)
7. **Selectable Topologies and Richer Scenarios:** Add graph selection, explicit two-sided matching and persistent persona memory across Variant B re-interviews. Timed shocks and reactive competition already run in the engine.
8. **Census-Anchored IPF Populations, Post-2021 Vertical Blind Corpora & Prediction Ledger:** Add IPF/raking demographic & firmographic grounding, curate post-2021 vertical blind-coded launches (AI SaaS, B2B, fintech, CPG) with hierarchical Model C calibration, and track prospective 30/90-day outcomes with a live Brier-score ledger.
9. **Multimodal Design & Creative A/B Inspection:** Use Gemini vision to run paired CRN A/B simulations directly on uploaded landing page screenshots, pricing tables, ad creatives, or Figma mocks.

### Phase 4 — Multi-Tenant SaaS Commercialization
10. **Cloud Multi-Tenancy & API/SDK:** Migrate run/session storage to Postgres + S3/R2, enforce real microVM/container sandboxing (E2B / Modal / gVisor) for cloud Python execution, add auth/workspaces/RBAC and Stripe billing, and expose a REST API + CLI/MCP server while keeping the Windows Desktop `.exe` as a privacy-first Pro/Enterprise option.
