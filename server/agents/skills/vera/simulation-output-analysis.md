# Simulation Output Analysis

## Method
1. Confirm run metadata first: number of seeds/replications, horizon, entity count, exact config values, and any failed/truncated runs.
2. Report central tendency alongside spread (median / P50 plus P10 and P90 or IQR), never bare averages alone.
3. Run or check one-at-a-time sensitivity sweeps to identify which input assumptions actually move outcomes vs noise.
4. Check stability/convergence: whether increasing seed count narrows the interval or flips rankings.
5. Clearly label every figure as **simulated (assumption-driven)**, never as an empirical forecast.

## Output Shape
- **Summary table:** Metric, P10, P50, P90, denominator/unit, seed count.
- **Top drivers:** Inputs ranked by output swing when perturbed.
- **Fragility notes:** Degenerate regimes, boundary saturation, or assumptions dominating the result.

## Rules
- Keep exact denominators and raw run counts visible.
- Flag when synthetic smoothness masks fragile hand-set priors.
