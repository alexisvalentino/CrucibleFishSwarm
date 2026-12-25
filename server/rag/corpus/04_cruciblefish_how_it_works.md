# How CrucibleFish works, in plain terms

This page explains, without code, what CrucibleFish does with your inputs, how it simulates customers, how it picks an action, and where its biases are. Every number here is taken from the code, with a link to where it lives. The [reference](<reference.md#how-it-works>) has the same material in reference form.

**The short version:** CrucibleFish creates 100 made-up customers, plays out 30 days using fixed rules about how likely each customer is to move to the next stage, and then picks one action using fixed thresholds. All of those numbers were set by hand, not learned from real launches. That is the main source of bias, and it's why the app plans a real-world test for you to run and count yourself.

## Contents

1. [What you type in, and what counts](#1-what-you-type-in-and-what-counts)
2. [The fictional customers](#2-the-fictional-customers)
3. [The 30 days](#3-the-30-days)
4. [How it picks an action](#4-how-it-picks-an-action)
5. [How much to trust the result](#5-how-much-to-trust-the-result)
6. [The real-world test](#6-the-real-world-test)
7. [Where the AI comes in](#7-where-the-ai-comes-in)
8. [Is it biased?](#8-is-it-biased)

## 1. What you type in, and what counts

There are two kinds of input.

- **Words:** the idea name, the target users, the offer and what people use today. **These don't change the simulation numbers.** Two ideas with the same market inputs get exactly the same result, whatever they are called. Only the optional AI review reads the words (see [section 7](#7-where-the-ai-comes-in)).
- **Market inputs:** who pays, the price and pricing model, what people pay today, how often they'd use it, how painful the problem is, how hard switching is, the channel, any trust worry, and for marketplaces, how many providers have signed up.

Each market input becomes a push up or down on certain customer moves. Some examples from [market.ts](<../src/engine/market.ts>):

| Input | What it changes |
| --- | --- |
| Used daily | More try it and keep using it, fewer drift away |
| Used rarely | Fewer try it or keep using it, more drift away, fewer pay |
| Trust worry about the home or children | Fewer try it, more give up during the trial |
| Urgent problem | More try it and keep using it |
| Hard to switch | Fewer start, but those who do cancel less |
| Paid ads | More hear about it, but colder leads try it less often |
| Free product | Easier to start, and nobody pays |

**How price is judged.** The price is compared with a reference: what people pay today if you entered it, otherwise a default per buyer type ($10 a month for consumers, $50 for small businesses, $20 for developers, $500 for enterprises). Each doubling of price above the reference lowers the chance of paying by the same step, with a floor and a ceiling. So $40 against a $10 reference counts as two doublings, and so is pushed down twice as hard as $20.

## 2. The fictional customers

Each run creates 100 customers in four fixed groups ([simulate.ts](<../src/engine/simulate.ts>)):

| Group | Share | What they're like |
| --- | --- | --- |
| Core Urban | 30% | Middle of the road on everything |
| Power User | 20% | High need, not very price-sensitive, very engaged |
| Budget | 25% | Very price-sensitive |
| Late Majority | 25% | Low need, need a lot of trust, poorly connected |

Each customer has five traits: need, price sensitivity, trust needed, connectedness and engagement. Each trait is the group's average plus a random wobble of up to 0.15 either way, on a 0 to 1 scale.

Each customer also has 6 contacts: 4 neighbours and 2 picked at random. Word of mouth travels along these.

On day 1, 8% of customers have already heard of the idea. In Customer Data mode, the starting mix comes from your own file instead. The file is reduced to group counts in your browser and never sent anywhere.

## 3. The 30 days

Every customer is always in one stage:

```text
hasn't heard → heard → trying → using → paying
                          ↓         ↓        ↓
                        stopped ←───┴────────┘
                          ↓   ↘ tries again
                         left
```

"Day-30 active", the main number, is the share of the 100 who are **using** or **paying** on day 30.

Each day, each customer gets one chance to move to the next stage. The chance of each move starts from a hand-set average daily rate:

| Move | Average daily chance |
| --- | --- |
| Hears about it | 6% |
| Tries it, after hearing | 5.5% |
| Starts using it, during a trial | 11% |
| Gives up, during a trial | 5% |
| Starts paying, while using | 5% |
| Drifts away, while using | 2% |
| Cancels, while paying | 1.5% |
| Leaves for good, after stopping | 6% |
| Tries again, after stopping | 2% |

These are averages over the default customers. A Power User's chances differ from a Budget customer's, and the market inputs move them further.

### The maths behind one move

The chances aren't added as percentages. Each one is turned into **log-odds**, a scale where pushes can be added safely, and back again:

```text
score  = the move's base rate, as log-odds
       + the customer's traits, through the drivers (Price Friction, Trust Blocker, Core Value, … 15 are defined)
       + market inputs (in total, at most 4 down and 1.5 up)
       + word of mouth from the 6 contacts
       + the AI nudge (AI-Assisted runs only, at most 1 either way)

chance = 1 / (1 + e^(−score))
```

**What log-odds means.** Odds are "chances for" divided by "chances against": a 6% chance has odds of 6 to 94. Log-odds is the natural log of that, here ln(6/94) ≈ −2.75. Adding to the log-odds multiplies the odds. A push of +0.4 multiplies the odds by about 1.5, so 6% becomes about 8.7%.

This scale has two useful properties:
- a chance can never go below 0% or above 100%, however many pushes add up;
- a push of the same size has the most effect near 50%, and less near 0% or 100%.

**Word of mouth uses the same scale.** If 2 of a customer's 6 contacts are using the product, their chance of hearing about it gets a push of about 2.5 × 2/6 ≈ +0.8, which more than doubles the odds. Contacts who quit push the other way, making people more likely to quit.

**Marketplaces** also track providers. Providers sign up faster while demand is strong. While too few have signed up, customers start less and give up more often during their trial, because nobody can serve them.

### Luck, and why results repeat

Each customer's move each day is decided by a random draw. The 30 days are played out **5 times with different random draws** (called seeds), and the app reports:

- **P50:** the middle of the 5 results, shown as "N in 100 still using it on day 30";
- **P10 to P90:** the range of those results.

The draws are fixed. The same inputs always give the same result, and two ideas are compared on the same luck, so any difference between them comes from the inputs.

## 4. How it picks an action

The app picks one action with fixed rules, checked in this order ([simulate.ts](<../src/engine/simulate.ts>), `VERDICT_RULES`):

| Check | Action | What it means |
| --- | --- | --- |
| Day-30 active is 25 in 100 or more, and the runs disagree by 16 points or less | **Test a small build** | Make a thin version and test it with real people |
| The runs disagree by more than 16 points | **Just test** | The runs disagree too much; test before deciding |
| Day-30 active is under 10 in 100 | **Narrow, then test** | Aim at a smaller group or a simpler offer |
| Still rising by more than 0.4 points a day at the end | **Test as it is** | It hasn't settled; let a real test run its full length |
| Anything else | **Fix, then test** | It has levelled off; fix the biggest blocker |

"Disagree" is the P10–P90 range with the spread that profile count alone causes taken out (`bandWidth`). With n simulated customers a share p varies by about √(p(1−p)/n) from seed to seed even when every seed agrees on the rates, so 40 customers made a 16-point range on its own and the rule picked "Just test" because of the profile count. Now the same inputs give the same action at 40, 100 or 400 profiles.

There is no "good idea" or "bad idea" result, by design. Each action says what to do next, and comes with a real-world test.

### Why it gave that action

- **What helps and what hurts:** each of the first 10 of the 15 defined drivers is switched off in turn (all 15 always run; the other 5 stay at their default effect and are not measured separately), and the app records how much day-30 active changes. The biggest positive is "the biggest help"; the biggest negative is "the biggest blocker".
- **What would change the action:** the app tries other prices, channels and single fixes on the same random draws, and shows which ones change the action. These show how the rules respond, not what real customers would do.

## 5. How much to trust the result

All the daily rates in section 3 are guesses. These checks show how much the result depends on them.

| Check | What it does | What it tells you |
| --- | --- | --- |
| **If the guesses are off** | Reruns 24 times with all 9 rates shifted at random by up to 0.4 log-odds (so 6% could be anything from about 4% to 9%) | How often the action stays the same, such as "Test as it is in 16 of 24" |
| **Risk register** | Moves each rate down and up on its own | Which guess the result depends on most |
| **What to test first** | Ranks those guesses by how much they matter per day of testing | Which guess to check first in the real world |

## 6. The real-world test

This is where reality gets the final say. The app plans the test; you run it and count the result yourself.

1. **The plan** gives the test and its pass marks. The default test is 40 people for 14 days (more, up to 400, when 40 would put the go mark at 1 or 2). The marks are, in order of preference: your own, or a break-even point from your cost and price, or the model's own range. Using the model's range, the go mark is its middle day-14 result and the stop mark is its low end. For example: "Go if 8 or more of 40 are still using it; Stop if fewer than 4".
2. **Save run** keeps the run, with its prediction and marks, in this browser. Write the marks down before the test, so they can't be moved after seeing the result.
3. **On day 14** you count how many of the people you offered it to are still using it or paying, and compare that with the marks: at or above the go mark is a go, below the stop mark is a stop, and in between means fix the first problem and test again. You can log this count against the saved run, and the Track record then shows how far off the prediction was. Nothing in the simulation changes from it: a correction is only worked out after 30 logged tests, is weighted by how many there are, and is shown beside the model's number, not applied to it.

## 7. Where the AI comes in

The AI never plays the customers. Earlier versions let it, and every idea landed at 42% to 49% day-14 activity, whatever the idea was ([research study](<research-study.md#theory-1-ai-written-customers-v1>)). Now:

- **AI review:** it reads your words and can nudge at most 3 rates per customer group, each by at most 1 log-odds. The rules-only result is always shown beside it.
- **Market evidence:** it finds facts on public web pages. A fact is kept only if its quote appears word for word on the page it came from, and you approve any input change. A fact can set only four inputs (what they pay today, trust risk, how often the problem comes up, and a driver's strength); every other fact is background and moves no number.
- **Second opinion (Plan tab, Audit) and Ask (under Explore):** these only describe the run. The second opinion shows only when the server has an AI key. Both are sent the same summary of the run, which includes the idea check as the screen shows it and the range the strip leads with, and both are told to name the idea check's verdict and not to contradict it. In the second opinion, any item with a number the run doesn't contain, or that cites a part of the run that doesn't exist, is removed before you see it. It needs a full Run, not a live preview. In Ask answers such a number is flagged.

## 8. Is it biased?

Yes, in several known ways. Some are deliberate.

**Biases in the model**

1. **Every number was set by hand.** The daily rates, the driver strengths, the group mix and the 25, 10 and 16-point thresholds are all judgement calls. On the [34-case backtest](<experiments.md#experiment-3-backtest-on-34-southeast-asian-launches>) of real Southeast Asian launches, the model got 8 of 18 calls right, with an AUC of 0.42. AUC measures how well it ranks successes above failures, and 0.5 is a coin flip.
2. **It leans cautious.** Market inputs can push a chance down by up to 4 log-odds, but up by only 1.5. A problem can hurt the result more than an advantage can help it.
3. **Every idea starts with the same four customer groups,** in the same proportions, unless you upload your own customer data. A developer tool and a dating app start from the same population.
4. **It can't read the idea itself.** Ignoring a fancy description is fair, but it also ignores real substance. Only the AI review reads the wording, and its effect is capped.
5. **The range looks surer than it is.** P10 to P90 only covers luck, not wrong rates. On test data where the real answer was known, it contained that answer in 4 of 9 cases. The "If the guesses are off" range covers more, but its 0.4 margin is itself a guess.
6. **Customer Data mode pulls results toward the model's own rates.** On test data, customers really heading for 4% to 7% were forecast at 17% to 21%.
7. **The backtest is lopsided.** 30 of its 34 cases are free consumer apps. The 158-case [reference set](<../backtest/CODING.md#6-first-score-2026-12-14>) is wider, and there the simulation alone is still at chance (AUC 0.48). The idea check in the plan uses a separate model fitted on the market answers only (AUC 0.67 on held-out cases, probabilities better than the base rate). It gives Promising, Toss-up or Likely to struggle, with each verdict's real record.

**Biases it protects you from**

- **Moving the goalposts:** the plan sets the pass marks before the test, from your costs or the model, not from the result.
- **Being swayed by a good pitch:** names and descriptions don't change the numbers.
- **AI enthusiasm:** the AI's nudges are capped, and invented numbers are flagged.

## What this adds up to

CrucibleFish is a structured way to find out which guess about your idea to test first, and what result should count as a pass. It doesn't predict success. The maths is simple and can be checked: chances on a log-odds scale, played out day by day on fixed random draws, and an action picked by fixed thresholds. The weak point is the hand-set starting numbers. Only real tests can show how far off they are.
