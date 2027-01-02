# Contributing to CrucibleFishSwarm

Contributions, bug reports, dataset improvements, desktop packaging polish, and documentation fixes are welcome!

## Local Setup (Web Studio)

Requires **Node.js 20+** and **Python 3.10+**.

```bash
cp .env.example .env
# Add your GEMINI_API_KEY in .env (never commit .env)
pip install -r requirements.txt
npm install
npm run dev
```

Open **http://127.0.0.1:5173**.

## Verification Before Opening a PR

Run the standard checks before submitting changes:

```bash
npm run typecheck
npm test
npm run build
npm run verify
```

- `npm run typecheck` checks both frontend (`tsconfig.json`) and backend (`tsconfig.server.json`).
- `npm test` runs the TypeScript server tests and Python engine unit tests. Run it before submitting changes.
- `npm run build` compiles the Vite production bundle and verifies zero TypeScript errors.
- `npm run verify` checks the local roster, retrieval, selected security controls, local website fixtures and a Waves 0–6 simulation with two PDFs. Browser checks require an installed Chrome or Edge. Tests and verification each use disposable run storage. Verification defaults to offline; `CRUCIBLE_VERIFY_LIVE=1` explicitly enables billable Gemini calls for verification only. `npm run test:providers:e2e` verifies OpenAI-compatible and Anthropic-compatible protocol fixtures through intake, approval, all waves, both PDFs and follow-ups. A local pass does not verify a real external provider or the packaged desktop runtime.
- Gemini is the recommended provider for users who want the most predictable results today. OpenAI-compatible and Anthropic-compatible support is experimental/ongoing; contributors should preserve the required primary/fast models, optional fallback model, and search-method controls while fixing provider-specific behavior.
- The current product scope is deterministic synthetic simulation. Customer-data/BYOD ingestion, private-data calibration and a founder-facing real-world pass-mark/prediction-ledger workflow are intentionally outside this release.

Before release, review `git status --short --untracked-files=all`. Include the desktop setup script, all engine helpers, `scripts/isolatedRuns.ts`, both test suites and documentation in the source snapshot. Do not include real runs, credentials, QA recordings or generated desktop output. Run these checks from a clean checkout of the candidate commit.

The final source checks do not replace the release gates: use an available Gemini key and, when releasing compatible-provider support, a real OpenAI-compatible and Anthropic-compatible credential for live provider smoke tests, then rebuild and test both Windows artifacts from the final source snapshot. The EXEs currently present in a worktree may predate the source being reviewed.

## Building the Portable Windows Desktop Edition (`.exe`)

The desktop packager lives completely inside `desktop/` and requires no modifications to `src/` or `server/`. On Windows with Python 3.10+ (`pip install -r requirements.txt pyinstaller`) and Node.js 22.12+:

```powershell
cd desktop
npm ci
npm run build:icon                      # generates transparent desktop icons from ../public/favicon.svg
npm run build:python                    # builds PyInstaller crucible-engine.exe
npm run build:stage                     # builds Vite SPA, compiles server TS, stages backend deps
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm run build:exe                       # outputs Setup-1.0.0.exe and Portable-1.0.0.exe in desktop/release/
```

Build artifacts (`desktop/build-python/`, `desktop/build-server/`, `desktop/staged/`, `desktop/release/`) are gitignored in `desktop/.gitignore` — distribute built `.exe` binaries via GitHub Releases rather than committing them to Git.

Staging preserves backend license and notice files and checks the direct dependencies. Before distributing binaries, verify notices in the actual package, including the frontend, Electron, Python, fonts and bundled third-party assets. Check the installer and portable version on a clean Windows system, including an interrupted run and restart.

## Updating the Historical Startup Corpus

The curated offline historical dataset lives in `server/engine/reference-cases.json` and its fitted L2-Ridge parameters live in `server/engine/reference-model.json`.

The bundled model uses 158 blind-coded launch cases for calibration and a broader set of 711 cases for analog retrieval. Do not describe all analog records as fitted calibration cases.

- **Anti-leakage rule:** Always code structural inputs strictly from **launch-time facts** (never hindsight), keep positive/negative outcomes balanced, and cite authoritative public sources.
- **Recalibrate after any dataset edit:**

```bash
python scripts/calibrate_reference_model.py
```

Never edit `server/engine/reference-model.json` by hand.

## Security & Secret Hygiene

- Never commit `.env`, real API keys, private keys, or files under `runs/`.
- Only document new environment variables in `.env.example` using clearly fake placeholder values.
- Keep all security gates (`APP-01..APP-12`), SSRF protections, Electron IPC isolation, and Python sandbox restrictions intact.
