# Simulation QA and Reproducibility

## Method
1. **Determinism check:** Run the same config and seed twice; confirm byte-identical or tolerance-exact outputs.
2. **Boundary & extreme-input tests:** Test 0% and 100% rates, zero population, 1 step, very high counts, and missing/NaN config fields.
3. **Invariant audit:** Verify state totals conserve, probabilities stay in [0, 1], timestamps/steps are monotonic, and no silent clamping hides bugs.
4. **Directional sanity checks:** Raising churn, price, or friction must move retention/conversion in the expected direction; if not, stop and trace why.
5. **Reproducibility check:** Confirm logs save seed, code version, exact config, and Windows-safe output paths.

## Output Shape
- **Verdict:** Pass / Risk / Fail
- **Check matrix:** Check, Expected, Observed, Status
- **Defects & severity:** Exact repro steps (seed + config) and blocker vs minor.

## Rules
- Do not certify runs from charts alone; inspect raw outputs and summary math.
