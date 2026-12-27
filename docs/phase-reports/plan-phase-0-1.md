# Plan: Phase 0 and Phase 1

The owner approved both phases in one go. Each slice is checked before the next one starts.

| #   | Slice                                                                 | Proof                                        |
| --- | --------------------------------------------------------------------- | -------------------------------------------- |
| 1   | Contracts, configuration, api and worker                              | Tests against real MongoDB and Redis         |
| 2   | Private Python service: signature, streaming, scoring function, fakes | Tests, types, shared fixtures                |
| 3   | Walking skeleton: outbox, queue, stream, reconnect, killed worker     | Integration and browser tests                |
| 4   | Local start without Docker, containers, CI, project rules             | Clean copy started from the README           |
| 5   | Tokens, fonts, components, `/dev/components`                          | Contrast check, component tests              |
| 6   | Landing page and information pages, prerendered                       | Browser tests, also without JavaScript       |
| 7   | 3D hero, last                                                         | Falls back in every case tested              |
| 8   | Audit: looks, wording, accessibility, speed                           | [Audit](ui-audit-phase-1.md)                 |
| 9   | Decisions, runbooks, reports, full run                                | [Phase 0](phase-0.md), [Phase 1](phase-1.md) |

Left out on purpose: Phase 0B ([ADR-0025](../adr/ADR-0025-phase-0b-sequencing.md)), accounts, anything that costs money, any deployment.

## Skills and tools

| Tool or skill                      | Status                       | Read?    | How used                                                               |
| ---------------------------------- | ---------------------------- | -------- | ---------------------------------------------------------------------- |
| Hallmark                           | Installed                    | Yes      | The one design guide for the pages, and its lint on the finished build |
| Unslop                             | Installed                    | Yes      | Second list of signs of generated design, for the audit only           |
| Web design guidelines              | Installed                    | Yes      | Checklist for focus, forms, touch and motion                           |
| Vercel React best practices        | Installed                    | Yes      | Lazy chunks, fewer renders, content visibility                         |
| three.js skills (React)            | Installed                    | Partly   | Rendering on demand, cleaning up                                       |
| 21st.dev                           | Installed                    | Searched | Nothing fitted. No code taken, no project code sent                    |
| Context7                           | Installed                    | Used     | Current docs for the main libraries and hosting                        |
| Secrets scan, web security review  | Installed                    | Yes      | Checklists for the security pass                                       |
| Playwright                         | Installed as a package       | Used     | All browser tests and pictures. Its MCP server was not used            |
| Lighthouse, axe                    | Installed as packages        | Used     | Speed and accessibility in CI                                          |
| Superpowers                        | Installed                    | Yes      | Its approval steps were replaced by the owner's approval               |
| Dataviz, Hairline                  | Installed                    | No       | Not used                                                               |
| LangSmith                          | Not configured               | No       | No model is called yet. Phase 0B                                       |
| Docker, make, gitleaks, GitHub CLI | **Missing on this computer** | n/a      | Their files exist and are used in CI. Not run here                     |
