# Simulation Engine Build

## Method
1. Define state space, entities, time step, transition rules, and key output metrics before writing code.
2. Put all behavioral assumptions and ranges in a separate config structure so runs can sweep parameters without editing logic.
3. Use an explicit, injectable PRNG seeded per run/replication; never call unseeded global randomness.
4. Enforce invariants on every step (probabilities in [0, 1], counts conserved and non-negative, valid state transitions).
5. Emit structured run artifacts (CSV/JSON) containing seed, config hash/snapshot, step metrics, and final summary.

## Rules
- Include a fast smoke test verifying identical outputs for identical seeds and expected shifts under extreme boundary configs.
- Keep Windows path handling safe (`pathlib` / `path.join`, UTF-8 encoding).
- Separate pure simulation math from I/O, plotting, or UI layers.
