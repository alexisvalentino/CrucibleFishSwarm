# Forecast and Leakage Audit

## Method
1. Check temporal integrity first: were features, labels, thresholds, or hyper-parameters tuned using information unavailable at decision time?
2. Audit split strategy: random split on time-series/cohort data, duplicate entities across train/test, or repeated comparisons on one small holdout.
3. Compare every model against dumb baselines (base-rate predictor, persistence, simple logistic/linear rule).
4. Evaluate both ranking (AUC / PR-AUC) and calibration (Brier score, log loss, reliability bins) with exact positive/negative counts.
5. Stress-test subgroup slices (segment, size, year) to catch hidden collapse where aggregate metrics mask broken slices.

## Output Shape
- **Verdict:** Trustworthy / Optimistic (treat as directional) / Invalid (leakage or chance).
- **Baseline vs Model table:** Metric, Naive Baseline, Model, Delta, Sample `n` (positives/total).
- **Leakage & bias risks:** Specific mechanism and how to fix (e.g., frozen forward logging).
