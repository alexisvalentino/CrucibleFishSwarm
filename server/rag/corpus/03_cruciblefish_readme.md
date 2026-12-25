# <img src="public/favicon.svg" width="24" height="24" alt="" style="vertical-align: middle" /> CrucibleFish

CrucibleFish helps a founder decide **what to test next** about a startup idea. You describe the idea. It gives you two things:

1. **An idea check:** Promising, Toss-up or Likely to struggle, from a small model fitted on 158 real launches.
2. **A simulation and a plan:** 100 fictional customers play out 30 days, and the app picks one next action and one 14-day real test, with go and stop marks to set before you run it.

It is not a forecast. The simulation follows hand-set rules and is at chance on real launches. The idea check is the only part that ranks ideas better than chance, and only moderately, and it ranks an idea against a balanced set of past launches; it is not a chance of success. The 14-day test with real people gives the real answer. You count it, and you can log it against the saved run to see how the model did. The record stays in your browser, and the model doesn't change until there are enough tests to say anything.

It is also a place to play. Change any input and the chart follows within a moment, with your last full run drawn faintly behind it. Type or slide the price, pin a line as scenario A and compare, replay the run day by day, or watch each customer as a dot. None of that changes a saved prediction, which always comes from a full Run.

<table align="center"><tr><td align="center">
<img src="docs/workbench.png" alt="The workbench after a run" width="720" />
<br /><sub>The workbench after a run: the idea check and next step on top, the 30-day chart, and the plan in the side panel</sub>
</td></tr></table>

## Two answers that can disagree

CrucibleFish gives two separate results. They come from different methods and answer different questions, so read each one on its own terms.

| Output | Question it answers | How it works | What it is not |
| --- | --- | --- | --- |
| **Simulation** | "Under these assumptions, how do modeled buyers behave?" | Seeded, rule-based customer transitions | Not observed behaviour |
| **Idea check** | "How does this input profile rank against past launches?" | A separate statistical model fitted on historical launches | Not a probability of success |

The two can disagree without either calculation being broken. For example, the simulation may show weak day-30 activity while the idea check says *Promising*. Neither result overrides the other.

How to read a disagreement:

- **Low simulated use is not poor value.** Some products are used rarely by nature, such as appliance support, so low day-30 activity does not by itself mean dissatisfaction.
- **A good historical ranking is not proof the product works.** The idea check compares input profiles with past launches. It does not show that a specific problem, such as support resolution, gets solved.
- **Check how comparable the history is.** If few past launches resemble your idea, treat the idea check as weaker evidence.

The next step comes after both results: **what to test next**. It names the uncertainty that matters most, says why the two results agree or disagree, and proposes the cheapest useful real-world test, with the result that would support continuing or revising. Real-world results are kept separate from the simulation and are only compared on matching metrics. They never rewrite the original run.

Example:

> **Simulation:** Low modeled day-30 activity. Appliance support is infrequent, so this does not automatically mean poor service value.
> **Idea check:** Promising relative to historical input profiles, with few directly comparable support products.
> **Interpretation:** These answer different questions. The historical ranking does not establish support resolution, and low daily use does not establish dissatisfaction.
> **Next test:** Measure successful resolution and safe escalation during actual support episodes.

The fictional customer stories are an optional way to explore the run. They are not a third verdict.

## How it works, in one picture

```mermaid
flowchart LR
    A["Open the workbench<br/>empty, or Try the example"] --> B["Write the brief<br/>words + market inputs"]
    B --> C["Idea check<br/>Promising, Toss-up or<br/>Likely to struggle<br/>(a rank, shown beside the action)"]
    B --> D["Simulation<br/>100 customers, 30 days,<br/>5 seeds, hand-set rules<br/>(live as you change inputs)"]
    D --> E["Action + plan<br/>one next step from the simulation alone,<br/>one 14-day test"]
    C -. "flags a disagreement" .-> E
    E --> F["You run the test<br/>go and stop marks<br/>set before you start"]
    F --> G["You log the count<br/>against the saved prediction"]
    G --> H["Track record<br/>how the model did;<br/>no correction until 30 tests"]
```

## How it tells a good idea from a bad one

| Part | What it is | How well it works |
| --- | --- | --- |
| **Idea check** | A small model on 11 market answers (pain, unit economics, competition, subsidy, buyer, frequency, price, channel), fitted on 158 real launches | Held-out AUC 0.67 (0.5 is a coin flip). Launches called *Promising* scaled 64% of the time (39 of 61), *Toss-up* 59% (27 of 46), *Likely to struggle* 31% (16 of 51). Tuned on the same cases, so a little optimistic. Weak on business software |
| **Simulation** | 100 fictional customers in 4 groups, moving through 7 stages over 30 days on fixed random draws | At chance on real launches (AUC 0.48 on the 158). It does not say whether an idea will work. It shows which guess the result leans on, and what to test first |
| **AI** | Optional: reads the wording, finds market evidence, writes a second opinion, answers questions | Never plays the customers. Earlier versions did, and every idea landed at 42% to 49% day-14 activity. Its nudges are capped and the rules-only result is always shown beside it |

Read "Likely to struggle" as real evidence against an idea, and "Promising" as a modest lift. The full explanation, with the maths and the biases, is in [How it works, in plain terms](<docs/how-it-works.md>).

## Quick start

CrucibleFish runs on your own machine. There is no hosted version. It needs Node.js 20.19 or later, npm and git.

```bash
git clone https://github.com/alexisvalentino/CrucibleFish.git
cd CrucibleFish
npm install
npm run dev
```

Open http://localhost:4740. The workbench opens empty. Fill in the **Idea** tab and press **Run**, or press **Try the example** to load a sample idea with every input filled in (FixFinder, a home-services marketplace in Singapore that charges a 15% commission). Its run is written up in [Test results](<docs/test-results.md#the-fixfinder-example-run-for-real>).

Baseline and Customer Data modes work with no keys and no network. For the AI features (AI-Assisted runs, market evidence, website auto-fill, the second opinion and Ask), add your own keys to `.env.local`. They stay on your local server and never reach the browser. See [Configuration](<docs/reference.md#configuration-and-api>).

```ini
OPENAI_API_KEY=sk-...
FIRECRAWL_API_KEY=fc-...
```

Saved runs live in your browser only (newest 50).

## Where to read more

| If you want to… | Read |
| --- | --- |
| Use every screen, with screenshots and two worked examples | [User guide](<docs/user-guide.md>) |
| Understand how a run works and where it is biased | [How it works, in plain terms](<docs/how-it-works.md>) |
| Run your first real test | [Your first real test](<docs/first-real-test.md>) |
| See the code layout, API, config, tests and deployment, with architecture diagrams | [Technical reference](<docs/reference.md>) |
| Know what it can't do | [Known limitations](<docs/limitations.md>) |
| See what is built and what is planned | [Roadmap](<ROADMAP.md>) |
| Read how we got here: the four versions and the theories we tried | [Research study](<docs/research-study.md>) |
| See each experiment, what went wrong and what changed | [Experiments and results](<docs/experiments.md>) |
| See every test suite and its latest result | [Test results](<docs/test-results.md>) |
| See how the 158 real launches were chosen and scored | [Reference set rules](<backtest/CODING.md>) and the [34-case backtest](<backtest/README.md>) |
| Read the design for a staged test (not built) | [Staged test](<docs/staged-test.md>) |
| Report a security problem | [SECURITY.md](<SECURITY.md>) |

## Test results in short

All accuracy numbers come from customer behaviour we wrote ourselves, or from the 158 launches. Details and every suite are in [Test results](<docs/test-results.md>).

- **Real launches:** the simulation alone is at chance (AUC 0.48). The idea check ranks better than chance on cases it wasn't fitted on (AUC 0.67, 90% interval 0.60 to 0.74), and its probabilities beat the base rate (Brier 0.232 against 0.250). See [Experiments 6 and 7](<docs/experiments.md#experiment-6-calibration-on-158-real-launches>).
- **Forecasting a hidden answer:** on 9 synthetic cases, Customer Data missed the hidden day-30 share by 8.6 points on average, worse than assuming nothing changes (4.7 points). It ranked strong above middling above weak every time.
- **The AI review:** it can change at most 3 rates per group, each by at most ±1, and the main result stays rules-only with the AI's effect shown beside it as a what-if. That limit is tested. The live numbers on how far it moved real ideas predate the what-if change, and are marked as such in [Test results](<docs/test-results.md>).
- **The AI audits:** in the live run on 9 ideas and modes, all 9 cited the run for every suggestion, used no numbers outside it and made no claims of real demand.
- **Code checks:** unit tests, a type check, a production build and the offline browser suites run on every push ([CI](<.github/workflows/ci.yml>)). The commands are in the [technical reference](<docs/reference.md#testing>).

<a id="ongoing-tests"></a>**Real tests so far: none scored.** The forward test in [backtest/forward](<backtest/forward>) holds only a placeholder case, and no founder has logged a real result yet. Until some are logged and scored, nothing here shows how the model does on new ideas. Results will be added to [Test results](<docs/test-results.md>) as tests finish.

## Feedback and contributing

CrucibleFish is in beta. The most useful thing you can send is a real test: the plan's go and stop marks, how many people you offered it to, how many were still using it or paying on day 14, and whether the action helped you decide.

- **Bugs and ideas:** open an [issue](https://github.com/alexisvalentino/CrucibleFish/issues).
- **Real test results:** open an issue titled "Test result". Leave out anything you don't want public.
- **Security problems:** report them privately, as described in [SECURITY.md](<SECURITY.md>).
- **Picking up a roadmap item:** see [Contributing to the roadmap](<ROADMAP.md#contributing-to-the-roadmap>).

MIT license ([LICENSE](<LICENSE>)).
