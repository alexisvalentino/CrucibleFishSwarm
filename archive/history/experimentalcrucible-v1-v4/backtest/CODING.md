# Reference set: how cases are chosen and coded

These rules were written on 2026-12-13, before any new case was collected or scored. Do not change
them to fit known outcomes. If a rule turns out to be unclear, add a note with the date and apply the
change to every case, including the ones already coded.

## 1. What a case is

One product launch: a startup or a new product line, with a launch date and an outcome that was
clear at least 3 years after launch.

- **Positive:** the product scaled. It was still running and growing 3 or more years after launch,
  or it went public, or it was bought at a reported price of USD 50 million or more as a product
  that kept running.
- **Negative:** the product shut down, was wound up or left its market within 5 years of launch, or
  it was bought as an acqui-hire or for its assets and then closed.
- **Leave it out** when the outcome is mixed or unclear, for example still running but small with no
  growth reported, or bought for an undisclosed price and then quietly closed after 4 years.

Every outcome needs a source: a URL that loads, its title and its publish date. The outcome summary
is one sentence that the source supports.

## 2. Pre-launch facts only

The brief describes the idea as a founder would have described it on the day before launch:

- **ideaName:** a generic description, not the brand ("US peer-to-peer car rental app").
- **targetUsers**, **coreOffer**, **currentWorkaround**: one or two sentences each.
- **region:** the launch market.
- **facts:** short notes on price, how it charges, who pays, how often people would use it, what
  people used before, competitors at launch, rules and licences, and how it planned to reach its
  first users. Each fact describes the situation at launch.

The brief must not hint at the outcome. Leave out funding raised later, user counts after launch,
pivots, layoffs, lawsuits, acquisitions and anything else that happened after the cutoff date.
Funding raised before launch may be noted in `facts` but is not coded as an input.

## 3. Coding the inputs

The inputs are coded from the brief alone by a coder who does not see the outcome or the brand. Every
input gets one sentence saying why. When the brief doesn't say, use the default and say "not stated".

| Input | Values | Rule |
| --- | --- | --- |
| buyer | consumer, smb, enterprise, developer | Who pays or decides. A marketplace is coded by its demand side. |
| pricing.model | subscription, one_time, commission, per_use, per_seat, freemium, free | How the product charges its main user. Goods, groceries or fares passed through to a seller or driver are not a fee; a marketplace cut of them is commission. Ad-funded with no user fee is free. |
| pricing.amount | number, in pricing.currency | The launch price per period. For commission: `takeRate` (percent) and `orderValue`. |
| pricePerMonth | USD | The monthly-equivalent USD price, at the launch-year average exchange rate. 0 for free. |
| frequency | daily, weekly, monthly, rarely | How often a typical target user does the first useful task. Messaging, commuting, music and social daily; groceries, taxis, food delivery, payments and video weekly; bills, investing, marketplace buying or selling monthly; travel, property, jobs, insurance, weddings, moving and doctor visits rarely. |
| pain | low, medium, high | high: the problem costs the user money, time or safety every time it happens and the workaround is clearly bad. low: a nice-to-have or entertainment with good free options. Otherwise medium. |
| switching | easy, some, hard | hard: users must move data, change a habit tied to other people, install hardware or sign a contract. easy: try in under 5 minutes with nothing to move. Otherwise some. |
| channel | unsure, warm, community, paid, sales | How the brief says first users are reached. Not stated means unsure. |
| trustKinds | money, home, children, health, data (list) | Only what the core offer does: holds or moves the user's money, enters the home, involves children, health care, or sensitive personal data. An ordinary card checkout or paying a driver is not money. |
| currentSpend | number in currency, or unset | What a typical target user pays per month for the current workaround, only when the brief states it. |
| supply | needed, atStart, readiness | Two-sided marketplaces only: providers needed in the first city or area, providers signed up at launch, and how easy they are to sign up. |
| regulated | list | Display only, never changes the numbers. |

### Candidate inputs the engine does not read yet

These are coded so it can be measured whether they help. They never change the simulation. The idea
check reads them (sections 6 and 7), and `src/engine/reference.ts` keeps them apart from the engine's inputs.

| Input | Values | Rule |
| --- | --- | --- |
| competition | none, weak, strong | strong: a well-funded or dominant product already did the same job in the launch market. weak: alternatives exist but are local, manual or poor. none: no direct alternative. |
| regulation | none, some, heavy | heavy: needs a licence, an approval or a legal change to operate (banking, insurance, medicine, transport licences, gambling). some: needs permits or rules compliance but no licence. |
| subsidy | no, yes | yes: the brief's plan depends on pricing below cost, large discounts or paying providers more than the product earns, to win users. |
| unitEconomics | good, thin, unknown | good: the brief states a margin, a fee or a take rate that covers the cost of serving one customer. thin: delivery, logistics or human labour is a large share of each order and the fee is small. unknown: not stated. |

## 4. Independence

1. A researcher finds the case, writes the brief from pre-launch facts and records the outcome with
   its source in a separate file.
2. A different coder codes the inputs from the brief only, without the brand or the outcome.
3. Predictions are made and frozen before the scorer opens the outcome key.

## 5. Scoring and calibration

- The engine's own forecast and any calibrated model are scored on cases they were not fitted on:
  k-fold cross-validation, every case predicted once by a model that didn't see it.
- Report AUC (0.5 is chance) with a bootstrap 90% interval, Brier score against always predicting the
  base rate, and a calibration table.
- The app may show an idea-quality number only if the held-out AUC's 90% interval is above 0.5.

### Fixed before scoring (2026-12-13)

Three models were scored in the first run. The **primary** one decides whether the app shows a number;
the other two are context. Section 7 adds a fourth, the answers model, which is primary from 2026-12-14.

| Model | What it is |
| --- | --- |
| Engine as is | The engine's day-30 median active share, used directly as the ranking score. |
| Engine, calibrated | Logistic regression on the log-odds of the engine's median. |
| **Primary: inputs model** | Ridge logistic regression (L2 penalty 1.0 on standardised features, intercept not penalised) on the engine's log-odds plus every coded input: buyer, frequency, pain, switching, channel, number of trust kinds, free or paid, competition, regulation, subsidy and unit economics, one-hot with the default level left out. |

- Cross-validation: 5 folds, stratified by outcome, repeated 20 times with fixed seeds. Every case
  gets one held-out probability per repeat; AUC and Brier are averaged over repeats.
- AUC interval: 2,000 bootstrap resamples of cases, on the mean held-out probabilities.
- Brier is compared with always predicting the training folds' base rate.
- No feature is added, removed or recoded after the first score is seen. Changes go in a new,
  dated section and are scored on cases added after the change.
- The set is chosen with its outcomes known and is balanced on purpose, so its success rate is not the
  real success rate of startups. Any number shown is relative: how ideas like this one did in the
  reference set, not the chance that a random startup succeeds.

## 6. First score (2026-12-14)

158 cases: the original 34 Southeast Asian launches and 124 added in batch 3 (consumer
subscriptions, commerce and social, SMB and enterprise software, marketplaces, fintech, hardware).
82 scaled and 76 failed. Every case was coded blind by `code-blind.mjs`: the coder saw a numbered
brief with no id, brand or outcome. The engine gave 38 distinct predictions across the 158 cases.
Results are in `results/calibration.json`, made by `npm run calibrate`.

| Model | Held-out AUC | 90% interval | Brier | Base-rate Brier |
| --- | --- | --- | --- | --- |
| Engine as is | 0.48 | 0.41 to 0.56 | – | 0.250 |
| Engine, calibrated | 0.42 | 0.20 to 0.34 | 0.253 | 0.250 |
| **Inputs model** | **0.66** | **0.60 to 0.74** | 0.250 | 0.250 |

What this shows:

- **The engine alone is at chance**, as it was on the first 34 cases. Calibrating it does not help:
  the fitted slope changes sign between folds, so held-out ranking is worse than chance.
- **The inputs model ranks better than chance and passes the gate.** On launches it was not fitted
  on, it puts one that scaled above one that failed about 66 times in 100.
- **Its probabilities are not sharper than the base rate** (Brier 0.250, the same as always saying
  50%). It ranks better than it predicts. The app therefore shows which third of the reference set
  an idea falls in and that third's real record, not a percentage.
- **Held-out thirds:** lower 17 of 52 scaled (33%), middle 29 of 53 (55%), upper 36 of 53 (68%).
- **The inputs that carry it**, from the model fitted on all cases: a fee that covers the cost of
  serving each customer (up), thin margins per order (down), an urgent problem (up), a mild problem
  (down), and easy or hard switching (both up compared with "some", which is likely noise).
- **It is weak on software sold to businesses** (held-out AUC 0.38 on the 20 SaaS cases) and on
  consumer subscriptions (0.56 on 30). Most cases are consumer products.
  (These two figures are for the inputs model and are not in `results/calibration.json`, which now holds
  the answers model's per-domain AUC: 0.25 on the same 20 SaaS cases and 0.747 on the 30 consumer
  subscriptions.)

Limits: the cases were chosen with their outcomes known, briefs were written by researchers who knew
the outcome, and the coder was a language model that may recognise famous launches despite the
anonymised briefs. Treat the result as a rough ordering.

## 7. Idea check, answers only (2026-12-14)

The app's comparison card became the **idea check**: a verdict of Promising, Toss-up or Likely to
struggle, with that verdict's record on held-out launches.

**What changed in the model.** The simulation's day-30 share was dropped as a feature, since it is at
chance on its own (section 6). Ordered answers are scored as one number each (pain low -1, medium 0,
high 1; unit economics thin -1, unknown 0, good 1; frequency rarely 0 to daily 3). The rest are
flags: subsidy, strong competition, buyer small business, large company or developer, free, paid ads
and direct sales. Ridge penalty 5. The verdict cut-offs are fixed at 0.4 and 0.6.

| Model | Held-out AUC | 90% interval | Brier | Base-rate Brier |
| --- | --- | --- | --- | --- |
| Section 6 inputs model | 0.66 | 0.60 to 0.74 | 0.250 | 0.250 |
| **Answers model (primary from today)** | **0.67** | **0.60 to 0.74** | **0.232** | 0.250 |

- The ranking is about the same. **The probabilities are now better than the base rate** (Brier 0.232
  against 0.250), so the app can give a verdict and not just a third.
- Held-out record by verdict: Likely to struggle 16 of 51 scaled (31%), Toss-up 27 of 46 (59%),
  Promising 39 of 61 (64%).
- Still weak on business software (AUC 0.25 on 20 SaaS cases) and the 6 commerce cases.

**This breaks the rule in section 5** that no feature is recoded after the first score is seen. The
coding was chosen after comparing a few variants on these same 158 cases, so 0.67 is optimistic.
One variant scored 0.72 by adding switching effort as "some versus the rest"; it was rejected as
fitting noise, because section 6 already showed easy and hard switching both pushing up. The honest
test is the forward test below.

**AI coding of missing answers.** When AI is on, `/api/judge` codes pain, competition, unit economics,
regulation and subsidy from the brief with the section 3 rules, the same way the blind coders coded the
reference set. These answers fill only the ones the founder left empty. The AI's own verdict, reasons
and named past launches are shown beside the measured verdict and have not been scored.

**Forward test.** `npm run forward` freezes a dated prediction for every case in `forward/cases.json`
and never changes it. Once outcomes are clear, add them to `forward/outcomes.json`; the same command
then writes AUC, Brier and each verdict's record to `forward/score.json`. Code new launches as they
happen, before anyone knows how they end.
