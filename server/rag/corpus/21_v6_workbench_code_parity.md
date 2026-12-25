# CrucibleFish V6 Workbench — Complete Code-Level Feature, Chart & Algorithm Parity Spec

> Extracted directly from the TypeScript implementation of `simulatecruciblev5v6` (`Workbench.tsx`, `WorkspaceViews.tsx`, `spec.ts`, `advice.ts`, `agreement.ts`, `checks.ts`, `levers.ts`, `pricing.ts`, `validation.ts`, `founder-plan.ts`).

## 1. The 10 Workbench Views Mapped Into One Executive PDF
1. **Overview (`WorkspaceOverview`):** Main headline finding, 6-source provenance summary (`rules`, `journeys`, `written`, `historical`, `experiment`, `real`), **Simulation vs. Idea Check Agreement/Disagreement Check** (`agreement.ts`), and Sample Guide.
2. **Summary (`DecisionReport` / `SavePdf`):** Plain-language decision memo for non-technical founders, audience-tailored wording (`consumer` in-person service vs `consumer_app` vs `smb` vs `enterprise` vs `developer` from `advice.ts`), top drivers with concrete real-world fixes, and 14-day real-world test marks.
3. **Behavior (`BehaviorComparison`):** Side-by-side comparison of **Rules Behavior** (`Day-30 P50`, `Reached among all`, `Tried among reached`, `Active among reached`, `Stopped among triers`, `Daily Net Flow`, `Cumulative State Funnel`) vs. **Adaptive Journey Outcomes** (idea-specific denominators & 12-seed repeatability).
4. **Experiments (`SyntheticExperimentsView`):** Seed-paired Common Random Numbers (CRN) A/B comparison (identical synthetic profiles and daily random draws; only Variant B alters the tested lever/price/channel).
5. **Validation (`validation.ts`):** Independent statistical validation of the 158-case L2-Ridge model (`lambda=5`):
   - **5-Fold Cross-Validated ROC Curve** (`roc`: AUC `0.671`)
   - **Reliability / Calibration Curve** (`reliability`: predicted probability bins vs actual historical scaling share)
   - **Out-of-Time (OOT) Backtest** (`oot_bars`: train strictly on launches before `2017`, `2019`, `2021` and evaluate on future launches)
   - **Domain AUC Breakdown** (`domain_auc`: where the historical check works well vs. where it is weak)
   - **2D PCA Launch Landscape Map** (`case_map`: projects this idea directly among all 158 real historical launches)
   - **Weighted Nearest Historical Analogs** (`analog_bars`) & **Label Hinges** (single answers that flip `Promising` / `Toss-up` / `Likely to struggle`)
   - **40-Draw Monte Carlo Seed Spread** (`mc_hist`)
6. **Customers (`PopulationPanel`):** Written customer library (`M` authored profiles across 5 archetypes) with **100-Customer Dot Grid (`dot_grid`)**, **Archetype Retention (`archetype_retention`)**, **Least-Liked Friction Ranking (`churn_reasons`)**, **Archetype × Friction Heatmap (`churn_heatmap`)**, **Written vs. Rules Coherence Check (`crowd_vs_rules`, flagging 42–49% LLM clustering)**, hyperlocal community threads, and full persona roster.
7. **Charts (`spec.ts`):** Complete provenance-badged visual library (`SIMULATED`, `WRITTEN`, `FITTED`, `MEASURED`) where every plotted figure comes strictly from computed run JSON—never LLM prose.
8. **Audit (`checks.ts` & `levers.ts`):**
   - **Distance to Action Thresholds (`thresholdNotes`):** Exact points away from `PROTOTYPE` (`>=25%`, adjusted band `<=16 pts`), `TRIM` (`<10%`), `WAIT BEFORE PIVOT` (climbing `>+0.4 pts/day`), and `HOLD`.
   - **24-Redraw Action Stability:** How many of 24 assumption redraws (`±0.4` log-odds) keep the same action vs. flip.
   - **7-Price Elasticity & Revenue-Per-1,000 Sweep (`pricing.ts`):** Evaluates `0.25x, 0.5x, 0.75x, 1x, 1.5x, 2x, 4x` reference price (or `[5%, 8%, 10%, 15%, 20%, 25%, 30%]` commission take rates) for `activeShare`, `payingShare`, and `revenuePer1000` (skipped when free or pricing excluded).
   - **Make-It-a-Go Single-Change Options (`goOptions`):** Best price, best channel, easy switching, remove trust worry, and high-urgency segment on identical seeds, plus **Red-Team Critique** (competing hypothesis, ranked hidden assumptions, cheapest discriminating test).
9. **Plan (`ActionPlanView` / `founder-plan.ts`):** 4-phase action plan (`Prepare → Run 14-Day Test → Review & Decide → Follow Up`) with required `customer`, `offer`, `experiment`, `execution`, and `decision` sections (precommitted Expand / Revise / Stop thresholds, owners, timelines, guardrails) plus explicit `specialRequestResolution`.
10. **Adaptive Swarm Extensions:** End-to-end live website feature teardown (`surface_map.json` → Most-Used vs. Least-Liked feature telemetry), custom neighborhood/corridor breakdowns, user scope exclusions (e.g., `excludePricing`), and a dedicated **Custom Requests Deep-Dive** section—all compiled into a single plain-English executive PDF.

## 2. Disagreement Reconciliation Rule (`agreement.ts`)
- If **Rules Simulation says `PROTOTYPE`** while **158-Case Idea Check says `Likely to struggle`**: warn explicitly that the historical check is the only part measured better than chance (`AUC 0.671`), so treat building as untested until the 14-day real test proves demand.
- If **Rules Simulation says `TRIM`** while **158-Case Idea Check says `Promising`**: warn explicitly that the two signals disagree, so run a small real-world test of the offer before cutting or abandoning it.
