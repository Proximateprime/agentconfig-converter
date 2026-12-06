# AgentConfig

Free while in early access.

A free, no-install, **100% client-side** web tool for keeping **Claude Code**, **OpenAI
Codex**, and **Cursor** in sync: one guardrails editor that emits matching
`settings.json` / `config.toml` / `cli.json`, a sync-check diff for files you already have,
and a converter for `CLAUDE.md` / `AGENTS.md` / `.cursor/rules` instructions and skills.

Three tabs:

- **Guardrails** — define command/file/web permissions, network, sandbox level, and
  approval mode once; get valid, best-effort-matching Claude/Codex/Cursor permission files,
  plus a zero-dependency `scripts/sync-guardrails.mjs` to keep them in sync at commit time.
- **Rules & skills** — the original converter: `CLAUDE.md`/`AGENTS.md`/`.cursor/rules`
  instructions and Agent Skills folders between the three tools. CLI tools that do this
  already exist (rulesync, Ruler, agentsync); this is the zero-install web version — paste
  text, drop files/folders/a zip, pick a target, download the result.
- **Check sync** — paste a Claude `settings.json` and a Codex `config.toml` (+ `.rules`) you
  already have and see exactly which rules disagree, with one-click "make X match Y" fixes.

## Privacy

**Runs entirely in your browser. Your files never leave this page.**

- No backend, no server-side processing, no analytics, no telemetry.
- Parsing, conversion, and zip reading/writing all happen client-side with JavaScript.
- The page ships a strict Content-Security-Policy (`default-src 'self'`) and self-hosts its
  fonts — it loads no external fonts, scripts, or CDNs.
- You can verify this yourself: open DevTools → Network while using the tool and confirm
  nothing leaves `self`. The e2e suite asserts this automatically (see `tests/e2e/network.spec.ts`).
- **The one exception**: the "What else do you need?" feedback form (header/footer, every
  tab). Pressing Send there, and only that, sends your message (plus name/email if you chose
  to give them) to Netlify Forms — the same host serving this site, so it's still a
  same-origin request. See the in-app **Privacy** link (footer) for the full plain-language
  note, and `tests/e2e/feedback.spec.ts` for the test asserting it's exactly one request.

## Feedback

Every tab has a **"What else do you need?"** link (header/footer) that opens a short form:
a required message (up to 2000 characters), and an optional name/email if you want a reply.
It submits via `fetch` to Netlify Forms — no email notifications are configured, so
submissions only show up in the Netlify dashboard for whoever owns the site. There's a
hidden honeypot field (`bot-field`) for spam; a filled honeypot shows the normal success
message but is never actually sent.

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
| Permissions / guardrails | `.claude/settings.json` `permissions.allow/deny/ask` + `sandbox` | `config.toml` `approval_policy`/`sandbox_mode` + `.codex/rules/*.rules` `prefix_rule()` | `.cursor/cli.json` `permissions.allow/deny` |

The in-app **"How concepts map across tools"** section (Rules & skills tab) has the live
version of this table, plus an FAQ. Permissions/guardrails have their own mapping notes —
see the next section and [`FORMATS.md`](./FORMATS.md).

See [`FORMATS.md`](./FORMATS.md) for the detailed format reference this converter was built
against, including the guardrails/permissions research with source URLs and fetch dates.

## Guardrails: what's exact vs. lossy

The canonical model (`src/core/guardrails.ts`) covers: command allow/ask/deny rules, file
read/write allow/deny globs, web-fetch domain rules, network on/off, sandbox level
(read-only/workspace-write/full-access), and approval mode (always/on-risk/never).

| Mapping | Exactness |
|---|---|
| Claude `Bash(...)`/`Read(...)`/`Edit(...)`/`WebFetch(domain:...)` ↔ canonical | Exact (round-trips byte-for-byte through the editor) |
| Canonical ↔ Cursor `Shell/Read/Write/WebFetch` allow/deny | Exact, except Cursor has no `ask` tier — "ask" rules are omitted with a warning |
| Canonical → Codex `prefix_rule()` | Lossy: a prefix-match DSL, not a wildcard grammar — `*` patterns are truncated to their literal prefix, widening or narrowing what's actually allowed; always warned |
| Codex `sandbox_workspace_write.writable_roots` ↔ canonical file-write allow rules | Approximate — Codex has no per-file *deny*, and no file-read rule at all outside its beta `[permissions.*]` profile (which this converter does not emit, see FORMATS.md) |
| Any format's web-fetch/domain rules → Codex | Always lossy — Codex has no per-domain allowlist, only an all-or-nothing `network_access` switch |
| Claude `sandbox` ↔ canonical sandbox level | Approximate — Claude's sandbox is an OS boundary around Bash only, not a tool-permission system like Codex's `sandbox_mode` |

Every lossy step above produces an explicit warning in the editor and in `toCodex()` /
`toClaudeSettings()` / `toCursorCli()`'s return value — never a silent drop.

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

Vite + TypeScript (vanilla, no framework — keeps the bundle small). Runtime dependencies are
limited to `jszip` (zip read/write, lazy-loaded only when a zip is actually touched) and
`yaml` (tolerant frontmatter parsing). Fonts are self-hosted via `@fontsource/inter` and
`@fontsource/jetbrains-mono`. Dev-only: `smol-toml` (validates the hand-rolled TOML emitter
in tests) and `sharp` (rasterizes the SVG brand assets into the PNG favicons/OG image — not
part of the shipped app). Vitest for unit tests, Playwright (Chromium) for end-to-end tests.

**Bundle budget**: initial JS is ~58 KB gzipped (`index-*.js`); `jszip` is a separate ~30 KB
gzipped chunk that only loads on a zip upload/download. CSS (incl. the font `@import`s Vite
inlines) is ~4.5 KB gzipped. Run `npm run build` to see current sizes.

## Project layout

```
src/core/           Pure TypeScript conversion engine (no DOM)
  ir.ts             Neutral intermediate representation + options (rules/skills/commands)
  guardrails.ts     Canonical guardrails model + Claude/Codex/Cursor parse+emit (permissions)
  feedback.ts        Feedback form validation + Netlify Forms body encoding (no DOM)
  frontmatter.ts    Tolerant YAML frontmatter parse/stringify
  detect.ts         Auto-detect source format from file paths
  utils.ts          Shared helpers (slugify, markdown sections, @imports, ...)
  parsers/          claude.ts / codex.ts / cursor.ts — files -> IR
  emitters/         claude.ts / codex.ts / cursor.ts — IR -> output files
  convert.ts        Orchestrates parse -> IR -> emit
  zip.ts            Zip read/write via JSZip (dynamically imported), with size limits
src/ui/             DOM rendering: tabs, guardrails editor, check-sync, feedback/privacy
                    modals, logo, tree/viewer, warnings
src/main.ts         App wiring (tab shell + brand header + footer links)
scripts/sync-guardrails.mjs  Zero-dependency CLI: guardrails.json -> all three tool files
fixtures/           Example repos per format (used by "Load example" and e2e/zip tests)
public/             Favicons (SVG + PNG), apple-touch-icon, OG/Twitter image (SVG source + PNG)
tests/unit/         Vitest unit tests for the core engine (incl. guardrails.test.ts, feedback.test.ts)
tests/e2e/          Playwright end-to-end tests (incl. feedback.spec.ts, legit-bar.spec.ts)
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

Connect the repo in Netlify and deploy — no environment variables or secrets are required.

**Netlify Forms**: the static `<form name="feedback" data-netlify="true" ...>` in
`index.html` is auto-detected by Netlify at build/deploy time; nothing else needs
configuring. Submissions show up under Site configuration → Forms in the Netlify dashboard.
**Do not** turn on Forms notifications (email/Slack/webhook) for this form — the privacy note
in the app promises nothing automated reads or forwards it, only the dashboard.

## Not affiliated

This is an independent tool. Not affiliated with Anthropic, OpenAI, or Cursor.

## License

Copyright (c) 2026 Proximateprime. All rights reserved. No license is granted to use, copy, modify, distribute, host or run this code. See [LICENSE](LICENSE).
