# CrucibleFish historical archive

This directory preserves the two earlier CrucibleFish project lines that led to
CrucibleFishSwarm. The archive is intentionally separate from the current
README and `docs/` so the active product documentation stays concise and
authoritative.

## Current authority

The active implementation is the repository root:

- [`README.md`](../../README.md)
- [`docs/architecture.md`](../../docs/architecture.md)
- [`docs/agents-and-waves.md`](../../docs/agents-and-waves.md)
- [`docs/models-and-qa.md`](../../docs/models-and-qa.md)
- [`docs/roadmap.md`](../../docs/roadmap.md)
- `server/`, `src/`, `desktop/` and `tests/`

The folders below are **historical archives**, not supported runtimes. Their
old routes, providers, defaults, UI descriptions, commands and roadmap status
must not be assumed to describe CrucibleFishSwarm today.

## Lineage

```text
V1
AI-written customer personas
  ↓
V2
Day-by-day AI/hybrid customer decisions
  ↓
V3
Evidence-grounded personas and survey-style validation
  ↓
V4
Deterministic rules, bounded AI and historical idea check
  ↓
V5 direction
Adaptive studies, Harness/MCP orchestration and source separation
  ↓
V6 / CrucibleFish
Adaptive journeys, geography, completion gates and Harness workbench
  ↓
CrucibleFishSwarm
11-agent orchestration, deterministic Python, Gemini, website inspection,
historical analogs, reports, PDFs and local Windows packaging
```

## Preserved projects

| Archive | Historical purpose | Contents |
|---|---|---|
| [`experimentalcrucible-v1-v4`](experimentalcrucible-v1-v4/) | Original V1–V4 form/workbench and research project | README, roadmap, research study, experiments, limitations, technical reference, user guide, backtest rules/data, source tests, design requirements and local source snapshot |
| [`simulatecrucible-v5-v6`](simulatecrucible-v5-v6/) | Harness/V5/V6 adaptive-study and quant-workbench project | README, PLAN, roadmap, research archive, adaptive studies, quant methods, validation lineage, command guide, Harness skill, demos and source tests |

## What the archive preserves

The archive keeps the old projects' tracked source, documentation, tests,
roadmaps, research data and design notes. Each project also includes:

- `SOURCE_METADATA.md` with its original local path, remote, branch and HEAD;
- `HISTORY.bundle` containing the local Git history;
- `LOCAL_WORKTREE.patch` containing local modifications not committed at the
  time of archival;
- `UNTRACKED_FILES.md` listing local untracked files.

The V5/V6 archive also preserves the local untracked
`CRUCIBLE_CHAT_EXPERIMENT.md`. The V1–V4 local checkout had no untracked files
at archival time, but its local README modification is preserved in the patch.

## Repository history and visibility

The historical source repositories can remain public or be made private after
this archive is reviewed. This repository does not depend on them at runtime.
The intended active public home is:

<https://github.com/alexisvalentino/CrucibleFishSwarm>

The historical remote lines were:

- Legacy V1–V4: <https://github.com/alexisvalentino/CrucibleFish_Legacy>
- Harness/V5–V6: <https://github.com/alexisvalentino/CrucibleFish>

The local V1–V4 checkout was historically configured with the older
`CrucibleFish` remote and contains a later local HEAD than the legacy remote
tip. That difference is intentional and is preserved by its metadata and
worktree patch rather than silently discarded.

## Licensing

Both archived projects carried MIT licenses. Their individual `LICENSE` files
remain alongside their archived source. Review third-party notices separately
before redistributing generated assets or dependency directories.