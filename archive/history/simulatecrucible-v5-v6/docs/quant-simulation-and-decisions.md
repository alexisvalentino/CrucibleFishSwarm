# Quant Simulation, Decision Gates & Blunt Truths

[Back to Crucible Fish](../README.md) · [Models and math](methods.md) · [Quant mindset](quant-workbench.md) · [Future roadmap](../ROADMAP.md)

A real quant does not try to turn a pre-launch business idea into a crystal ball. Quants beat a 50/50 coin flip by **separating calibrated historical odds from behavioral simulation, eliminating bias and look-ahead leakage, stress-testing fragile assumptions, and updating probabilities with real-world data.**

This document explains how Crucible Fish runs simulations across its algorithms, models, and datasets, how it models customer reactions, how to decide whether an idea is worth pursuing, and the blunt statistical limits of pre-launch forecasting.

---

## 1. Is it already better than a 50/50 coin flip?

Yes — on real held-out historical launches, the predictive model measurably beats chance.

From [`src/engine/reference-model.json`](../src/engine/reference-model.json) (trained on **158 real historical launches** in [`data/reference/cases.json`](../data/reference/cases.json): 82 positive, 76 negative):

- **Held-out AUC:** **`0.671`** (90% bootstrap CI: `0.604–0.739`, vs. a coin flip's `0.500`)
- **Held-out Brier score:** **`0.232`** (vs. `0.250` for naive base-rate guessing — lower is better)
- **Actual held-out outcomes by verdict band:**
  - **Weak (`p < 40%`):** **16 / 51 (31%)** scaled
  - **Toss-up (`40%–60%`):** **27 / 46 (59%)** scaled
  - **Promising (`p ≥ 60%`):** **39 / 61 (64%)** scaled

### The blunt truths behind this architecture

Backtesting inside this project established two hard boundaries that shape everything in the engine:

1. **Hand-set simulation rules scored at chance on real launches (`AUC ~0.48`).** That is why the historical probability score reads *only* the fitted reference model — never the raw agent-based simulation ([`src/engine/reference.ts`](../src/engine/reference.ts)).
2. **LLM-written customer personas drift to ~42–49% active regardless of the idea.** Earlier checks proved language models generate polite, middle-of-the-road adoption numbers even for weak concepts ([`src/core/personas.ts`](../src/core/personas.ts)). Personas are valuable for surfacing objections and interview questions, never for setting probabilities.

Because no single method does everything well, Crucible Fish separates the system into **four distinct layers**, each restricted to the exact job it is mathematically valid for.

---

## 2. How the simulations & algorithms work together (the 4 Quant Layers)

### Layer A — The "Outside View": Historical Predictive Model (Base Rates & Odds)

Instead of guessing whether an idea will scale, this layer benchmarks its structured economics and market inputs against real historical launches:

- **Algorithm:** **L2-regularized (Ridge) Logistic Regression** solved via Newton's method on standardized features (`lambda = 5`) in [`src/quant/calibrate.ts`](../src/quant/calibrate.ts).
- **Validation discipline:**
  - **20× repeated 5-fold stratified cross-validation** ([`src/quant/calibrate.ts`](../src/quant/calibrate.ts)).
  - **Out-of-time backtesting:** trains on launches before 2017, 2019, and 2021, and tests strictly on future years ([`src/quant/validation.ts`](../src/quant/validation.ts)).
  - **200-draw bootstrap confidence intervals** covering sampling noise across the 158 cases ([`src/quant/quant.ts`](../src/quant/quant.ts)).
  - **Leakage-proof Historical Replay** ([`src/quant/replay.ts`](../src/quant/replay.ts)): enforces strict date cutoffs (`outcomeKnownAt <= target.cutoff`), excludes same-company groups, cryptographically hashes frozen snapshots, and abstains whenever fewer than 20 eligible historical cases exist — the same anti-lookahead discipline used on quantitative research desks.
- **What actually moves the odds** (fitted standardized weights in [`src/engine/reference-model.json`](../src/engine/reference-model.json)):
  - **Strongest positive weights:** Unit economics covering cost (`+0.601`), Urgent/costly pain (`+0.542`), Clear paid acquisition (`+0.358`), Free entry (`+0.169`).
  - **Strongest negative weights:** Subsidy/discount dependence (`-0.333`), Strong existing competition (`-0.149`), High usage frequency alone without strong retention (`-0.114`).
- **Nearest Analogs & 2D PCA Map:** Ranks the closest past launches using weighted feature distance + deterministic semantic relevance (`direct`, `adjacent`, `structural`) in [`src/quant/quant.ts`](../src/quant/quant.ts) and [`src/quant/relevance.ts`](../src/quant/relevance.ts), and projects the idea onto a **2D PCA map** for visual inspection ([`src/quant/validation.ts`](../src/quant/validation.ts)).

---

### Layer B — The "Inside View": Agent-Based Customer & Social Network Simulation

This layer simulates **how customers react day-by-day over 7–30 days** and exposes *which specific mechanism breaks*:

- **Population:** 10–400 synthetic customer profiles across 4 behavioral segments (*Core Urban 30%*, *Power User 20%*, *Budget 25%*, *Late Majority 25%*), or initialized directly from real customer CSV joint distributions (`CohortPriors`) in [`src/engine/simulate.ts`](../src/engine/simulate.ts).
- **Five continuous customer traits:** `need`, `priceSensitivity`, `trustNeed`, `connectedness`, and `engagement`.
- **Daily finite-state machine:**
  `unaware → heard → trying → using → paying → stopped → left` (plus `winback`), including free-trial gating and optional **two-sided marketplace supply feedback** (`stepSupply` in [`src/engine/market.ts`](../src/engine/market.ts)).
- **Daily transition rule** ([`src/engine/simulate.ts`](../src/engine/simulate.ts)):

  $$P(\text{transition}) = 0.95 \times \sigma\!\Big(\text{BaseLogit} + \sum \text{Drivers}(p) + \text{MarketOffsets} + \text{SupplyOffsets} + \text{WordOfMouth}\Big)$$

  - **15 Behavioral Drivers** ([`src/engine/drivers.ts`](../src/engine/drivers.ts)): *Workaround Gap*, *Onboarding Friction*, *Price Friction*, *Social Contagion*, *Trust Blocker*, *Switching Cost*, *Core Value*, *Channel Reach*, *Habit Formation*, *Trigger Events*, *Competitor Pressure*, *Support Load*, *Feature Depth*, *Referral Incentive*, and *Segment Fit Gap*.
  - **Small-World Social Network** ([`src/engine/simulate.ts`](../src/engine/simulate.ts)): Each customer connects to 4 local ring neighbors + 2 random long-range peers. Active neighbors boost awareness and trials (`+2.5` / `+1.5` log-odds); stopped/churned neighbors spread friction (`-1.5` trial, `+1.0` churn).

---

### Layer C — Quant Variance Reduction, Attribution & Stress Testing

To separate genuine structural sensitivity from random simulation noise, the engine applies five quantitative controls:

1. **Common Random Numbers (CRN) / Seed-Paired Counterfactuals** ([`src/engine/whatif.ts`](../src/engine/whatif.ts), [`src/engine/simulate.ts`](../src/engine/simulate.ts)): Every profile draws exactly one deterministic random number per day (`mulberry32`). When testing a price change, channel swap, or driver attribution (zeroing out one driver at a time), the *exact same customers, network, and random draws* are replayed so the delta isolates the intervention rather than luck.
2. **Monte Carlo Seed Distribution** ([`src/quant/quant.ts`](../src/quant/quant.ts)): 40 seeded reruns producing P10 / P50 / P90 and simulated frequencies above 5% and 15% active share.
3. **Parameter Uncertainty Stress Test (`assumptionRange`)** ([`src/engine/simulate.ts`](../src/engine/simulate.ts)): Re-runs 24 times while randomly shifting *every* hand-set daily transition rate by `±0.4` log-odds (`×0.67` to `×1.5` odds) to test whether the verdict survives wrong rate assumptions.
4. **One-at-a-Time Tornado Sensitivity (`rateSwing`)** ([`src/engine/simulate.ts`](../src/engine/simulate.ts)): Perturbs each transition rate individually down and up on identical seeds to expose which single assumption the verdict leans on most.
5. **Sampling-Noise De-Biasing (`bandWidth`)** ([`src/engine/simulate.ts`](../src/engine/simulate.ts)): Subtracts binomial profile-count noise $\sqrt{p(1-p)/n}$ from the P10–P90 spread so small profile counts do not masquerade as structural uncertainty.

---

### Layer D — Customer Reaction Diagnostics + Real-World Feedback Loop

- **Why customers react the way they do:**
  - Deterministic per-customer path logs ([`src/engine/customers.ts`](../src/engine/customers.ts)) trace individual profiles, their 6 contacts, and which traits or peer signals pushed each move.
  - Structured persona and traction studies ([`src/core/personas.ts`](../src/core/personas.ts), [`src/core/traction.ts`](../src/core/traction.ts)) surface qualitative objections, churn triggers, and channel journeys — **explicitly audited against the rules engine via `crowdVsRules`** so AI optimism bias cannot hijack the decision.
- **Closing the loop with real humans:**
  - **Source-grounded market inputs** ([`src/core/market-evidence.ts`](../src/core/market-evidence.ts), [`src/engine/evidence.ts`](../src/engine/evidence.ts)): anchors `currentSpend`, `frequency`, and `trustRisk` to exact verbatim quotes and retrieval receipts (selecting the median quoted price instead of silently averaging conflicting sources).
  - **Frozen predictions & precommitted experiments** ([`src/core/experiment.ts`](../src/core/experiment.ts), [`src/core/realworld.ts`](../src/core/realworld.ts)): freezes the model forecast *before* real-world testing, locks metric/population denominators, and evaluates observed outcomes against precommitted pass/revise/stop marks.
  - **Empirical Bayes Track-Record Recalibration** ([`src/engine/track-record.ts`](../src/engine/track-record.ts)): records real test results vs. frozen predictions (`bias`, `meanError`, 80%-interval `hitRate`). Once `n ≥ 30` real tests accumulate, it applies a shrinkage-weighted log-odds correction:

    $$\text{shift} = \overline{\Delta \text{logit}} \times \frac{n}{n + 30}$$

---

## 3. How to decide if an idea is GOOD or NOT (the 4-Gate Quant Decision Framework)

Never decide from one headline number. Decide using **four sequential gates**, the way a quantitative investment committee approves a bet:

| Gate | Question Asked | Code Source | What makes an idea "Good" vs. "Kill / Fix" |
| :--- | :--- | :--- | :--- |
| **1. Outside-View Odds** | Do ideas with these economics and pain actually scale historically? | [`src/engine/reference.ts`](../src/engine/reference.ts) | **Promising (`p ≥ 60%`)** with no single **Label Hinge** that easily flips it to *Weak*. If `p < 40%` (thin margins, mild pain, strong incumbent, subsidy-dependent), redesign the business model before building. |
| **2. Inside-View Mechanics** | Given price, trust, switching, and channel, do customers adopt and stick? | [`src/engine/simulate.ts`](../src/engine/simulate.ts) | **`PROTOTYPE`**: Day-30 `P50 ≥ 25%` AND de-biased P10–P90 band `≤ 16 pts`.<br>**`TEST FIRST`**: Band `> 16 pts` (too uncertain).<br>**`TRIM`**: `P50 < 10%` (even if slowly rising).<br>**`WAIT BEFORE PIVOT`**: `10–25%` and climbing (`> +2.8 pts/wk`).<br>**`HOLD`**: Moderate plateau; fix the #1 negative driver first. |
| **3. Assumption Fragility** | Does the verdict survive if our hand-set rates are wrong by `±50%` odds? | `assumptionRange` & `rateSwing` in [`src/engine/simulate.ts`](../src/engine/simulate.ts) | If perturbed draws hold the same verdict, the call is robust. If one rate (e.g., `try` or `pay`) flips `PROTOTYPE → TRIM`, **that single assumption is your exact next real-world test.** |
| **4. Expected Value & Precommitted Real Test** | Is the payoff asymmetric, and do real humans confirm the #1 risk? | [`src/core/experiment.ts`](../src/core/experiment.ts) | Precommit `minSample`, `goAtRate`, and `stopBelowRate` *before* launching a cheap test (smoke test, landing page, deposit/LOI, manual concierge pilot). Observed human behavior always overrides synthetic assumptions. |

---

## 4. The Blunt Quant Truth: Why it is `0.671` AUC (not `0.95`) — and how quants push accuracy higher

**No algorithm on Earth can predict a brand-new startup with 90%+ accuracy from a pitch alone.** Execution quality, creative messaging, founder distribution edge, and unobserved local demand are not contained in pre-launch inputs. Even top venture firms do not achieve 90% pre-launch accuracy.

Real quants move far beyond `0.671` AUC not by overfitting a pre-launch pitch, but by upgrading **how real micro-evidence updates the model** and **how decisions are sized**:

1. **Bayesian Updating with Early Micro-Data (Biggest accuracy jump):** Use Beta-Binomial / Dirichlet-Multinomial updating on real funnel steps (landing-page CTR, sign-ups, Day-7 retention, deposits). Even **30–50 real prospects** collapse uncertainty far faster than waiting for 30 completed launches.
2. **Fit ABM Transition Rates from Real Cohort / Survival Data:** Replace hand-set daily constants (`TARGET`: `aware: 0.06`, `try: 0.055`, `pay: 0.05`, `churn: 0.015`, etc.) with discrete-time survival / Cox proportional hazards or hierarchical logistic regression fitted to real product funnel logs and sourced category benchmarks.
3. **Conjoint / Discrete Choice Experiments (DCE) for Real Customer Reactions:** Pair simulated agents with a 30–100 user Discrete Choice / Van Westendorp pricing study, fit a **Multinomial Logit (MNL)** utility model ($U = \beta_{\text{price}}\cdot\text{Price} + \beta_{\text{trust}}\cdot\text{Trust} + \beta_{\text{feature}}\cdot\text{Feature}$), and plug measured human trade-offs directly into agent sensitivity.
4. **Richer Reference Dataset & Quantitative Features:** Expand beyond 158 launches and 11 coded answers to include region/domain-matched launches and hard quantitative signals (CAC/LTV ratio, gross margin %, switching cost in hours/currency, verified search demand), evaluated strictly under out-of-time CV and proper scoring rules (Brier / log-loss).
5. **Expected Value (EV) & Kelly-Style Portfolio Sizing Instead of Binary "Good / Bad":** Compute $\text{EV} = P(\text{win}) \times \text{Upside} - (1 - P(\text{win})) \times \text{Cost of Test}$. A **35%** idea that costs **$500 and 1 week** to test for a **$500k upside** is a mathematical **YES to test**; a **65%** idea requiring **$200k upfront** with thin margins is a **NO**.

See [ROADMAP.md](../ROADMAP.md) for the concrete future development plan to build these quant upgrades directly into Crucible Fish.
