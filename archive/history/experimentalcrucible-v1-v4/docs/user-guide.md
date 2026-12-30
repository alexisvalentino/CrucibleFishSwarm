# CrucibleFish user guide

Every screen and control, step by step, with screenshots and two worked examples. The overview is in the [README](<../README.md>), the technical reference in [reference](<reference.md>) and the roadmap in the [ROADMAP](<../ROADMAP.md>).

- [How to use it](#how-to-use-it)
- [Example run: HomeSwarm](#example-run-homeswarm)
- [Second example: SmokeCircle](#second-example-smokecircle)

## How to use it

```mermaid
flowchart LR
    A["Write the brief<br/>(or Try the example)"] --> B[Check your pass rule]
    B --> C["Run: Baseline, AI-Assisted<br/>or Customer Data"]
    C --> D["Read the idea check, action<br/>and range, then the plan"]
    D --> E["Explore customers, assumptions,<br/>Ask, AI second opinion"]
    E --> F["Save run, compare, report<br/>(optional)"]
    D --> G["Run the 14-day test<br/>with the go and stop marks"]
    G --> H["Count day 14 yourself<br/>and log it against the saved run"]
```

### 1. Write the brief

The workbench opens empty, with nothing filled in and no result. Type your own idea, or press **Try the example** in the bar above the results to load the FixFinder sample and its run. The sample is a Singapore home-services marketplace with every input answered, so you can see what a fully filled-in idea looks like and change one answer at a time; its run is in [Test results](<test-results.md#the-fixfinder-example-run-for-real>). **New idea** returns to the empty state. A saved run that was open before a refresh reopens on its own.

Fill in the **Idea** tab, top to bottom. A bar of five numbered buttons at the top jumps to any step (an optional step opens when you jump to it). Once the four required fields are filled, step 1 can fold to a one-line summary with **Fold**, and **Edit** brings it back. It has six steps: describe the idea, set the market inputs, answer the key questions, check the market (optional), set the pass rule (optional) and run it. The right panel has three tabs: **Idea**, **Plan** and **Explore**.

- **Idea name**, **First users**, **Core offer** and **Current workaround** (required, because every suggested test is built around beating it).
- **Launch region** (optional). Empty means Global. It shapes searches, the AI review and the report, but not the rule-based numbers.
- **Fill from your website** (optional): enter your product page. The server reads it once (1 Firecrawl credit and 1 model call) and fills only the fields that are empty, using only facts the page states. IP addresses, local hosts and restricted sites are refused.

Then answer the **Market inputs**. They are the only part of the brief the rules read.

- **Who pays:** consumer, small business, enterprise or developer.
- **How you charge** and the **currency** (20 currencies, converted to USD at fixed rates only to compare prices). The price fields change with the model:

  | Model | You enter | Compared as |
  | --- | --- | --- |
  | Subscription | price per month or per year | the monthly amount |
  | One-time | price paid once | spread over 12 months |
  | Commission | fee %, order value, orders per month, who pays the fee | what the buyer pays per month; a fee the provider pays is invisible to the buyer |
  | Pay per use | price per use, uses per month | uses × price |
  | Per seat | price per seat, seats | against a per-seat reference × seats |
  | Freemium / trial | paid plan per month, free tier or free trial | the paid plan; more people start, fewer pay (a free tier more so than a trial) |
  | Free / ads | optional ad revenue per active user | nobody pays; ads count only toward revenue |

- **They pay today / month** (optional, right under the price): what customers spend on their current option. Every price is judged against it when it's set. For a commission, leave it empty unless it is close to order value x orders a month: if it is under half or over double that figure, a note appears and offers to clear it, because a small figure makes your price look several times the going rate (a saved run had $11 against $40 of orders and was judged 4.2 times).
- **How often the problem comes up:** daily, weekly, monthly or rarely.
- **More market detail** (optional, a fold at the end of step 2; empty means the middle answer): the effort to switch, how you'll reach the first users (own network, communities, paid ads or direct sales), what customers trust you with (money, home access, children, health, personal data), and for marketplaces the provider side (providers needed, signed up at the start, how easy they are to sign up).

Step 3, **Answer the questions that matter most**, asks how painful the problem is (mild, real or urgent), which does change the simulation, and four questions that feed only the idea check and never change it: whether the fee covers the cost of serving each customer, competitors with the same offer at launch, the rules you must follow to operate, and whether the plan relies on discounts or paying providers more than it earns. An **Idea check now** line moves as you answer and says how many of the three main questions (pain, margins, competition) are answered. An empty answer means the middle one.

Step 1 also asks about any **regulated products** you sell, advertise or help people use (tobacco or vapes, alcohol, gambling, medicine, finance, weapons, adult content). Like the idea description, this doesn't change the numbers. It tells the AI audit to check legal, app store and ad rules, and the report shows a warning.

A subscription or per-seat price can also have a **Free trial (days)**. Nobody is asked to pay until that many days after they first try it, and no other rate changes. A trial of 30 days or more runs past the 30-day window, so the simulation shows no payers and the note says to read the active share and test what happens when the trial ends. Freemium keeps its own free tier or free trial choice. A line under the price shows what the model compares, for example "15% of each S$80 order, paid by the provider works out to S$80/month per buyer, compared with S$80/month (the order spend without your fee)". Each price is judged against what they pay today if you give it, otherwise the order value for a commission, otherwise a typical price for the buyer type. Every rule behind these answers is hand-set and listed in the Assumptions tab.

<table align="center"><tr><td align="center">
<img src="pricing-models.png" alt="Market inputs for a commission in SGD, with the fee check" width="260" />
<br /><sub>Market inputs for a commission priced in SGD</sub>
</td></tr></table>

**Not sure on price?** **Check 7 prices** re-runs the setup at 7 values of your main price (or 7 fee rates for a commission) plus yours, and shows the share paying on day 30 and the simulated revenue per 1,000 people in your currency. **Set price** on a row applies it. Prices within one simulated customer of the best are named as ties, because smaller gaps are noise. When the provider pays a commission and no provider side is set, it says it can't pick a fee, since buyers never see that fee. It runs locally, with no AI calls.

### 2. Check or change your pass rule

There is no separate step for it. Every run's Plan tab shows the rule in plain words: offer it to N real people, count how many are still using it or paying after 14 days, and what each count means (**Go**, **Fix** or **Stop**). It uses suggested marks unless you change them. At the bottom of the Plan tab, **Change the marks or add your costs** lets you set **go at** N or more and **stop below** M yourself. The test has 40 people unless 40 would put the go mark at 1 or 2, which a person or two either way could flip. Then it grows to the smallest size, in steps of 10 up to 400, where the go mark is 5 or more, and the plan says why and what reaching that many people costs. Marks you type yourself keep the test size they were set at. Enter what reaching one person costs you (ads, outreach time, samples) and how many months a customer stays (default 6), and the marks come from break-even: go when enough pay to cover the cost of reaching everyone in the test, stop below half of that. This is the recommended default, because it says what the business needs rather than what the model guesses. Without a cost, the model suggests marks from its own range. You can always set your own; **Use the suggested marks** (or **Use break-even marks**) puts them back. Write the marks down before the test starts, so the result can't move the bar.

### 3. Run it

- **Baseline** is selected by default. It uses fixed rules only, with zero AI calls. The same inputs always give the same result.
- **AI-Assisted** needs an OpenAI key on the server. One model call per customer group (4 in all) proposes at most 3 bounded changes each, and the simulation then runs locally. The result, the action and the pass marks stay rules-only. The AI's change is run on the same seeds and shown beside the result as a what-if, for example "If the AI is right 15.0% (AI +7.0 pts)", with a noise label.
- **Customer Data** starts the profiles from where your own customers are now. Upload a CSV or JSON file in step 5; it is reduced to group counts in your browser. **Download the CSV template** for the columns: `status` (required: unaware, heard, trying, using, paying, stopped or left), `activeDaysLast30`, `featuresUsed` (separated by semicolons), and `ageBand` and `region`, which don't change the numbers yet. Other columns, such as names or emails, are removed. The template's 6 example rows are refused until you add your own (10 to 10,000). Because it starts from real progress, a Customer Data result isn't comparable with a Baseline run of the same idea.

Step 5 holds the mode buttons, so the choice is visible before you press Run. **Run settings** under them holds **Repeats** (how many times the simulation runs with fresh random draws, 2 to 12, default 5) and **Customers** (simulated customers in each run, 10 to 400, default 100). Every run shows and measures the same 10 drivers; runs saved when this was a setting keep their 5 or 15.

### Play with it: the live chart

After the first **Run**, the chart follows your changes. These controls are for exploring. None of them is a forecast, and the chart says so.

- **Live preview.** Change who pays, the price, how often the problem comes up, the key questions or anything under More market detail, and about 150 ms after you stop typing the chart re-runs a quick version. A banner says **Live preview** and what moved, for example "−5 pts on day 30 against your last full run: 10% → 5%". A preview uses no AI. It skips the range under "If the guesses are off", the checks of each assumption and the plan, so it cannot be saved. Press **Run** for the full pass; that result becomes the new reference. Changing only the words of the idea (name, first users, offer) doesn't re-run anything.
- **Your last full run.** It stays on the chart as a faint dashed line while you change inputs, so you can see what each change moved.
- **Type the price, or try other prices.** The price field takes any figure you type, and the chart follows. Under it, **Try other prices** is a slider for comparing nearby prices quickly. It covers a quarter to four times what the buyer pays today (or the typical price when that is empty), or a 1 to 50% fee rate for a commission, and it moves in round steps. A price outside that span stays exactly as typed, and the slider says so. It isn't shown for a free product. The model's price rule is capped: a price below about half the reference stops helping, and one above about 18 times the reference stops cutting the share who pay (about 32 times for the share who try). An extreme typed price therefore reads like the nearest edge, not as a stronger effect.
- **Pin as A.** In the bar above the chart, **Pin as A** keeps the current line on the chart in amber. Change something and the bar shows "A: 10% · Test as it is → now 5% · Narrow, then test". **Clear A** removes it. A pin is not saved, and loading another run or starting a new idea clears it.
- **Replay.** **Replay** plays the finished run day by day, and the slider next to it scrubs to any day. It only reveals numbers the run already holds, so it can't change a result. If your system asks for reduced motion, Replay doesn't animate and the chart shows the whole run.
- **Dots.** In the lower left chart, **Dots** shows every simulated customer of the first repeat as one dot, in rows by customer group, coloured by where that customer was on the replay day. The counts under it add up to the number of customers. The chart above uses all the repeats; the dots are one of them.

### 4. Read the result

Click the **ⓘ** next to the action, in the strip above the charts, the Plan tab or the report, to see the explanation below in the app, with this run's action marked. It has three parts.

#### What the action means

> Every run ends with one of five actions. Each one says what to do next, not whether the idea will succeed.

The action is advice about your next step, worked out from simulated customers. Even **Test a small build**, the best one, only means the idea has earned a small real build and test. It doesn't mean the idea will work, and **Narrow, then test** doesn't mean it will fail. All five end in the same 14-day test with real people; they differ in what you do before it. "Active" below means a simulated customer is still using it or paying for it on day 30.

| Action | What to do | When the app gives it |
| --- | --- | --- |
| **Test a small build** | Build the smallest version that works, charge for it, and test it with real people. | 25% or more of simulated customers are active on day 30, and the runs agree |
| **Test as it is** | Don't build yet and don't change the idea yet. Test the offer as it is; it was still growing when the simulation ended. | 10% to 25% are active and the number is still rising (more than 2.8 points a week) |
| **Fix, then test** | Don't build more yet. Fix the one thing holding people back, then test. | 10% to 25% are active and the number has stopped rising |
| **Narrow, then test** | Don't build it as it is. Narrow it to one group, one job or a different price, then test. | Fewer than 10% are active on day 30 |
| **Just test** | The simulation can't call it. Test with real people before building anything. | The simulated runs disagree by more than 16 points, after taking out the spread the profile count alone causes |

Saved runs keep the older ids (PROTOTYPE, WAIT BEFORE PIVOT, HOLD, TRIM, TEST FIRST in the same order), so older data still loads.

#### What the test should show, then the suggested next step

The Plan tab and page 1 of the report open with the model's forecast for the real test, worded like this: for example `Expected on day 14: about 0 of 70 people still using it or paying (likely 0 to 4). Chance of reaching the go mark of 6: 2 in 100.` (this is the FixFinder example) The range and the chance combine the spread across seeds with the luck of a small test (each seed's day-14 rate, then a binomial draw of that many people). Runs saved before this show the range without a chance.

The action comes next, as **Suggested next step**. It is a suggestion from fixed rules; your day-14 count decides.

1. One sentence on what to do, for example "Don't build more and don't change the idea yet. First find out whether people will pay $300/month."
2. This week's steps, each with how long it takes: write a one-page offer, find people (and where to find them, from your channel or the best one the simulation tried), fix the first problem, run the offer, and count on day 14.
3. What the day-14 count means: **Go**, **Fix** or **Stop**.

There is one first fix, and every part of the screen names the same one. It is the change to your answers that adds most to day-30 active on the same seeds: removing the trust worry, making switching easy, or aiming at people for whom the problem is urgent. A driver switched off is not a change you can make, so it is only used for runs saved before these checks existed. In "What would make this a go?" it is marked **In your plan**.

<table align="center"><tr><td align="center">
<img src="next-step.png" alt="Your next step for HomeSwarm" width="400" />
<br /><sub>Your next step at the top of the Plan tab: the decision, this week’s steps and what the day-14 count means</sub>
</td></tr></table>


<table align="center"><tr><td align="center">
<img src="action-help.png" alt="The five actions explained in the app" width="300" />
<br /><sub>Click ⓘ next to the action to see what each one means</sub>
</td></tr></table>

#### Reading the numbers

These are the numbers shown beside the action:

| Label | What it means |
| --- | --- |
| **Simulated: about N in 100** (P50) | The middle result: the share of simulated customers still using or paying on day 30 |
| **P10–P90** | 8 in 10 simulated runs end inside this range. It only varies the random seed, so it shows run-to-run noise, not whether the hand-set rates are right |
| **If the guesses are off** | The same idea re-run 24 times with every hand-set daily rate moved by up to about ×1.5 either way. It shows the day-30 range and how many of the 24 keep the same action, for example "Test a small build in 9/24". A low count means the action rests on the hand-set rates |
| **Hand-set rules** label | What the action and P50 rest on: **Hand-set rules** or **Hand-set + AI review**. Hover for what is still hand-set. Driver strengths are always marked **Hand-set** |
| **If the AI is right** | On AI-Assisted runs, the result with the AI review's changes. The main result stays rules-only; this line shows what the AI would change |

For example, "Simulated: about 10 in 100 still using it on day 30, likely 5 to 18 (if the rates are off by up to ×1.5)" means that in the middle run, 10 of every 100 simulated customers were still active on day 30, and that if every hand-set rate is wrong by up to about ×1.5 either way, the answer lands between about 5 and 18. That range is wider than the band on the chart on purpose: the band only shows random variation between repeats, which held the hidden answer in 4 of 9 test cases. The ×1.5 is itself a guess. In a live preview the sentence ends "(random variation only)" instead, because a preview skips the 24 redraws.

#### Simulated, not real

> These are simulated customers following set rules, not real demand. The 14-day test with real people is what decides.

Every number above comes from simulated customers following rules we set by hand. Nobody real has seen your idea yet. The rules were not fitted to real launches, and on both the 34-case [backtest](<experiments.md#experiment-3-backtest-on-34-southeast-asian-launches>) and the 158-launch [reference set](<experiments.md#experiment-6-calibration-on-158-real-launches>) they did no better than chance. The separate idea check under the plan does better, but it is a moderate signal, not a forecast. So whatever the action, the next step is the same: offer the idea to real people for 14 days (40, or more when the plan says so), then count what happened and compare it with the prediction and the plan's marks.

#### The screen in more detail

- **Strip above the charts:** the **Idea check** verdict first (badged **Measured**), then the suggested next step and the simulated number (badged **Simulated**), then the **If the guesses are off** range. Click or tap a badge, the next step, the simulated number, a driver name or a table heading for the note behind it; hovering also works. Three words mark where a result comes from: **Measured** (checked against real launches it was not fitted on), **Simulated** (hand-set rules run on simulated customers) and **AI** (written by a model, not tested).
- **The Plan tab** has the same switch bar at the top as Explore (the **Plan section** switch): **Test plan**, **Make it a go** and **Audit**. **Audit** shows only when the server has an AI key. It stays put when you change section. The forecast and suggested next step are the first thing inside **Test plan** and scroll with it.
- **If you change an input** after a run, a yellow bar appears above the strip. For about a second it says **Updating the preview…**, then **Live preview**, with how far day 30 moved against your last full run, and a **Run now** button. It goes after a full Run. Changing only the idea's words shows **These numbers are from your last run** instead, because those words don't re-run anything.
- **Above the chart:** one strip, with no cards under it. It leads with the idea check (**Measured**), then the next step (**Simulated**) and the simulated number in plain words. If fewer than 3 key questions are answered, a blue line under it says how many are still empty and takes you to the first one. If the verdict moved since your last saved run of this idea, a line says so. The real test (14 days) and the chart (30-day simulation) are named above the chart. The test to run, its go, fix and stop counts, **Why 70?** and **Copy test plan** are at the top of the Plan tab, where the steps are.
- **Main chart:** simulated customers still using or paying, per day. The line is the middle case and the band is the range from random variation between repeats (P50 and P10 to P90). The headline range in the strip is wider, because it also allows for wrong rates. The **7 / 14 / 30 days** buttons sit right above it. The Y axis fits the visible data. **W** marks the word-of-mouth peak. Drag to zoom; the lower charts follow the same days.
- **Lower left:** **Net flow** (daily gains against losses, with a 5-day average) or **States** (how profiles split across the seven states).
- **Lower right:** **What moves the result** (Impact) shows how many points of day-30 active share each driver accounts for, measured by turning it off on its own. The effects overlap, so they don't add up to P50. The **Hand-set** label on the header is a reminder that driver strengths are never measured. Each row has a sensitivity slider (0× to 2×) that re-runs locally as a quick preview: the chart, drivers and action update in under a tenth of a second, but the assumption checks, the risk register and **What would make this a go?** wait for **Run**. **Save run** stays off until you press Run. **Graph** shows Offer (and Change, when there is one) → driver → awareness, trial, activation, paid and retention. Edge width shows effect strength, blue helps and red hurts. Click a driver to adjust its sensitivity, and **Reset** puts every slider back to 1×. The graph button on the tool rail and **Show causal driver graph** in Ctrl K open it too. The **ⓘ** next to the pane title explains how to read either view; hover over it, or click or tap to keep it open.

<table align="center"><tr><td align="center">
<img src="views.png" alt="Cohort states and the causal driver graph" width="560" />
<br /><sub>How customers split across states, and the driver graph</sub>
</td></tr></table>

### 5. Read the plan

Every run gets a plain-language plan in the Plan tab and the report. Each time you press **Run**, the side panel opens on this plan when the run finishes; moving a slider doesn't move the page. The plan starts with **Your next step** (above). It covers what the result means, the two drivers that help most and the two that hurt most (each with a concrete fix), and one 14-day test built from your target users, workaround and price. The fixes and the way to offer the test depend on **Who pays**: a developer tool is told to make the first result take one command and to say what it can read, a small business to set it up for them on a call, an enterprise to run a pilot with one team. Consumer ideas are split in two. An in-person service (one with providers, a home or children trust risk, or offer text such as cleaning, tutoring or bookings) is told to deliver it by hand and offer a supervised first visit. Any other consumer idea is treated as an app: offer a clickable prototype, cut sign-up from the first use, and show reviews and a privacy note. The test size comes from your pass rule (see above), and the plan ends with its go and stop counts. If the go mark is still 1 or 2 at 400 people, or you typed small marks yourself, a yellow note says one person more or less would change the grade and how many people would make the go mark about 5 (up to 2,000).

The plan starts with **Your next step**: the decision in one sentence and why. Then come **This week and next**, the numbered steps with how long each takes, and **On day 14, count how many are still using it**, which says what each count means. Last is what helps and what holds it back, in words (big, some or small effect). The steps are:

1. Write a one-page offer with the price and one way to say yes (half a day).
2. Find the people. Where to look comes from your channel, or from the best channel the simulation tried when it does better than yours (1 to 3 days).
3. Fix the first problem before day 1. With no blocker worth naming, keep the offer the same for everyone instead.
4. Run the offer (days 1 to 14). A service you haven't built yet is delivered by you or by hired help standing in for it.
5. On day 14, count how many are still using it or paying. Count what people did (used it again, paid, booked or left a deposit), not what they said they would do.

Below the plan, the **Idea check** gives a verdict: **Promising**, **Toss-up** or **Likely to struggle**. It comes from a model fitted on 158 real launches in the [reference set](<../backtest/CODING.md#7-idea-check-answers-only-2026-12-14>), and it reads your market answers only, not the simulation. The card says how many real launches with that verdict scaled, and prints all three records (Promising 39 of 61, 64%; Toss-up 27 of 46, 59%; Likely to struggle 16 of 51, 31%). Promising and Toss-up differ by less than chance on that many launches, so the card says to treat them as one level; only Likely to struggle did clearly worse. The card also lists what the check reads (pain, margins, discounts, competition, buyer type, how often it is used, free or paid, the channel) and what it does not (the rules you must follow, what customers trust you with, effort to switch, how much you charge, the supply side, what they pay today, and your description), so changing those never moves the label. The strip leads with the idea check in a larger badge. **Next step** is drawn lighter, because every action ends in the same 14-day test: it is the test to run, not a verdict. In the helping and holding-back lists, how often it is used reads the way the model was fitted: in the reference set, ideas used less often scaled slightly more. It names the answers pushing the idea up or down and lists the questions you left empty. Because the label follows your own answers, the card also says which single answers would change it, for example "how painful the problem is set to mild (now real) would make it Likely to struggle", nearest to the current score first. The answers that matter most are how costly the problem is and whether your fee covers the cost of serving each customer.

With AI on, **Check with AI** reads your description with the same rules the reference set was coded with. It fills in the questions you left empty, and your own answers always win. It also gives its own verdict (shown with an **AI** badge and a dashed outline, so it is not mistaken for the measured label), the reasons for and against, what must be true, starting with the riskiest, and similar past launches with how they ended. Its own read has not been scored, and it names those launches from memory, so check them.

How far to trust the verdict: on launches it wasn't fitted on, it ranks one that scaled above one that failed about 67 times in 100, where 50 is chance. It is weak on software sold to businesses. The 14-day test with real people is still what settles it. The model is fitted by `npm run calibrate`, and the card ships only while its held-out score beats chance.

The driver points, why the test has this many people and where each mark comes from are under **Details**. After a go, the plan also says to check the same people again at day 30: two weeks of use shows they kept going, not that it has become a habit.

**What would make this a go?** (the **Make it a go** section of the Plan tab) answers in plain words: the bar to build (about 25 in 100 simulated customers still using it on day 30), where this run is, and the best single change of each kind, each tried on its own on the same seeds: a price from the price check, a way of reaching people, making switching easy, removing the trust worry, and aiming at people for whom the problem is urgent. Each line says how many in 100 it gives and the action it gives, for example "becomes “Test a small build”" or "still “Test as it is”". A lower price also says how much less each customer brings. The change that is your plan's first fix is marked **In your plan**, and the note under the list says how many in 100 fully fixing it is worth. Under **Details** are the exact thresholds and the change-partway-through tool ([how it works](<reference.md#recommendation-rules>)).

When the server has an OpenAI key, **Get a second opinion** under **Audit** makes one AI call. Before you press it, the card lists what the audit covers (how to read the number, what it hangs on, how far to trust it, what to do this week) above one full-width button. **Ask again** appears in the card header only after an audit exists. The audit reads like an advisor's short note after checking the run. It needs a full **Run**: after a live preview the button is off and says so, because a preview skips the stability and guessed-answer checks the note builds on. It is sent the same summary of the run that Ask uses, including the **idea check** exactly as the strip shows it (its verdict, how many of the launches with that verdict scaled, and what holds it back) and the wider range the strip leads with. So it cannot say "nothing says stop" beside a "Likely to struggle" badge, and it says the simulation and the idea check disagree only when the **Simulation and idea check disagree** badge is showing. Before the call, the rules work out the checks behind it, so the AI words them instead of guessing:

- how many simulated customers pay, not only use it;
- which of your guessed answers (who pays, how often, how painful, how hard to switch) change the result, each tried on the same simulated customers;
- how often the action holds when the hand-set rates are redrawn;
- the price against what customers pay today;
- whether the suggested test is realistic for your buyers;
- whether the backtest covers this kind of idea.

The AI is told to write for a founder with no statistics background, without P50, seeds or points. The parts, in the order shown:

| Part | What it says |
| --- | --- |
| The bottom line | 2 sentences: how to read the number, the action, and the one thing that will decide more than this number |
| What the run tells you | Up to 3 findings, most important first, each a short sentence followed by the numbers behind it |
| Reasons to trust it less | Up to 2 reasons specific to this idea, such as a backtest with no cases like it or a test size that doesn't fit business buyers |
| What to do this week | Up to 4 steps, with pass marks as counts of people. When the plan's test doesn't fit, it proposes a smaller one with its own Go, Fix and Stop counts |
| Risks the simulation can't see | Up to 2 risks with no input in the model, such as laws, app store and ad rules and safety. Marked as unverified, to check before relying on them |

Each finding, reason and step ends with **From:** and the part of the run it comes from, for example **From: Who pays** or **From: The suggested test**. The server checks this against the run: an item that cites a part the run doesn't have (a price check on a free product, market evidence when there is none) is removed. Any item with a number the run doesn't contain is also removed before you see it, and the note at the bottom of the card says how many were removed and why. If nothing is left, the app shows an error and asks you to try again.

Before the run goes to the AI, any text in it that looks like instructions to the AI (for example a quoted web fact saying "ignore previous instructions") is replaced with a placeholder, and the card says how many pieces were withheld. Before you ask, the card says what is sent: your idea's text, the numbers and any quoted market facts go to OpenAI, with emails and phone numbers removed.

This is the only AI write-up. The same card appears in the report; there is no separate AI summary. The AI answers under Explore → Ask use the same checks and the same style. `npm run accuracy:audit` runs the audit and an Ask question on five different ideas against the dev server and checks each one (see [audit-five.json](<../e2e/results/audit-five.json>)). The audit is advice only: it never changes the simulated numbers. A new run hides the old audit.

<table align="center"><tr><td align="center">
<img src="plan.png" alt="Plain-language plan" width="560" />
<br /><sub>The plan: your next step, this week's steps, what the day-14 count means, and what helps and hurts</sub>
</td></tr></table>

<table align="center"><tr><td align="center">
<img src="make-it-a-go.png" alt="What would make HomeSwarm a go" width="400" />
<br /><sub>Make it a go: the best single change of each kind, for HomeSwarm</sub>
</td></tr></table>

<table align="center"><tr><td align="center">
<img src="what-would-change.png" alt="What would change Test as it is for HomeSwarm" width="400" />
<br /><sub>Under Details: the exact thresholds behind the action</sub>
</td></tr></table>

<table align="center"><tr><td align="center">
<img src="audit.png" alt="AI audit of the HomeSwarm run" width="260" />
<br /><sub>The AI audit of the HomeSwarm run</sub>
</td></tr></table>

### 6. Dig in

- **Customers:** each customer group's day-30 range across seeds, with a "weakest" label only when ranges don't overlap. Below it are the simulated customers in the first simulation, filtered to those who moved, ended active, stopped, or all. The list starts with the first 20 and a **Show all** button; **Find a customer** takes an id such as P-014 or a group name. The count above the list says what it counts, for example "12 of 100 customers moved", so a filtered list isn't read as the total. Click one to open their card:
  - what they did, first, in one or two plain sentences read straight from their moves, for example "Heard about it on day 3, started a trial on day 6 and stopped on day 9. On day 30: stopped." No AI is involved and there is nothing to ask;
  - a plain line about them ("Strong need for it, very price-sensitive, ...") and the five trait scores;
  - every move with its day, and the traits the rules weigh for that kind of move, for example "Rules weigh need 72, price sensitivity 81";
  - when two or more contacts pushed a move, the contacts who were active (or had stopped) the day before, as links. These are the same states the simulation counted. **Contacts** lists all six; a contact drawn twice shows ×2;
  - customers named in a report finding are tagged, such as *word of mouth* or *pulled out*.

<table align="center"><tr><td align="center">
<img src="customers.png" alt="Customers tab with a customer card open" width="560" />
<br /><sub>The Customers tab with P-002’s card: what they did, why each move happened and the contacts behind it</sub>
</td></tr></table>


- **What if from day N:** in the Plan tab, under **Make it a go**, then **Details**. Pick a new price or channel and a day (0, 7, 14 or 21), then **Try**. The run's seeds are run again with the change switched on after that day, so days before it are identical and the difference comes from the change, not luck. It shows day-30 active with the change, the per-seed difference as a median and range, whether every seed moved the same way, a dashed line on the chart, and which seed-1 customers ended differently (click one to open their card). It never changes the shown result. **Run with ... from day 0** changes your input and runs in full, so you can start a test on it and compare it.

<table align="center"><tr><td align="center">
<img src="what-if.png" alt="What if from day 14 for HomeSwarm" width="560" />
<br /><sub>What if from day 14: the same first 14 days, then one change, shown as the dashed line</sub>
</td></tr></table>

- **Assumptions:** at the top, **Which assumptions matter most** ranks the 9 hand-set daily rates for this run. Each rate is moved on its own, down and then up by about ×1.5, and each row reads "rate down X% · rate up Y%", the day-30 active share with the rate down and with it up. A higher rate is not always better: more people stopping lowers the result. **High** means it moves day-30 active by 5 points or more, or by 2 or more and changes the action. **Medium** means 2 points or more, or a change of action from a smaller move, which only says the result sits on a threshold. Each row says what the rate rests on and gives the cheapest real test for it, for example "give 10 people the first version and count how many use it again in their second week". Above the list, **What to test first** picks up to three of the high and medium rates in order: how far each moves day-30 active for each day its test takes, counted double when it can change the action. A one-day test that moves the result 3 points comes before a month-long one that moves it 8. Each line says why and how long the test takes. Below that is every number the simulation uses, tagged **Assumption**, **Your input** or **AI review**.
- **Ask** (under **Explore**): a chat limited to this run ("Ask about this run…"). AI answers list the days, groups, drivers and profiles they rely on, and the server keeps only references that exist in the run. Any number in an answer that isn't in the run's data is flagged in red. Profile questions such as "P-014" are answered by exact lookup, with no AI call.
- **Market evidence:** **Find market evidence** first makes one small AI call that names the offer and today's alternative in a few plain words (for example "invoice reminder software" and "manual email reminders"), then runs three searches with them: what people pay, what they complain about, and the problems with today's option. If that call fails, a fixed rule cuts the words from your offer text instead. A search the provider rate-limits is retried twice after a short wait. If nothing useful comes back, the box shows what was searched for. Each fact quotes its source, is marked as supporting or contradicting the idea, and may suggest an input change you can **Use**, **Ignore** or **Undo**. Nothing changes until you click Use. A fact can set only four inputs: what they pay today, trust risk, how often the problem comes up, and the strength of one of six drivers (0.5× to 1.5×). Every other fact is background and changes no number. Each input takes one fact, so using a second fact for the same input replaces the first, and the panel says which one ("Using this replaces F2"). Undo always returns to the value you had before. When the search finds two or more prices, the panel offers **Use the middle price**: the middle one when sorted, or the lower of the middle two. It is always a real quoted price and not an average. **Use all that apply** takes one fact for each input that has none in use yet: the middle price, one fact per other input, and for drivers only when the facts push the same way. Facts that disagree (one raises a driver and another lowers it, or two different frequencies) are left for you to choose, and the panel says how many. A fact in use shows what it changed, for example "Price reference: $15 (a typical consumer price) → $45 (what they pay today)". The For and Against tags are the AI's reading of each quote. They don't change the numbers. After using facts, press Run to update the result.

- **Ctrl K** (or Cmd K) opens a command list for every main action.

<table align="center"><tr><td align="center">
<img src="risk-register.png" alt="Risk register for HomeSwarm" width="380" />
<br /><sub>Which assumptions matter most, for HomeSwarm: "Tries it" and "Hears about it" each move day-30 active by 5 points or more</sub>
</td></tr></table>

<table align="center"><tr><td align="center">
<img src="market-evidence.png" alt="Market evidence panel" width="280" />
<br /><sub>Market evidence, each fact with its quoted source</sub>
</td></tr></table>

### 7. Save, compare, report

1. **Save run** (top right, or **Save run** in the command palette, Ctrl K) keeps the run in this browser: the brief, the market inputs and the full result. Reopen it from the saved-runs menu next to the idea name, also after a refresh. The button is off when there is nothing new to save: before the first run, on a live preview or a slider preview (press **Run** first, because a preview skips the checks a saved run needs, and a saved run is the prediction you test against) and when the run in view is already saved. Pressing **Run** again gives a new result, and **Save run** saves it as a second run, so the first stays as it was. The browser keeps the newest 50 saved runs and drops older ones. Clearing site data, or using another browser or device, starts empty.
2. Run the test from the plan. [First real test](<first-real-test.md>) is a printable checklist and tracking sheet for it. On day 14, count the people who used it again, paid, booked or left a deposit, and hold that count against the plan's go and stop marks. Then log it under Plan → Log the real result (the run must be saved first) to see it in the Track record, which compares each real count with the prediction frozen when you saved. People who only said they would don't count, because people who say they will use or pay often don't.
3. **Compare runs**, in the saved-runs menu or the command palette, shows two saved runs side by side. It lists only the inputs that differ (price, channel, mode and so on), then the action, the day-30 P50, P10 and P90, each customer group's day-30 share and the five driver contributions that moved most. It opens on the run in view and the newest other run of the same idea. The earlier run is always Run A, and changes under half a point show as no change.
   <table align="center"><tr><td align="center">
   <img src="compare.png" alt="Compare runs: HomeSwarm at $300 and $199 a month" width="480" />
   <br /><sub>HomeSwarm at $300/month (Run A) against $199/month (Run B)</sub>
   </td></tr></table>

4. **Open report** (top right) opens the report, in two parts. Its **Print or save as PDF** button prints it or saves it as a PDF. The first part is plain and fits a page or two: **Your next step** (the action's name and the decision in one sentence), about how many in 100 simulated customers are still using it after 30 days, how far to trust it, the plan's steps and what the day-14 count means, an optional AI write-up, a warning when you ticked a regulated product, what would make it a go, and the AI second opinion if you asked for one. **For the technical reader** starts on a new printed page: the P50, range and run settings, what happened in numbers (where the simulated customers ended up on day 30, the strongest pull each way, which customer group responded best and least, what would change the call, how often the action holds when the hand-set rates are off, and what moved since the last run of this idea), where the plan's numbers come from, the exact thresholds, and everything listed below. A line under the title gives the date, and the run ID once the run is saved. Fixed rules write the summary lines from the run and your saved runs, so they are the same every time and work without AI. If you asked for an AI second opinion on this run, the same card appears in the report. The technical part then lists more tests, the chart with a key for its markers, what each driver adds (the full list; it scrolls on screen), example customer paths, patterns in the run, evidence, the high and medium rows of the risk register, and the assumptions table. Each pattern that points at a day has a **See day N** link, which returns to the workbench with the chart zoomed around that day.

### On phones and tablets

| Screen width | Layout |
| --- | --- |
| 1280px and up | Tool rail, charts and side panel side by side. Drag the panel's left edge to resize it, and the line under the adoption chart to share height with the charts below (arrow keys work on both; double-click resets). The layout switch in the top bar, or Ctrl+Alt+1/2/3, shows charts and panel, charts only or panel only. Sizes are kept in this browser. |
| 1024 to 1279px | Same, with the chart view controls above the chart. |
| Under 1024px | Two tabs: **Results** and **Idea, data & guide**. Charts stack. |

<table align="center"><tr><td align="center">
<img src="layout-charts.png" alt="Charts-only layout" width="560" />
<br /><sub>Charts-only layout</sub>
</td></tr></table>

<table align="center"><tr>
<td align="center"><img src="mobile-results.png" alt="Results on a phone" width="200" /><br /><sub>Results</sub></td>
<td align="center"><img src="mobile-panel.png" alt="Idea and data on a phone" width="200" /><br /><sub>Idea, data &amp; guide</sub></td>
</tr></table>

## Example run: HomeSwarm

The main browser test ([flows.mjs](<../e2e/flows.mjs>)) plays this run end to end.

| Field | Value |
| --- | --- |
| Idea name | HomeSwarm |
| First users | Busy dual-income households in San Francisco apartments and houses who outsource cleaning and small chores |
| Core offer | Book home-service robots like booking a ride: a self-driving van brings a swarm of robots from a nearby depot to clean, do laundry and handle small fixes, on a monthly subscription |
| Current workaround | Hiring house cleaners and handymen through Handy, TaskRabbit, Thumbtack or word of mouth |
| Launch region | San Francisco, California, USA |
| Market inputs | Consumer, weekly, trust risk ticked (robots enter the home), they pay $300/month today |

**Price check** (from $199):

| $/month | Paying on day 30 | Revenue / 1,000 people / month |
| --- | --- | --- |
| 75 | 13.0% | $9,750 |
| 150 | 13.0% | $19,500 |
| 199 | 10.0% | $19,900 |
| 225 | 9.0% | $20,250 |
| **300** | **7.0%** | **$21,000** |
| 450 | 4.0% | $18,000 |
| 600 | 3.0% | $18,000 |
| 1,200 | 1.0% | $12,000 |

Revenue is almost flat from $150 to $300, so that range is worth testing for real. The run continues at $300.

<table align="center"><tr><td align="center">
<img src="price-check.png" alt="Price check" width="560" />
<br /><sub>Check 7 prices for HomeSwarm</sub>
</td></tr></table>

| Step | Result |
| --- | --- |
| Baseline run | **Test as it is**, P50 19.0% active by day 30, P10 to P90 18.4% to 22.2%, still climbing |
| Biggest help / drag | Workaround Gap +11.6 pts / Onboarding Friction −6.4 pts, Switching Cost −5.8 pts |
| AI-Assisted run (4 calls, live) | Varies by run. One live run gave Test as it is, P50 15.0% against the 19.0% baseline (AI −4.0 pts) |
| Your next step | "Don't build more and don't change the idea yet. First find out whether people will pay $300/month." |
| Plan | Test 60 households for 14 days at $300/month. Find them through people you know, then fix how hard it is to get started (cut the first use to one step) before day 1. Go at 6 or more, stop below 3 |
| AI audit (1 call, live) | First risk: "Check California and San Francisco requirements for operating self-driving vans and robots on public streets and sidewalks." First question: which household tasks the robots can do safely in real San Francisco homes. First action: a one-page task menu showing which chores the service can and cannot handle |

<table align="center"><tr><td align="center">
<img src="report.png" alt="HomeSwarm decision report" width="560" />
<br /><sub>The decision report for HomeSwarm</sub>
</td></tr></table>

## Second example: SmokeCircle

A free social app for adult smokers and vapers in Metro Manila: profiles, a map of smoking-friendly spots and meetups, paid for by cigar and vape brand ads and an in-app shop. Market inputs: consumer, free with ₱10 of ad revenue per user, weekly, mild pain, easy to switch, reached through communities, health and personal data as trust risks, and **Tobacco or vapes** ticked under regulated products.

| Step | Result |
| --- | --- |
| Baseline run | **Test as it is**, P50 20.0%, P10 to P90 15.2% to 22.0% |
| Biggest help / drag | Workaround Gap +9.0 pts / Onboarding Friction −6.4 pts |
| AI-Assisted run | P50 19.0% (AI −1.0 pt). One group lowered trying because free Facebook groups and Google Maps already cover the need |
| AI audit | First risk: Philippine tobacco and vape rules for the brand ads and shop. Second: app store rules on tobacco and vape sales. First question: can the shop and brand ads comply with both |
| Report | A yellow box: "Regulated: Tobacco or vapes", saying the numbers don't include legal, app store or advertising limits |

The simulation alone rates this a middling social app. The audit is what shows that the business model may not be allowed at all, which is why it exists.
