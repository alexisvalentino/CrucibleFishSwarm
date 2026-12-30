# Second run from a customer report

An approved evidence-informed scenario becomes the selected run; its
parent prediction and sources remain saved. No destructive replacement occurs.

The Harness reads the uploaded report and reuses saved intake. It reviews document
coverage, context, counts, dates, missingness and conflicts. Large documents need
page/section batches and an explicit coverage ledger. Scans or unreadable pages
require readable/OCR export if the Harness cannot extract them. No standalone PDF
or OCR parser has been installed; arbitrary PDFs are not guaranteed readable.

After evidence confirmation, `evidence_scenario_prepare` records source-linked
answer mappings, context and completeness. Critical missing, truncated or
conflicting extraction blocks rerunning. Context mismatch requires explicit
user-approved relevance. Unknown optional values remain baseline assumptions.
`evidence_scenario_run` creates and selects a linked child after approval without
repeating intake. These tools trust declared completeness and supplied extraction;
they cannot independently establish that the whole original PDF was read.

## What real customer data currently changes

Supported measured joint status × activity-days × feature-count cells (count >=5)
can initialize the existing engine's customer states and engagement through cohort
priors. Counts must cite confirmed observed evidence; normalized state shares are
derived rather than guessed. Small/suppressed or unprovided cells are not invented.
The modeled population covers the supplied cells, not a proven representative
sample. Arbitrary narrative archetypes and their proportions do not replace the
four synthetic engine segments or learn transition rates. Without supported cells,
the population remains synthetic and is labeled accordingly.

Customers shows the new representative-seed engine profiles when authored personas
are unavailable, rather than showing the parent's old fictional customers. Other
tabs read the selected scenario, and chart/modal state is cleared on run switches.
Source documents stay on the parent with explicit lineage. The visible banner
states evidence-informed, not calibrated. Validation retains the historical model's
limitations; uploading data never upgrades its measured accuracy automatically.

The idea check changes only when its coded predictor inputs change. Population
initialization can change simulation outputs without changing the historical score.
Both are valid separate results. No true outcome or calibration claim is generated
from survey enthusiasm, missing denominators or synthetic post-run customer stories.

## What each tab displays

| Tab | Evidence-informed scenario |
|---|---|
| Overview | Main finding and modeled results with a link to the parent |
| Summary | Child report and PDF export |
| Behavior | Journey outcomes and assumptions if a study was completed for this child |
| Experiments | Comparisons and field tests saved on this child |
| Customers | Child engine profiles when no authored personas exist; no old fictional stories relabeled as real respondents |
| Validation | Historical classifier performance and its limits, not an accuracy upgrade from the upload |
| Charts | Child results; charts requiring missing written-customer data stay unavailable |
| Plan | Proposed next test for the scenario |
| Audit | Findings, risks and next steps for the child |
| Chat | Copied exchanges for the selected run; original document evidence stays on the parent |

```mermaid
flowchart TD
  A[Saved initial run] --> B[Upload report in Harness]
  B --> C[Read in batches and review context and coverage]
  C --> D{Critical gaps or conflicts?}
  D -->|Yes| E[Targeted clarification or readable export]
  E --> C
  D -->|No| F[Approve extracted evidence and source mappings]
  F --> G[Prepare and approve scenario]
  G --> H[Run child using saved intake]
  H --> I[Complete the child review and open its workspace]
  A --> J[Original prediction preserved]
```

## Reading the evidence status

- **Draft:** extraction exists but is not accepted as an answer fact.
- **Confirmed:** the user approved the extraction, not its independent truth.
- **Evidence-informed:** reviewed mappings affected a linked scenario; inspect
  exactly which fields and population cells were supported.
- **Synthetic population retained:** the report did not support measured joint
  initialization; this is not real-archetype replacement.
- **Calibrated:** not automatically achieved by this workflow. Learning rates and
  demonstrating held-apart behavioral accuracy require additional work.