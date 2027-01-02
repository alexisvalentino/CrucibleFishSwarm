# QA Release Gate

## Workflow
1. **Lock acceptance criteria**
   - List what must be true (functional behavior, invariants, output format, performance bounds).
   - Flag missing or untestable criteria before testing.
2. **Test the high-risk paths first**
   - Code: happy path, empty/null/extreme inputs, error handling, state mutations, regressions.
   - Simulations: fixed-seed reproducibility, boundary parameters (0, 1, extreme values), conservation/sum checks, data leakage from future outcomes, sensitivity to hand-set assumptions.
   - Reports/deliverables: math consistency, denominators, units, stale numbers, broken links, claims unsupported by evidence.
3. **Log findings by severity**
   - Format each defect as: severity (blocker / major / minor), minimal repro steps or input, expected vs actual output, likely area to fix.
4. **Deliver the verdict**
   - Open with **Pass**, **Pass with risks**, or **Fail**.
   - State clearly what was verified, what failed, and what could not be tested.
   - Never fabricate test execution, pass counts, or coverage.
