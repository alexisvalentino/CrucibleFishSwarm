# Technical reference

How the app is built and run: the simulation, the privacy rules, the code layout, configuration, tests and deployment. For a plain-words explanation start with [How it works](<how-it-works.md>). [Back to the README](<../README.md>)

## How it works

For a longer walk-through with the real numbers, worked examples of the maths and a section on bias, read [How CrucibleFish works, in plain terms](<how-it-works.md>).

### In plain terms

1. **You describe the idea.** Only the market inputs change the rule-based numbers, so two ideas with the same market inputs get the same baseline whatever they are called. The AI review is what reads the wording.
2. **It creates 100 fictional customers** in four groups (Core Urban, Power User, Budget, Late Majority). Each gets five traits with random variation: need, price sensitivity, trust needed, connectedness and engagement. At the start, 8% have heard of the idea.
3. **It plays out 30 days.** Each day, each customer can make one move. The chance of each move starts from a hand-set base rate and is pushed up or down by the drivers, the market inputs, word of mouth from 6 contacts and the AI review.
4. **It repeats with 5 sets of random draws** and reports the middle result (P50) and the range (P10 to P90).
5. **It explains the result** by switching each driver off in turn, picks one action using fixed rules, and builds the plan.
6. **You check it against reality** by running the plan's 14-day test with real people and counting the result against its go and stop marks.

### System overview

```mermaid
flowchart TB
    subgraph Browser
        UI[React workbench UI]
        Hook[useWorkbench state hook]
        Worker[Web Worker: simulation engine]
        Privacy[Customer data reducer]
        Store[(Run store: localStorage)]
    end

    subgraph Server["Server: Vercel functions / Vite dev middleware"]
        Status[GET /api/status]
        Assist[POST /api/ai-assist]
        Evidence[POST /api/evidence]
        Autofill[POST /api/autofill]
        Guide[POST /api/guide]
        Audit[POST /api/audit]
        Judge[POST /api/judge]
        Guard[Zod validation, same-site check, size cap, token check, rate limit, redaction, injection screen]
    end

    OpenAI[(OpenAI Chat Completions)]
    Firecrawl[(Firecrawl v2)]

    UI <--> Hook
    Hook -- RunConfig --> Worker
    Worker -- EnsembleResult --> Hook
    UI -- CSV or JSON file --> Privacy -- group counts only --> Hook
    Hook <--> Store
    Hook --> Status
    Hook -- brief, aggregates --> Guard
    Guard --> Assist --> OpenAI
    Guard --> Evidence --> Firecrawl
    Evidence --> OpenAI
    Guard --> Autofill --> Firecrawl
    Autofill --> OpenAI
    Guard --> Guide --> OpenAI
    Guard --> Audit --> OpenAI
    Guard --> Judge --> OpenAI
```

The simulation never runs on the server. API keys stay on the server.

### One transition

Each profile's chance of making a move on a given day is a logistic function of:

```text
base log-odds for the transition
+ sum of driver effects × driver sensitivity
+ market offsets from who pays, price against its reference, frequency, trust, pain, switching effort, channel and provider coverage (capped per transition)
+ AI segment adjustment (AI-Assisted only, at most 3 per segment, each within ±1)
+ word-of-mouth signal from adopters and churners
```

Random draws use a seeded generator, and every idea uses the same seed, so the same inputs always reproduce the same run.

### Customer states

```mermaid
stateDiagram-v2
    [*] --> unaware
    unaware --> heard: aware
    heard --> trying: try
    trying --> using: adopt
    trying --> stopped: dropTrial
    using --> paying: pay
    using --> stopped: lapse
    paying --> stopped: churn
    stopped --> trying: winback
    stopped --> left: leave
    left --> [*]
```

**Active share** is the share of profiles in `using` or `paying`.

### Drivers

| # | Driver | # | Driver | # | Driver |
| --- | --- | --- | --- | --- | --- |
| 1 | Workaround Gap | 6 | Switching Cost | 11 | Competitor Pressure |
| 2 | Onboarding Friction | 7 | Core Value | 12 | Support Load |
| 3 | Price Friction | 8 | Channel Reach | 13 | Feature Depth |
| 4 | Social Contagion | 9 | Habit Formation | 14 | Referral Incentive |
| 5 | Trust Blocker | 10 | Trigger Events | 15 | Segment Fit Gap |

The app defines 15 drivers and every new run measures the first 10 (depth is no longer a setting; only older saved runs can carry depth 5 or 15). A driver's contribution is the change in mean day-30 active share when it is switched off. Interactions are not separated.

### Recommendation rules

```mermaid
flowchart TD
    A[Day-30 P10, P50, P90 and end slope] --> B{"P50 ≥ 25% and band ≤ 16 pts?<br/>(profile-count spread taken out)"}
    B -->|yes| PROTO["Test a small build (PROTOTYPE)"]
    B -->|no| C{"Band wider than 16 pts?"}
    C -->|yes| TEST["Just test (TEST FIRST)"]
    C -->|no| D{"P50 under 10%?"}
    D -->|yes| TRIM["Narrow, then test (TRIM)"]
    D -->|no| E{"Still climbing faster than 0.4 pts/day?"}
    E -->|yes| WAIT["Test as it is (WAIT BEFORE PIVOT)"]
    E -->|no| HOLD["Fix, then test (HOLD)"]
```

The thresholds are in `VERDICT_RULES` in [src/engine/simulate.ts](<../src/engine/simulate.ts>). They were chosen by hand, not fitted to outcomes.

**What would change the action.** After each run, the plan and the report show how far the result is from each threshold, for example "the median is 8.0%, 2.0 pts short of the 10.0% that lifts it out of “Narrow, then test”". They also show single changes that give a different action on the same seeds. The check tries the price check's 7 prices and each way of reaching people, and keeps the nearest price in each direction plus any channel that changes the action, up to 4 lines. **Make it a go** goes further: it tries the best change of each kind a founder can act on (the best of the 7 prices, the best channel, easy switching, no trust worry, an urgent problem), each on its own, and lists those that move day-30 active by half a point or more, best action first, as "N in 100". Both checks reuse the run's seeds and together add about 50 to 60% of the run's time (90 ms on a 190 ms run at 5 × 100), off the main thread ([levers.ts](<../src/engine/levers.ts>)). They show how the rules respond, not what customers would do.

### Market evidence

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as /api/evidence
    participant F as Firecrawl
    participant O as OpenAI

    B->>S: brief, readPages
    S->>F: 3 searches, restricted sites excluded (page text only if readPages)
    F-->>S: results
    S->>S: Drop restricted, off-topic and injection-like results, wrap page text
    S->>O: 1 call: facts with exact quote, stance and optional input change
    O-->>S: facts
    S->>S: Keep a fact only if its quote is in its source, clamp every change
    S-->>B: facts, all pending, plus counts of what was filtered
```

| Fact says | Suggested change | Limit |
| --- | --- | --- |
| What people pay today, with a number in the quote | "They pay today / month" | $1 to $100,000 |
| Safety, privacy, scam or trust worries | Turn on trust risk | — |
| How often the problem happens | "How often the problem comes up" | daily to rarely |
| Workaround gap, price objections, distrust, switching cost, triggers, competitors | That driver's slider | 0.5× to 1.5× |

Each input takes one fact: using a second fact for the same input replaces the first, and the panel names which one. With two or more price facts, **Use the middle price** picks the middle value (the lower of the middle two), always a real quoted price and never an average. **Use all that apply** takes one fact for each input with none in use yet, and leaves facts that disagree (a driver raised by one and lowered by another, two different frequencies) for the founder ([evidence.ts](<../src/engine/evidence.ts>), cceptBest). A fact in use shows what it changed, as a before and after. The For and Against tags are the model's reading and move no number.

Accepted facts (claim and quote only) are passed to the AI review. Each **Find market evidence** click costs about 6 Firecrawl credits (about 12 with **Read full pages**) and 1 model call.

## Privacy and safety

- **Customer data stays in the browser.** CSV or JSON files under 1 MB with 10 to 10,000 rows are reduced to counts by status, activity band and feature band. Groups under 5 rows roll into Other, and fields that look like names, emails, phones or IDs are dropped. Nothing from the file is sent anywhere.
- **Keys stay on the server.** They never use the `VITE_` prefix, and the server never accepts a provider key from a request.
- **Inputs are validated** with Zod, bodies over 64 KB are rejected, and only POST is accepted (GET for `/api/status`).
- **Text is redacted.** Emails, phone numbers and card-like numbers are replaced before any text reaches OpenAI or Firecrawl.
- **Requests from other sites are refused.** Every POST route returns 403 when the browser marks it cross-site (`Sec-Fetch-Site: cross-site`) or its `Origin` host differs from the server's, so a page elsewhere can't spend your provider credit through a visitor's browser. Calls without either header (curl, scripts) still need `CRUCIBLE_API_TOKEN` when it is set.
- **Run context is screened before the audit and Ask.** Any text in it that looks like instructions to the AI is replaced with a placeholder before the model sees it.
- **Fetched web content is untrusted.** Restricted sites are skipped, results sharing fewer than 2 topic words with the query are dropped, pages that look like prompt injection are withheld, and page text is wrapped in delimiters it can't close. OpenAI and Firecrawl calls have timeouts and response size caps, and provider error bodies are never passed through.
- **Optional shared token.** With `CRUCIBLE_API_TOKEN` set, every POST route requires `Authorization: Bearer <token>`, compared in constant time. Users enter the token under **Advanced** (the field appears only when the server asks for one). It is kept in `sessionStorage`, so it is cleared when the tab closes and is never saved with runs or backups.
- **Per-address limits** per 10 minutes: 10 AI reviews, 6 evidence searches, 6 auto-fills, 30 Ask questions, 10 audits and 10 AI write-ups. They are kept in memory, so each server instance counts separately. They slow abuse but are not a security boundary.
- **CSV export** escapes cells a spreadsheet would run as formulas.
- **Security headers.** [vercel.json](<../vercel.json>) sets a same-origin Content-Security-Policy, HSTS, `nosniff`, `X-Frame-Options: DENY`, a strict referrer policy and a Permissions-Policy. [e2e/csp-check.mjs](<../e2e/csp-check.mjs>) fails on any violation.

## Project structure

```text
api/                     Serverless function entry points: status, ai-assist, evidence, autofill, guide, audit, judge
server/
  handlers.ts            AI review, Ask and AI audit (with reference checks), status, rate limits
  evidence.ts            Market evidence: searches, fact extraction, quote check, stance
  autofill.ts            Website auto-fill: URL checks, one scrape, one model call
  web-safety.ts          Restricted sites, relevance filter, injection check, guarded fetch
  http.ts  openai.ts     Validation, token, redaction, errors; strict-schema OpenAI call
  vite-api.ts            Serves the same handlers during `npm run dev`
src/
  engine/
    simulate.ts          Ensemble runner, transitions, word of mouth, verdict, seed ranges, noise labels, rate swings
    drivers.ts market.ts The 15 drivers; market inputs and their offsets
    assumptions.ts       Every number with its source
    actions.ts           Short names and what-to-do lines for the five actions
    advice.ts            Plain-language plan, your next step, the first fix and the pass rule
    compare.ts           Two saved runs side by side: changed inputs, numbers, groups and drivers
    experiment.ts        Experiment ID shared by the saved runs of one idea
    levers.ts            What would change the action: threshold distances and single-input changes
    whatif.ts            What if from day N: one price or channel change partway through, on the same seeds
    customers.ts         Customer card: plain description, contacts behind each move, rule reasons, AI context
    stories.ts           Example customer paths and rule-based findings
    evidence.ts          Accept, ignore and undo market facts
    reference.ts         Idea check: verdict from the model fitted on 158 real launches (reference-model.json)
    privacy.ts pricing.ts run-guide.ts run-context.ts next-steps.ts rng.ts worker.ts types.ts
  components/            Workbench panels, dialogs, report, command palette
    charts/              Adoption chart, net flow, states, causal driver graph (driver-dag.tsx)
  hooks/use-workbench.ts App state, worker, saving, API calls
  lib/run-store.ts       Saved runs (newest 50), persistent storage request (localStorage, Supabase-ready)
backtest/                34-case backtest, 158-case reference set, coding rules (CODING.md), calibration, forward test (forward/)
e2e/                     Browser flows, evidence flows, AI calibration, screen sizes, CSP check
```

## Configuration and API

All variables are server-side only.

| Variable | Used for | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | AI-Assisted runs, Ask answers, market evidence, website auto-fill, AI audit, AI idea check | — |
| `OPENAI_MODEL` | Fast model: Ask answers and website auto-fill | `gpt-4.1-mini` |
| `OPENAI_STRONG_MODEL` | Strong model: the AI review, market evidence, the AI audit and the AI idea check. Reasoning models (gpt-5 and later, o-series) run at low reasoning effort with 4,000 extra output tokens for their reasoning. | `gpt-6-luna` |
| `FIRECRAWL_API_KEY` | Market evidence and website auto-fill | — |
| `CRUCIBLE_API_TOKEN` | Requiring a bearer token on POST routes | Not set |

| Route | Method | Body | Returns |
| --- | --- | --- | --- |
| `/api/status` | GET | — | `{ ai, firecrawl, tokenRequired, aiCallCap, guideCap }` |
| `/api/ai-assist` | POST | `{ brief, depth, maxCalls?, facts? }` | `{ segmentAdjust, rationale, calls, cap }` |
| `/api/evidence` | POST | `{ brief, readPages? }` | `{ searchedAt, queries, readPages, facts, dropped, filtered }` |
| `/api/autofill` | POST | `{ url }` | `{ url, fields, market, readAt, injectionWarning }` |
| `/api/guide` | POST | `{ question, history, asked, context }` | `{ answer, inScope, refs, unmatched, used, cap }` |
| `/api/judge` | POST | `{ brief, facts? }` | `{ answers, verdict, take, forIt, against, mustBeTrue, comparables, dropped, screened }` |
| `/api/audit` | POST | `{ context }` | `{ take, findings: [{ point, detail, source }], caveats: [{ point, detail, source }], doNext: [{ step, source }], blindSpots: [{ area, risk, why }], dropped: { unsourced, numbers }, screened }` |

Errors return `{ error }` with status 400, 401, 405, 413, 429, 502 or 504.

**Ask limits** (in `GUIDE_LIMITS` in [server/handlers.ts](<../server/handlers.ts>)): 20 AI questions per idea, 30 per address per 10 minutes, 300-character questions, the last 4 turns sent, a 12,000-character run summary and 300 output tokens. At gpt-4.1-mini prices, 20 questions cost about $0.03.

## Testing

```bash
npm test             # engine and server tests, providers mocked
npm run check        # type check
npm run backtest     # backtest harness
npm run calibrate    # score the reference set on held-out folds; rewrites src/engine/reference-model.json
npm run forward      # freeze dated predictions for backtest/forward/cases.json and score any with outcomes
npm run accuracy     # hidden-answer and sanity tests on synthetic logs, no network
npm run dev          # then, in another terminal:
npm run e2e          # every main flow in the browser, offline (E2E_LIVE=1 adds the paid live steps)
npm run e2e:offline  # the six offline browser suites CI runs: flows, journey, controls, evidence, workflow, polish
npm run e2e:live     # two live ideas in all three modes, about 14 OpenAI calls
npm run accuracy:live  # three ideas in all modes, AI 3 times each, about 45 OpenAI calls
npm run accuracy:ui    # HomeSwarm in all three modes in the browser, 4 OpenAI calls
npm run accuracy:audit # AI second opinion and an Ask question on five ideas, 10 OpenAI calls
node e2e/journey.mjs      # 16-step founder journey: SGD commission, every detail answer, AI audit
node e2e/workflow.mjs     # 15 checks on the desktop workflow: strip, tabs, empty start
node e2e/polish.mjs       # 24 checks on wording, folds, notes, the empty start and the audit card
node e2e/evidence.mjs     # 9 market evidence flows with a fixed response
node e2e/controls.mjs     # 12 checks on chart, panel, dialog and Save run controls
# Browser suites that test the form start from openExample(page, ms, { plain: true }), which undoes the example's answers; engine tests use src/engine/test-brief.ts
node e2e/screenshots.mjs  # regenerates the screenshots in docs/ (the README shows only workbench.png; the rest are in the user guide). Needs the dev server
node e2e/token.mjs        # 4 API token flows with a routed server
node e2e/responsive.mjs   # 12 screen sizes
node e2e/csp-check.mjs    # security headers on the production build
npm run calibrate:ai      # 6-idea AI review test, 48 OpenAI calls
```

The latest results are in [Test results](<test-results.md>).

- **Engine tests:** reproducibility, verdict rules, the privacy filter, CSV upload and the template, market inputs and every pricing model and currency, pass rules, saved runs, the price check, and the run context sending only the readable price.
- **Server tests:** call caps, the 3-change limit, redaction, the token check, rate limits, market evidence safety checks, website auto-fill, every Ask limit, the already-counted list and the AI audit's checks. `fetch` is mocked.
- **Browser tests:** [flows.mjs](<../e2e/flows.mjs>) plays HomeSwarm end to end. [journey.mjs](<../e2e/journey.mjs>) checks that the price and currency reach every output and that the audit and regulated answer leave the result unchanged. [live.mjs](<../e2e/live.mjs>) runs two ideas through all three modes with real AI.
- **Accuracy tests:** [synthetic-logs.ts](<../e2e/accuracy/synthetic-logs.ts>) writes messy Stripe, usage and waitlist exports from hidden customer behaviour and converts them as a founder would. [hidden-answer.test.ts](<../e2e/accuracy/hidden-answer.test.ts>) scores forecasts against the hidden answer. [sanity.test.ts](<../e2e/accuracy/sanity.test.ts>) checks directions, repeats and the AI's limits. [live-modes.test.ts](<../e2e/accuracy/live-modes.test.ts>) runs the live AI and scores each audit. All fail on any browser console error, except 429s from the app's own rate limiter on a quick re-run.

## Deploying

You don't need this to use CrucibleFish: `npm run dev` on your own machine is the intended setup. Read on only if you want to host your own copy for other people, with your keys and at your cost.

CrucibleFish has two parts, and any host that can serve both works:

- **The app** is static files. `npm run build` writes them to `dist/`. Serve them with a fallback to `index.html` for any path that isn't a file or under `/api/`.
- **The API** is seven small functions in [api/](<../api/>) (`GET /api/status`, and `POST` for `ai-assist`, `evidence`, `autofill`, `guide`, `audit` and `judge`). Each takes a standard web `Request` and returns a `Response`, so they run on any platform with web-standard functions, or behind a small Node server. Allow up to 60 seconds per request for the AI calls.

Without the API, Baseline and Customer Data still work; the AI and web features stay off.

**On any host:**

1. Set `OPENAI_API_KEY` and `FIRECRAWL_API_KEY` as server-side environment variables. Never give them a `VITE_` prefix, which would put them in the browser bundle.
2. Set **`CRUCIBLE_API_TOKEN`**. Without it, anyone with the URL can spend your API credits. Also set monthly spending limits in your OpenAI and Firecrawl accounts.
3. Send the security headers listed in [vercel.json](<../vercel.json>): the Content-Security-Policy, HSTS, `nosniff`, `X-Frame-Options: DENY` and the others. `node e2e/csp-check.mjs` checks a build against them.

**Vercel** needs no extra setup: [vercel.json](<../vercel.json>) already holds the build, the fallback and the headers, and files in `api/` become functions.

Share the token only with people who should spend your credits. They enter it once per tab under **Idea → Run settings → API access token**. Until they do, AI and web features show "This server needs an API access token".
