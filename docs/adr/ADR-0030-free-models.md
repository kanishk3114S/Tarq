# ADR-0030: Free models first

Status: accepted, not yet run live

The owner has no budget (Q-03, 28 December 2026). So far the answer is zero, not a small sum.

## Decisions

- **Groq's free plan** runs the judge and the report writer (`openai/gpt-oss-120b`), the topic check (`openai/gpt-oss-20b`) and speech to text (`whisper-large-v3`). One key does all of it. `config/providers.groq.json` holds the setup; `config/providers.json` stays on stand-ins.
- **Providers that cost money are locked** by `paid_providers: false` in `config/budgets.json`. The service refuses to start with one, whatever keys it has. Unlocking is a visible change in git.
- The lock cannot see Groq's billing. **Without a payment card on the Groq account nothing can be charged**, so no card goes on it. The prices in `config/prices.json` are 0 for that reason and are wrong on a paid plan.
- **Gemini's free plan was refused**, because it may use what people say to improve its products (PROV-01).
- **Strict answers**: Groq only guarantees the shape of an answer when every field is required, so the schema is tightened on the way out. What comes back is still checked against our own contract.
- **Limits are respected before asking**: 8,000 tokens a minute, question and longest answer together. A shorter answer is allowed when the question is long, and nothing is sent when it cannot fit. A wait of up to 65 seconds is waited out. The limit of the day is not.
- **A scoring run is saved after each debate**, so it can go on the next day.
- **The DUO opponent and both GROUP agents run on Groq too** (`openai/gpt-oss-120b`). Groq does not stream answers that must match a schema, so an answer arrives in one piece. Two agents share one limit per minute, so the second may have to wait for up to a minute.

## Limits to know

- **Only made-up debates** until Groq's terms on customer content have been read by a person. Its documentation says content is not kept by default, may be logged for up to 30 days against abuse, and that Zero Data Retention can be switched on.
- 100 requests and 200,000 tokens a day for each model, for the whole account. That is a test, not a product with users.
- Counting the longest answer towards the limit per minute is our assumption. The documentation does not say it.
- Whisper has no switch for Hinglish in Roman letters. We give it an example sentence to copy the style from. Whether that works is unknown until it runs.
- Whisper cleans up "um" and "uh", so filler words cannot be counted from it.
