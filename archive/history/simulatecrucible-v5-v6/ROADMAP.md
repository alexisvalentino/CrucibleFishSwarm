# Crucible Fish — Future Quant & Simulation Roadmap (with Full V1–V4 Study Ledger)

[Back to Crucible Fish](README.md) · [Quant Simulation, Decision Gates & Blunt Truths](docs/quant-simulation-and-decisions.md) · [Models and math](docs/methods.md) · [V1–V6 research archive](docs/research-archive.md)

Crucible Fish already separates calibrated historical ranking (`0.671` held-out AUC on 158 real launches), seeded agent-based sensitivity testing, leakage-proof historical replay, and precommitted real-world experiment tracking.

Because this project is a living empirical study (carrying forward lessons from **V1–V4** in `experimentalcrucible` into **V6** `simulatecrucible`), this roadmap does **two jobs**:
1. Defines the active **Phase 1–4 Quant Roadmap** ordered by one rule inherited from V4: **real observations and sound experimental statistics come before model complexity.**
2. Preserves the **Complete V1–V4 Roadmap Disposition Ledger** — listing *every single idea* previously proposed across `experimentalcrucible` (`ROADMAP.md`, `science-and-methods.md`, `expansion-ideas.md`, `product-architecture-expansion.md`, and `staged-test.md`), explicitly marking what we **picked**, what **already shipped in V6**, what stays on a **gated research track**, what is **deferred**, and what we **explicitly did not pick** (and why).

---

## Phase 1 — Core Quant Engine Upgrades (High Leverage, Works Immediately)

*Math that delivers guaranteed value right now — even before the simulator itself gets better.*

### 1. Bayesian Funnel Updating + Statistical Power & Sequential Stopping
- **Current state:** The historical reference model provides a static pre-launch prior (`0.671` AUC), while real-world evidence in [`src/core/realworld.ts`](src/core/realworld.ts) is compared only descriptively. Track-record recalibration in [`src/engine/track-record.ts`](src/engine/track-record.ts) waits until `n ≥ 30` completed launches before applying a shrinkage shift.
- **Planned upgrade:** Implement **Beta-Binomial and Dirichlet-Multinomial Bayesian updating** directly on per-idea funnel transitions (landing-page click rate, sign-up rate, Day-7 retention, pre-order/deposit conversion), paired with **statistical power planning** and **frozen sequential stopping** (carried forward from V4 `science-and-methods.md`).
- **How it works:**
  - Initialize each funnel step with a weakly informative or reference-class prior $\text{Beta}(\alpha_0, \beta_0)$ and propagate observed counts $(k \text{ of } n)$ into live posteriors $\text{Beta}(\alpha_0 + k, \beta_0 + n - k)$ with 90% credible intervals and direct `P(real rate ≥ Go mark)` readings.
  - Even **30–50 real prospects** tighten uncertainty immediately without overwriting the immutable pre-test baseline.
  - Add **test-size planning by statistical power** (*"With 40 people you only have a 30% chance of detecting a real 5% rate; recruit 90"*) and **pre-frozen sequential stopping rules** (Bayesian early-Go bar or Wald's SPRT, locked before the test starts to prevent peeking/p-hacking).

### 2. Expected Value (EV) & Value-of-Information (VoI) Calculator
- **Current state:** Decisions rely on probability bands (`Weak / Toss-up / Promising`) and simulated active-share thresholds (`PROTOTYPE / TEST FIRST / TRIM / WAIT BEFORE PIVOT / HOLD`), without incorporating test cost, capital at risk, or upside payoff asymmetry.
- **Planned upgrade:** Add a first-class **Expected Value (EV), Kelly-style sizing, and Value-of-Information (VoI)** module.
- **How it works:**
  - Score asymmetric bets explicitly:
    $$\text{EV} = P(\text{win}) \times \text{Upside} - \big(1 - P(\text{win})\big) \times \text{Cost of Test}$$
    so a **35%** idea costing **$500 and 1 week** for a **$500k upside** is clearly separated from a **65%** idea requiring **$200k upfront** with thin margins.
  - Compute **Expected Value of Sample Information (EVSI)** across each uncertain assumption (`rateSwing` + `labelHinges`) to rank *which single real-world test buys the most decision certainty per dollar and per day*.
  - Default to **sourced per-channel acquisition cost estimates** (editable by the founder, from V4 `science-and-methods.md`) so break-even Go marks reflect real unit economics instead of synthetic defaults.

### 3. Staged Real-World Funnel Testing (6-Stage Diagnostic) + Founder Completion Proof
*(Picked from V4 `docs/staged-test.md` & `ROADMAP.md`)*
- **Current state:** A single Day-14 active count mixes together whether users have the problem, want the offer, will pay, can activate, and come back — so a failed test leaves the founder guessing *which* step broke. Meanwhile, V4's earlier logging loop was retired with zero real logged founder results.
- **Planned upgrade:**
  - **Founder completion check:** Validate with 5–10 real founders that the test protocol completes end-to-end and collect the first **5–10 real founder outcomes** to publish live Aaru-style calibration.
  - **6 sequential diagnostic stages** with precommitted pass marks mapped directly onto engine transitions:
    1. **Problem** (unprompted pain frequency) → outside simulation
    2. **Solution** (sign-up / access request) → `heard → trying`
    3. **Willingness to pay** (pre-order, deposit, or paid pilot) → `using → paying`
    4. **Activation** (first core task completed unassisted) → `trying → using`
    5. **Retention** (still active at Day 14 / Day 30) → `lapse` & `churn`
    6. **Economics** (price minus delivery & acquisition cost) → outside simulation
- **Why it multiplies Upgrade #1:** Each failing stage points directly to one Bayesian funnel node and one fix instead of a vague "try again."

---

## Phase 2 — Replacing Hand-Set Simulation Numbers with Empirical Data

### 4. Empirical Survival / Hazard Calibration + Local Analytics Export Import
*(Combines Survival Calibration with V4 `expansion-ideas.md` Continuous Digital Twin v1 & `science-and-methods.md` Group B)*
- **Current state:** Daily transition probabilities in [`src/engine/simulate.ts`](src/engine/simulate.ts) (`TARGET`: `aware: 0.06`, `try: 0.055`, `adopt: 0.11`, `pay: 0.05`, `churn: 0.015`, etc.) are hand-set constants perturbed by `±0.4` log-odds. Uploaded CSV priors only initialize Day-0 states — they do not fit transition hazards.
- **Planned upgrade:**
  - **Local PostHog / Mixpanel CSV & JSON import** (zero hosting required): map an `"active"` event and test start date to automatically capture **Day-7, Day-14, and Day-30** checkpoints against the frozen prediction (removing manual logging friction).
  - **Survival & retention curve fitting:** Fit **Kaplan–Meier / Weibull / shifted-beta-geometric (sBG) or Cox proportional hazards** to uploaded longitudinal cohort logs so flattening retention curves (a true PMF signal) replace flat hand-set `TARGET` rates.
  - **Reference-class priors & Bass diffusion cross-check:** Anchor fallback rates in sourced category benchmarks (day-30 retention, freemium-to-paid, B2B pilot conversion) via Approximate Bayesian Computation (ABC) / history matching, and cross-check simulated curves against 3-parameter Bass diffusion.
  - **Distributional inputs (SHELF / PERT):** Allow uncertain founder estimates (e.g., *"weekly to monthly"*, price bands) to propagate as distributions instead of fake single points.
  - **Two-check-in Behavioral Drift Alert:** Flag drift only when observed rates fall outside the predicted interval for **two consecutive check-ins** (avoiding false alarms from fixed percentage gaps).

### 5. Conjoint / Multinomial Logit (MNL) Utility Fitting for Customer Reactions
- **Current state:** Simulated agent sensitivities (`priceSensitivity`, `trustNeed`, `need`, `engagement`) are sampled around hand-set segment centers in [`src/engine/simulate.ts`](src/engine/simulate.ts) (`SEGMENT_MIX`). Written personas surface qualitative objections but cannot calibrate numeric trade-offs.
- **Planned upgrade:** Build a **Discrete Choice Experiment (DCE) / Conjoint & Van Westendorp intake and Multinomial Logit (MNL) fitter** that feeds directly into the agent-based engine.
- **How it works:**
  - Generate compact, unbiased choice-card sets (price × trust proof × delivery surface × core feature) for 30–100 real target buyers.
  - Fit individual or segment-level part-worth utility weights:
    $$U_{ij} = \beta_{\text{price}} \cdot \text{Price}_j + \beta_{\text{trust}} \cdot \text{Trust}_j + \beta_{\text{feature}} \cdot \text{Feature}_j + \varepsilon_{ij}$$
  - Inject the measured utility coefficients directly into simulated agents so price elasticity, trust friction, and feature-preference trade-offs reflect real human choices instead of guessed sliders.

### 6. Replicated Behavioral Science Rules in the Simulation
*(Picked from V4 `ROADMAP.md` & `science-and-methods.md` Group C — gated on backtest non-regression)*
Because the engine's logistic transition is already a random-utility choice model (McFadden), three well-replicated behavioral mechanisms can replace naive linear assumptions once a wider backtest can score them:
1. **Tenure-dependent habit decay:** Currently `Habit Formation` reduces churn identically on Day 2 and Day 25. Habit studies (Lally et al. 2010: 18–254 days) show quitting hazard should decline with consecutive active tenure rather than staying flat.
2. **Complex contagion thresholds (Centola / Granovetter):** Currently word-of-mouth scales linearly from the first active neighbor. For paid or high-trust offers (money, home, health, children), peer lift should stay near zero until **2–3 trusted contacts** adopt.
3. **Intention–behavior discounting & status-quo bias:** Formally discount stated survey intent vs. observed payment/deposits (Sheeran 2002) and anchor switching friction to status-quo asymmetry (Gourville's 9× effect) rather than arbitrary guesses.

---

## Phase 3 — Data Expansion, Prospective Validation & Pooling

### 7. Prospective Forward Test + Expanded Domain-Stratified Reference Set (300–400+ Cases)
- **Prospective Forward Ledger:** Blind-code **50–100 launches happening right now**, freeze predictions with cryptographic hashes, and score them in 6–12 months to eliminate retrospective hindsight bias completely.
- **Expand [`data/reference/cases.json`](data/reference/cases.json) from 158 → 300–400+ cases:** Prioritize fixing the weakest slice — **B2B / business software** (which scored only `0.25–0.38` AUC on 20 cases in V4) — plus regional markets (e.g., Philippines / Southeast Asia) and incumbent product initiatives.
- **Richer quantitative features & calibrated ensembles:** Add publicly verifiable CAC/LTV ratios, gross margins, switching costs, and search demand; evaluate regularized ensembles (Ridge Logistic + calibrated Gradient Boosted Trees + **conformal prediction intervals** + isotonic/Platt scaling) strictly under out-of-time walk-forward splits.

### 8. Cross-Founder Hierarchical Bayesian Pooling & Bandits (Requires Shared Storage)
- **Shared storage & accounts (prerequisite):** Replace local-only run files with an opt-in server-backed `RunStore` and privacy design.
- **Hierarchical Bayesian pooling:** With explicit opt-in consent and acquisition-source tracking (separating warm friends from cold strangers so the model learns markets rather than founders' personal networks), pool frozen predictions and real test outcomes across founders to continuously sharpen category priors.
- **Thompson Sampling bandits:** Allocate live test traffic dynamically across competing offers, price points, or channels once live experiment tracking is connected.

---

## Phase 4 — Gated Experimental Research Track (Neuroforecasting)

### 9. Creative & Pitch Pre-Testing with Meta's TRIBE v2 *(Strictly Separate from Adoption Numbers)*
*(Carried forward with strict quant guardrails from V4 `research-study.md` Theory 5, `ROADMAP.md`, and `science-and-methods.md` Group D)*
- **What it is:** Meta FAIR's [TRIBE v2](https://github.com/facebookresearch/tribev2) ([paper](https://arxiv.org/abs/2605.04326)) is trained on >1,000 hours of fMRI scans from 720 subjects to predict average cortical brain responses (~20,000 cortical vertices, second-by-second) directly from **video, audio, or text stimuli** — with no scanner required.
- **Why it is worth a controlled experiment:** Peer-reviewed neuroforecasting studies showed measured brain responses in small scanned groups predicted real aggregate market outcomes *better than the same people's self-reported ratings* — including Kickstarter funding (Genevsky & Knutson 2017), anti-smoking ad call volume (Falk et al. 2012), and box-office revenue from movie trailers (Boksem & Smidts 2015).
- **The blunt truths & hard blockers:**
  1. **Scores creative media, not business fundamentals:** TRIBE v2 cannot read price vs. current spend, unit economics, switching costs, or retention loops — the factors that actually separated winners from losers in our 158-launch backtest.
  2. **Unproven two-hop jump:** Measured fMRI predicted narrow market outcomes in lab studies; *nobody has yet proven that TRIBE v2's predicted cortical responses forecast real conversion or sales.*
  3. **Polish bias risk:** Like V1's LLM personas, a media-trained brain model risks rewarding slick editing or emotional music over real product utility.
  4. **Infrastructure & license barrier:** Requires Python + GPU inference, and weights are **CC BY-NC 4.0 (non-commercial research only)** — it cannot ship inside a commercial Crucible Fish product without licensing changes or a commercially permissive equivalent.
- **How it could graduate:** Never feed TRIBE v2 into the core adoption engine. Run it strictly as an offline **A/B creative pre-tester**: score pairs of landing pages, pitch videos, or ad creatives *before* running a real A/B test, log the real winner beside it, and promote it only if it beats a cheap baseline (e.g., an LLM critic) across **≥ 50 logged real A/B tests**.

---

## Complete V1–V4 Roadmap Disposition Ledger (Every Item Considered — Picked & Not Picked)

To preserve full research continuity from `experimentalcrucible` (V1–V4) into `simulatecrucible` (V6), every single roadmap item, scientific method, expansion proposal, and architectural idea from the earlier project is accounted for below — including everything we **picked**, **already shipped in V6**, **deferred**, or **explicitly did not pick**.

### A. From `experimentalcrucible/ROADMAP.md` (Core & Product Roadmap)

| Item | Origin | Disposition | Reason / Where It Lives Now |
|---|---|---|---|
| **Forward test (50–100 live launches, freeze & score in 6–12 months)** | `ROADMAP.md` (Built/Open) | **PICKED** (Phase 3) | Eliminates retrospective hindsight bias in the 158-launch reference set. |
| **Check that founders finish a 14-day test & collect 5–10 real outcomes (Aaru-style)** | `ROADMAP.md` (Then) | **PICKED** (Phase 1) | Real human completions are the #1 bottleneck to true empirical calibration. |
| **Pool logged results across founders (with acquisition-source tags & privacy design)** | `ROADMAP.md` (Then/Later) | **PICKED** (Phase 3) | Tracks warm-friend vs. cold-stranger bias so pooling learns markets, not personal networks. |
| **300+ held-out blind-coded launches for idea check (more B2B software)** | `ROADMAP.md` (Then) | **PICKED** (Phase 3) | Fixes B2B software weakness (`0.25–0.38` AUC on 20 cases) and prevents tuning optimism. |
| **Staged 6-step real-world test** (`docs/staged-test.md`) | `ROADMAP.md` (Then) | **PICKED** (Phase 1) | Pinpoints which exact funnel transition failed instead of mixing 6 questions into one Day-14 rate. |
| **CrucibleFish as an MCP server** | `ROADMAP.md` (Later) | **SHIPPED IN V6** | Built directly into `simulatecrucible` (`src/server/`) over local Harness MCP with `$0` extra API keys. |
| **AI research help (competitor research, experiment design, separated from observed data)** | `ROADMAP.md` (Later) | **SHIPPED IN V6** | Implemented via `market-evidence.ts`, `research-tools.ts`, `experiment.ts`, and `action-plan.ts` with quote receipts & citation checks. |
| **Psychology in the simulation (tenure-dependent habit decay + complex contagion)** | `ROADMAP.md` (Later) | **PICKED** (Phase 2) | Fixes two places where flat/linear rules contradict replicated behavioral science; gated on backtest. |
| **Sourced starting numbers (reference-class forecasting + Bass diffusion cross-check)** | `ROADMAP.md` (Later) | **PICKED** (Phase 2) | Replaces hand-set `TARGET` rates with cited category benchmarks. |
| **Machine learning on pooled outcomes (calibrated classifier + hierarchical pooling)** | `ROADMAP.md` (Later) | **PICKED** (Phase 3) | Long-term accuracy engine once hundreds of prospective & founder-logged outcomes exist. |
| **Experiment tooling (landing page/waitlist builders, interview tracking, pricing tests)** | `ROADMAP.md` (Later) | **PICKED (SCOPED)** | Discrete Choice / Van Westendorp pricing & 6-stage tracking picked (Phases 1–2); full landing-page builder **NOT PICKED** (don't rebuild commodity marketing tools). |
| **Business-model-specific behaviour (B2B cycles, SaaS activation, marketplace liquidity)** | `ROADMAP.md` (Later) | **DEFERRED** | Basic 2-sided supply feedback exists (`market.ts`); deeper model-specific dynamics wait for empirical cohort data instead of more hand-set rules. |
| **More market dimensions in simulation (CAC, funding, retention, operational capacity)** | `ROADMAP.md` (Later) | **DEFERRED (PARTIAL)** | Editable CAC default picked for Phase 1 EV/VoI; moving funding/capacity into ABM waits until held-out cases prove predictive lift. |
| **Shared storage & accounts (database-backed `RunStore`)** | `ROADMAP.md` (Later) | **DEFERRED** (Phase 3) | Prerequisite for cross-founder pooling; local JSON files suffice for single-founder desktop use. |
| **TRIBE v2 brain-response pre-test for launch materials** | `ROADMAP.md` (Later) | **GATED RESEARCH** (Phase 4) | Strictly offline A/B creative pre-tester; CC BY-NC 4.0; never feeds core adoption math unless proven over ≥50 real A/B tests. |
| **Universal Brain Model (`facebookresearch/universal-brain`)** | `ROADMAP.md` (Later) | **NOT PICKED / REJECTED** | Needs real EEG/MEG/fMRI recordings founders don't have, creates biometric/PDPA/GDPR liability, and is CC BY-NC 4.0. |
| **Other AI providers (Ollama, LM Studio, OpenRouter settings inside app)** | `ROADMAP.md` (Later) | **NOT PICKED / SUPERSEDED** | V6 has no internal LLM keys — Harness handles all model/provider routing over MCP. |
| **Distributed rate limiting** | `ROADMAP.md` (Later) | **NOT PICKED / DEFERRED** | Unnecessary for a local Electron/MCP workbench; revisit only if a public hosted API launches. |

### B. From `experimentalcrucible/docs/roadmap/science-and-methods.md` (Stats, Psychology, Brain & ML)

| Item | Group | Disposition | Reason / Where It Lives Now |
|---|---|---|---|
| **Beta-Binomial posterior on real tests** | Group A | **PICKED** (Phase 1) | Expanded into full multi-step Bayesian Funnel Updating with 90% credible intervals. |
| **Sequential stopping (Bayesian stopping rule / Wald's SPRT, frozen at publish)** | Group A | **PICKED** (Phase 1) | Enables safe early-Go calls without peeking/p-hacking. |
| **Value of Information (rough `testFirst` → true EVSI)** | Group A | **PICKED** (Phase 1) | Upgraded into EV + EVSI calculator ranking tests by certainty per dollar/day. |
| **Test-size planning by statistical power** | Group A | **PICKED** (Phase 1) | Prevents underpowered tests that cannot distinguish real traction from noise. |
| **Ask for acquisition cost by default (sourced editable channel defaults)** | Status | **PICKED** (Phase 1) | Anchors Go marks in real break-even unit economics. |
| **Reference-class priors (published category retention/conversion benchmarks)** | Group B | **PICKED** (Phase 2) | Replaces generic hand-set `TARGET` defaults. |
| **Fit base rates to known curves (ABC / history matching)** | Group B | **PICKED** (Phase 2) | Calibrates ABM rates to reproduce real category retention/adoption trajectories. |
| **Bass diffusion cross-check** | Group B | **PICKED** (Phase 2) | Second-opinion 3-parameter adoption check flagging implausible simulated curves. |
| **Retention models (Kaplan–Meier, Weibull, shifted-beta-geometric, Cox hazards)** | Group B | **PICKED** (Phase 2) | Core of Empirical Survival / Hazard Calibration from real cohort logs. |
| **Distributional inputs instead of single points (SHELF / PERT)** | Group B | **PICKED** (Phase 2) | Propagates real input uncertainty (e.g., *"weekly to monthly"*) cleanly through Monte Carlo. |
| **Global sensitivity (6-path Morris screening & Sobol indices)** | Group B | **NOT PICKED / REJECTED** | 6-path Morris was built and deleted in V4 (too noisy to change what to test first); full Sobol requires thousands of runs on top of hand-set guesses. |
| **Intention–behaviour gap (Sheeran 2002; Morwitz)** | Group C | **SHIPPED (WORDING) + PICKED** | Already enforced in V6 real-world rules (`survey_intent` ≠ `observed`); formal prior discounting in Phase 2. |
| **Status-quo bias / Gourville's 9× effect (2006)** | Group C | **PICKED** (Phase 2) | Sourced baseline for switching-cost asymmetry. |
| **Habit formation (Lally et al. 2010, 18–254 days)** | Group C | **SHIPPED (WORDING) + PICKED** | Wording already warns 14–30 days ≠ habit; tenure-dependent churn decay picked for Phase 2. |
| **Complex contagion (Centola; Granovetter thresholds)** | Group C | **PICKED** (Phase 2) | High-trust/paid products require 2–3 adopting contacts rather than linear 1-neighbor spread. |
| **Fogg behaviour model (Motivation + Ability + Prompt)** | Group C | **NOT PICKED** | Redundant — Need, Onboarding Friction, and Trigger Events already capture these three levers. |
| **Jobs-to-be-done 4 forces (push, pull, anxiety, habit)** | Group C | **NOT PICKED / REJECTED** | Built and removed in V4 — only repackaged existing driver bars into another sentence without adding signal. |
| **Rogers' adoption attributes (relative advantage, compatibility, complexity)** | Group C | **DEFERRED** | Useful qualitative framing for driver weights once empirical cohort calibration is active. |
| **TRIBE v2 & Universal Brain Model** | Group D | **GATED / REJECTED** | TRIBE v2 in Phase 4 Gated Research; Universal Brain Model explicitly rejected. |
| **Hierarchical Bayesian pooling** | Group E | **PICKED** (Phase 3) | Pools cross-founder tests with shrinkage once shared storage exists. |
| **Calibrated classifier (logistic/GBDT + isotonic/Platt + conformal prediction)** | Group E | **PICKED** (Phase 3) | Evaluated strictly under out-of-time CV once reference set grows to 300–400+ cases. |
| **Thompson Sampling bandits** | Group E | **PICKED** (Phase 3) | Dynamic allocation across channels/offers during live multi-variant tests. |
| **Embedding-based semantic analog matching** | Group E | **DEFERRED** | V6 intentionally uses deterministic relevance heuristics (`relevance.ts`); revisit learned embeddings only once 300–400+ cases exist and beat deterministic matching out-of-sample. |

### C. From `experimentalcrucible/docs/roadmap/expansion-ideas.md` & `product-architecture-expansion.md`

| Item | Origin | Disposition | Reason / Where It Lives Now |
|---|---|---|---|
| **Continuous Post-Launch Digital Twin v1 (PostHog / Mixpanel CSV & JSON export import)** | Expansion #1 | **PICKED** (Phase 2) | Captures Day 7/14/30 checkpoints locally with zero hosting, fueling survival calibration. |
| **Behavioral Drift Alert (2 consecutive out-of-band check-ins)** | Expansion #1/#4 | **PICKED** (Phase 2) | Statistically cleaner than fixed percentage-gap alerts across low vs. high conversion rates. |
| **MCP Server for AI Workflows** | Expansion #2 | **SHIPPED IN V6** | Core architecture of `simulatecrucible` today. |
| **Automated Risk & Stress-Test CI/CD Pipeline on code deploys** | Expansion #3 | **NOT PICKED / FOLDED** | Code diffs don't state price, channel, or trust changes; auto-guessing inputs creates fake precision. Keep explicit human-triggered `compare_change` via MCP instead. |
| **Auto-Calibrating Cohort API / Live Webhooks** | Expansion #4 | **DEFERRED** (Phase 3) | Needs hosted server & accounts first; when built, must feed Bayesian/shrinkage updating rather than naive linear updates. |
| **Multi-Agent Competitive Sandbox** | Expansion #5 | **NOT PICKED / DEFERRED** | Simulating competitor price cuts/clones requires dozens of invented parameters with zero empirical backing. Revisit only if logged residuals show competitor moves drive forecast errors. |
| **Usage-Based Credits / Team Subscription Business Model** | Expansion Sec. 3 | **DEFERRED** | V6 runs locally on Harness (`$0` server cost); revisit only if hosted sync, pooling, or live webhooks are built. |
| **Dual Inference Cost Optimization (`gpt-4o-mini` vs `gpt-4o`)** | Expansion Sec. 3 | **SUPERSEDED IN V6** | App holds no LLM keys; model routing is handled by Harness. |
| **Draft 5-state / naive linear drift-update math** ($\phi \leftarrow \phi + \eta \cdot \text{err}$) | Expansion Sec. 4 | **NOT PICKED / REJECTED** | Mismatched the 7-state daily engine and could push rates outside `[0, 1]`; superseded by logit transitions + Beta-Binomial / log-odds shrinkage. |
| **Per-step LLM Agent Swarms (from V2 research study)** | `research-study.md` | **NOT PICKED / REJECTED** | Costly (`100 agents × 30 days × seeds`), amplifies LLM politeness drift (`42–49%`), and breaks traceability. |

---

## Quant Promotion Gate (Non-Negotiable Rule)

No roadmap upgrade graduates into production verdicts just because the math is more sophisticated. Every new model or calibration path must satisfy the discipline established in [`docs/validation-and-lineage.md`](docs/validation-and-lineage.md):

1. **Out-of-sample improvement:** Must beat the existing baseline on held-out / out-of-time **AUC** and **Brier / log-loss** (or verified prospective cohort coverage) with zero look-ahead leakage.
2. **Explicit provenance:** Every number stays labeled (`FITTED`, `OBSERVED`, `SIMULATED`, or `WRITTEN`) and is never silently blended into one opaque "success score."
3. **Immutable baselines:** Updating posteriors or calibrating scenarios always preserves the original frozen pre-test forecast for honest post-mortem scoring.
