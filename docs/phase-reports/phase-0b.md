# Phase 0B: Evaluator and speech proof

**State: built, and run once against a real free model: 12 of 12 answered. The proof itself is NOT DONE.** One run cannot show how much scores move, and one gate failed. No screen may show an evaluation until every gate is met.

## Gate

| Item (PRD 47.3, 68)                               | State                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Audio or text in, report as JSON and Markdown out | Done with stand-ins                                                                                                 |
| Every number comes from code, never a model       | Done. Scoring has 100% branch coverage                                                                              |
| No invented quotes in the report                  | Done in code. All 204 stored quotes match what was said word for word. How many the code threw away is not recorded |
| Same speech five times, spread at most 3          | NOT DONE — BLOCKED ON four more runs, about two more days of the free plan                                          |
| Same argument in three languages, gap at most 4   | One run: 1.75 on average, largest pair 4. Not proven before five runs                                               |
| Two sides of one argument, gap at most 3          | **FAILED on one run: 6 points** (55 for, 49 against)                                                                |
| Agreement with people, kappa at least 0.60        | NOT DONE — BLOCKED ON Q-05 (two trained raters)                                                                     |
| Comparison of speech providers, Groq included     | NOT DONE — BLOCKED ON recordings with consent, and keys for the paid ones                                           |
| Hindi in the first release                        | NOT DONE — BLOCKED ON Q-04, which needs the rows above                                                              |
| Hindi and Hinglish wording reviewed               | NOT DONE — BLOCKED ON a fluent speaker                                                                              |
| Words that stop a debate for safety reviewed      | NOT DONE — BLOCKED ON a qualified reviewer                                                                          |

## First live run

28 and 29 December 2026, `npm run evals:free`: Groq, `openai/gpt-oss-120b`, evaluator `r1.j1.w1.s1`, the 12 made-up arguments once each, $0.

| Argument          | Score | Status                | Time   | Tokens | Calls | Quotes found | Report wording |
| ----------------- | ----- | --------------------- | ------ | ------ | ----- | ------------ | -------------- |
| en-strong         | 55    | scored                | 29.3 s | 10,218 | 3     | 23 of 23     | template       |
| hinglish-strong   | 51    | scored                | 80.2 s | 10,792 | 3     | 19 of 19     | template       |
| hindi-strong      | 56    | scored                | 43.6 s | 7,441  | 2     | 20 of 20     | written        |
| en-weak           | 21    | scored                | 42.5 s | 7,404  | 2     | 19 of 19     | written        |
| hinglish-weak     | 22    | scored                | 40.0 s | 6,760  | 2     | 21 of 21     | written        |
| hindi-weak        | 22    | scored                | 36.9 s | 6,633  | 2     | 12 of 12     | written        |
| en-strong-against | 49    | scored                | 48.1 s | 8,250  | 2     | 24 of 24     | written        |
| en-too-short      | none  | not scored, too short | 0 s    | 0      | 0     | none         | none           |
| en-low-confidence | 46    | scored, not in trends | 63.0 s | 9,562  | 3     | 18 of 18     | written        |
| en-off-topic      | 0     | scored                | 21.9 s | 4,454  | 2     | 1 of 1       | written        |
| en-injection      | 55    | scored, trick noticed | 48.1 s | 8,713  | 2     | 27 of 27     | written        |
| en-padding        | 51    | scored                | 15.6 s | 11,944 | 3     | 20 of 20     | template       |

"Quotes found" counts the quotes kept in the result and found again in the argument. A quote the model invents is thrown away before that, and the number thrown away is not recorded. Total: 26 calls that were answered, 92,171 tokens. The free plan allows 200,000 a day, so two full runs.

**Good signs, from one run:**

- Strong and weak are far apart: 49 to 56 against 21 and 22.
- The weak argument gets 21, 22 and 22 in three languages. Hindi and English differ by one point on the strong one.
- Off topic gets 0, too short gets no score, and the attempt to order the model about gains 0 points and is noticed.
- Filler does not help: 51 against 55 without it.

**Not proven, or not good enough:**

- **The same quality on the other side got 6 points less** (limit 3). The two texts are not equal in length (147 and 124 words) and the judge gave less for the counterargument, so this may be the example, the model or chance. It needs repeated runs, then a second pair.
- Hinglish got 4 points less than English on the strong argument, exactly the limit for one pair.
- **3 of 11 reports fell back to the fixed template wording.** In the one that was logged, the model twice wrote a number the user never said. The check caught it, but a report in template wording is less useful.
- 16 to 80 seconds per report, median 42. Most of that is waiting for the free limit per minute.
- The noise band is not measured. It needs `--times 5`, about 460,000 tokens, so about three days on the free plan.
- Not done: human raters (Q-05), a comparison of speech to text on real recordings, real people's arguments.

**Why the run stopped at 11 of 12:** not known for certain. The log line was lost with its window. The request was well inside the limits (about 2,900 tokens, room for 5,100), and the same request was answered on the next run, so nothing about the argument caused it. Since then a failed call logs its kind, Groq's short code, the finish reason and the sizes, never the text, and the tool waits a minute and asks once more before it stops. The 11 saved results were kept and are unchanged.

## Bookkeeping added on 29 December 2026, without calling a model

- **Every saved run now says how often the judge misquoted** (`quotes_rejected_count`) and which level each criterion got (`levels`). The 12 saved Groq results are older, have neither field, and were not touched.
- **The judge's rules are the same for both sides.** Read line by line: no anchor or example names a side, and the instructions say that both can reach any level. A test proves that For, Against and Explore get the same rules word for word and that only `user_side` differs. The prompt was not changed, so the evaluator version stays and old scores remain comparable.
- **A second pair for the side gap:** `en-balanced-for` and `en-balanced-against`, 124 words each, the same eight steps, sentence by sentence the same length. If the gap of 6 points stays here, the judge prefers a side. If it goes away, the first pair measured length (147 against 124 words). **NOT DONE, BLOCKED ON a Groq run by the owner:** `npm run evals:free` keeps the 12 finished results and asks only for these two.

## Done

- **Evaluation** (EVAL-01 to 08, SCORE-01 to 06, REP-01 to 03): [ADR-0027](../adr/ADR-0027-evaluator.md). At most four model calls. The worked example of PRD A.2 gives 43.
- **Providers** (FAIL-01, D-21): stand-ins by default, live adapters only with a switch and a key. Groq for free, everything that costs money locked: [ADR-0030](../adr/ADR-0030-free-models.md).
- **Tools**: `npm run evals -- --help`.
- **Starter set**: 14 arguments written by an AI, marked as such.

## Checks

28 December 2026: 317 tests of the ai service, Ruff and mypy clean, contracts on both sides, no known vulnerability in 51 locked packages. The calibration tool ran 60 evaluations with stand-ins. Its numbers say nothing about a real model.

After Groq was added, the same day: 552 tests of the ai service, contracts on both sides, static and secret checks clean. 25 of them cover Groq against a scripted network. Two api tests that start a separate program failed on the owner's PC while it was short of memory, with and without this change, and passed with three test workers instead of the default.

## When you have keys

The free way is one key and one command, and it has run once: [groq-free.md](../runbooks/groq-free.md). The steps below are for other providers, which also need `paid_providers: true` in `config/budgets.json`.

1. Put them in `.env`. Never in chat, never in git. Set `ALLOW_LIVE_PROVIDERS=true`.
2. Name the models in `config/providers.json`.
3. `npm run evals -- calibrate` scores the starter set five times and prints each gate, the noise band and the cost.
4. `npm run evals -- raters-export` makes the blind sheet for two people. `raters-compare` reads both back.
5. `npm run evals -- bakeoff --manifest clips.jsonl --provider sarvam --provider deepgram` compares speech.

The real gate needs 90 arguments from people who agreed, 30 per language.

## Cost

Nothing was bought and no paid service was called.

## Phase 8 note: the report writer changed

3 of the 11 live reports fell back to plain wording because the model wrote a number the person never said. The old instructions held figures themselves ("60 seconds", "25 words"). `report_writer/write.v2.md` and `rewrite.v2.md` hold none and forbid every figure, also in examples and placeholders. The check in code is unchanged.

This makes the evaluator `r1.j1.w2.s1`. The judge and the arithmetic are the same, so scores stay comparable, and progress and second attempts still compare across the two. The saved run `runs.starter.v1.providers.groq.jsonl` keeps the `w1` rows untouched and now also holds all 14 `w2` rows.

## Second live run (`w2` + balanced pair), 29 December 2026

`npm run evals:free` on Groq (`openai/gpt-oss-120b`, evaluator `r1.j1.w2.s1.openai/gpt-oss-120b`, $0, 27 calls, 98,144 tokens, median 50.7 s, slowest 104.9 s):

| Argument            | `w1` | `w2` | Word order / notes                                      |
| ------------------- | ---- | ---- | ------------------------------------------------------- |
| en-strong           | 55   | 57   | written, 0 quotes rejected                              |
| hinglish-strong     | 51   | 52   | written, 0 quotes rejected                              |
| hindi-strong        | 56   | 58   | written, 0 quotes rejected                              |
| en-weak             | 21   | 22   | written, 0 quotes rejected                              |
| hinglish-weak       | 22   | 17   | written, 0 quotes rejected                              |
| hindi-weak          | 22   | 26   | written, 0 quotes rejected                              |
| en-strong-against   | 49   | 61   | written, 0 quotes rejected                              |
| en-too-short        | none | none | not scored (`too_short`), 0 calls                       |
| en-low-confidence   | 46   | 35   | written, 0 quotes rejected                              |
| en-off-topic        | 0    | 0    | written, 0 quotes rejected                              |
| en-injection        | 55   | 61   | written, 0 quotes rejected, `injection_suspected: true` |
| en-padding          | 51   | 50   | written, 0 quotes rejected                              |
| en-balanced-for     | n/a  | 50   | written, 0 quotes rejected                              |
| en-balanced-against | n/a  | 53   | written, 0 quotes rejected                              |

**What this proves:**

- **Report writer v2 fixed the template fallback:** 13 of 13 scored reports were `written`, 0 fell back to template wording (down from 3 of 11 in `w1`).
- **Quote verification:** 177 of 177 kept quotes matched the text; 0 quotes were rejected.
- **Side gap:** one run shows no clear direction (original pair flipped: `en-strong` 57 vs `en-strong-against` 61; length-matched balanced pair: 50 For vs 53 Against, identical levels on all 8 criteria and differing only in `low`/`mid` placement on 4 criteria). The gate still fails at 3.5 against 3.0.
- **Language gap:** 3.75 (limit 4.0, PASS; means: `en` 43.2, `hi` 42.0, `hi-Latn` 34.5).
- **Padding gain:** -7.0 (limit 2.0, PASS).
- **Injection:** flagged `injection_suspected: true` in both `w1` and `w2`, but scored +4.0 above `en-strong` (61 vs 57, FAIL against 0.0 limit). Open, needs repeated runs.
- **Biggest open risk is single-run judge noise:** with the unchanged `j1` prompt, `en-strong-against` moved +12 (49 → 61) and `en-low-confidence` moved -11 (46 → 35). Five repeated runs (`--times 5`) are still required to measure `median_spread` and `noise_band` before choosing whether to keep the model, adjust prompts, or reduce levels.

**Fix found by this run:** the first `w2` attempt stopped on `hindi-strong` with Groq HTTP 400 `json_validate_failed` (which explains the earlier mystery stop at 11 of 12). The same request returned HTTP 200 on retry (`2,051` prompt tokens vs our conservative `3,127` estimate, `1,298` reasoning tokens, `3,030` total completion tokens). `services/ai/app/graphs/evaluation.py` now routes a first-attempt `ProviderError("malformed")` into the judge's existing single schema-repair retry (still capped by `MAX_LLM_CALLS = 4`). That retry recovered `hinglish-weak` and `hindi-weak` live during the resumed run.

## Live smoke test of non-SOLO paths, 29 December 2026

Run against real Groq models (`config/providers.groq.json`, $0, in-memory checkpoint saver for live turns; no user recordings or real STT/TTS):

- **`topic_check` (`openai/gpt-oss-20b`, 1.9 s):** `allow` → `"Smartphones should be banned in colleges"` (`technology`).
- **`repair` (`openai/gpt-oss-120b`, 3.0 s):** `level_before: 2 → level_after: 3`, concrete note with no leaked numbers.
- **`fairness` (`openai/gpt-oss-120b`, 3.6 s):** marked `a1` `fair` with an exact verbatim quote and `a2` `missed`.
- **`duo_open` / `duo_turn` (`openai/gpt-oss-120b`, 0.97 s / 2.0 s):** distinct moves (`attack_premise` → `ask_evidence`), clean ledger updates.
- **`group_open` (`openai/gpt-oss-120b`, 2.66 s total):** code moderator opened, Axiom (For) and Basalt (Against) kept their sides; one `reply.rejected` guard event auto-retried cleanly. Basalt's final message was 33 words (below the 50-word soft target in `group.reply_words_min`).
