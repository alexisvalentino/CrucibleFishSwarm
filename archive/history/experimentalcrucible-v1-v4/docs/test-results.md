# Test results

Every test suite and its latest result, plus the live runs in each mode. Results dated 14 or 15 December 2026 were run that day. Results with no date come from earlier runs and have not been repeated since. The live runs used the dev server with live OpenAI keys; the live tables further down are the saved run in [live-run.json](<../e2e/results/live-run.json>) (15 December). The browser suites load the FixFinder example through `openExample()` in [helpers.mjs](<../e2e/helpers.mjs>), because the workbench opens empty. The example has every input filled in, so suites that test the form itself pass `{ plain: true }`, which sets it back to a US$15/month subscription with no key questions, providers or costs answered. The engine tests use a fixed brief in [test-brief.ts](<../src/engine/test-brief.ts>) instead, so changing the example never moves them. How to run each suite is in [Testing](<reference.md#testing>).

> **15 December 2026: a lighter result log came back.** Plan → Log the real result stores the founder's count against a saved run, and the Track record lists it, with a CSV export. It has no grades, no Brier score and no automatic correction; a correction is only shown after 30 logged tests. The note below describes what was removed on 13 December.
>
> **13 December 2026: result logging removed.** The app no longer records real results, so the day-14 loop suite (Experiment 5, now retired in [experiments.md](<experiments.md#experiment-5-does-the-scoring-loop-work-end-to-end-retired>)), the logged-outcome step of the live run and the correction accuracy test are gone. The plan still gives the 14-day test and the go and stop marks; you count the result yourself.
>
> **AI-Assisted runs changed.** The AI review no longer sets the result. The result stays rules-only and the AI change is shown beside it as a what-if. Live numbers below that read "AI +1.0 pt" were recorded before this change.

> **Action names.** These results record the action ids the app stores. The app now shows each by a short name: PROTOTYPE is **Test a small build**, WAIT BEFORE PIVOT is **Test as it is**, HOLD is **Fix, then test**, TRIM is **Narrow, then test** and TEST FIRST is **Just test**. The rules behind them are unchanged.

[Back to the README](<../README.md>)

| Suite | What it checks | Result |
| --- | --- | --- |
| `npm test` | Engine and server rules, with providers mocked | 220 of 220 passed (15 December 2026) |
| `npm run check` | Type check | No errors |
| `npm run calibrate` | 158 real launches, coded blind, scored on held-out folds | Idea check AUC 0.67 (90% interval 0.60 to 0.74), Brier 0.232 against 0.250 for the base rate; held-out verdicts Promising 64%, Toss-up 59%, Likely to struggle 31% scaled; engine alone 0.48 ([CODING.md](<../backtest/CODING.md#7-idea-check-answers-only-2026-12-14>)) |
| `npm run forward` | Predictions frozen before outcomes are known | No cases yet |
| `npm run backtest` | 34 Southeast Asian launches with frozen predictions | 6 of 6 checks passed. The model itself scores at chance: 8 of 18 calls right, AUC 0.42 ([Experiment 3](<experiments.md#experiment-3-backtest-on-34-southeast-asian-launches>)) |
| `npm run e2e` (`flows.mjs`) | HomeSwarm end to end, Save run, renaming a saved idea, Compare runs and "what would change the action". Five more steps use live AI and market evidence and run only with `E2E_LIVE=1` | 27 of 27 offline (15 December 2026) |
| `journey.mjs` | A commission in SGD with every detail answer, with fixed AI replies | 16 of 16 steps passed |
| `polish.mjs`, `workflow.mjs` | Screen polish (empty state, stale banner, report contents) and the desktop workflow (the strip, Idea / Plan / Explore tabs, saved-run menu). No keys needed | 24 checks and 15 checks passed (15 December 2026) |
| `npm run e2e:live` | The two live runs below | All three modes ran for both ideas, 0 console errors |
| `evidence.mjs`, `controls.mjs`, `token.mjs` | Market evidence, chart, dialog and Save run controls, the API token | 9 of 9, 12 of 12 and 4 of 4 passed (token not rerun on 15 December 2026) |
| `responsive.mjs` | 12 screen sizes from 375px to 2560px | No overflow or off-screen controls at any size, and no errors |
| `csp-check.mjs` | Security headers on the production build | 0 CSP violations |
| `npm run accuracy` | Hidden-answer and sanity tests on synthetic logs | 20 of 20 passed (14 December 2026). The AI-limits test was reading `baseline`, which AI runs no longer set; it now checks that the main result stays rules-only and that the AI's effect (`aiWhatIf`) stays inside its limits. See [below](#accuracy-and-usefulness-tests) |
| `npm run accuracy:live` | Three ideas in all three modes, AI 3 times each, audits scored | 9 runs and 9 audits completed. Every audit names the action by its short name, with 0 old ids in 27 AI text fields and 0 numbers the run doesn't contain |
| `npm run accuracy:ui` | HomeSwarm in all three modes in the browser | 6 of 6 steps passed |

### Live runs in each mode

[e2e/live.mjs](<../e2e/live.mjs>) runs two subscription ideas through all three run modes with real AI calls, about 14 calls in all. The raw output, including every AI review reason and audit item, is saved in [live-run.json](<../e2e/results/live-run.json>). The customer files are synthetic exports with extra columns, such as names, emails and phones, to show what the privacy filter removes.

- **SprintDeck:** an agile team management platform for engineering managers, sold to small businesses at $20/month, launching globally.
- **PawPlan:** a pet wellness plan for dog and cat owners in Sydney and Melbourne at A$29/month, with health ticked as a trust risk and medicine as a regulated product.

| Mode | SprintDeck | PawPlan |
| --- | --- | --- |
| Baseline (rules only) | PROTOTYPE, P50 32.0%, P10 to P90 26.6% to 37.6% | WAIT BEFORE PIVOT, P50 12.0%, 9.4% to 12.6% |
| AI-Assisted (4 calls) | PROTOTYPE, P50 32.0%. The result stays rules-only; the AI change is shown beside it | WAIT BEFORE PIVOT, P50 12.0%, same |
| Customer Data (CSV upload) | PROTOTYPE, P50 46.0%, from 120 rows | PROTOTYPE, P50 30.0%, from 80 rows |

What each run showed:

- **Baseline** gives the same numbers every time. Both ideas matched the run before to the decimal.
- **AI-Assisted** varies from run to run. Across three live runs, SprintDeck's AI effect was +1, +5 and +1 points and PawPlan's 0, +3 and +1, and the action never changed. Most groups changed nothing because the brief gave no concrete advantage over the tools people use today.
- **Customer Data** starts from the uploaded customers, about 40% of whom were already using or paying, so it scores higher than Baseline. It is not a better forecast. The filter removed `email`, `name` and `plan` from SprintDeck's file and `customer_id`, `phone`, `notes` and `petType` from PawPlan's. About half of each file (63 of 120 and 61 of 80 rows) fell in groups under 5 and was rolled into Other.
- **CSV template:** the downloaded template has the 5 allowed columns and 6 example rows. Uploading it unedited is refused with "Expected 10–10,000 rows, found 6".
- **AI audit:** for SprintDeck it flagged data-protection law in each region and the API terms for Slack, GitHub, Jira, Trello and Linear. For PawPlan it flagged vet telehealth rules in New South Wales and Victoria, supplying vaccines and flea treatments, urgent cases on video calls, and Australian Consumer Law on renewals.

Two problems found in an earlier live run are fixed: CSV files were refused, and the audit read the internal USD price as a second price ("A$29, or 18.85?").

### The FixFinder example, run for real

The example that **Try the example** loads, run on 15 December 2026 in the browser against the dev server with live keys. Every input is filled in: a 15% commission the provider pays on a S$90 job, 2 jobs a month, S$180 a month spent today, a medium problem, some effort to switch, reaching people through communities, home access and money as trust risks, 40 providers needed and 12 signed up, strong competition, thin margins, some rules, and S$12 to reach one person with customers staying 6 months. The numbers are asserted in [demo.test.ts](<../src/engine/demo.test.ts>).

| Output | Result |
| --- | --- |
| Idea check | Likely to struggle: 16 of the 51 real launches with answers like these scaled (31%). Held back by thin margins per order and a strong competitor |
| Baseline run (5 repeats of 100 customers) | Test as it is (WAIT BEFORE PIVOT), P50 10.0%, P10 to P90 5.6% to 13.4% |
| If the guesses are off | 5.0% to 17.7%, and "Test as it is" in 13 of 24 redraws (9 give "Narrow, then test"). This is the range the strip now leads with: "likely 5 to 18 (if the rates are off by up to ×1.5)", against 6 to 13 from random variation alone |
| AI-Assisted (4 calls, live) | Result unchanged at 10%; "If the AI is right" 11% (AI +1 pt); action unchanged |
| Real test | 70 people, not 40. Break-even is 12 ÷ (S$27 × 6 months) = 7.4% must pay, so 40 people would give a go mark of only 3. Reaching 70 people costs about S$840 |
| Pass marks (from break-even) | Go at 6 or more of 70, Fix at 3 to 5, Stop below 3 |
| Forecast for the test | Expected on day 14: about 0 of 70 (likely 0 to 4). Chance of reaching the go mark of 6: 2 in 100 |
| AI audit (live) | Written before the audit was given the idea check, and it said "Nothing says stop" beside a "Likely to struggle" badge. Fixed on 15 December 2026: it is now sent the idea check, and two live runs on this example both led with "Likely to struggle" and the 16 of 51, with 0 items removed. Original run: Nothing says stop. Flagged that only about 2 in 100 pay on day 30, that changing weekly use to rarely or the buyer to enterprise changes the call to "Narrow, then test", that the backtest covers 4 paid consumer products and no business buyers, legal rules for screening and matching providers, and harm and damage during home visits. 0 removed for unsourced items or numbers |

Reading it: the simulation and the idea check agree that this is a hard idea. The simulation says people are still arriving at day 30, so it is too early to judge, but the S$12 cost per person against S$27 a month at a 15% fee means about 1 in 14 people reached must book for it to pay. The simulated middle case is well below that at day 14, so the real test is likely to land in Fix or Stop unless the trust worry is fixed first. The plan names it as the first fix.

Two things found while running it were fixed: the "size reason" showed 8.6% must pay (the go mark of 6 over 70) instead of the true break-even 7.4%, and the offer for a commission said "will pay 15% of each S$90 order", which reads as if the customer pays the fee. It now says "will book at S$90 a job, with 15% as your fee, paid by the provider".

## Accuracy and usefulness tests

These suites check whether the numbers are right where a right answer exists, and whether the advice is usable. They use three ideas with different buyers, prices and currencies, defined in [ideas.ts](<../e2e/accuracy/ideas.ts>):

- **HomeSwarm:** home-service robots in San Francisco, consumer, $300/month, home access as the trust risk.
- **LedgerLoop:** overdue-invoice reminders for UK agencies, small business, £39/month, high pain, warm channel, money and data trust risks.
- **StudyStreak:** a revision streak app for students in Malaysia, freemium at RM4.90/month, low pain, paid ads.

| Suite | What it checks | Result |
| --- | --- | --- |
| `npm run accuracy` (hidden answer) | Forecasts from day-14 logs against a hidden day-30 answer | 1 of 1 passed. Numbers below |
| `npm run accuracy` (sanity) | Each input moves the result the right way, exact repeats, the AI's limits, customer data that ignores row order and extra columns | 19 of 19 passed (14 December 2026) |
| `npm run accuracy:live` | All three modes per idea with live AI, the AI review 3 times per idea, and an AI audit per mode | All 9 runs and 9 audits completed. Scores below |
| `npm run accuracy:ui` | HomeSwarm in the browser in all three modes, uploading a file converted from synthetic Stripe and usage logs | 6 of 6 steps passed, 0 console errors |

### How the hidden answer works

There is no real launch data for these ideas, so [synthetic-logs.ts](<../e2e/accuracy/synthetic-logs.ts>) makes a hidden customer process for each idea, written by hand and separate from the simulator's rules. Each customer joins a waitlist or signs up, may start using the product during a 7-day trial, may pay, logs in on some days, and may go quiet or cancel. There are three versions, strong, middling and weak, so 9 cases in all.

From each process it writes the files a founder would have: Stripe-style billing events, an app usage log and a waitlist CSV, with the usual mess. That includes repeated webhook events, staff test accounts, upper-case emails with spaces, three timestamp formats, refunds, usage rows with no email, and events after the export date. A conversion script, written as a founder would, turns the files as of day 14 into the upload, with `email`, `plan` and `notes` columns left in. The hidden answer is the same script run on day 30 with every event.

Each case is scored against a simple benchmark: "day 30 looks the same as day 14".

### Results

**Customer Data forecasts (300 customers, day 14 to day 30):**

| | Mean error | Mean bias | Hidden answer inside P10 to P90 |
| --- | --- | --- | --- |
| Customer Data | 8.6 pts | +2.6 pts | 4 of 9 |
| "Day 30 = day 14" | 4.7 pts | −4.3 pts | n/a |
| Baseline, among people reached | 18.0 pts | +8.4 pts | n/a |

Customer Data ranks the three processes correctly for every idea: strong above middling above weak. But it does worse than assuming nothing changes. It pulls every starting point toward its built-in rates. For the weak processes it forecast 17% to 21% against a hidden 4% to 7%, and for the strong ones it forecast too low. The P10 to P90 band held the hidden answer in only 4 of 9 cases, because it covers seed noise and not doubt about the rates.

**Sanity checks:**

- Paying customers never rose when the price went up. For StudyStreak, at RM4.90 against a $10 reference, the rule's top price boost already applies, so ⅓×, 1× and 3× the price all give 16.0% paying, and 10× gives 8.6%.
- At its limits (±1 on 3 rates for every group), the AI review could move the what-if day-30 P50 from 19.0% to between 1.0% and 57.0% for HomeSwarm, 29.0% to between 4.0% and 58.0% for LedgerLoop, and 44.0% to between 8.0% and 70.0% for StudyStreak. The main result stays at the rules-only number. In practice the AI moved much less (below).

**Live runs** (raw output in [live-modes.json](<../e2e/results/live-modes.json>)):

| Idea | Baseline | AI-Assisted, 3 runs | Customer Data, middling process |
| --- | --- | --- | --- |
| HomeSwarm | 19.0%, WAIT BEFORE PIVOT | +1.0, +0.0, +3.0 pts, action unchanged | 16.0%, HOLD |
| LedgerLoop | 29.0%, PROTOTYPE | +7.0, +4.0, +5.0 pts, action unchanged | 25.0%, PROTOTYPE |
| StudyStreak | 44.0%, TEST FIRST | −2.0, +4.0, −1.0 pts; the +4 run changed the action to PROTOTYPE | 22.0%, HOLD |

The audits (one per mode per idea) were scored on a checklist. All 9 cited the run for every suggestion, contained no numbers missing from the run, said the result is simulated, and named the action. None claimed real demand. Every suggestion was specific to the idea (for example "add a CSV invoice import before asking users to connect accounting software"). But only 1 of 9 audits gave a test with a sample size and a length, so the founder still gets those from the built-in plan. In every mode the plan's pass marks were valid (stop mark at or below go mark, both out of 40).

### Bugs found and fixed

- **Re-sorting a customer file changed the forecast.** Profiles picked a customer group by its place in a list that followed file order. The same 300 rows gave 29% sorted one way and 31% another. The groups are now in a fixed order ([privacy.ts](<../src/engine/privacy.ts>)).
- **Plural personal columns passed as ordinary extra columns.** `notes`, `emails` and `comments` were dropped but not reported as personal data. Plurals now match ([privacy.ts](<../src/engine/privacy.ts>)).
Both have unit tests in `npm test`.
