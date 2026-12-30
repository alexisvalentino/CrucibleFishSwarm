# A quant mindset for customer and market decisions

## The idea, without the hype

Think of how quantitative researchers, traders and investors examine signals,
market conditions and competing scenarios before putting capital at risk. Not all
of them use the same methods, and forecasting is part of many strategies. The
analogy here is narrower: **make assumptions explicit, examine sensitivity, keep
an experiment history, and judge a model against evidence outside itself**.

We apply that discipline to customer decisions. Before committing engineering
time or running every hypothesis in the market, explore what would happen under
different prices, channels, trust barriers and switching assumptions. Identify
which conclusions survive reasonable changes and which depend on a fragile guess.

This is an experimental research instrument, not a validated market oracle. It
does not implement trading models, sentiment feeds or fear-and-greed indicators.
Unlike liquid financial markets, early products often have sparse, selected,
inconsistent feedback and changing definitions of success. The quant analogy does
not supply data that the workbench lacks.

## Simulated buyers and testing loops

**Simulated buyers:** the engine models fictional profiles moving from never
hearing about an offer to trying, using, paying, stopping, returning or leaving.
Daily rules and peer effects let us inspect paths, not just totals in a static
spreadsheet. A dynamic model still depends on the quality of its rules; movement
on a chart is not evidence of realism.

**Testing loops:** simulation probes how those modeled buyers behave under
constraints before or alongside real interaction. It helps select a cheaper,
more discriminating next experiment, rather than replacing that experiment.

```mermaid
flowchart LR
  A[Decision and explicit assumptions] --> B[Synthetic scenario]
  B --> C[Stress tests and competing explanations]
  C --> D[Choose a real behavioral test]
  D --> E[Observe and cite actual outcomes]
  E --> F[Compare with frozen baseline]
  F --> G[Review assumptions and propose a new version]
  G --> A
```

The last step is deliberate review, not automatic self-training. In this project,
approved evidence can inform a linked scenario; original predictions stay intact.
A reusable prospective experiment registry and automatic segment-level fitting
are not delivered features. Historical replay is a separate startup-outcome
benchmark, not a retention-validation loop.

## Three things people call synthetic customers

| Kind | What we actually have | Useful for | Not evidence of |
|---|---|---|---|
| Rule-driven agents | Seeded profiles with hand-set traits, transition rules and contact networks | Inspecting model behavior, sensitivity and controlled what-ifs | Actual consumer probabilities or population demographics |
| AI-written personas | Harness-authored fictional identities, objections and checkpoint stories | Generating interview questions and possible failure narratives | Independent respondents, willingness to pay or observed retention |
| Scripted fixtures | The bundled RIKONA demo and generated test data | Demonstrations, repeatability, edge cases and software regression tests | Market demand or independent validation of the model |

Artificial datasets can also test whether a calculation recovers a known synthetic
answer. That checks mechanics under a constructed data-generating process; it does
not show the same process describes a real market. Synthetic augmentation of a
training set is not implemented here and would need separate validation.

## Why this is still useful

1. **Make disagreement concrete.** Instead of arguing that a price is “too high,”
   state the reference spending and sensitivity assumptions, then compare them.
2. **Find fragile decisions.** If a recommendation changes when one guessed rate
   moves slightly, investigate that rate before investing in a large build.
3. **Explore interactions already represented by the model.** Examine modeled
   trust, switching, price, acquisition and word-of-mouth effects. Do not infer
   unimplemented mechanisms such as attention budgets or product quality learning.
4. **Generate questions, not fake answers.** A fictional objection can inspire an
   interview question. Its frequency in generated stories is not prevalence.
5. **Compare scenarios reproducibly.** Shared seeds reduce random differences
   between modeled alternatives, making assumptions easier to inspect.
6. **Practice failure handling.** Synthetic fixtures are suitable for checking
   missing fields, inconsistent evidence and unusual inputs without exposing real
   respondents or spending acquisition money.

These are methodological benefits, not measured claims that using this workbench
increases startup success or saves a particular amount of money.

## Worked example: RIKONA

Suppose Metro Manila condo residents hesitate to book RIKONA because they worry head-mounted camera footage will expose personal screens or family faces before U.S. AI labs receive it.
That is a **hypothesis**, not a measured objection merely because a fictional
persona mentions it.

| Step | Workbench action | What we can conclude |
|---|---|---|
| Baseline | Save the Metro Manila filmed-cleaning scenario with its privacy and subsidy assumptions | A reproducible model state exists |
| Stress test | Compare an approved lower-trust-friction assumption, keeping other inputs and seeds fixed | The model's response to that assumption can be inspected |
| Alternative explanation | Consider that bookings cancel at condo lobbies over building camera bans rather than consumer fear of AI | Low completed cleans need not imply household privacy refusal alone |
| Real test | Observe consented pilot cleanings: consent rate, condo vs house completion, PII-redaction QA pass rate, and U.S. buyer acceptance | Actual behavior for that defined sample can be recorded |
| Review | Compare only compatible definitions, dates and denominators; retain gaps | Evidence may support revising assumptions, not a universal causal claim |

The engine does not directly simulate a real address-collection interface or
verified service resolution. A trust input is an abstraction. The report should
not say “removing the address field will improve conversion by X” based only on
that what-if. Episode-resolution metrics are appropriate research targets but are
not automatically inferred by the current active-share engine.

## A practical BUILD loop

### Before building

- Write the decision: offer, price, segment, channel or rollout choice.
- Record what is known, assumed and missing.
- Run a baseline and a few contrasting scenarios, not thousands selected until a
  favorable result appears.
- Choose the most consequential unknown the next real test can distinguish.

### Before meeting the market

- Define the offer, target population, observation window and counted behavior.
- Distinguish booking/payment/repeat use from “said they would.”
- Set decision criteria before viewing results; use economics and research goals,
  not a synthetic percentage alone, to justify them.
- Preserve the prediction and the approved input mapping.

### Afterward

- Import the survey/report or research evidence through the Harness.
- Review quotations, denominators, dates, missingness and selection limitations.
- Keep survey intent separate from observed behavior.
- Compare like with like; do not extrapolate day-30 observations to day 100.
- Create a cited linked scenario only after approving defensible changes.

The `realworld` workflow supports reviewed evidence, compatible active-share
comparisons and approved [report-based scenarios](report-scenarios.md). Separate
experiment tools now persist support-resolution, booking, escalation, unsafe-answer
and active-share plans/counts with matching definitions. They do not simulate
unsupported support outcomes, prove causality or estimate statistical power.
Other measurements still require a defined contract outside these tools.

## The boundary: more fiction is not more market evidence

One thousand generated profiles do not equal one thousand independently sampled
respondents. They may share the same rules, prompts, model biases and omissions.
Repeated seeds can estimate variation **inside** those assumptions; they cannot
tell us how wrong the assumptions are. Agreement between the written crowd and
rules is not two independent measurements. Nor does an exact source quote prove
that the interpretation or proposed intervention is correct.

Real data also needs scrutiny: a small convenience survey is not automatically
representative, and stated purchase intent is not payment. The correct principle
is not “every real dataset beats every synthetic dataset.” It is:

> Claims about actual demand, retention and willingness to pay need appropriate
> observed evidence. Synthetic scenarios cannot establish those claims alone.

The inherited historical tests found the rules simulation at chance on launch
outcomes. That does not prove every scenario exercise is useless, but it rules out
selling scenario outputs as demonstrated startup-success predictions. The fitted
idea check is separate, modest, category-dependent and subject to optimism.

## What is inherited, implemented and still a direction

The earlier research in `experimentalcrucible` describes
experiments with AI-written customers, AI-driven decisions, evidence-grounded
personas and finally seeded rules. The lesson was not that AI-written fiction is
worthless: it is that fiction must not impersonate measured buyer decisions.

V6 uses the Harness for language work and the local engine for numeric results.
The engine has support for bounded adjustment what-ifs in its types, but the
current Harness `create_run` contract does not expose a general AI rate-adjustment
workflow. Do not copy the earlier project's AI-review claims as though all of them
were active here.

| Available now | Not established or not delivered |
|---|---|
| Seeded rules and explicit linked input scenarios | Predictive reliability for arbitrary markets |
| Separate fitted baseline and relevant-launch labels | Learned semantic matching or causal transfer |
| Reviewed report/market evidence with citations | Automatic calibration from arbitrary PDFs |
| Local MCP tools orchestrated in Harness chat | Shared cross-founder outcome learning |
| Frozen historical replay with abstention | Independent prospective behavioral validation |

## Sources and further reading

- [Methods](methods.md): actual formulas, models, uncertainty and implementation links.
- [Validation and lineage](validation-and-lineage.md): V1–V6 account, inherited metrics and caveats.
- Prior research study: `experimentalcrucible\docs\research-study.md`, especially the question, inspirations, four versions and theories.
- Prior experiments: `experimentalcrucible\docs\experiments.md`, especially input sensitivity, AI bias and backtesting.
- Prior methods roadmap: `experimentalcrucible\docs\roadmap\science-and-methods.md`, especially evaluation before complexity and experiment design.
- Prior real-test guide: `experimentalcrucible\docs\first-real-test.md`, for counted behavior and precommitted definitions.

The prior study names [MiroFish](https://github.com/666ghj/MiroFish) as inspiration
for individual simulated profiles and exploration. This is attribution to that
study, not a fresh evaluation, integration, endorsement or accuracy comparison.
The prior documents are listed in the [research archive](research-archive.md).
