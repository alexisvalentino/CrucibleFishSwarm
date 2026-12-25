# Test Plan and Edge Cases

## Method
1. Extract explicit acceptance criteria and implicit invariants from the spec, code, or user request.
2. Build a risk-ordered matrix covering: happy path, empty/null/zero inputs, upper/lower bounds, invalid types/formats, duplicate actions, and partial failures.
3. Add domain-specific checks: state-machine illegal transitions, timezone offsets (UTC+8), Unicode/encoding, and Windows file-path / line-ending edge cases (`\` vs `/`, spaces in paths, CRLF).
4. Note whether each case is best checked automatically (unit/integration) or manually, with expected exact output.

## Output Shape
- **Test matrix:** ID, Category, Scenario/Input, Expected Result, Priority (P0/P1/P2).
- **High-risk gaps:** Areas currently untested or ambiguous in requirements.

## Rules
- Prioritize failure modes that corrupt data, leak secrets, break reproducibility, or silently produce wrong numbers.
