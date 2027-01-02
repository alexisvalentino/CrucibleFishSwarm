# Design note: a staged test (not built)

Status: **proposal only.** Nothing here is in the app. It is on the [Roadmap](<../ROADMAP.md>) and should be built only after real founders have run the current single test and told us where it failed.

[Back to the README](<../README.md>)

## The problem

The plan gives one test: 40 real people for 14 days (more when the go mark would be too small to read), with one pass mark on "using or paying". That number mixes several different questions. A person can have the problem but not want this solution, want it but not pay, pay but not come back. When the single test fails, the founder can't tell which step failed, so the next change is a guess.

## The proposal

Split the test into stages, each with its own question, measure and pass mark. A founder runs the stages in order and stops at the first one that fails, because later stages mean nothing if an earlier one fails.

| Stage | Question | What to measure | Example pass mark | Model state it maps to |
| --- | --- | --- | --- | --- |
| 1. Problem | Do they have the problem, often enough to care? | Interview: describes the problem unprompted, and when it last happened | 6 of 10 interviews | Need (not simulated as a state) |
| 2. Solution | Do they want this answer to it? | Landing page or demo: signs up or asks for access | 8 of 40 visitors | heard → trying |
| 3. Willingness to pay | Will they pay the real price? | Pre-order, deposit or paid pilot at the stated price | 3 of 40 | using → paying |
| 4. Activation | Can they get value without help? | Completes the core action within the trial | 50% of sign-ups | trying → using |
| 5. Retention | Do they come back? | Still active at day 14 | 60% of activated | lapse and churn |
| 6. Economics | Does each customer make money? | Price minus delivery and acquisition cost, from real numbers | Positive after 3 months | Not simulated |

The example pass marks are placeholders. Like the current pass rule, the founder writes each mark down before running the stage. The app would not record the result: the founder counts it, as in the single test.

## How it would use the existing engine

- **Stages 2 to 5 map to transitions the engine already has**, so the model can predict each one, and the plan can give each a go mark and a stop mark, as it does for the single test now.
- **A failing stage points at one transition.** The plan's first fix could name the rate that the failing stage measured, for example the payment rate after a weak stage 3. The app would not change its rates from the result.
- **Stages 1 and 6 are outside the simulation.** They would have a mark but no model prediction, and the plan would say so.

## What it would cost

- A stage field in the plan and the report, and a pass rule per stage.
- A tracking sheet per stage, like the one in [Your first real test](<first-real-test.md>). The founder, not the app, would keep track of which stage they are on.
- Up to six tests in a row for one founder, which is the main reason to wait for real usage first.

## When to build it

Build it when at least a few real founders have run the single test and their reports show the failure point mattered, for example tests that failed with sign-ups but no payments. If real founders mostly fail at one step, a smaller change, such as a second pass mark for payment, may be enough.
