> **Demonstration only:** This analysis uses simulated outcomes and 100 fictional written profiles. It is not customer research, survey data, testimonials, usage analytics, or evidence supplied by Concepcion Industrial Corporation. The run received **PASS WITH CAVEATS** and flagged a 26.9-point gap between the written and rules-based Day-30 results. The fictional profiles must not be presented as real customer feedback.

# Verified Simulation & Audit Tables â€” "Ask Jojo" a customer support bot proposed

> **Seed:** `20261204` | **Rules Cohort:** `400` profiles (12 seeds, 24 assumption redraws) | **Study Cohort:** `400` profiles (12 seeds) | **Written Interactions:** `100` profiles

## 1. Headline Metrics (Strict Provenance Separation)

| Metric | Provenance | Numerator / Denominator | Value | Uncertainty / Caveat |
|---|---|---|---|---|
| Rules Day-14 Active (P50) | `SIMULATED` | 23 / 400 | 5.8% | 12-seed P10 = 4.5% |
| Rules Day-30 Active (P50) | `SIMULATED` | 81 / 400 | 20.1% | 24-draw assumption range: 15.0% to 26.5% |
| Rules Recommended Next Step | `SIMULATED` | 12 seeds | **WAIT BEFORE PIVOT** | Hand-set rules (AUC 0.48 on historical launches) |
| Written Personas Day-30 Active | `WRITTEN` | 47 / 100 | 47.0% | Gap vs Rules: +26.9 pts (not comparable unless horizon is Day-30) |
| 158-Case Blind-Coded Historical Check | `FITTED` | 15 / 50 scaled | **Likely to struggle** (p=0.2618, 90% CI 0.1573-0.387) | Held-out AUC 0.699, Brier 0.219 vs 0.25; 711-launch analog corpus |
| 40-Draw Monte Carlo Day-30 | `SIMULATED` | 40 draws x 3 seeds | P50 **20.0%** (P10-P90 16.7%-24.0%) | P(>5%)=100%, P(>15%)=90% |

## 2. Adaptive Journey Funnel (`SIMULATED`, 12-Seed Repeatability)

| Stage | Primary Count | Denominator | Primary Rate | 12-Seed P10-P90 | MC Std Error |
|---|---|---|---|---|---|
| Landed | 400 | 400 | 100.0% | 100.0%-100.0% | 0.00000 |
| Engaged | 207 | 400 | 51.7% | 48.1%-53.8% | 0.00726 |
| Submitted / Activated | 74 | 400 | 18.5% | 18.6%-23.0% | 0.00559 |
| Returned | 17 | 400 | 4.3% | 4.5%-7.0% | 0.00287 |

## 3. Rules Segment Breakdown (`SIMULATED`)

| Segment | Population Share | Day-30 Active (P50) |
|---|---|---|
| Core Urban | 29% | 22.6% |
| Power User | 28% | 28.7% |
| Budget | 22% | 14.5% |
| Late Majority | 21% | 10.8% |

## 4. Top Lever Sensitivity Sweep (`SIMULATED`, 12-Seed Paired CRN)

| Single Lever Change | Resulting Day-30 Active (P50) | Paired Delta vs Baseline | Paired 95% CI | 12-Seed Wins |
|---|---|---|---|---|
| Remove Trust Friction | 28.6% | +8.3 pts | [+6.9, +9.4] pts | 12 / 12 |
| High-Urgency Segment | 27.0% | +6.8 pts | [+5.6, +8.0] pts | 12 / 12 |
| Warm / Referral Channel | 22.9% | +3.4 pts | [+2.6, +4.1] pts | 12 / 12 |
| Community Distribution | 21.8% | +2.1 pts | [+1.3, +2.8] pts | 11 / 12 |
| Easy Switching Flow | 21.9% | +1.8 pts | [+1.2, +2.4] pts | 11 / 12 |

## 4A. Multi-Lever Strategy Bundles (`SIMULATED`, 6-Seed Paired CRN)

| 2-Lever Bundle | Resulting Day-30 Active (P50) | Paired Delta vs Baseline | Paired 95% CI | Synergy vs Additive |
|---|---|---|---|---|
| Remove Trust Friction + High-Urgency Segment | 35.6% | +16.0 pts | [+13.6, +18.8] pts | +2.33 pts |
| Remove Trust Friction + Warm / Referral Channel | 30.5% | +11.6 pts | [+10.0, +13.0] pts | +0.37 pts |
| High-Urgency Segment + Warm / Referral Channel | 28.9% | +10.2 pts | [+8.7, +11.8] pts | +0.88 pts |

## 4E. Tactical Wargaming Stress-Test Suite (`SIMULATED`, 6-Seed Paired CRN)

| Scenario | Trigger Day | Day-30 Active (P50) | Paired Delta | Paired 95% CI | Peak Util / SLA Congestion |
|---|---|---|---|---|---|
| Incumbent Price Match / Free Tier | Day 15 | 15.6% | -3.9 pts | [-4.7, -3.0] pts | Not modeled |
| Channel Reach / CAC Degradation | Day 10 | 18.0% | -1.9 pts | [-2.5, -1.2] pts | Not modeled |
| Viral Demand Surge (Capacity Stress) | Day 10 | 25.4% | +6.0 pts | [+5.2, +6.7] pts | Not modeled |
| Trust / Service Outage Incident | Day 15 | 13.8% | -5.6 pts | [-6.9, -4.4] pts | Not modeled |

## 4G. Contact Network Topology (`SIMULATED`)

| Topology Type | Mean Degree | Max Hub Degree | Local-Cluster Edge Share | Locations |
|---|---|---|---|---|
| `heterogeneous_hub_small_world` | 5.95 | 16 | 100.0% | 1 |

## 4B. Website / Product Feature Usage Ranking (`SIMULATED`)

| Rank | Feature | Category | Used / Denominator | Usage Rate |
|---|---|---|---|---|
| #1 | 24/7 AI Home-Care Text Chat | `core_intake` | 77 / 400 | 19.2% |
| #2 | Chairman Heritage Story and Personal Pledge | `trust_and_brand` | 65 / 400 | 16.2% |
| #3 | Fix, Quote, and Trade-Off Comparison | `decision_support` | 62 / 400 | 15.5% |
| #4 | Save-for-Next-Time Future Intent Prompt | `retention_and_intent` | 60 / 400 | 15.0% |
| #5 | Strategy Brief and Preview Scope Links | `transparency_and_meta` | 59 / 400 | 14.8% |
| #6 | Metro Manila Village and Condo Cluster Selector | `geographic_targeting` | 53 / 400 | 13.2% |
| #7 | Interactive Home Scenario Walkthroughs | `education_and_proof` | 51 / 400 | 12.8% |
| #8 | Photo and Video Symptom Upload | `multimodal_input` | 42 / 400 | 10.5% |
| #9 | 4-Step End-to-End Case Continuity | `workflow` | 33 / 400 | 8.2% |
| #10 | Brand-Agnostic Vetted Provider Matching | `provider_matching` | 24 / 400 | 6.0% |
| #11 | Voice Symptom Reporting (Speak) | `multimodal_input` | 4 / 400 | 1.0% |

## 4C. Top Friction Themes & Least-Liked Areas (`WRITTEN`, Clustered)

| Rank | Friction Theme | Mentions / Denominator | Share | Example Customer Feedback |
|---|---|---|---|---|
| #1 | Pricing & Value vs. Alternatives | 31 / 100 | 31.0% | No upfront pricing or confirmed booking slot after completing the symptom checklist. |
| #2 | Fulfillment, Delivery & Live Support | 28 / 100 | 28.0% | Repetitive basic reset tips with no fast handoff to a live Concepcion agent. |
| #3 | Other Operational Friction | 19 / 100 | 19.0% | Preview layer stops short of pushing a work order directly to an accredited service center. |
| #4 | Trust, Safety & Switching Friction | 9 / 100 | 9.0% | Cannot pull up her old Concepcion serial numbers or warranty dates automatically. |
| #5 | Onboarding, UX & Interface | 4 / 100 | 4.0% | Positioning a self-serve AI chat interface instead of a named human account concierge. |
| #6 | Access, Compliance & Setup | 4 / 100 | 4.0% | No live installer handoff, technical clearance PDF, or itemized quote request |
| #7 | Payment & Billing Friction | 3 / 100 | 3.0% | No contractor onboarding portal, job routing rules, or payout terms published yet |
| #8 | Supply, Scheduling & Reliability | 2 / 100 | 2.0% | Preview-only dead end with no fixed PHP rate, SLA, or dispatch confirmation. |

## 5. Vera Data Audit Checks

| Check ID | Description | Status | Detail |
|---|---|---|---|
| SIM-02 | Persona count and uniqueness | PASS | count=100/100, unique_ids=100, dup_names=0, placeholders=0 |
| SIM-03 | Distribution and realistic dissent | PASS | archetypes={'HAIR_ON_FIRE_POWER_USER': 20, 'PRAGMATIC_URBAN_MAINSTREAM': 34, 'SKEPTICAL_INCUMBENT_LOYALIST': 20, 'PRICE_SENSITIVE_FREE_RIDER': 16, 'B2B_SUPPLY_SIDE_PARTNER': 10}, inactive_day30=53/100 |
| SIM-02B | Free-product payment guard | PASS | is_free=True, violations=0 |
| SIM-05 | Probability bounds and funnel monotonicity | PASS | probs_in_0_1=True, funnel=400>=400>=207>=74>=17 |
| SIM-08 | Written-vs-rules coherence check | PASS | written_d30=47.0% vs rules_d30=20.1% (gap=+26.9 pts, flag_gt_15pt=True) |
