# Crucible Fish research archive

This page keeps the current platform's short README connected to the earlier
CrucibleFish research without duplicating that archive into the product guide.

## Version lineage

The current project is **V6 Crucible Fish**: a local desktop research platform
driven from Harness chat. It builds on the earlier experiments, but it is not a
claim that every earlier feature or model is still active.

| Version | What we learned | What carried forward |
|---|---|---|
| **V1** | AI-written customers repeatedly converged toward the model's own priors, so realistic stories were not independent market evidence | Customer stories remain optional illustrations, never a verdict |
| **V2** | AI deciding every customer's daily move was expensive, difficult to test and still biased by the language model | Numeric results stay in the local seeded engine; the Harness handles language and orchestration |
| **V3** | Evidence-grounded personas and surveys could not overcome sparse or missing historical evidence | Source-linked evidence, explicit gaps and approval boundaries |
| **V4** | A fast, inspectable rules engine made reproducibility, backtests and assumption comparisons possible | Seeded simulation, fixed rules, sensitivity, historical reference checks and real-test planning |
| **V5 direction** | The workbench was reorganized around adaptive customer studies, source separation and a local desktop instrument panel | The current adaptive study, Harness workflow and evidence-separated workspace |
| **V6** | Per-run geography, populations, metrics, special requests and completion gates make each study reviewable without pretending it is universal | Crucible Fish as the current platform architecture |

The earlier research archive says there was no formal V5 release in the old
repository: V4 was changed in place. This repository uses **V6** as the product
milestone for the adaptive desktop platform, while preserving that historical
distinction.

## Theories tested (V1 → V4 → V6)

Each version tested a distinct bet about where useful signal comes from. Most failed in their original form, and those failures directly shaped V6:

1. **Theory 1 — AI-written customers (V1):** Bet that an LLM writing 100 customer stories (Day 1 / 14 / 30) would reveal market reaction. **Result:** Auditing 7 very different V1 runs (appliance firm, cleaning marketplace, pet app, etc.) showed **6 of 7** landed in **42%–49% Day-14 active** with 36–56/100 paying regardless of the idea—reproducing model priors instead of reading the brief. **Carried forward:** keep AI-written stories strictly out of adoption math; label them `WRITTEN` for interview questions and failure hypotheses only.
2. **Theory 2 — AI deciding each customer's day (V2):** Bet that per-step LLM decisions inside a daily engine would combine structure with nuance. **Result:** Required `customers × days` LLM calls, proved too slow/expensive to run against a real provider, and memory/reflection never changed decisions. **Carried forward:** keep all simulation math deterministic and local; drop per-step LLM calls.
3. **Theory 3 — Evidence-grounded personas and surveys (V3):** Bet that quoted web evidence + AI surveys would predict launches. **Result:** Hard evidence gates blocked live runs; a 10-launch backtest returned "Not enough signal" on all 10 and tied the 5/10 "always fail" baseline because abstaining was scored as a fail. **Carried forward:** freeze predictions before outcomes, report abstention/coverage separately, and never silently convert missing data into a negative prediction.
4. **Theory 4 — Deterministic rules + bounded AI + offline 158-launch calibration (V4):** Bet that a fast local rule engine gives repeatable sensitivity checks while a separate statistical model calibrated on real launches ranks structural inputs. **Result:** Validated across 7 empirical experiments below—rules alone stayed at chance (AUC 0.48), while the answer-only ridge logistic model beat the base rate (AUC 0.67, Brier 0.232 vs 0.250). **Carried forward:** forms the quantitative backbone of V6, paired with adaptive per-idea DAG journeys and Harness MCP orchestration.
5. **Theory 5 (unbuilt roadmap note) — Neuroforecasting / predicted brain responses:** Investigated as a pitch-level signal (e.g., TRIBE v2), but not built because pitch polish cannot see price, unit economics, or habit—risking the same trap as Theory 1.

## Empirical experiments & test results (from `experimentalcrucible`)

Seven experiments plus a hidden-data accuracy test drove the transition from early V4 to V6:

| Experiment | What was tested | Key measurement | What changed because of it |
|---|---|---|---|
| **Exp 1: Does the idea even matter?** | Ran a pet-care app, an absurd "$400/mo fax repair for teenagers," and two capitalization renames | Fax idea scored **25%** vs pet app **26%**; renaming moved P50 by **5 pts** (name was in the RNG seed) | Fixed shared seeds, wired structured **Market inputs** to drive math (fax dropped to **4% TRIM**, 14-pt gap), made text/ontology non-causal, and compared conversions among reached profiles |
| **Exp 2: AI review calibration (5 rounds)** | Tested 6 ideas (strong → unsafe) on bounded AI transition nudges | Round 1 inflated every idea **+16 to +26 pts** and ranked weak MealMoji #1; by Round 5 (max 3 edits/segment + `ALREADY_COUNTED` guard + concrete-mitigation rule), effects ordered cleanly (**ShiftPal +6–7**, **TutorLoop +4**, **FixFinder +2**, **KidRide 0**, **PetRock −4**, **MealMoji −5 to −7**) | Bounded AI changes, prevented double-counting market inputs, and kept the baseline rules result primary |
| **Exp 3: 34-launch SEA backtest** | Frozen pre-launch coding on 34 real SEA apps (17 scaled, 17 failed) | **8/18** directional calls right (**44%**), **AUC 0.42** (chance = 0.50); 30 free consumer apps collapsed into 9 identical outputs (Tokopedia = JD.ID) | Stopped treating rules verdicts as success predictions; added missing structural inputs (competition, unit economics, regulation, subsidy) |
| **Exp 4: Real difference vs noise** | Seed-by-seed paired comparisons across identical RNG seeds | Small 1–2 pt gaps often flipped direction across seeds | Added explicit paired-seed noise labels (*Consistent*, *Seeds disagree*, *No real change* < 1 pt) |
| **Exp 5: In-app result logging (retired)** | Browser loop to publish, freeze, log founder results, and auto-recalibrate | No real founder outcomes were logged; removed Dec 13, 2026 | Moved calibration offline (Exp 6–7) and later added V6's explicit `experiment_plan` / `experiment_observe` and `/runcrucible realworld` evidence protocols |
| **Hidden-data accuracy test** | Uploaded Day-14 synthetic Stripe/usage exports and hid Days 15–30 | Ranked strong/middling/weak versions right **100%** of the time, but Day-30 forecast missed by **8.6 pts** vs **4.7 pts** naive baseline (built-in rates pulled trajectories back) | Treated customer data as directional ranking rather than point forecasting; fixed row-order determinism bugs |
| **Exp 6: 158-launch calibration** | Blind-coded 158 launches (82 scaled, 76 failed), 5-fold CV × 20 repeats | Simulation alone stayed at chance (**AUC 0.48**, 90% CI 0.41–0.56); simulation + inputs hit **AUC 0.66** but **Brier 0.250** (tied always-50% baseline) | Proved the rules simulation should not feed the statistical classifier |
| **Exp 7: Answer-only ML Idea Check** | Dropped simulation output; fitted L2-regularized ridge logistic regression on 11 ordered market answers | Held-out **AUC 0.67** (90% CI 0.60–0.74), **Brier 0.232** beating **0.250** baseline; held-out scaling: Promising **39/61 (64%)**, Toss-up **27/46 (59%)**, Weak **16/51 (31%)**; weak on B2B SaaS (**AUC 0.25**, 20 cases) | Shipped as the separate `FITTED` Idea Check—explicitly disclosed as optimistic because model variants were compared on the same 158 cases |

## Efficiency & architecture evolution (V1 → V4 → V6)

| Dimension | V1–V3 (early prototypes) | V4 (`experimentalcrucible`) | V6 (`Crucible Fish` — current) |
|---|---|---|---|
| **Simulation runtime & scale** | Minutes per run; V2 per-step LLM (`customers × days`) was too slow/costly to run live | Browser rules engine ran 100–400 profiles in milliseconds | Local seeded rules + O(N) adaptive DAG engine runs **400 to 50,000 profiles** (25,000 profiles × 12 seeds in **< 1 second**) |
| **API keys & token cost** | Required direct provider keys and heavy per-customer LLM calls | Required OpenAI / Firecrawl server keys (e.g., 48 calls for 6-idea calibration) | **$0 extra API keys inside the app** — rides on Harness over MCP for language, web/PDF research, and synthesis |
| **Intake & workflow** | Fixed rigid forms or blocking web-evidence gates | Structured V4 market + idea-check questionnaire | **ChatGPT-style one-go prompting** + hybrid V4 structured intake + `websiteUrl` prefill + idea-specific `adaptiveHints` |
| **Grounding & honesty** | Unchecked narrative prose; V1 drifted to 42–49% active regardless of idea | Source provenance tags + 158-case held-out caveats + SmokeCircle regulated-goods warning | Automated **fact-ID citation enforcement** (drops uncited audit/plan items, rejects ungrounded Q&A numbers), exact-quote retrieval receipts, `run_completion` gates, and compact deterministic bundled demos (~381 KB hydrating 25,000 profiles) |

## Research principles

These principles are the bridge between the old work and V6:

1. **Rules set the numbers.** Language models may extract, explain, research and
   write scenarios, but they do not freely invent plotted values or customer
   outcomes.
2. **A simulation is a hypothesis generator.** Repeated synthetic profiles are
   useful for inspecting assumptions and stress-testing software. They are not
   interviews, a survey sample or observed demand.
3. **Freeze before observing.** Keep the saved baseline and later real-world
   evidence separate. An approved evidence-informed scenario is linked; the
   original prediction remains unchanged.
4. **Compare like with like.** Align geography, population, dates, definitions,
   horizons and eligible denominators before comparing two numbers.
5. **Abstain when evidence is missing.** An explicit unsupported or unavailable
   result is better than an unrelated analog, an invented date or a fabricated
   metric.
6. **Real observations come before model complexity.** More parameters, agents or
   attractive charts do not establish accuracy. Improve the evaluation set and
   real-test loop before adding complexity.
7. **Advice is not evidence.** The Audit and Action plan can recommend what to do;
   they must label advice and cite the stored facts that motivated it.

## What the earlier archive contains

The earlier `experimentalcrucible` project is a separate checkout. These paths are relative to that project, not included in this repository:

| Topic | Archive document |
|---|---|
| Plain-language system behavior and formulas | `docs/how-it-works.md` |
| Full version history, theories and experiments | `docs/research-study.md` |
| Experiment-by-experiment findings | `docs/experiments.md` |
| Algorithms, psychology ideas and future methods | `docs/roadmap/science-and-methods.md` |
| Product and technical roadmap | `ROADMAP.md` |
| Product requirements and design principles | `cruciblefish_final_solution_requirements_design_system.md` |
| Technical/API/configuration reference | `docs/reference.md` |
| Known limits and removed features | `docs/limitations.md` |
| First real-world test checklist | `docs/first-real-test.md` |
| Historical case coding and backtest rules | `backtest/README.md` and `backtest/CODING.md` |

The current repository's implementation-specific documentation is the authority
for V6 behavior. The external archive is historical context and a research record;
its older numbers, screens, routes and feature claims must not be assumed to be
active in this project.

## Methods that are active in V6

The V6 implementation currently uses:

- Seeded finite-state and adaptive journey simulation
- Profile-level stochastic transitions with explicit weights and denominators
- Seeded repeats and Monte Carlo variation checks
- Hand-set log-odds effects and sigmoid transition probabilities in the rules engine
- Ridge logistic regression for the historical idea check
- Bootstrap refitting and PCA for historical sensitivity and display
- Deterministic weighted matching for direct, adjacent and structural analogs
- Source-linked evidence, explicit approvals and frozen linked scenarios
- Harness language orchestration with fact IDs and answer checks

The following are **research directions or archive material**, not silently active
V6 features: neural-network buyer prediction, reinforcement learning, learned
embeddings for analog selection, automatic self-training, Bass diffusion fitting,
survival calibration, Bayesian pooling of founder outcomes, bandits and brain-model
signals. See [Methods](methods.md) and [PLAN.md](../PLAN.md) for the current
implementation boundary and roadmap.

## Why the archive matters

The project changed direction because earlier versions showed that a more vivid
simulation can be less trustworthy. V6 therefore keeps the useful quant-style
discipline—explicit assumptions, reproducible baselines, sensitivity checks,
frozen comparisons and backtests—while keeping the claims narrow:

> Simulate to decide what to investigate. Use the market to decide what to believe.
