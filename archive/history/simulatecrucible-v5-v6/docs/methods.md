# Methods: what the workbench computes

## Plain explanation

For the motivation, quant analogy, and responsible uses of synthetic buyers, see
[The quant mindset and synthetic-customer testing loop](quant-workbench.md).

The workbench plays out a fictional population under explicit rules, repeats that exercise with seeded randomness, and suggests what to test with real people. Separately, an answer-only statistical model compares coded answers with historical launches. Neither the fictional crowd nor a familiar successful example validates an idea.

See [validation and lineage](validation-and-lineage.md) for inherited results and their limitations.

## Adaptive journeys and paired comparisons

The [journey engine](../src/core/adaptive-study.ts) allocates profiles to locations by largest remainder, then samples attributes and channels using a seeded generator. At a journey step, it filters ineligible edges and multiplies each remaining weight by its applicable modifiers. The chance of taking a path is its adjusted weight divided by the sum of eligible weights. These are assumptions, not learned probabilities.

For each outcome, the share is `eligible journeys containing the event / eligible journeys`. No eligible journeys means unavailable, not zero. In RIKONA, 54 of 74 consented bookings completed a filmed clean (73.0%), while 54 of 400 eligible households (13.5%) completed a filmed clean overall. Always check which denominator each metric uses.

The [paired comparison](../src/core/synthetic-comparison.ts) reports `100 × (share B − share A)` percentage points. Its interval uses the 2.5th and 97.5th percentiles of usable paired-profile resamples from 300 draws. This is variation inside the model, not a real A/B test or a measure of causal impact.

```mermaid
flowchart TD
  A[Brief and coded answers] --> B[Hand-set behavioral rules]
  B --> C[Seeded daily population simulation]
  C --> D[Active-share ranges and rule-based action]
  A --> E[Answer-only ridge logistic model]
  E --> F[Reference-class score and historical record]
  A --> G[Heuristic reference relevance]
  G --> H[Direct / adjacent / structural examples]
  D --> I[Plan a real test]
  F --> I
  H --> I
  J[Written personas and commentary] -. illustration, not observations .-> I
```

## 1. Agent-based stochastic finite-state simulation

[simulate.ts](../src/engine/simulate.ts) implements individual profiles, a contact network, and daily stochastic transitions. Agents are records following rules, not independent language models deciding each day. The default service settings are **12 seeds, 400 profiles, 30 days**; supported settings differ from older documentation's 100-profile examples ([service.ts](../src/core/service.ts)).

```mermaid
stateDiagram-v2
  unaware --> heard: aware
  heard --> trying: try
  trying --> using: adopt
  trying --> stopped: dropTrial
  using --> paying: pay
  using --> stopped: lapse
  paying --> stopped: churn
  stopped --> left: leave
  stopped --> trying: winback
```

`left` has no outgoing move. A daily step reads the previous state population and writes the next; outgoing moves use the implementation's ordered cumulative draw, allowing at most one move per profile per day. These are not independently sampled simultaneous events. Active means **using + paying**, divided by all profiles; `reachedConversion` instead divides by profiles no longer unaware.

### Four hand-set groups

| Group | Default share | Interpretation of hand-set traits |
|---|---:|---|
| Core Urban | 30% | Moderate need, sensitivity, trust and engagement |
| Power User | 20% | Higher need and engagement, lower price sensitivity |
| Budget | 25% | Higher price sensitivity |
| Late Majority | 25% | Higher trust need, lower engagement and connectedness |

The mix and trait centers are `SEGMENT_MIX`, not fitted population estimates. Generated traits vary around those centers. Customer priors can alter initialization; they do not establish that these generic groups represent a market. The separate five-archetype **written persona** plan in [personas.ts](../src/core/personas.ts) is not this four-group engine population.

### Log-odds effects, not causal estimates

The engine combines baseline log-odds with profile, driver, market and peer terms, then applies the sigmoid `1 / (1 + exp(-x))`; the transition draw uses `0.95 * sigmoid(x)`. See [simulate.ts](../src/engine/simulate.ts), [drivers.ts](../src/engine/drivers.ts), [market.ts](../src/engine/market.ts) and [rng.ts](../src/engine/rng.ts). Baseline daily targets include awareness 0.06, trial 0.055, adoption 0.11, payment 0.05 and churn 0.015. They are hand-set, not estimated customer hazards.

Driver removal and scenario comparisons answer **what changes inside these rules**, not what an intervention would cause in the real world. A graph or a log-odds coefficient does not establish causality.

## 2. Seeds and distinct uncertainty calculations

`seedFor(base, i) = (base + i * 7919) >>> 0`. Reusing the same seed schedule for a baseline and a changed assumption pairs random draws, reducing noise in their difference; it does not remove model error. The ensemble's end-horizon P10/P50/P90 are quantiles of active share across configured seeds, not a validated coverage guarantee.

| Calculation | Actual implementation | What it does not cover |
|---|---|---|
| Main ensemble | Configured profiles and seeds; daily and final P10/P50/P90 | Wrong assumptions, market representativeness |
| Reduced-profile Monte Carlo | [quant.ts](../src/quant/quant.ts): default **40 draws**, generator seed **20261216**; each uses **3 seeds**, at most **100 profiles**, `quick: true`; samples each ensemble's final P50 | Does not perturb hand-set rates; not 40 full-size production ensembles |
| Assumption range | [simulate.ts](../src/engine/simulate.ts): **24 redraws**, each transition shifted within **±0.4 log-odds**, separately seeded simulations | Margin itself is judgment, not an estimated confidence interval |
| Reference-score bootstrap | [quant.ts](../src/quant/quant.ts): **200 attempted refits**, seed **20261216**, case sampling with replacement; skips single-class resamples; low/high are indexed **5th/95th percentiles** | Coding errors, selection bias, hindsight and real-market success probability |

Monte Carlo also reports fractions above 5% and 15% active share. These are frequencies under the simulation, not probabilities of startup success. Quick runs skip assumption redraws and rate swings. The bootstrap's central `p` is a full-data refit prediction, not the median of bootstrap predictions.

## 3. Answer-only reference model

[reference.ts](../src/engine/reference.ts) defines the actual ordered feature vector below. [calibrate.ts](../src/quant/calibrate.ts) fits standardized ridge logistic regression with **lambda = 5**, penalizing slopes, not the intercept. Prediction is the sigmoid of intercept plus weighted standardized features. The shipped [reference-model.json](../src/engine/reference-model.json) supplies weights, means, standard deviations and verdict cuts **0.4 / 0.6**.

| Position | Feature | Coding |
|---:|---|---|
| 1 | pain | low −1, medium 0, high 1 |
| 2 | unitEconomics | thin −1, unknown 0, good 1 |
| 3 | subsidy | Boolean 0/1 |
| 4 | competition=strong | Indicator |
| 5–7 | buyer=smb, enterprise, developer | Three indicators; consumer is all zero |
| 8 | frequency | rarely 0, monthly 1, weekly 2, daily 3 |
| 9 | free | Boolean 0/1 |
| 10–11 | channel=paid, sales | Two indicators |

The model does **not** use simulated active share, description text, switching effort, regulation, trust kinds, amount charged or supply as predictor features. Those may matter elsewhere. Its score is relative to the selected reference class, not a calibrated chance that an arbitrary business succeeds. The bootstrap refits and shipped-model verdict are related computations, not interchangeable artifacts.

[PCA in validation.ts](../src/quant/validation.ts) standardizes answer vectors and projects them onto two principal components for a map. **PCA is display, not a predictor input**; map proximity is not validation.

## 4. Relevant examples, personas and answer guardrails

[quant.ts](../src/quant/quant.ts) computes a weighted coded-answer mismatch, while [relevance.ts](../src/quant/relevance.ts) uses literal category groups and token overlap for job/problem and identity fields. Direct matches require complete identity metadata, matching recognized category, job overlap and compatible buyer; adjacent/structural labels weaken the comparison. This is a deterministic relevance heuristic, **not learned embeddings or an ML semantic search model**. An outcome-source URL being present is not independent verification.

[Personas](../src/core/personas.ts) validates written stories and summarizes their actions. These summaries describe fiction, not observed customers. Agreement with the rules is a consistency check, not independent corroboration.

[facts.ts](../src/core/facts.ts) builds facts with IDs and stored-field provenance, retrieves by keywords and checks cited IDs and numeric strings. `checkAnswer` requires valid citations, checks non-exempt numbers against cited text, and requires advice labeling. Whole integers 0–10 and customer identifiers are exempt; percent signs are stripped for matching. **It does not check semantic entailment, units, denominator correctness, negation or whether the source itself is true.** A checked answer can still misinterpret a cited fact.

## 5. Telemetry helpers are not persisted behavioral validation

[workbench.ts](../src/engine/workbench.ts) exports `buildBehaviorTelemetry` and `buildFrozenExperimentRecord`. These helpers are **not wired into production run persistence**. A `frozen: true` object from this helper is not the append-only historical replay store described in [validation and lineage](validation-and-lineage.md).

The previous proxy fields were replaced by explicitly counted representative-seed metrics:

- First-entry active and paying cohorts track the same profile identities from a checkpoint to the requested available horizon. They allow return, not uninterrupted retention.
- Payer churn counts paying-to-stopped events only among profiles first paying before the horizon, with explicit numerator/denominator.
- Ever-tried/used/paid counts include initial states and describe only the representative seed, not ensemble confidence intervals.
- Repeat use is unavailable without session events. State shares are labeled ensemble means rather than artificial quantile bands.

Persisted plans now use `experiment_plan`, `experiment_observe`, and
`experiment_summary`: frozen baseline snapshots, explicit populations/definitions,
directional decision thresholds and separate source-linked observed counts.
Support resolution, booking, escalation and unsafe-answer metrics have no simulated
prediction in the current state engine. Threshold decisions are descriptive,
not statistical significance or demonstrated predictive validation.

## 6. Implemented versus exposed versus planned

| Capability | Implemented method | Exposed workflow / status |
|---|---|---|
| Rules, ranges, reference score, analogs | Engine and quant functions above | Run creation through [service.ts](../src/core/service.ts) and [tools.ts](../src/server/tools.ts) |
| Confirmed market research and linked scenarios | [market-evidence.ts](../src/core/market-evidence.ts) | [market-tools.ts](../src/server/market-tools.ts); supplied-text quote checks, not an autonomous crawler |
| Frozen historical replay | [quant/replay.ts](../src/quant/replay.ts) | [replay-tools.ts](../src/server/replay-tools.ts); explicit freeze/reveal/report operations |
| Report-based second simulation | [scenario.ts](../src/core/scenario.ts), source-linked mappings and optional observed joint-cell priors | `evidence_scenario_prepare/run`; reuses saved intake and selects a linked child; no rate fitting |
| Precommitted real experiments | [experiment.ts](../src/core/experiment.ts), frozen plan and separate observations | `experiment_plan/observe/summary`; descriptive directional thresholds, not scientific validation |
| Expanded behavior telemetry / frozen experiment helper | `engine/workbench.ts` pure builders | Not wired to persisted run/API contract |
| Prospective behavioral accuracy, valid churn/retention calibration | Not established by the inspected implementation | Requires dated predictions, matched observed cohorts and external validation; not a delivered benchmark |

For evidence handling and approval boundaries also read [market and replay](market-and-replay.md), [real-world evidence](realworld.md) and [evidence matching](evidence-matching.md).

