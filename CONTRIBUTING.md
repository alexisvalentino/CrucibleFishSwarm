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
npm run build
npm run verify
```

- `npm run typecheck` checks both frontend (`tsconfig.json`) and backend (`tsconfig.server.json`).
- `npm run build` compiles the Vite production bundle and verifies zero TypeScript errors.
- `npm run verify` runs the full `APP-01..APP-12` security gates, Hybrid Website Inspector SSRF/Playwright checks, and an end-to-end `SIM-01..SIM-12B` simulation verification run.

## Building the Portable Windows Desktop Edition (`.exe`)

The desktop packager lives completely inside `desktop/` and requires no modifications to `src/` or `server/`. On Windows with Python 3.10+ (`pip install -r requirements.txt pyinstaller`) and Node.js 20+:

```powershell
cd desktop
npm install
node node_modules/electron/install.js   # run if npm install-scripts were skipped
npm run build:icon                      # generates assets/icon.ico and icon.png
npm run build:python                    # builds PyInstaller crucible-engine.exe
npm run build:stage                     # builds Vite SPA, compiles server TS, stages backend deps
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm run build:exe                       # outputs Setup-1.0.0.exe and Portable-1.0.0.exe in desktop/release/
```

Build artifacts (`desktop/build-python/`, `desktop/build-server/`, `desktop/staged/`, `desktop/release/`) are gitignored in `desktop/.gitignore` — distribute built `.exe` binaries via GitHub Releases rather than committing them to Git.

## Updating the Historical Startup Corpus

The curated offline historical dataset lives in `server/engine/reference-cases.json` and its fitted L2-Ridge parameters live in `server/engine/reference-model.json`.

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
