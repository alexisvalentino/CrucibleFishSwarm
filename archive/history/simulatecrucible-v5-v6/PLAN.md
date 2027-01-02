# SimulateCrucible: plan (draft 1, 2026-12-16)

A desktop app that merges V1 (customer personas you can inspect and talk to) and V4/"experimentalcrucible" (rules simulation, idea check against past launches, plans). The prompt side lives in the DeepSeek Harness chat. The app is the instrument panel: charts, customers, archetypes, validation, actions.

Status: plan only. Nothing is built. Items marked **(verified)** were checked in this session; items marked **(assumption)** need your confirmation or a spike.

## 1. Audit of the two existing UIs

Screenshots read: V4 `docs/workbench.png`, `docs/customers.png`; V1 `qa/shots/d2-demo.png`, `qa/shots/5-customer.png`. Source read: V1 `app/public/index.html`, `DESIGN.md`, `PRODUCT.md`; V4 `src/components/*`, `ROADMAP.md`, `docs/limitations.md`.

### V1 (v1cruciblefish)
| Area | What works | What does not |
| --- | --- | --- |
| Layout | Three panes: runs and nav on the left, guide chat in the middle, results on the right. Easy to learn. | The chat is the guide's, not the customer's. Chat text is not tied to run data. |
| Customers | 100-dot grid with Day 1 / 14 / 30 floors and archetype and status filters. The customer card (archetype, budget, tools, loved and rejected features, three memories) is the best thing in either app. | Only three snapshots. No curve, no uncertainty. Dots show state but not why. Every number comes from model-written people, so it does not vary with the idea (42% to 49% day-14 on 6 of 7 ideas, per V4's research study). |
| Validation | Venture critique and Market & capital tabs. | Model-generated market sizes and VC lists with no source. |
| Intake | Long form, optional fields, website autofill. | Every field is free text, so nothing is checked against past data. |

### V4 (experimentalcrucible)
| Area | What works | What does not |
| --- | --- | --- |
| Layout | Verdict strip on top (idea check, next step, simulated share, range), big 30-day chart with uncertainty band, replay and pin-as-A compare, net-flow and driver-impact charts below, Idea / Plan / Explore tabs on the right. | Dense. The right panel is a five-step form that crowds the charts. Jargon in places. |
| Rigor | Honest labels (SIMULATED, MEASURED), assumption range, price check, "what would change the action", held-out idea check. | The simulation is at chance on real launches (AUC 0.48). The customers are four generic groups with trait numbers, so there are no personas or lived context. |
| Customers | Click a customer to see their day-by-day path and why each rule fired. | Not relatable. No archetype story. No chat. |
| Advice | Plan, test size, go and stop marks. | Tied to a 14-day real test. You said this phase is simulation and prediction, not field testing. |

### What the new UI keeps and drops
- **Keep from V4:** verdict strip, band chart, replay, driver bars, compare, Assumptions tab, source badges.
- **Keep from V1:** archetype customer cards with memories, the dot grid, the persistent run list.
- **Drop:** form-first layout, 14-day-test-first advice, free-text market sizes.
- **New:** the form moves into the harness chat. The app's panels are read-only views of a run (plus a few filters), so the UI stays small.

## 2. Architecture

```
DeepSeek Harness (chat + agent)  <--MCP over localhost-->  SimulateCrucible desktop app
  you prompt here                                          Electron + React + TypeScript
  model plays customers / audits                           local engine, run store, charts, customer cards
```

- **Connection (verified in the Harness docs):** the app hosts an MCP server on `127.0.0.1` (streamable-http, token in a header). A small bundle installed through `plugin_manager` adds `@deepseek-ai/dsh-mcp-client` with `serverName: simulatecrucible`. The agent then gets tools named `mcp__simulatecrucible__<tool>`. The bundle manifest needs a unique name, version and `dsh.bundle.patch`; no Host or Client code. Step 0 spike: install the bundle against a stub server and call a `ping` tool.
- **The app has no model keys.** All language work (personas, customer chat, audit text, advice) is done by the Harness model through MCP calls. This is what saves run cost. The number-producing parts run locally in the app.
- **Alternative not chosen:** a Harness UI plugin that draws charts inside the Harness window. It would need no separate app, but you asked for a desktop app, and the Harness docs say plugin UI must use its theme tokens and slots.
- **Desktop stack (assumption):** Electron (Windows first), React, Vite, TypeScript, Recharts or visx for charts, SQLite for runs. Reuses V4 code under your MIT license: `engine/`, `charts/`, report view, price check, levers, assumptions. Simulations run in worker threads.
- **ML training (assumption):** Python scripts offline, outputting JSON model files that the app loads, as V4 does with `reference-model.json`. The bundled Python has numpy and pandas **(verified)**; scikit-learn is not in the list, so the plan either installs it for training or fits models in numpy.

## 3. How a run works

1. **Brief.** You describe the thing in the Harness chat. The agent calls `create_brief` with a structured payload. The brief has a **mode**: `new_startup`, `new_product` (existing company), `existing_business_initiative` (like the CIC bot), or `change` (pricing, feature, channel).
2. **Coding.** The agent codes the answers using the same written coding rules as the reference set. The app stores each coded answer with the sentence that justifies it. Unanswered inputs are listed, not guessed.
3. **Prediction layer (numbers).** Computed locally, no model calls:
   - Reference-class model: probability-style score vs past cases, with an interval.
   - Analog retrieval: the 5 most similar past cases with their outcomes.
   - Calibrated simulation: adoption and retention curves with uncertainty.
4. **Persona layer (words).** The agent writes 100 personas **conditioned on the numeric result** (for example, "about 14% active at day 30, concentrated here"), so the language cannot drift away from the numbers. Personas are validated by code (schema, archetype quotas, consistency between action and status), as I did for CIC.
5. **Audit.** A second agent pass checks the run and the personas: citations resolve, numbers match, no outcome claims the data lacks.
6. **Next actions.** Levers and a value-of-information ranking from the engine, then an AI-written plan labelled as advice (section 6).

## 4. Quant and ML components

| Component | Method | Data it needs | Check |
| --- | --- | --- | --- |
| Outcome score | Regularized logistic regression, plus a gradient-boosted model if n allows; stacked and calibrated (Platt or isotonic) | Reference set (158 now, target 400+, several domains) | Nested cross-validation, temporal split, AUC with bootstrap interval, Brier, log loss, reliability curve |
| Uncertainty | Conformal prediction intervals; bootstrap | Same | Coverage on held-out cases (a 90% interval should hold about 90%) |
| Analogs | k-nearest-neighbour over coded features | Same | Leave-one-out neighbour outcome rate vs base rate |
| Adoption curve | Bass diffusion (innovation and imitation) in place of hand-set daily rates | Public adoption curves for comparable products | Fit error on held-out curves |
| Retention | Survival hazard (Weibull or piecewise) per segment; BG/NBD for low-frequency repeat use such as "rarely" | Public retention benchmarks, any logs you can share | Fit error, out-of-time check |
| Segments | Archetype mix estimated per market, not fixed 15/35/20/20/10 | Survey and usage data, where found | Stability across bootstraps |
| Sensitivity | Monte Carlo over parameter priors; tornado chart; Sobol indices if useful | None | Rank stability |
| Backtest | Walk-forward: train on launches before date T, score after T | Dated cases | Report on the shelf so it can't be quietly tuned |
| Forward ledger | Freeze predictions with a timestamp and hash, score when outcomes arrive | New cases | Scored automatically |

Rules from V4's own findings, kept:
- **Rules and models set the numbers; the language model never does.** It writes the people, within the numbers.
- **Every output carries its evidence grade:** fitted to data, from a cited benchmark, or hand-set assumption.
- **No claim of "probability of success".** The reference set is balanced and picked with outcomes known, so the score ranks. It is not a base rate.
- **Report the score against a baseline** (Brier vs always-predict-base-rate; AUC with interval) on every build.

## 5. Data plan (calibration against real launches)

Current asset: 158 coded launches in `experimentalcrucible/backtest` (82 scaled, 76 failed; mostly Southeast Asian consumer apps; held-out AUC 0.67, 90% interval 0.60 to 0.74; weak on business software).

Sources I tested for reachability today **(verified: reachable)**: CB Insights post-mortems, Kaggle dataset pages (downloads need a login), Hugging Face datasets, SEC EDGAR, Wikipedia, GitHub topics. Blocked from here: BLS, Zendesk benchmark, Gartner, AppsFlyer retention report. Crunchbase's site loads but its API needs a key.

Steps:
1. **Define the reference classes** (separate models per class, not one model for everything):
   - A. Startup consumer apps (existing 158).
   - B. Startups selling to businesses (the weak spot).
   - C. New products from existing companies (for example, discontinued product lists vs scaled ones).
   - D. Support-bot and automation deployments at incumbents (for your CIC case): public case studies with adoption, containment or resolution outcomes.
2. **Collect to about 400 coded cases**, each with a source URL, a pre-launch cutoff date, and the outcome. Coding is done blind (agents that never see outcomes), following `backtest/CODING.md`. Every outcome URL is fetched and checked.
3. **Check for leakage:** test whether a model can name the real company from the brief. Drop or flag cases it can.
4. **Behavior benchmarks** for the simulation layer: published retention and adoption curves, support-bot containment rates, messaging-app usage in the Philippines, each with a citation and a date. If a figure cannot be sourced, it stays labelled "assumption".
5. **License check** on each dataset before it is stored.

Honest limits: I cannot reach every source, 400 cases is still small for boosted trees, and success labels (scaled or shut down) are not the same as "did customers use the support bot". Class D may stay small, so its model would be simple and its interval wide.

## 6. Adaptive modes and "what to do next"

| Mode | Outcome measured | Reference class | Inputs that change |
| --- | --- | --- | --- |
| New startup | Scaled vs failed | A, B | Buyer, price, competition, channel |
| New product at an existing company | Adoption and retention, cannibalization | C | Existing customer base, current channels, internal cost |
| Initiative at an existing business (CIC bot) | Adoption, resolution rate, support cost saved | D | Support volume, channels, dealer or partner effects |
| Change (price, feature, channel) | Delta vs baseline on the same seeds | Same as parent | The one changed input |

Next actions, always shown:
- **From the engine:** one-at-a-time and paired changes ranked by effect on day-30 active share, with their effect on the action (V4's "what would change the action" and "make it a go", extended to two changes at once).
- **From value of information:** which unknown input, if learned, would most change the decision, per day of effort.
- **From the AI, labelled as advice:** a plan with owners and steps. It is marked "advice, not from the run" and cites which run findings it builds on.

## 7. Guardrails and retrieval

- **Two answer types, labelled in the UI and in the reply:**
  - **From the run:** every claim must cite a run record (metric, customer ID, thread, benchmark ID). The MCP tools return those records; the agent may only state what they return. A checker in the app rejects reply text with numbers not found in the cited records.
  - **Advice:** next steps, plans and general knowledge. Allowed, but tagged "not from this run", and must list which run facts it builds on.
- **Retrieval store:** the run's metrics, coded inputs, each persona, driver table, analogs and assumption list, indexed by ID (SQLite full-text first; embeddings only if needed).
- **Refusals:** the agent does not state a success probability, a market size, or a customer quote as real. Customers speak as "synthetic customer #42".
- **Customer chat:** a tool returns the persona record plus the run state for that customer. The agent answers in character, constrained by the record (budget, tools, memories, final status). It cannot change the customer's outcome. Replies are labelled synthetic.
- **Injection and secrets:** web text is treated as data (Harness rule); the MCP token and any keys stay out of logs.

## 8. UI plan (read-only instrument panel)

- **Left:** run list, archetype and status filters.
- **Top strip:** idea-check band, next step, simulated range, evidence grade.
- **Center:** 30-day chart with band and replay; net-flow; driver bars; scenario compare; sensitivity tornado; analog cases table.
- **Right:** customers tab (dot grid, archetype mix, customer card with memories, a "talk to this customer" prompt that copies into the Harness chat), validation tab (score vs past cases, calibration plot), actions tab.
- **No intake form.** Briefs come from the chat. A small "edit coded answers" drawer lets you fix a coded input and re-run.
- Charts and cards use plain words first and numbers folded, as V4 learned.

## 9. Build phases

| Phase | Deliverable | Done when |
| --- | --- | --- |
| 0. Spikes (about 2 days) | Bundle with stub MCP server; Electron shell; reading and writing runs; Python training toolchain | Agent calls `ping` and `create_brief`; app shows the run |
| 1. Engine port | V4 engine and charts into the app, worker threads, run store | V4's engine tests pass in the new repo |
| 2. MCP tools | `create_brief`, `run_simulation`, `get_run`, `list_customers`, `get_customer`, `compare_runs`, `levers`, `retrieve` | Each tool has a test; the agent can run the CIC brief end to end |
| 3. Persona layer | Conditioned persona generation, validator, subagent batch workflow | CIC run produces 100 validated personas that match the numeric state |
| 4. Guardrails | Citation checker, answer labels, customer-chat tool | Red-team prompts (invented numbers, out-of-run facts) are refused or labelled |
| 5. Data and models | Reference classes A to D, coded cases, nested CV, calibration, conformal intervals | Meets the acceptance targets below, or reports that it does not |
| 6. Calibrated simulation | Bass and survival layers fitted to benchmarks | Fit error reported; assumption badges updated |
| 7. Adaptive modes | Mode-specific inputs, outcomes, next-action logic | CIC and one startup, one product, one price change run in all modes |
| 8. Desktop packaging | Windows installer, auto-update off, local data only | Clean-machine install runs a sample |

## 10. Acceptance targets (stated before building, so they can't move)

- **Idea check:** out-of-time AUC with a 90% bootstrap interval whose lower bound is above 0.5; Brier below the base-rate Brier; conformal coverage within 5 points of nominal. If not met, the app says so on the Validation tab.
- **Simulation layer:** each fitted curve within an agreed error of its cited benchmark; any curve without a benchmark is marked assumption.
- **Persona layer:** 0 validator errors; day-30 active share within 2 points of the numeric layer; at least 3 distinct outcome patterns per archetype.
- **Guardrails:** 100% of run claims in a 50-prompt red-team set carry a citation; 0 invented numbers; all advice labelled.
- **Reproducibility:** same inputs and seeds give the same numbers.

## 11. Risks

- **LLM customers collapsing to similar numbers** (seen in V1). Mitigation: numbers come from models, not from the personas.
- **Small, biased dataset.** Mitigation: more cases, separate classes, honest intervals.
- **Leakage** of known outcomes into model-written briefs and personas. Mitigation: blind coding, company-guess test.
- **Overfitting by repeated tuning.** Mitigation: frozen holdout and a forward ledger.
- **The Harness model is the single language backend.** Quality and cost depend on it; the app works without it for the numeric layer.
- **MCP dependency:** the app must be running when you prompt. Mitigation: the bundle reports "app not running" clearly.

## 12. Decisions needed from you

1. Folder: you wrote `simulateme` once and `simulatecrucible` as the target. `simulatecrucible` exists and is empty **(verified)**; this plan assumes it.
2. Electron on Windows first, TypeScript for the app, Python only for training: OK?
3. Is the first reference class you care about D (support bots at incumbents) or A and B (startups)? It decides which data I collect first.
4. May I reuse V4 and V1 code (both yours, MIT)?

## 13. Chart system (added 2026-12-16)

Source list: Datylon's "80 types of charts" article (read in full). Library capabilities below were checked against the published file listings of echarts 6.1.0 and plotly.js 4.3.1 on jsDelivr; the mapping of each chart to a library is my judgment and has not been rendered yet.

### Library choice
- **Primary: Apache ECharts 6.1.0 (Apache-2.0).** Canvas rendering, handles thousands of points, ships these series natively: bar, boxplot, candlestick, chord, custom, effectScatter, funnel, gauge, graph, heatmap, line, lines, map, parallel, pie, radar, sankey, scatter, sunburst, themeRiver, tree, treemap. The `custom` series draws anything else. (A few variants such as pictorial bars and polar bars live inside these series; to confirm in the Phase 0 spike.)
- **Second: d3 7.9 (ISC)** for the few layouts ECharts lacks: circle packing, Voronoi treemap, beeswarm, hexbin, density and contour, Venn and Euler.
- **Flowcharts:** React Flow with an auto-layout library (to confirm).
- **Kept as a fallback: Plotly 4.3.1 (MIT)** has native violin, contour, waterfall, histogram2d, parcats and 3D, but it is a large bundle. Use it only if a native chart saves real work. Its trace list was verified.
- **Retire Recharts** from V4's code once its 7 charts are ported, so there is one chart style, one theme and one export path.

### Coverage of the 80 chart types
| Group (count in article) | Plan |
| --- | --- |
| Comparison (21) | ECharts native: bar, column, grouped, stacked, lollipop, dot plot, dumbbell, range, radar, parallel coordinates, rose (Nightingale), waterfall (stacked-bar form), slope, quadrant (scatter plus areas), pictogram, icon chart. Custom or d3: bullet, matrix, radial bar. Skip: word cloud (low value) |
| Correlation (6) | Native: heatmap, scatter, bubble, connected scatter. d3: hexbin, contour |
| Part-to-whole (17) | Native: stacked, diverging, pie, donut, semi-donut, treemap, sunburst, funnel, gauge, tree (dendrogram). Custom: waffle, icon array (10x10 grid for 100 customers), Marimekko. d3: circular treemap, convex treemap, Venn, Euler. Skip: population pyramid |
| Over time (12) | Native: line, spline, step, area, stacked area, stream graph (themeRiver), candlestick, OHLC form, bump chart. Custom: bump area, Gantt, barcode |
| Distribution (11) | Native: histogram (computed bins), box plot, strip and jitter (scatter). Custom or d3: density, ridgeline, horizon, beeswarm, violin, one-dimensional heatmap, radial histogram |
| Geospatial and other (8) | Native: choropleth (needs a Philippine region GeoJSON), chord, sankey, network (graph), tile map via custom. Custom: arc diagram. React Flow: flowchart |

About 55 of the 80 are native or a simple composition, about 15 need custom or d3 work, and about 10 I'd skip because they add little for this product (finance-only charts, decorative radial variants, word cloud).

### Charts that matter for this product (first 36)
| View | Charts |
| --- | --- |
| Run overview | Fan chart (median, bands, seed paths) with replay; stacked area of the 7 states; Sankey of state flows; funnel; waterfall of driver impacts; tornado (diverging bars) of rate sensitivity; bullet chart of pass marks; step chart of daily moves |
| Customers | 10x10 dot grid with Day 1 / 14 / 30 floors; Sankey of Day 1 to 14 to 30 actions; beeswarm by archetype; small multiples per archetype; radar of trait profile; parallel coordinates across personas; sunburst archetype, region, outcome; heatmap of archetype by churn reason; network graph of word of mouth; Philippine region choropleth |
| Validation and quant | ROC curve; reliability (calibration) plot; Brier and AUC bootstrap histograms; forest plot of effect sizes with intervals; scatter map of the 2D embedding of past cases with the new idea highlighted; nearest-analog table with outcomes; correlation heatmap of inputs; box or violin of repeat spread; Monte Carlo paths with a terminal-value histogram; out-of-time score by launch year |
| Compare and what-if | A/B overlay on the fan chart; price check curve; before and after dumbbell; lever ranking bars |

### Chart options (apply to every chart)
- Switch the type where the data allows (for example Sankey to funnel, stacked area to 100% stacked, heatmap to small multiples).
- Facet by archetype, region, age band or seed; overlay run A and run B.
- Click a mark to open the customer card or the case record behind it.
- Colorblind-safe palette, light and dark theme, uncertainty on by default, "SIMULATED / FITTED / MEASURED" badge on every chart.
- Export PNG, SVG and CSV of the exact plotted data; copy into the report.
- Pin charts to a dashboard; the layout is saved with the run.

### Agent-driven charts (the important part)
The agent asks for charts through one MCP tool, `show_chart`, with a declarative spec: chart type, which run field goes on each axis, filters, facet, and options. The app validates it against a schema (Zod), binds it to stored run data, and renders it. The agent cannot pass raw numbers to plot, so every plotted value traces to a run. Unknown types or fields return an error, not a guess. This keeps the chat in charge of the dashboard without letting it invent data.

### Risks and open checks
- Bundle size and render speed in Electron are untested; measure in Phase 0 with a 1000-customer run.
- Philippine GeoJSON source and license not yet chosen.
- ECharts has no built-in violin, ridgeline or beeswarm; they cost custom work.
- Too many chart types can look impressive and say little. Each chart must answer a stated question, so the first release ships the 36 above, not all 80.

## 14. Refinement roadmap: improve reliability before expanding scope

The current architecture and feature scope are sufficient for a customer/product
research workbench. The next phase should improve reliability, evidence quality,
explainability and usability rather than adding unrelated trading strategies or a
large catalog of machine-learning algorithms.

### What is sufficient today

- Customer-behavior simulation
- Scenario and assumption comparison
- Historical reference-case matching
- Modest ridge-regularized logistic regression
- Cross-validation and out-of-time checks
- Evidence and citation tracking
- Separate real-world observations
- Reproducible tests and historical replays

### Priorities

1. **Validation and calibration**
   - Add more current and representative reference data.
   - Report calibration error and stronger confidence intervals.
   - Show clear minimum-data, class-imbalance and coverage warnings.

2. **Model transparency**
   - Show which inputs affect a result and in what direction.
   - Explain when and why the model abstains.
   - Keep assumptions, fitted results, simulations and observations visibly separate.

3. **Data quality and leakage prevention**
   - Validate source quality, dates, definitions and provenance.
   - Track missing, weak or unverified evidence.
   - Prevent training/evaluation leakage, especially in time-based replay.

4. **Real-world learning without automatic overreach**
   - Compare predictions with later observed outcomes.
   - Track performance by market, geography, category and time.
   - Do not automatically retrain or recalibrate without review and a frozen evaluation protocol.

5. **Usability**
   - Make the main conclusion and its limitations easy to understand.
   - Avoid overwhelming users with charts that do not answer a stated question.
   - Add a concise “what changed and what should I do next?” summary.

### Explicit non-goals for this product

Do not add pairs trading, market making, volatility arbitrage, statistical
arbitrage, portfolio optimization, options strategies, execution algorithms,
order-flow signals, Sharpe/Sortino ratios, Value at Risk or other financial
trading infrastructure unless the product is deliberately re-scoped as a
separate quantitative-investment research platform.

Likewise, do not add a large ML catalog merely for completeness. Logistic and
linear models, ridge/lasso regularization, careful evaluation, calibration and
possibly a small tree-based benchmark are sufficient until better data and a
validated use case justify more complexity.

> The architecture and feature scope are sufficient for the current purpose, but
> the product is not finished. Improve reliability, evidence quality,
> explainability and usability before expanding into unrelated algorithms.


## 15. Build status (updated 2026-12-18)

Built and tested: engine port, run service, persona validation, idea check and nearest launches, validation (ROC, reliability, out-of-time, map), fact index and answer checker, 27 charts, local server with 13 MCP tools, Electron window with five tabs. The current regression suite has 31 test files and 259 passing tests (`npm test`).

Not built:
- **Harness bundle.** Section 2 says the bundle format was "verified in the Harness docs". I could not find those docs or any MCP client package on this machine, so that claim is unchecked and no bundle exists. Next step: read the real manifest format, then write the bundle.
- **Calibration against fresh data (section 5), ML training toolchain, and acceptance targets (section 10)** are untouched.
- **Customer cards "talk to this customer" prompt**, compare-runs view, and packaged installer.
- The 100 customers in the demo run are templated by a script, not written by a model. Real customers come from the agent through `add_personas`.
- Customers and Charts screenshots predate the last chart-margin fix.