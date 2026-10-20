# Project Instructions

This is an example repository for the AgentConfig Converter. These instructions are loaded by Claude Code on every session.

<!-- Internal note: Claude strips HTML comments like this one before injecting memory. -->

@shared/style.md

## Code Style

- Use TypeScript strict mode everywhere.
- Prefer `const` over `let`; never use `var`.
- Keep functions under 40 lines; extract helpers instead of nesting.

## Testing

- Every bug fix needs a regression test.
- Run `npm test` before opening a pull request.
