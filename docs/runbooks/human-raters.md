# Human raters: how to check TARQ's scores

**Goal:** find out whether two trained people agree with each other, and whether TARQ's judge agrees with their average (PRD 47.3, Q-05).

## Who scores

- Two people with debate, coaching, or teaching experience.
- At least one must read and judge Hinglish fluently. If Hindi is in the launch, at least one must read Hindi fluently.
- Neither rater reads the other's sheet, the AI's report, or the key file until both finish.

## 1. Make the blind sheet

From the project folder (uses no API key and calls no model):

```bash
node infra/scripts/py.mjs -m app.evals raters-export --out eval-output/raters
```

Or pass a dataset of consented real arguments with `--dataset path/to/arguments.jsonl`.

This creates two files:

- `services/ai/eval-output/raters/sheet.csv` — give a separate copy to each rater. It uses blind codes (`R001`, `R002`, ...) and hides expected results and scores. Excel opens the Hindi script cleanly.
- `services/ai/eval-output/raters/key.private.csv` — **keep this private.** It maps blind codes back to item IDs.

## 2. How each rater scores

For every row in `sheet.csv`:

1. Read `language`, `proposition`, `side`, and `speech`.
2. Give a whole number from **0 to 5** for each criterion column, using the rubric in `services/ai/app/prompts/judge/anchors.v1.json`.
   - 0 = absent / off-topic
   - 1 = very weak
   - 2 = weak
   - 3 = adequate
   - 4 = strong
   - 5 = exemplary
3. Judge **only the reasoning**. Ignore accent, grammar, spelling, filler words, language mix, and which side the person took.
4. When unsure between two levels, choose the lower one.
5. Leave a cell blank only if you cannot judge it. Save as CSV (UTF-8) as `rater-a.csv` and `rater-b.csv`.

Do **not** talk about specific arguments until both files are handed back.

## 3. Compare the raters and the judge

Run:

```bash
node infra/scripts/py.mjs -m app.evals raters-compare --first eval-output/raters/rater-a.csv --second eval-output/raters/rater-b.csv --key eval-output/raters/key.private.csv --judge eval-output/judge-levels.json
```

These addresses start in `services/ai`, where the command runs. Put the two finished sheets in `services/ai/eval-output/raters/`.

The command prints quadratic weighted kappa (QWK):

- `people`: agreement between rater A and rater B.
- `judge`: agreement between TARQ's judge and the average of the two raters (rounded half up).
- Exit code `0` means every gate passed; exit code `1` means at least one gate failed.

## Release gates (PRD 47.3)

| Check                           | Limit                                   |
| ------------------------------- | --------------------------------------- |
| Judge overall QWK               | At least **0.60**                       |
| Every single criterion QWK      | At least **0.45**                       |
| Gap below human-human agreement | At most **0.10** below `people.overall` |

## If it fails

1. Inspect the 3 criteria with the lowest `judge` QWK.
2. Check whether the two raters disagreed (`people` low) — that means the rubric wording is unclear.
3. If humans agree and the judge disagrees, tighten the anchor wording in `anchors.v1.json`, bump the evaluator version, and re-run calibration and comparison. Never lower the gates.
