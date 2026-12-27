# ADR-0027: How a debate is evaluated

Status: accepted

## Decision

One LangGraph graph (`services/ai/app/graphs/evaluation.py`) does the work of PRD 43.2 and appendix A:

prepare, judge, verify, judge again once if something is unproven, score, write, check, rewrite once.

- **A model picks levels and quotes. Code does everything else**: numbers, caps, labels, which arguments are weakest, what to work on next.
- **At most four model calls** for one debate. A shared counter would hide a loop, so the graph has no edge that can run more than twice.
- **No proof, no level.** A quote must be found in what the person said, at 92% likeness or better. What stays unproven after the second try is left out. Without logic or critical thinking, or with two criteria missing, there is no score.
- **A dead writer does not cost the person the score.** Checked template wording replaces it, and the report says `template`.

## Added to the PRD

- `position_flipped` in the output of the judge. PRD 9.2 caps coherence when somebody changes sides, and only the judge can see that. The code applies the cap.
- **The safety stop before scoring** is a word list for first-person statements in three languages (`app/evaluation/safety.py`). It stops before a model is called. It is a floor, not the safety system of PRD 46, and a qualified person has to review it.
- **Off-topic speech**: relevance 0 or 1 caps the total at 35, and the label shows only when the cap changed something.

## Providers

Plain HTTP adapters for Anthropic, Sarvam and Deepgram with one timeout, retry and breaker (`app/providers/http.py`). They only exist when `ALLOW_LIVE_PROVIDERS=true` and a key is set. **None has ever called the real service**: they were written from the public documentation and tested against scripted replies.

Audio longer than 29 seconds is cut at pauses for Sarvam. A pause keeps words whole. Without one, pieces overlap by half a second and repeated words are removed.

## Not exposed

`/evaluate` still answers `not_built_yet`. No screen may show an evaluation before the live gates of [phase 0B](../phase-reports/phase-0b.md) pass.
