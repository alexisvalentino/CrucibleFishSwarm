# CrucibleFishSwarm

**CrucibleFishSwarm is an open-source app for exploring product and startup ideas before you commit time or money. Think of it as a flight simulator for product decisions.**

**Who it’s for:** Founders exploring a startup idea, small business owners weighing a change, and teams inside larger organizations deciding whether to pilot a new product or service.

For example, a grocery store considering same-day delivery can compare what happens if customers place small orders versus doing their full weekly shop. That helps the owner decide what minimum order to test in one neighborhood before offering delivery storewide.

**The goal is to find the assumption to test next with real customers, not to predict whether your launch will succeed.**

[Quick start](#quick-start) · [How a run works](#how-a-run-works) · [Try the Windows installer](https://github.com/alexisvalentino/CrucibleFishSwarm/releases/tag/v1.0.2)

## Studio and agent team

<table align="center"><tr><td><a href="docs/screenshots/agent-squad.png"><img src="docs/screenshots/agent-squad.png" alt="Pixel-art portraits of all eleven CrucibleFishSwarm agents" width="560"></a></td></tr></table>

*The full 11-agent roster: Tin, nine core specialists, and optional sales specialist Maya. See [Agents and Waves](docs/agents-and-waves.md) for their roles.*

## How a run works

```mermaid
flowchart LR
  A[Define the idea] --> B[Review assumptions]
  B -->|Revise| A
  B -->|Approve| C[Compare scenarios]
  C --> D[Check and review findings]
  D --> E[Test with real customers]
```

1. **Define the idea.** Give Tin, the lead assistant, an idea or a public website. Tin asks for missing details about the offer, customers, pricing, and barriers to adoption. You review the assumptions before approving the run.
2. **Compare scenarios.** AI helps research the market and explain the results. A separate Python engine calculates how simulated customers might discover, try, pay for, or stop using the product as assumptions change. Past launches provide context, not odds of success.
3. **Review the findings.** A run that passes its checks gives you a nine-tab Results Workbench, a PDF brief, and a full PDF report. If required checks fail, you can still inspect the draft, but it isn’t marked ready.
4. **Test with real customers.** The report proposes a pilot with criteria for proceeding, revising, or stopping. You can use actual pilot counts to update selected estimates.

## Example reports

These reports demonstrate CrucibleFishSwarm's output format. The Ask Jojo example is a hypothetical test of a proposed home-care initiative within an existing enterprise. It uses simulated results and fictional profiles; it was not conducted with, for, or on behalf of Concepcion Industrial Corporation.

- [Ask Jojo executive brief (10-page PDF)](docs/examples/ask-jojo-brief-report.pdf)
- [Ask Jojo full simulation report (31-page PDF)](docs/examples/ask-jojo-full-simulation-report.pdf)

## Quick start

On Windows, try the [portable app or installer](https://github.com/alexisvalentino/CrucibleFishSwarm/releases/tag/v1.0.2). No installation is needed for the portable app. This unsigned demo may trigger a Windows SmartScreen warning.

To run from source, you’ll need Node.js 20+ and Python 3.10+:

```bash
cp .env.example .env
# Add GEMINI_API_KEY to .env
pip install -r requirements.txt
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. **Gemini** is recommended for online research; configure your primary and fast/utility model IDs. Without a model key, use **Offline** mode for simulations, charts, PDFs, and saved runs.

## Compatible providers

Enter your **base URL**, **API key**, **primary model**, and **fast / utility model**. You can use the same ID for both models. A fallback model is optional.

**Use provider web search** is on by default for new profiles. Automatic uses built-in search on recognized OpenAI, Anthropic, and OpenRouter endpoints. For custom gateways, open **Advanced search options** and choose a native tool only if the gateway supports it. Otherwise, use Brave Search (separate key) or try the experimental Chromium-based browser harness.

**Test connection** checks model access. **Test web search** checks for usable citations. If a run cannot use web evidence, it finishes with local research instead. Gemini uses Google grounding independently of these settings.

## What the Python engine does

The deterministic engine in `server/engine/` runs:

- seeded 7-state rules simulations;
- adaptive customer journey cohorts;
- paired A/B scenarios;
- pricing, supply, friction, and lever sweeps;
- L2-Ridge historical scoring on 158 blind-coded launches;
- analog search across 711 curated launches;
- audit reconciliation, charts, Bayesian pilot updates, and dual PDFs.

The model provider never supplies chart numbers or simulation probabilities directly.

## Honest limits

- Synthetic customers are fictional profiles under stated assumptions.
- Historical scoring is directional and is not a launch-success probability.
- Live web evidence is source-linked but still requires primary-source review.
- Runs are saved locally. Online modes send relevant prompts and context to the selected service.

## Verification

```bash
npm run typecheck
npm test
npm run test:providers:e2e
npm run build
```

`npm run test:providers:e2e` covers OpenAI-compatible and Anthropic-compatible fixture runs from intake through approval, waves, both PDFs, and follow-ups. Real-provider smoke tests are still required before shipping a provider integration.

## Desktop

The `desktop/` folder contains the Electron and PyInstaller packaging pipeline. To run the desktop source without rebuilding an EXE:

```powershell
cd desktop
node .\node_modules\electron\dist\electron.exe .
```

To build the Windows installer and portable EXE, follow [Contributing](CONTRIBUTING.md#building-the-portable-windows-desktop-edition-exe).

## Documentation

- [Architecture](docs/architecture.md)
- [Agents and Waves](docs/agents-and-waves.md)
- [Models and QA](docs/models-and-qa.md)
- [Security](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Roadmap](docs/roadmap.md)
- [Changelog](CHANGELOG.md)
- [Windows release and signing](docs/windows-release.md)

## License

[MIT License](LICENSE) — Copyright (c) 2026 Alexis Valentino.