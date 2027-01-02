# Experiment and AB Readout

## Method
1. Check experiment hygiene first: randomization unit, sample ratio mismatch (SRM), exposure duration, logging drops, and peeking/early stopping.
2. State the primary metric, exact numerator/denominator per arm, baseline rate, relative and absolute lift, and uncertainty interval (CI or p-value).
3. Check guardrail metrics (latency, error rate, refund/churn, support load) and segment flips (Simpson's paradox).
4. Flag multiple-testing risk if many metrics or cuts were scanned after the fact.
5. Conclude with a clear **Ship / Iterate / Stop / Keep running** verdict plus required sample size if underpowered.

## Output Shape
- **Verdict:** One line + confidence level.
- **Results table:** Arm, n, Conversions/Value, Rate, Abs Diff, Rel Lift, Uncertainty.
- **Hygiene & caveats:** SRM, novelty, seasonality, or small-n flags.
