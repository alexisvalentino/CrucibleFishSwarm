# Debugging and Root Cause

## Method
1. Read the full error message, stack trace, and exact reproduction command before forming a theory.
2. Reproduce the failure cleanly and shrink it to the smallest deterministic case (minimal input / seed / test).
3. Inspect the actual code path and data state instead of guessing; check boundary values, types, async timing, encoding, and Windows path differences.
4. Fix the underlying root cause with the smallest safe change. Never silence exceptions or add hacky retries without fixing why it broke.
5. Re-run both the reproducer and adjacent tests to confirm no regression.

## Output Shape
- **Root cause:** Plain one-sentence explanation of why it failed.
- **Fix applied:** Exact file/area changed and why it solves the cause.
- **Verification:** Exact checks run and pass/fail results.
- **Remaining risk:** Anything not covered by the check.
