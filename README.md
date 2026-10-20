# AgentConfig Converter

A free, no-install, **100% client-side** web tool that converts AI coding-agent
instruction/config files between three ecosystems: **Claude Code**, **OpenAI Codex**, and
**Cursor**.

CLI tools that do this already exist (rulesync, Ruler, agentsync). This is the zero-install
web version: paste text, drop files/folders/a zip, pick a target, and download the result.

## Privacy

**Runs entirely in your browser. Your files never leave this page.**

- No backend, no server-side processing, no analytics, no telemetry.
- Parsing, conversion, and zip reading/writing all happen client-side with JavaScript.
- The page ships a strict Content-Security-Policy (`default-src 'self'`) and loads no
  external fonts, scripts, or CDNs.
- You can verify this yourself: open DevTools → Network while using the tool and confirm
  nothing leaves `self`. The e2e suite asserts this automatically (see `tests/e2e/network.spec.ts`).

## Supported mappings

| Concept | Claude Code | OpenAI Codex | Cursor |
|---|---|---|---|
| Always-on project instructions | `CLAUDE.md` / `.claude/rules/*.md` (no `paths`) | `AGENTS.md` | `.cursor/rules/*.mdc` (`alwaysApply: true`) or legacy `.cursorrules` |
| Instructions scoped to file patterns | `.claude/rules/*.md` with `paths:` | `AGENTS.md` heading + "Applies to" note (not enforced), or nested `dir/AGENTS.md` | `.cursor/rules/*.mdc` with `globs:` |
| Model decides when to apply | `.claude/skills/<name>/SKILL.md` | `.agents/skills/<name>/SKILL.md` | `.cursor/rules/*.mdc` with `description`, no `globs` ("Apply Intelligently") |
| Only invoked manually / by mention | Skill with `disable-model-invocation: true` | Skill + `agents/openai.yaml` `policy.allow_implicit_invocation: false` | `.mdc` rule with no globs/description, or a skill with `disable-model-invocation: true` |
| Reusable agent capability ("skill") | `.claude/skills/<name>/SKILL.md` | `.agents/skills/<name>/SKILL.md` | `.cursor/skills/<name>/SKILL.md` |
| Slash commands | `.claude/commands/<name>.md` | User-level `~/.codex/prompts` (no project equivalent — converted to a project skill) | `.cursor/commands/<name>.md` |
| Cross-file includes | `@path` imports inside `CLAUDE.md` | No native syntax (nested `AGENTS.md` per directory instead) | `@file` mentions are references only, never inlined |
| Permissions / guardrails | `.claude/settings.json` `permissions.allow/deny/ask` | Not supported | Not supported |

The in-app **"How concepts map across tools"** section has the live version of this table,
plus an FAQ.

See [`FORMATS.md`](./FORMATS.md) for the detailed format reference this converter was built
against.

## Limitations

- Codex `AGENTS.md` has no per-file glob scoping. Scoped rules become a text note the model
  is expected to follow, or (optionally, via the "nested AGENTS.md" option) a nested
  directory `AGENTS.md`.
- `AGENTS.override.md` precedence and "always wins" rule semantics aren't enforced
  identically across tools — the converter flattens overrides into regular rules with a
  warning.
- `.claude/settings.json`, `settings.local.json`, and `.mcp.json` have no equivalent in
  Codex or Cursor. Their keys are always listed as **not converted** (never silently
  dropped). Permission denials can optionally be added as an advisory "Guardrails" note.
- Binary/non-UTF-8 files inside skills or zips are decoded as text; genuinely binary assets
  may not round-trip byte-for-byte.
- A shared `agents/openai.yaml` policy file applies `allow_implicit_invocation` project-wide
  in this converter, not per skill (Codex doesn't currently expose a per-skill switch).
- Claude's `.claude/rules/*.md` frontmatter officially supports only `paths:`; this
  converter also writes a `description` field there so round-trips through Claude don't
  lose it. Real Claude Code ignores unrecognized frontmatter keys, so this is harmless.
- Every lossy or unresolved step produces a structured warning (info/warn/error) in the
  Warnings panel rather than failing silently.

## Tech stack

Vite + TypeScript (vanilla, no framework — keeps the bundle small). Dependencies are limited
to `jszip` (zip read/write) and `yaml` (tolerant frontmatter parsing). Vitest for unit tests,
Playwright (Chromium) for end-to-end tests.

## Project layout

```
src/core/           Pure TypeScript conversion engine (no DOM)
  ir.ts             Neutral intermediate representation + options
  frontmatter.ts    Tolerant YAML frontmatter parse/stringify
  detect.ts         Auto-detect source format from file paths
  utils.ts          Shared helpers (slugify, markdown sections, @imports, ...)
  parsers/          claude.ts / codex.ts / cursor.ts — files -> IR
  emitters/         claude.ts / codex.ts / cursor.ts — IR -> output files
  convert.ts        Orchestrates parse -> IR -> emit
  zip.ts            Zip read/write via JSZip, with size limits
src/ui/             DOM rendering, drag & drop, file tree/viewer, warnings panel
src/main.ts         App wiring
fixtures/           Example repos per format (used by "Load example" and e2e/zip tests)
tests/unit/         Vitest unit tests for the core engine
tests/e2e/          Playwright end-to-end tests
```

## Running locally

Requires Node 20+.

```bash
npm install
npm run dev       # http://localhost:5173
```

## Testing

```bash
npm test          # unit tests (Vitest)
npm run test:e2e  # end-to-end tests (Playwright, Chromium)
npm run test:all  # both
```

The e2e suite builds the app and serves it with `vite preview` by default. To run the same
suite against an already-deployed URL instead, set `BASE_URL`:

```bash
BASE_URL=https://your-deploy-url.netlify.app npm run test:e2e
```

If this is the first time running Playwright on this machine, install the browser once:

```bash
npx playwright install chromium
# or, if system dependencies are missing and you have sudo:
npx playwright install --with-deps chromium
```

## Building

```bash
npm run build     # type-checks, then builds to dist/
npm run preview   # serve the production build locally
```

## Deploying (Netlify)

This repo includes a `netlify.toml` with the build command, publish directory, and security
headers already configured:

- Build command: `npm run build`
- Publish directory: `dist`

Connect the repo in Netlify and deploy — no environment variables or secrets are required,
since nothing is sent to a backend.

## Not affiliated

This is an independent, open tool. Not affiliated with Anthropic, OpenAI, or Cursor.
