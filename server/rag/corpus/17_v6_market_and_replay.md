# Market evidence and frozen historical replay

The workbench can probe buyer behavior before real-world data arrives. Existing
seeded simulations and linked what-ifs remain separate from market claims and
startup-outcome classification. These new workflows do not change deployed model
weights or make a successful historical example proof of predictive accuracy.

## Market research

Ask naturally, or use `/runcrucible market <topic>`. The Harness reads sources,
records exact quotes, URLs, publication/retrieval dates, locations, geography,
and limitations. Supported finding types are competitor price, alternative,
distribution, switching, regulation, demand, cost, and other. The backend checks
quotes against supplied text, not against the live website. An available URL is
not proof of accuracy. User approval confirms an extraction, not source truth.

Tools: `market_prepare`, `market_confirm`, `market_summary`, `market_rerun`.
Drafts do not become answer facts before confirmation. Proposed scenario changes
require a per-field rationale and finding mapping. The parent remains unchanged;
the child saves citations and linkage, with no inherited fictional customers.
Competitor prices do not automatically become the user's price. Demand statements
do not become measured conversion. Unsupported fields remain unchanged.

Historical market drafts reject sources retrieved or published after cutoff;
unknown publication dates are flagged ineligible. This conservative mode cannot
establish historical authenticity without archived evidence. Current-market
research must never be presented as a pre-launch historical prediction.

## Historical replay

Ask `/runcrucible replay <case>` to prepare a benchmark. The target has a generic
brief, explicit company group, domain, cutoff, coded inputs, and pre-cutoff feature
sources. It cannot include an outcome. `replay_freeze` writes an immutable snapshot
under `data/replays`, including training rows/hashes, inputs, model version,
training-prevalence baseline, probability or abstention, and exclusion warnings.

The deployed reference dataset is not automatically reannotated. References need
explicit companyGroup, featureCutoff, outcomeKnownAt, and full launch date. Missing
metadata is excluded. Related products and the target case are excluded; only
outcomes already known at target cutoff can train the replay model. Fewer than
20 eligible rows or single-class training produces abstention. Do not invent dates
to make it score. The current dataset may therefore produce no fitted prediction.

After freezing, `replay_reveal` appends a separate sourced outcome whose publication
date follows cutoff. It cannot alter the snapshot. `replay_report` shows pending
cases, abstentions, committed coverage/accuracy, Brier, training-prevalence baseline
Brier, and overall/domain AUC. AUC requires at least ten committed cases and both
classes; this is a reporting floor, not a statistically adequate validation sample.
Baseline coverage is reported separately; do not compare metrics with different
evaluation populations as though they were identical.

Replay is historical, not a blinded prospective experiment. Source quotations and
group annotations are supplied by the researcher, not independently verified.
LLMs may recognize brands; outcome knowledge may contaminate descriptions. Existing
feature design was selected using historical cases. Do not claim this removes all
leakage or measures the simulation's retention accuracy. No numerical improvement
has been demonstrated, and no genuine replay outcomes are pre-populated.

## Validation and operation

New tests cover temporal/group exclusion, missing-metadata abstention, immutable
snapshots, outcome separation, scoring, quote/date validation, approvals, mapped
scenario creation and baseline preservation. Production tool registration is also
checked through MCP tests. Actual web research requires available Harness tools;
no crawler, embeddings service or network parser is installed.

Rebuild and restart the desktop app after code changes; reload the skill in a new
Harness chat where necessary. Research and replay creation are explicit operations,
not autonomous background activity. No current saved run needs to be deleted.