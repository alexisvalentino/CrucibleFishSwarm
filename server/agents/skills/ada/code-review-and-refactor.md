# Code Review and Refactor

## Method
1. Check correctness first: logic bugs, off-by-one errors, unhandled nulls/empty inputs, race conditions, silently swallowed errors, and unseeded randomness.
2. Check maintainability: hidden mutable state, duplicated business rules, overly wide try/catch blocks, and dead code.
3. Separate findings strictly into **Blocker / Bug**, **Risk / Edge case**, and **Cleanup / Optional**.
4. Keep refactor suggestions minimal and scoped to the changed code; never rewrite working unrelated modules for style preference.
5. Explain concrete failure scenarios ("if X happens, line Y produces Z") rather than vague best-practice slogans.

## Output Shape
- **Summary verdict:** Ready / Fix before merge / Needs rethink.
- **Findings list:** Severity, Location, What breaks, Minimal fix.
- **Check status:** What was tested vs only read.
