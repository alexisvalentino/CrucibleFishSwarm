# Crucible Fish command guide

Type these in the **Harness chat**, not PowerShell. The project copy of the
skill is `harness-bundle/runcrucible/SKILL.md`. Run `npm run sync:harness` to
install it into the current user's Harness skills directory, then start a new chat.

## Prompt it like ChatGPT (no slash command required)

You do **not** have to start with `/runcrucible start`. You can simply throw all
your thoughts, rough notes, a public website URL, or a target cohort size into
Harness chat in one go—just like prompting ChatGPT:

- *"Hi, I have an idea I want to simulate: a Metro Manila home-cleaning service where cleaners wear cameras to collect AI robotics training data..."*
- *"Analyze https://example.com and simulate onboarding 25,000 users across the Philippines over 100 days."*

Crucible Fish immediately extracts everything you already shared, reads any
public website link once to prefill empty fields, and walks through only the
remaining hybrid questions (2–3 per turn; reply `skip` or `NA` on any question
you want to leave out) before confirming your brief and study draft.

## Slash commands

| Command | Purpose | Example |
|---|---|---|
| `/runcrucible help` | Show every command without launching anything | `/runcrucible /help` is equivalent |
| `/runcrucible start` | Optional explicit trigger for adaptive intake, reviewed customer study, 100 written stories, simulation, audit, action plan and charts (or just prompt naturally in plain language) | `/runcrucible start` |
| `/runcrucible status` | List saved runs and current selection | `/runcrucible status` |
| `/runcrucible ask <question>` | Answer from stored facts | `/runcrucible ask What drives churn?` |
| `/runcrucible change <change>` | Create a linked what-if with changed inputs | `/runcrucible change Set the subscription to USD 8 per month` |
| `/runcrucible audit` | Save a fact-linked audit | `/runcrucible audit` |
| `/runcrucible charts [type]` | List available charts, or show one | `/runcrucible charts fan` |
| `/runcrucible realworld` | Request a report, review evidence, propose an approved linked rerun | `/runcrucible realworld` |
| `/runcrucible market [topic]` | Research and review dated market evidence | `/runcrucible market Check support-chat alternatives` |
| `/runcrucible replay [case]` | Freeze a historical prediction before recording outcomes | `/runcrucible replay Evaluate an anonymized developer platform` |
| `/runcrucible replay report` | Show frozen benchmark evaluation and abstentions | `/runcrucible replay report` |

## Help aliases

`/runcrucible`, `/runcrucible help`, `/runcrucible /help`,
`/runcrucible --help`, and `/runcrucible -h` all show help and stop.
Command names are case-insensitive. Ordinary `runcrucible /help` can also be
interpreted in chat. There is no standalone `runcrucible` terminal executable.
Unknown commands show help rather than starting a run.

Harness slash registration is outside this repository. If a slash command is not
routed, type **use the runcrucible skill and show help**. Start a new chat after
skill updates if your Harness only loads skills at conversation startup.

## Desktop workspace

**New simulation** shows the command to copy into Harness. It does not start a simulation by itself. **Intake in progress → Discard intake** removes the current pending copy after confirmation, not the actual Harness conversation or saved runs.

| View | Use it to |
|---|---|
| Overview | Read the main finding and compare rules with journeys. |
| Summary | Read the plain-language report. Choose **Save as PDF** in Electron and pick a destination. Expand the breakdown first to include the appendix. Length varies by run. |
| Customers | Inspect synthetic study profiles, technical rules profiles and 100 written customer stories (labeled `WRITTEN`). |
| Behavior | Review journey paths, groups, locations, assumptions and repeatability. |
| Experiments | Compare paired scenarios or inspect separately recorded field tests. |
| Validation | Check internal consistency, historical performance and confirmed evidence. |
| Charts | Choose a chart, expand it, inspect its table or export PNG/CSV. |
| Plan | Review the proposed pilot and decision criteria. |
| Audit | Inspect findings, cited facts, risks and advice. |
| Chat | Read mirrored Harness exchanges and saved answers, including citations. |

Search saved runs by title. The **•••** menu lets you rename, pin, archive, restore, open the summary or permanently delete a run. **Duplicate results** copies a snapshot without chat; **Create variant** starts a linked draft from a completed study. Continue the draft in Harness. Archive rather than delete if you might need the original later.

## Typical session

The updated skill requests a deep review by default. Ask for a quick review for standard mode. Deep review asks the selected Harness model to spend about ten minutes on substantive checks when useful and available; it cannot force a model, runtime or token budget. The app checks the completed study, repeatability, journey citations, risks and decision plan, and reports `writtenCustomers` completion progress so full runs finish all 100 written customer stories before ending (except evidence-linked `realworld`/`market_rerun` children or when explicitly skipped). These checks do not prove the quality or truth of the interpretation. Older runs keep their existing completion rules.

1. Enter `/runcrucible start`—or simply open naturally in plain language (*"Hi, I have an idea I want to simulate..."*, with or without a rough brain-dump or public `websiteUrl`). Crucible Fish extracts everything you already shared, then walks through the remaining hybrid structured inputs and idea-specific follow-ups (2–3 grouped questions per turn; say **skip/NA** on any question you want to leave out) and ends with any special request, such as a city breakdown or a custom cohort size (defaulting to 400 profiles, or scaling up to 50,000 when requested).
2. Review the proposed population and journey. Approve the study to calculate
   synthetic paths, or request changes. Harness then completes the 100 written
   customer stories, [audit and plan](plan.md), and completion checks. Ask
   questions, view charts, or create linked variants in **Behavior** once ready.
3. Enter `/runcrucible realworld` when your report is ready.
4. Upload a PDF/Markdown file or paste Markdown **here in the Harness**.
5. Review source quotes, sample sizes, dates, definitions, and missing values.
6. Approve the extraction to store it as evidence.
7. Review and approve source-linked input/population mappings to create and select
   an evidence-informed linked scenario without repeated intake. The parent
   keeps its original prediction and evidence. A report
   supporting no defensible change is not forced into a meaningless rerun.
8. Read the comparison and cited explanation here in the Harness.

PDF reading depends on Harness attachment support. Scans and unreadable tables
may require a text/Markdown export; there is no built-in PDF/OCR parser. Survey
intent is not observed retention or payment. No automatic rate calibration or
guarantee of hallucination-free interpretation is claimed. Details:
[real-world evidence](realworld.md), [matching limits](evidence-matching.md).

## Report-based second runs

Say “Use this questionnaire for a second simulation” or use `realworld`. The
agent reviews PDF/Markdown coverage and context, then uses
`evidence_scenario_prepare` / `evidence_scenario_run` after evidence confirmation.
Critical missing, truncated or conflicting extraction requires clarification.
Optional unknowns retain baseline assumptions. Measured joint counts may initialize
states/engagement; narrative archetypes alone do not learn rates or replace engine
segments. The Customers tab shows scenario engine profiles when written personas
are unavailable. See [the full report workflow](report-scenarios.md).

## Precommitted real tests

Say “Plan a support-resolution test” or “Record these approved test results”.
`experiment_plan` saves reviewed definitions, minimum sample, directional
thresholds and a baseline snapshot. `experiment_observe` appends source-linked
counts with matching definitions; `experiment_summary` retrieves them. These are
backend tools, not new slash subcommands. Support-specific outcomes have no invented
simulation prediction. Decisions are descriptive, not significance or power tests.

## Chart types

Use `/runcrucible charts` for the live list and readiness. Journey charts include
`study_metrics`, `study_paths`, `study_locations`, `study_segments`, `study_channels`, `study_timing` and `study_topics`. Other examples:
`fan`, `states_area`, `net_flow`, `state_funnel`, `driver_bars`, `rate_tornado`,
`segment_bars`, `lever_bars`, `trait_radar`, `wom_network`, `dot_grid`,
`persona_sankey`, `archetype_retention`, `archetype_sunburst`, `churn_reasons`,
`churn_heatmap`, `age_strip`, `city_bars`, `crowd_vs_rules`, `roc`, `reliability`,
`case_map`, `analog_bars`, `mc_hist`, `idea_weights`, `domain_auc`, `oot_bars`.
Charts require the relevant stored data. Linked what-ifs do not automatically
inherit written customers or report evidence.

## Continuous conversation copy

No command is required to keep talking after a run. The skill posts each user
message and full reply to Harness chat, including changes and evidence
reviews. The current mirror session remembers its run across app restarts.
New Harness chats must be marked by the agent as new sessions; there is no
automatic Harness transcript hook or New Chat detector. Missing posts cannot be
backfilled automatically. Earlier sessions remain saved. Within one chat,
switching to a linked scenario routes subsequent posts there without erasing
the parent run's conversation.

## Cancel and close

Say **Cancel** to abandon an intake or evidence approval. Close the desktop
window to stop the app. There are no `stop`, `reset`, `delete`, or `upload`
subcommands. A file is uploaded through the Harness after the realworld prompt.

## Developer/terminal commands

Run these from your checkout root. Use Node.js 24 LTS and `npm ci` first.

| Command | Purpose |
|---|---|
| `npm start` | Build and launch the desktop app |
| `npm run sync:harness` | Install the skill for this checkout; reopen Harness chat afterward |
| `npm run mcp` | Start the standalone server without the desktop window |
| `npm run dev` | Start the Vite renderer only, not the desktop or MCP server |
| `npm run build` | Typecheck and rebuild after code changes |
| `npm run electron` | Open the built desktop app; close/reopen to load new code |
| `node scripts\ensure-running.mjs` | Start if closed; does not reload an already running build |
| `node scripts\sc.mjs tools` | List backend tools |
| `node scripts\sc.mjs list_runs` | List saved runs |
| `node scripts\sc.mjs <tool> <args.json>` | Call a backend tool with JSON arguments |
| `npm test` | Run regression tests |
| `npm run check` | Typecheck only |

`realworld_prepare`, `realworld_confirm`, and `realworld_summary` are backend
tools, not additional chat commands. Help is skill-driven and needs no server.

The desktop and standalone server use `127.0.0.1:47321` by default. Run one at a time. Set `SIMULATECRUCIBLE_PORT` to change the port and `SIMULATECRUCIBLE_DATA` to choose another data directory. The desktop writes `connection.json` for the command-line bridge. Keep it, `secrets/`, `runs/` and `conversation.json` private. Close the app before backing up the entire data directory. Only the bundled demos and reference data belong in Git.
