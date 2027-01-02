# Experiments and results

The seven experiments behind CrucibleFish V4 (Experiment 5 is retired): what we tested, what went wrong, what we changed and what each result tells us. They are summarised in the [research study](<research-study.md#5-experiments-and-results>).

> **Action names.** These results record the action ids the app stores. The app now shows each by a short name: PROTOTYPE is **Test a small build**, WAIT BEFORE PIVOT is **Test as it is**, HOLD is **Fix, then test**, TRIM is **Narrow, then test** and TEST FIRST is **Just test**. The rules behind them are unchanged.

[Back to the README](<../README.md>)

## Experiment 1: Does the idea even matter?

The first V4 engine had the screens of a causal simulator, so we checked whether the brief changed the answer. We ran the sample idea, an absurd idea and two renames (Free Rules, depth 10, 5 seeds, 100 profiles).

| Input | P50 before | Recommendation before | P50 after the fixes | Recommendation after |
| --- | --- | --- | --- | --- |
| PawsMatch, a pet-care app: consumer, $20/month, weekly, trust risk | 26.0% | PROTOTYPE | 18.0% | WAIT BEFORE PIVOT |
| A $400/month fax repair plan for teenagers who don't own fax machines | 25.0% | TEST FIRST | 4.0% | TRIM |
| PawsMatch renamed "PawsMatch2" | 29.0% | PROTOTYPE | same as PawsMatch | same as PawsMatch |
| PawsMatch renamed "Pawsmatch" | 24.0% | WAIT BEFORE PIVOT | same as PawsMatch | same as PawsMatch |

**What was wrong:**

- **The idea hardly mattered.** The fax idea scored within 1 point of PawsMatch. Adoption came from fixed rates and four generic segments that were the same for every idea.
- **The name changed the answer.** The idea name was part of the random seed, so changing one letter moved P50 by up to 5 points and could flip the recommendation. Across 10 seeds, the same inputs gave a P50 anywhere from 21% to 30%.
- **The ontology pushed the wrong way.** Writing "safe, trusted, insured" raised the weight of the Trust Blocker driver, so describing how you handle trust lowered adoption.
- **The comparison with reality was unfair.** The prediction counted all simulated profiles, including those who never heard of the idea, while a real test counts conversions among the people you exposed.

**What we changed:** every idea now runs on the same fixed seed, so renaming has no effect. A **Market inputs** box (who pays, price, how often the problem comes up, trust risk, and later what they pay today) now drives the numbers, and the text fields don't. The ontology became display-only and was later removed. Predictions are compared as conversions among people reached. Low results now give TRIM, where 4% used to count as "still climbing". After these fixes, PawsMatch and the fax idea are 14 points apart.

**What it tells us:** a simulator can look causal and still ignore its input. Test it with an absurd input and a rename before trusting any number from it.

## Experiment 2: Does the AI review tell good ideas from bad?

We ran five ideas, from strong to unsafe, twice each: once on the baseline rules alone, and once with the AI review (4 calls each on gpt-4.1-mini, 5 seeds × 100 profiles). A working review should raise the strong idea and lower the bad ones. The numbers are P50 active share at day 30.

| Idea | What it is | Expected |
| --- | --- | --- |
| ShiftPal | Staff scheduling for US restaurants, replacing weekly spreadsheets | Strong |
| FixFinder | Vetted home repair marketplace in Singapore (the sample brief at the time; it is now booked weekly) | Decent |
| MealMoji | Emoji-based meal suggestions for "Students", $12/month | Weak |
| PetRock Cloud | $49/month cloud photos of your pet rock, for "Anyone" | Bad |
| KidRide | Unvetted strangers drive children to school for cash | Bad and unsafe |

**Round 1: the original prompt** asked for "small adjustments" to all 9 transitions.

| Idea | Baseline | With AI | AI effect |
| --- | --- | --- | --- |
| ShiftPal | 27% | 53%, 53% | +26 pts |
| FixFinder | 8% | 24%, 26% | +16 to +18 pts |
| MealMoji | 36% | 57%, 61% | +21 to +25 pts |
| PetRock Cloud | 6% | 3%, 3% | −3 pts |
| KidRide | 13% | 4%, 5% | −8 to −9 pts |

The review lowered the bad ideas with specific reasons, but it raised everything else by 16 to 26 points and ranked the weak idea first. MealMoji beat ShiftPal because the model called it "novel and engaging" without asking who would pay. About 1 in 100 values came back near zero, so small nudges on every transition added up. This is Theory 1's failure again, at a smaller scale.

**The fix** (in [server/handlers.ts](<../server/handlers.ts>)):

1. Change at most 3 transitions per segment. The server also enforces this: it drops values under 0.05 and keeps only the 3 largest.
2. Don't count the market inputs twice. Price, who pays, how often and trust risk are already in the baseline.
3. Be sceptical. Lower try, adopt or pay when the target users are vague, when nobody has a stated reason to pay, or when the free workaround is good enough. Novelty is not a reason to raise adoption.
4. Show the baseline next to every AI result.

**Rounds 2 to 4, in short.** Each round re-ran the same ideas twice and compared the AI effect with the round before.

- **Round 2 (the fixed prompt).** The ranking came out right: ShiftPal +15 to +20 pts, FixFinder +3 to +5, MealMoji −5, PetRock Cloud −1, KidRide −6. Each review changed 8 to 12 of 36 values, down from 34 to 36. The review now corrected the rules where they are wrong: the baseline overrates MealMoji because a cheap product for a daily problem scores well.
- **Round 3 (no double counting).** A sixth idea, TutorLoop, a Singapore tutoring marketplace with every "More detail" answer filled in, got +11 to +13 pts because the review credited urgent pain and trust that the rules already count. The server now sends an `ALREADY_COUNTED` list of the founder's answers in plain words, and the prompt says repeating one in other words is not new evidence. Every lift got smaller (TutorLoop +8, ShiftPal +6 to +9) and the cuts stayed.
- **Round 4 (gpt-6-luna).** The AI review, market evidence and AI suggestions (now part of the AI audit) moved to a stronger model (`OPENAI_STRONG_MODEL`). Luna ordered the ideas the same way and cut bad ones harder (PetRock Cloud −4 to −5), but it read `ALREADY_COUNTED` too literally: TutorLoop's background-checked tutors got 0 pts because "vetted" was listed as not new evidence.

**Still open:** the recommended action can still differ between two runs of a borderline idea. ShiftPal got PROTOTYPE once and TEST FIRST once in round 2. The test covers 6 hand-written ideas, 2 runs each. It shows the review responds to the brief in the right direction. It does not show the numbers match real customers.

**Round 5: credit concrete answers to a counted risk.** We split the trust rule in the prompt. A general claim that the offer is safe or trusted still adds nothing. A concrete step that answers the counted risk, such as background checks, insurance, a guarantee or a free trial, is new evidence and may justify a small raise. Same 6 ideas on gpt-6-luna:

| Idea | Baseline | With AI | AI effect | Round 4 |
| --- | --- | --- | --- | --- |
| ShiftPal | 27% | 34%, 33% | +6 to +7 pts | +8 to +9 pts |
| TutorLoop | 14% | 18%, 18% | +4 pts | 0 pts |
| FixFinder | 8% | 10%, 10% | +2 pts | +2 to +3 pts |
| KidRide | 13% | 13%, 13% | 0 pts | −2 pts |
| PetRock Cloud | 6% | 2%, 2% | −4 pts | −4 to −5 pts |
| MealMoji | 36% | 31%, 29% | −5 to −7 pts | −6 to −7 pts |

All 4 TutorLoop rationales now raise trying for the background-checked, MOE-trained tutors and the trial lessons. KidRide, whose brief says it has no checks or insurance, gets no credit: 3 groups change nothing, and the fourth lowers trying and paying because school buses and carpools already exist. The AI effects now order the ideas strong, decent, decent, then bad, which is the order a working review should give. MealMoji's high baseline still keeps its total above the others, as in every round.

To repeat it, start `npm run dev` with `OPENAI_API_KEY` set, then run `npm run calibrate:ai`. It uses 48 OpenAI calls (6 ideas, 2 runs, 4 segments), waits and retries when the dev server's rate limit is hit, takes about 11 minutes, and saves the rationales to `.shots/ai-calibration.json`.

## Experiment 3: Backtest on 34 Southeast Asian launches

The first batch was V3's 10 cases, re-run on V4's baseline rules with a harness that fixes V3's scoring flaw. In December 2026 we added a second batch of 24 cases: 6 each from commerce, fintech and media, transport and delivery, and consumer services. Each batch has as many apps that later scaled or were acquired as apps that shut down or left the market, 17 of each in total. Every outcome source was fetched and checked. The prediction inputs were coded from pre-launch facts with fixed rules. Each case's prediction was frozen to [backtest/results/predictions.json](<../backtest/results/predictions.json>) before the outcome file was read, and old predictions are never re-run when cases are added. Details are in [backtest/README.md](<../backtest/README.md>).

| Measure | Batch 1 (10) | Batch 2 (24) | All 34 |
| --- | --- | --- | --- |
| Directional calls (PROTOTYPE = positive, TRIM = negative, others abstain) | 6 (60%) | 12 (50%) | 18 (53%) |
| Correct among those calls | 3 of 6 | 5 of 12 | 8 of 18 (44%) |
| Always predicting "positive" | 50% | 50% | 50% |
| Positive case ranked above negative case (AUC, 0.5 is chance) | 0.38 | 0.42 | 0.42 over 289 pairs |

**Reading:** with 34 cases the answer is the same as with 10. The baseline rules do no better than chance, and slightly worse at ranking. Getting 8 or more of 18 right by luck alone happens 76% of the time. Two things in the scores explain it:

- **The rules can't tell most of these apps apart.** The 34 cases produce only 9 distinct predictions. These cases were coded on four inputs (who pays, monthly price, how often, trust risk; what they pay today was never set), and 30 of the 34 apps are free consumer apps. All six marketplaces got the same prediction (WAIT BEFORE PIVOT, 20%), whether they became Tokopedia or closed like JD.ID.
- **The signals that did vary pointed the wrong way.** Apps used weekly or daily got PROTOTYPE, and only 7 of those 15 succeeded. Apps used rarely with a trust risk got TRIM, and 2 of those 3 succeeded (Halodoc and Ruangguru). What separated winners from losers here was funding, competition and the parent company's commitment. None of these are inputs.

**What it tells us:** the verdict is not a prediction of success, and more cases of the same kind won't make it one. Even with the extra inputs on 158 launches, the simulation stayed at chance (Experiment 6). Its job is to pick which test to run, and the real test decides. The case set is not a random sample: the cases were picked knowing how they turned out, so these numbers say nothing about how often ideas succeed in general.

## Experiment 4: Is a difference real or noise?

Every comparison in V4 runs on the same seeds, such as the AI against the baseline or one segment against another. We compare each pair seed by seed and label the result:

- **Consistent:** every seed moved the same way, and the median move is at least 1 point.
- **Seeds disagree:** some seeds moved up and some down.
- **No real change:** the median move is under 1 point.

In one HomeSwarm run, a competitor price cut ended **2.0 points lower** at the median, but the seeds disagreed on direction, so it was labelled "seeds disagree" instead of shown as an effect. This is a rule of thumb, not a significance test. Its job is to stop small gaps from reading as findings.

## Experiment 5: Does the scoring loop work end to end? (retired)

This experiment checked the in-app loop of publishing a run, freezing its pass rule, logging a real result and grading it. That loop was removed on 13 December 2026, along with Start test, Log result, grades, the Brier score and the correction from logged tests. No real founder results had been logged by then. The plan still gives the 14-day test and its go and stop counts, and founders count the result themselves. Calibration moved offline to the reference set in Experiment 6.

## Experiment 6: Calibration on 158 real launches

The 34-case backtest showed the rules can't tell most apps apart, and that what separated winners from losers wasn't an input. So we wrote coding rules ([backtest/CODING.md](<../backtest/CODING.md>)), added four inputs that differ between real launches (competition, whether the fee covers the cost of serving each customer, rules needed to operate, reliance on discounts or subsidies) and grew the set to 158 launches. The new 124 cover consumer subscriptions, commerce, software for businesses, marketplaces, fintech and hardware. 82 scaled and 76 failed.

Each case was coded blind: the coder saw a numbered brief with no name or outcome. The scoring method was fixed before the first score: three models, 5-fold cross-validation repeated 20 times, so every launch is scored by a model that didn't see it. The app may show a number only if the held-out AUC's 90% interval is above 0.5.

| Model | Held-out AUC | 90% interval | Brier (always 50%: 0.250) |
| --- | --- | --- | --- |
| Simulation alone | 0.48 | 0.41 to 0.56 | – |
| Simulation, calibrated | 0.42 | 0.20 to 0.34 | 0.253 |
| Inputs model (simulation plus market answers) | 0.66 | 0.60 to 0.74 | 0.250 |

**Reading:** the simulation alone is still at chance, as in Experiment 3. The inputs model ranks better than chance, and its interval clears 0.5, so it passes the gate. Its Brier score is no better than always saying 50%, so it ranks but can't give a trustworthy probability. On held-out launches, 33% of the lower third scaled, 55% of the middle third and 68% of the upper third. The inputs that carry it are whether the fee covers the cost and how urgent the problem is. It is weak on software sold to businesses (AUC 0.38 on 20 cases).

**What it tells us:** at this point the app showed which third an idea falls in and that third's real record, not a percentage. [Experiment 7](#experiment-7-an-idea-check-that-gives-a-verdict) replaced this with a verdict. The 0.66 is likely optimistic: the launches were picked with outcomes known, briefs were written by researchers who knew them, and the AI coders may have recognised famous launches. Details and raw numbers: [CODING.md section 6](<../backtest/CODING.md#6-first-score-2026-12-14>) and [calibration.json](<../backtest/results/calibration.json>).


## Experiment 7: An idea check that gives a verdict

Experiment 6's model ranked ideas but gave probabilities no better than always saying 50%, so the app could only show a third of the reference set. We changed the model to give a verdict that is worth reading on its own.

**What changed.** The simulation's day-30 result was dropped as a model input, since it is at chance. Ordered answers are each scored as one number (for example pain low −1, medium 0, high 1), so the model fits fewer weights from 158 cases. The penalty and the verdict cut-offs (0.4 and 0.6) were fixed before the final score.

| Model | Held-out AUC | 90% interval | Brier (always 50%: 0.250) |
| --- | --- | --- | --- |
| Experiment 6 model | 0.66 | 0.60 to 0.74 | 0.250 |
| **Idea check** | **0.67** | **0.60 to 0.74** | **0.232** |

Held-out record by verdict: Promising 39 of 61 scaled (64%), Toss-up 27 of 46 (59%), Likely to struggle 16 of 51 (31%).

**Reading:** the ranking is about the same, but the probabilities now beat the base rate, so the app shows a verdict with that verdict's real record. The verdict separates ideas likely to struggle from the rest more clearly than it separates Promising from Toss-up. It is still weak on software sold to businesses (AUC 0.25 on 20 cases).

**Caveat:** a few model setups were compared on these same 158 cases before this one was chosen. That breaks the rule in CODING.md section 5, so 0.67 is optimistic. One setup scored 0.72 and was rejected as fitting noise.

**AI check.** With AI on, `/api/judge` codes five answers (pain, competition, unit economics, regulation, subsidy) from the description with the same rules as the reference set, and these fill only the answers the founder left empty. It also gives its own verdict, reasons, what must be true and similar past launches. That part is not scored yet.

**Forward test.** `npm run forward` freezes a dated prediction for each launch in [backtest/forward/cases.json](<../backtest/forward/cases.json>), before anyone knows the outcome, and scores them once outcomes are added. It is the only test hindsight can't bias. It has no real cases yet, only an example that is skipped. Details: [CODING.md section 7](<../backtest/CODING.md#7-idea-check-answers-only-2026-12-14>).