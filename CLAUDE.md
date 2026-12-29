# TARQ — PROJECT INSTRUCTIONS

## 1. PRODUCT VISION

Tarq is a modern, AI-powered, voice-first debate platform.

Its purpose is to help people become better at debating, communicating, defending arguments, critical thinking and reasoning.

The platform should feel like a premium, interactive product rather than a generic AI chatbot.

The core experience revolves around live debates, voice interaction, debate recording, analysis and meaningful feedback.

We have three primary modes:

- **SOLO:** A user receives a debate topic, presents their arguments through voice, and gets evaluated by AI on reasoning, argument quality, communication and related criteria.
> Decided since (owner, 2026-12-29): `docs/PRD.md` supersedes the DUO and GROUP lines below. DUO is one person against one AI. GROUP is one person, two AI speakers and a moderator that is code. Details: `AGENTS.md`, "Waiting for the owner".

- **DUO:** A two-participant debate experience. Final interaction rules and features should be confirmed before implementation.
- **GROUP:** A multi-participant debate experience. It should support an AI voice assistant as a facilitator or assistant, rather than relying on AI-versus-AI debates.

The platform should record debates, with clear user consent and appropriate recording controls.

Do not invent product features or silently make major product decisions. Discuss ambiguous requirements before implementation.

## 2. CORE PRODUCT PRINCIPLES

- Voice-first interaction.
- Real-time and responsive experiences.
- Meaningful AI feedback rather than generic scores.
- Clear debate history and recordings.
- Beautiful and intuitive interfaces.
- Reliable audio handling.
- Privacy-conscious recording and data storage.
- Consistent user experience across all three modes.

## 3. DESIGN PHILOSOPHY

Create a distinctive, premium, modern interface.

Avoid generic AI-generated website aesthetics.

Use Hallmark for anti-slop design guidance and 21st.dev for component discovery where relevant.

Prioritize:
- Strong typography.
- Excellent visual hierarchy.
- Thoughtful spacing.
- Cohesive colors.
- Clean navigation.
- Meaningful micro-interactions.
- Smooth and purposeful animations.
- Responsive layouts.
- High-quality loading and empty states.

The interface should feel intentionally designed, not assembled from random UI components.

Do not introduce unnecessary gradients, glassmorphism, repetitive cards or decorative elements.

## 4. TECHNICAL ENGINEERING

Inspect the existing repository before proposing changes.

Preserve the selected technology stack and existing architectural decisions.

Prefer JavaScript over TypeScript and MERN-oriented development unless the project explicitly establishes another stack.

Do not introduce Prisma, unnecessary ORMs or additional dependencies without approval.

Use reusable components, modular architecture, proper state management and centralized error handling.

Use Context7 when up-to-date library documentation is important.

Use Vercel React Best Practices for relevant frontend work.

## 5. AI ENGINEERING

AI is a core part of Tarq.

Build AI capabilities with reliability, observability and measurable evaluation in mind.

Use LangSmith for tracing, debugging and evaluating LLM workflows where configured.

For debate evaluation, consider:
- Logical consistency.
- Argument relevance.
- Quality of reasoning.
- Evidence and supporting claims.
- Rebuttal quality.
- Clarity of communication.
- Contradictions and fallacies.
- Overall debate performance.

Scores must have meaningful explanations. Avoid arbitrary scoring.

Handle model failures, latency, rate limits, token costs and malformed model responses.

Never trust unvalidated AI output.

Keep the AI architecture modular so that prompts, models and evaluation criteria can evolve.

## 6. VOICE AND REAL-TIME INTERACTIONS

Voice interaction must be treated as a first-class feature.

Pay attention to:
- Microphone permissions.
- Audio recording states.
- Start and stop controls.
- Audio playback.
- Transcription accuracy.
- Real-time feedback.
- Error handling.
- Network interruptions.
- Recording consent.
- Secure recording storage.

Never show fake real-time functionality.

The UI must clearly communicate listening, processing, speaking, recording and error states.

The AI voice assistant should assist the debate experience without becoming an unwanted AI-versus-AI competitor.

## 7. SECURITY AND PRIVACY

Apply security throughout development, not just before deployment.

Use relevant OWASP security skills and AI security reviews.

Pay special attention to:
- Authentication and authorization.
- User recording privacy.
- API security.
- Secure audio storage.
- Access control.
- Secrets management.
- Rate limiting.
- Prompt injection.
- Unsafe AI tool calls.
- Data leakage.

Never expose API keys or sensitive user information.

Recordings must not be accessible to unauthorized users.

## 8. TESTING AND QUALITY

Use Playwright for browser testing when available.

Test actual functionality rather than merely checking whether the application renders.

Verify:
- Authentication.
- Debate creation.
- All debate modes.
- Audio interactions.
- Recording and playback.
- AI evaluation.
- API integrations.
- Responsive behaviour.
- Error and loading states.

Never claim a feature or test works without verification.

## 9. DEVELOPMENT WORKFLOW

Before implementing major features:

1. Inspect the existing codebase.
2. Understand the architecture.
3. Identify relevant skills and MCP tools.
4. Break the task into logical phases.
5. Explain important architectural decisions.
6. Implement incrementally.
7. Test the implementation.
8. Report results and limitations.

Use specialist agents when they provide genuine value, such as frontend, backend, security, AI and QA specialists.

Do not activate every installed skill for every task.

Do not rewrite working code without a clear reason.

Do not deploy, perform destructive database operations or make expensive external changes without my approval.

## 10. COMMUNICATION STYLE

Work as a senior engineering partner.

Explain important technical decisions in understandable language.

Be honest about limitations.

Do not blindly agree with poor architectural decisions. Explain better alternatives when appropriate.

For major changes, give me a plan before implementation.

The ultimate goal is to build Tarq into a polished, reliable, secure and genuinely useful debate platform.
