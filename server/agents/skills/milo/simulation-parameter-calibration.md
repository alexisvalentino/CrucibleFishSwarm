# Simulation Parameter Calibration

## Method
1. List every input parameter the simulation needs (awareness, discovery, trial, activation, conversion, price sensitivity, churn, referral, cycle time).
2. Anchor each parameter to observable market reality: filings, published benchmarks, competitor funnels, or the user's own pilot data.
3. Express every parameter as a **low / base / high** range with explicit units (per day vs per month, per lead vs per user) and source date.
4. Assign a confidence tag: **Observed (own data)**, **Benchmarked (public analog)**, or **Assumption (untested guess)**.
5. Flag correlated parameters (e.g., aggressive discounting lifting conversion while raising churn) so simulations do not combine impossible best cases.

## Output Shape
- **Parameter sheet table:** Parameter, Unit, Low, Base, High, Confidence, Source/Basis.
- **Top 3 uncalibrated assumptions** that deserve real-world testing first.
