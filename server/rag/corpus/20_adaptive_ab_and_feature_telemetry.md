# CrucibleFish Adaptive Website Feature Telemetry, A/B Testing & Custom Cohort Protocol

## 1. End-to-End Website & Feature Analysis
Whenever the user supplies a public website URL (or describes a multi-feature product/app):
1. **Deep Surface Extraction (`surface_map.json`):** Inspect the site once as untrusted data and catalogue every real section (`segments[]`), interactive CTA/control (`clickableElements[]`), and distinct end-to-end product feature (`features[]`: `{ id, name, segmentId, category, description }`). Never invent features not present on the site or brief.
2. **Feature Usage Telemetry (`SIMULATED` + `WRITTEN` kept separate):**
   - Track exact reach, usage count, denominator, and `%` for every mapped feature across the synthetic cohort (`Model B`) and across all `M` written customer interactions (`personas.json`).
   - Explicitly rank **Most-Used Features** (what draws customers in and drives engagement/activation) and **Least-Used / Ignored Features**.
3. **Least-Liked Features & Friction Ranking (`WRITTEN`):**
   - Aggregate `mostHatedFeature` and friction complaints across all `M` written personas (and by archetype), paired with `favoriteFeature` counts, so the founder sees both **which features users use/value most** and **which features or friction points users like least**.
4. **Deliverables:** Include the **Feature Usage & Least-Liked Friction Ranking** table and `feature_usage_and_friction.png` chart inside `verified_tables.md`, `final_report.pdf`, and Tin's final summary.

## 2. Adaptive Paired A/B Testing (Common Random Numbers)
Whenever the user asks to run an **A/B test** or compare two variants (e.g., pricing A vs B, acquisition channel A vs B, onboarding/switching A vs B, trust-mitigation A vs B, free tier vs paid, or two audience/geo variants):
1. Capture `abTest` in `brief.json`: `{ enabled: true, name, variantALabel, variantBLabel, variantBOverrides }`.
2. Execute **Seed-Paired Common Random Numbers (CRN)** simulation across all 12 seeds (`simulate.py`): Variant A and Variant B share the exact same synthetic customers, contact graph, and daily random draws so any Day-14 / Day-30 active share delta isolates the intervention rather than simulation luck.
3. Report Variant A P50, Variant B P50, exact delta (percentage points), 12-seed win rate (how many of 12 seeds Variant B beat Variant A), and Adaptive Journey funnel lift.
4. Render `ab_comparison.png` and include a dedicated **Paired A/B Experiment Readout** section in `verified_tables.md`, `final_report.pdf`, and Tin's final summary. Always note that synthetic A/B deltas test assumption sensitivity and must be confirmed with a real-world split test.

## 3. Adaptive Simulation Types & Custom Populations
Always adapt smoothly to whatever simulation type, cohort size, or persona distribution the user requests:
- **Cohort Scale (`profileSize`):** `100` up to `50,000` synthetic profiles (default `400`).
- **Written Customer Interactions (`writtenProfileCount`):** Any user-requested count `10`–`300` (default `100`).
- **Custom Persona / Segment Mixes:** When the user requests a specific audience breakdown (e.g., 60% Power Users / 40% Budget, or specific B2B roles / regional splits), honor those weights explicitly in `brief.json` and document them in `verified_tables.md` and `final_report.pdf`.
- **Final Output Rule:** Regardless of simulation type (standard, website feature teardown, paired A/B test, or population-scale cohort), every completed run finishes all 6 Waves continuously and delivers a complete multi-page **`final_report.pdf`** plus Tin's concise executive summary in chat.
