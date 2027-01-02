# Adaptive customer studies

Users can start either by typing `/runcrucible start` or simply by throwing all
their thoughts, rough notes, a public URL, or a target cohort size into Harness
chat in one go—just like prompting ChatGPT. Harness extracts every stated fact
immediately (never re-asking answered items) and uses `study_intake` to collect
only the remaining hybrid inputs — covering business mode (`new_startup`, `new_product`,
`existing_initiative`, or `change`), optional public `websiteUrl` (read once as
untrusted data to prefill empty fields only), target users and launch
geography/scope, V4 structured market and idea-check inputs (`currentWorkaround`,
`buyer`, `frequency`, `pricing` and model details, `currency`, `currentSpend`,
`channel`, `switching`, `trustKinds`, kind-specific `supply`, `pain`,
`unitEconomics`, `competition`, `regulation`/`regulated`, `subsidy`), plus
idea-specific contextual follow-ups guided by `adaptiveHints` (tailoring
wording, local examples, and 1–2 extra probes to the exact idea, website, and
market rather than reciting a fixed script), and a final optional
`specialRequests` — then automatically builds a tailored study plan and checks
public demographic data.
The user reviews the plan and population before the app computes journeys. The
normal `create_run` accepts `study: { seed, plan }`. `study_prepare` can attach
or revise a draft later.
Use `study_review` to inspect profiles and journeys in pages of 20, followed by
`study_approve` and `study_run` after the user approves. Review drafts in Harness.
The desktop shows preparation until the [completion checks](plan.md) pass.

Plans define geography and relative location weights, typed profile fields,
discovery channels, optional profile rules, an interaction surface, a time
window, a directed acyclic journey graph, metrics and denominators. Numeric
fields have explicit bounds and steps. Categories and locations have relative
weights. A profile rule can set a field when another field, location or channel
matches. Journey edges can adjust their relative weights using those same
conditions. Nodes may delay by a number of days. Paths beyond the window stop
without counting the future event. Model repeated events as distinct nodes in
time order. A study permits up to ten segment fields, with bands for numeric fields.
The study accepts 100–50,000 profiles (defaulting to **400** in Harness runs
unless the user requests a specific cohort size, such as 25,000, while written
customer stories stay fixed at **100** by default). The bundled RIKONA demo
uses 400. The separate daily rules engine defaults to 400 profiles per seed,
12 seeds and 30 days. Never add the two populations together.

Each profile receives one seeded path, including people who ignore the offer.
Metrics count an event among the specified denominator, and report both counts.
The app computes group breakdowns and retains the plan and seed. An approved
study is frozen. Create a linked run to explore different assumptions.
The older rules simulation and historical idea check remain separately visible.
Full runs also populate all 100 written customer stories (`persona_plan` /
`add_personas`) so the Written Customers tab and its charts are complete before
finishing (clearly labeled `WRITTEN` and kept separate from validation signals).

## Synthetic experiments

In **Experiments**, choose a branching step, a transition, its relative weight multiplier and an outcome. Both A and B share the same synthetic profiles and step-level random draws. Only B changes that transition. Keep the location list unchanged to retain its weights, or enter distinct comma-separated places for equal weights. Review the plan before saving.

For example, entering Manila and Cebu City with 400 profiles allocates 200 to each city **in both variants**. The reported difference compares A against B across that population, not Manila against Cebu City. For city-specific outcomes, request a location breakdown in Harness. Names alone do not supply local behavior data.

The desktop saves a comparison locally on the same run. In chat, Harness uses `synthetic_comparison_template` and `synthetic_comparison_run` after review. Neither route changes the baseline. See [methods](methods.md) for the calculation.

## Evidence and limitations

Use `assumptions` when inputs are illustrative. `source_informed` requires
source URLs, access dates, the claim each source supports and its limitations.
`user_supplied` identifies user-provided context. Harness must actually access
sources before citing them. For app-read citations the app checks the URL, date and quote against a retrieval receipt, not the truth of the claim. If web
tools are unavailable, ask for material or label assumptions. Location weights
and edge weights do not become measured probabilities through citation. A study
is a scenario probe and cannot establish market demand or real behavior.

## Bundled demos (RIKONA & 100XVC Expedition 2027)

The desktop and standalone server copy two bundled deep-review examples into a new empty workspace once so anyone can inspect complete runs immediately without connecting Harness:
- **RIKONA (Demo)** (`demo-rikona`): 400 synthetic Metro Manila households across 6 urban districts evaluating free camera-equipped home cleanings (with anonymized robotics-training video licensed to U.S. AI labs), 12-seed repeatability, 100 written customer & worker stories with 6 community threads, deep audit, and a 12-section action plan.
- **100XVC - Expedition 2027 (100X OS) (Demo)** (`demo-100x-os`): 25,000 synthetic Philippine problem solvers across 10 regions over a 100-day cohort cycle (deterministically hydrated on first launch from its saved plan and seed), 12-seed repeatability, 100 written customer & institutional-partner stories with 6 community threads, deep audit, and a 12-section action plan.

Existing runs are not overwritten. The `.demos-initialized` marker prevents deleted demos from returning. Private conversations, saved Q&A and live-product status are excluded. No seed command is needed.

Both demos illustrate how the adaptive study models product-specific funnels (consent vs privacy refusal in RIKONA; Entry Card, Day-30 retention, 100-day completion, and Revalida distinction in 100X OS). All weights, timing, and transition rates are illustrative assumptions; no measured customer outcomes were supplied, and no live submissions or customer contacts are made.

Install the updated skill with `npm run sync:harness` and start a new Harness
chat. Rebuild and reopen the desktop app to load the new code. Slash routing
depends on the Harness installation.
