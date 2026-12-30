# Evidence-aware launch matching

New runs accept an optional `brief.identity` object with `jobToBeDone`,
`productCategory`, `userProblem`, `userMoment`, `behaviorReplaced`,
`valueMechanism`, `deliverySurface`, `acquisitionContext`,
`monetizationMechanism`, and `geography`. Omit unknown fields; do not invent them.
Reference briefs support the same metadata. Existing descriptions provide literal,
conservative fallback text, not verified structured annotations.

Matches are classified as direct, adjacent, or structural. Direct matching requires
complete identity metadata, matching recognized category, overlapping job text, and
compatible buyers. Adjacent matches allow incomplete identity but still require
matching category and job overlap. Structural examples are not category evidence.
Outcome labels and outcome descriptions do not influence relevance ranking.

The create-run tool returns relevance reasons, differences, missing metadata,
all-candidate evidence groups, and recommendations with a risk, test, stop condition,
and reference/source provenance. Facts expose evidence and recommendations to chat.
Suggestions are hypotheses/advice, not causal conclusions extracted from sources.
Source availability does not mean a source has been independently verified.

## Limits and next work

This is deterministic English token matching with a small category vocabulary, not
an embedding model or a measured improvement in forecasting accuracy. Complete
reference identities have not been manufactured: direct evidence may be absent.
Review and source reference annotations before relying on direct classifications.
Cross-category analogies may be useful but remain labeled structural.

The statistical baseline and its existing validation are unchanged. Category-aware
retraining, leave-category-out evaluation, learned semantic retrieval, richer UI
evidence panels, and claim-level semantic answer validation are not implemented.
Existing saved runs are not migrated or recomputed, and their original results
remain intact. Rebuild and restart the desktop app to load new backend code.