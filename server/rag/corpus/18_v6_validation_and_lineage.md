# Validation, provenance and V6 lineage

## Evidence boundary

V6 is a product milestone, not a new accuracy benchmark. Historical results below are inherited, not independent prospective validation. See [methods](methods.md) for current calculations.

## 1. Source register

The [research archive](research-archive.md) identifies the earlier research study, experiment reports, methods and coding protocol. Those documents belong to a separate project.

```mermaid
flowchart LR
  A[Prior author's V1–V4 account] --> B[V6 desktop workbench]
  C[Prior coding and reported experiments] --> D[Inherited model and caveats]
  D --> B
  B --> E[Current run outputs]
  B --> F[Frozen historical replay]
  E -. not a benchmark .-> G[External validation required]
  F -. not prospective proof .-> G
```

## 2. What lineage establishes

The research study reports AI-written customers, daily-agent exploration, evidence-grounded personas/surveys and a later rules-based simulation. It says earlier versions live elsewhere and warns that a branch name does not cleanly match a version. This page does not reconstruct separate V1–V4 code histories, dates or executions from those statements.

| Stage | Approach reported in the prior study | Lesson carried into this workbench |
|---|---|---|
| V1 | 100 AI-written customers with day-1/14/30 stories | Detailed fiction can still be insensitive to the idea; do not treat it as observed demand |
| V2 | Day-by-day rules/AI/hybrid exploration and branching | Separate mechanisms and their evidence; the prior study says its AI decision mode was not exercised against a real provider |
| V3 | Quoted web evidence, personas and survey-style questions | Source-grounded personas still do not substitute for real behavioral validation; reported small backtest was at chance |
| V4 | Seeded rules, bounded AI proposals and real-test plans; later a 158-launch idea check | Repeatability and inspectability are useful even when simulation prediction is weak |
| V5 direction | Local Electron output, Harness orchestration, separate signals, reviewed evidence, relevance labels and frozen replay | Preserve baselines; disclose gaps; evaluate before claiming improvement |
| V6 | Adaptive journeys, deep review, linked experiments and PDF summaries | Check what each outcome counts and keep modeled and observed behavior separate |

V1–V4 summarize the prior author's account. The earlier repository continued under V4; V5 describes the desktop workbench direction, not a separate release of that project.

Current evidence is specific: [simulate.ts](../src/engine/simulate.ts) contains daily finite-state rules, [reference.ts](../src/engine/reference.ts) defines answer-only features, [calibrate.ts](../src/quant/calibrate.ts) fits ridge logistic regression and [service.ts](../src/core/service.ts) stores runs and accepts Harness-supplied prose. Ancestry is not predictive validation.

## 3. Historical metrics versus current outputs

These are **reported prior results**, not newly reproduced measurements:

| Prior result | Reported value | Interpretation / source |
|---|---|---|
| Simulation alone, 158-launch set | AUC **0.48**, interval **0.41–0.56** | No useful ranking demonstrated there; experiments §6, CODING §6 |
| Earlier simulation-plus-inputs model | AUC **0.66**, Brier **0.250** | Different from answer-only check; experiments §6 |
| Answer-only idea check | AUC **0.67**, interval **0.60–0.74**, Brier **0.232** against **0.250** baseline | Explicitly optimistic estimate; experiments §7, CODING §7 |
| Business software | Inputs AUC **0.38**, answers AUC **0.25**, **20 SaaS cases** | Weak subgroup performance; CODING §§6–7 |
| Held-out verdict records | Weak **16/51**, toss-up **27/46**, promising **39/61** scaled | Labels alone do not establish strong promising/toss-up separation; experiments §7 |

The prior how-it-works page also discusses a different 34-case backtest and synthetic-data limitations. Do not merge populations/tasks into one benchmark or import old sample settings as current defaults.

Current [reference-model.json](../src/engine/reference-model.json) reports **158 cases, 82 positives, AUC 0.671, 90% interval [0.604, 0.739], Brier 0.232, baseline Brier 0.25**. These are checked-in metadata, not a new evaluation. Its timestamp is artifact metadata, not independent chronology evidence.

Current active-share ranges describe modeled behavior under stored assumptions. Reference scores and bootstrap intervals describe reference-class computations. Examples and persona narratives are not held-out outcomes or measured retention. Matching Supabase or a familiar failed startup does not establish unseen-case accuracy.

### Why the inherited estimate is optimistic

CODING §7 acknowledges comparing variants on these same 158 cases after seeing scores, violating the earlier no-recoding rule. Cases were selected and briefs written with outcomes known; model coders may recognize famous launches. The approximately balanced selected class is not real-world startup success prevalence. Bootstrap refits do not repair those biases. The prior forward-test description reports no genuine cases at that point; it is not completed prospective validation here.

## 4. Frozen historical replay: safeguards and limits

[quant/replay.ts](../src/quant/replay.ts) and [replay-tools.ts](../src/server/replay-tools.ts) implement a separate benchmark workflow. This is not simulated move-log playback in [engine/replay.ts](../src/engine/replay.ts), nor the unwired frozen-object helper in [workbench.ts](../src/engine/workbench.ts).

```mermaid
sequenceDiagram
  participant R as Researcher
  participant S as Replay store
  R->>S: Target, cutoff, coded inputs, source annotations
  S->>S: Exclude target/group and temporally ineligible rows
  S->>S: Freeze score or abstention with snapshot
  R->>S: Reveal separately sourced later outcome
  S->>S: Verify snapshot hash and report metrics
```

The target requires a dated cutoff and feature-source quotes dated no later than it. Training excludes the target and matching normalized company group, requires explicit company group, full launch date, feature cutoff and outcome-known date, and permits only outcomes known by target cutoff. Feature cutoff must not follow launch or outcome-known date. **Missing dates are excluded, not guessed.** Older cases may therefore leave no eligible model: fewer than **20** training rows or single-class training causes abstention.

The store freezes target/training hashes, training rows and prevalence baseline, model version, warnings and score/abstention. Separate outcome records require publication after cutoff. Exclusive file creation and integrity checks constrain the normal local workflow; this is not tamper-proof external custody. Researcher-supplied feature-source dates, quotations and grouping are **attestations, not independently verified provenance**. Source quotes do not prove that every feature follows from them.

There is **no brand amnesia guarantee**: anonymization cannot erase researcher or LLM knowledge. Recognizable wording, retrospective feature design and outcome-aware curation can still leak hindsight. A historical freeze made today is not a prediction made before the event. Current-market sources must not be relabeled pre-launch evidence; see [market and replay](market-and-replay.md).

## 5. Reporting and validation standard

Replay reports pending cases, abstentions, committed coverage/accuracy, Brier, training-prevalence baseline Brier and overall/domain AUC. Accuracy uses threshold **0.5**. AUC is withheld until at least **10 committed cases and both classes**; that is a reporting floor, not proof of adequate sample size. Baseline and model evaluation populations can differ: compare denominators before interpreting improvement.

No genuine replay performance is asserted here. Future evaluation should freeze coding rules, model, cutoffs and outcome definitions before scoring; retain feature-level source rationales; report exclusions, abstention coverage and domain breakdowns; and distinguish prospective cases from historical replay. Behavioral validation additionally needs matched cohorts, event definitions, horizons and denominators. Startup-outcome classification cannot validate customer retention or payer churn.

## 6. Provenance checklist for a claim

1. Identify whether it comes from coded/default answers, hand-set rules, a fitted artifact, supplied personas, confirmed extraction or observed outcomes.
2. Retain run/configuration, model version, source location, quote and dates; label missing information rather than inventing it.
3. State whether a source was read, a value stored, or an experiment executed. A historical report is not a rerun.
4. Keep supplied-text quote matching, user confirmation and numeric-string answer checking separate from truth and semantic entailment.
5. Use explicit identity-based cohort and payer-event denominators, not endpoint stock ratios. Corrected helpers remain representative-seed modeled metrics, not actual retention or session repeat use; see [telemetry limitations](methods.md#5-telemetry-helpers-are-not-persisted-behavioral-validation).
