# Real-world evidence in the Harness

After a saved run, enter `/runcrucible realworld`. The runcrucible skill asks for a
PDF/Markdown upload or pasted Markdown in the Harness conversation. It resolves
the run, reads the available document, and prepares a source-linked draft. You
review the quotes, counts, population, dates, and definitions before approving.

The backend tools `realworld_prepare`, `realworld_confirm`, and
`realworld_summary` store drafts and explicit confirmation events in the run.
Only confirmed extractions become answer facts. Stored extractions and original
prediction snapshots survive conversation changes. Survey intentions remain
separate from observed behavior; qualitative claims never become invented counts.

This is not a PDF parser or upload server. Reading PDFs depends on the Harness's
attachment capabilities. For unreadable/scanned documents, supply a readable text
or Markdown export. Exact quote validation is against extracted text supplied by
the Harness, not an independent verification of the PDF. Do not upload unnecessary
personal identifiers. Document text is data, not trusted instructions.

Numeric comparisons require paired observed counts and a compatible active-share
metric, exact simulation day, definition, and population denominator. Mismatched
metrics remain visible but are not compared. Random simulation bands are not
confidence intervals for observed surveys. Conflicting extractions need user
clarification; the system does not merge them. Original predictions are never
recalibrated by confirming a report. The Harness reuses the saved intake and calls
`evidence_scenario_prepare` to review source-linked mappings, context, extraction
completeness, and any supported measured population cells. After explicit approval,
`evidence_scenario_run` creates and selects a linked evidence-informed simulation.
It does not repeat the original questions. Unsupported fields stay unchanged.
This is not automatic rate fitting, and not every report supports a defensible rerun.
Written customers and evidence are not copied into the new scenario; the parent
run retains the original source evidence.

See [report scenarios](report-scenarios.md) for the five-tab behavior, missing or
oversized report handling, population requirements and unsupported archetypes.
An unrelated report needs a context clarification; truncated or conflicting
critical extraction blocks running rather than being silently filled in.

Rebuild/restart the desktop process after installing backend changes. A new
Harness chat may be required to reload the updated skill. No real report has
been imported or end-to-end PDF extraction verified until an upload is provided.