# Audit and action plan

[Back to Crucible Fish](../README.md) · [Study workflow](adaptive-studies.md)

**Audit** explains what the saved run supports and where it could mislead you. **Plan** proposes a way to test the most important assumption. Neither is a third score alongside the simulation and historical idea check.

## Read the result

Start in **Summary**. The first part uses the audit headline, up to three risks and the first recommended action and its rationale. The second part shows journey counts, eligible groups, rules activity, the historical rating and evidence limits. Open **Audit** for additional findings and their cited basis. Open **Plan** for the proposed pilot, execution steps and decision criteria.

For RIKONA, a consented household can still cancel over condo camera rules or opt out after the first filmed clean. A reasonable pilot would test 50–80 real consented Metro Manila bookings alongside a signed U.S. robotics-lab pilot spec, comparing completion, privacy opt-outs, and unit cost against regular paid cleaning. Agree on a deadline, minimum sample, and safety guardrails before observing real bookings. Do not use a simulated rate as the pass mark.

## What Harness saves

- `set_audit` stores the headline, findings, risks and next steps. The tool drops findings and steps without a recognized basis. Review the returned drop counts.
- `set_action_plan` accepts **5–12 sections**. The required keys are `customer`, `offer`, `experiment`, `execution` and `decision`. Optional keys are `interpretation`, `marketing`, `sales`, `pricing`, `risks`, `followup` and `limitations`. The older `set_founder_plan` tool writes to the same record.
- Each section includes a title, summary, one to six steps, stored fact IDs and a status. Unavailable sections require a reason. Ready sections need distinct summaries and step lists. The app checks fact IDs, not whether the interpretation is true.
- For a saved special request, `resolve_special_request` records **fulfilled**, **partial** or **unsupported** with an explanation. A recorded disposition does not prove delivery.

## When the workspace opens

For an adaptive run, `run_completion` checks study completion, journey coverage, audit, plan and any required request resolution, and also reports `writtenCustomers` (`{ count, complete }`) so full runs verify all 100 written customer stories are populated before ending (written stories remain labeled `WRITTEN` and separate from validation scores, and are not auto-generated on evidence-linked reruns unless requested). Deep review also checks study approval, internal consistency, reproducibility, a journey-linked finding, a risk, a next test with rationale, and a valid plan citing a journey metric with experiment, execution and decision ready.

Older rules-only runs follow separate checks. Missing authored customers or historical comparisons can be disclosed through unavailable customer or limitations sections respectively. If the desktop shows **Run preparation**, continue in Harness and ask it to resolve the listed gaps. The desktop cannot force a Harness session to continue.

See [completion checks](../src/core/founder-plan.ts) and [plan presentation](../src/core/action-plan.ts).
