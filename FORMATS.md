# Verified format notes (researched Oct 19 2026 from official docs)

## Claude Code (code.claude.com/docs/en/memory, /skills)
- Project instructions: `./CLAUDE.md` or `./.claude/CLAUDE.md`. Personal: `CLAUDE.local.md` (gitignored). Nested CLAUDE.md in subdirs load on demand.
- Imports: `@path/to/file` lines inside CLAUDE.md expand other files (max depth 4). Not inside code spans/fences.
- HTML block comments `<!-- -->` are stripped before injection.
- `.claude/rules/*.md` (recursive). Optional YAML frontmatter with ONLY `paths:` (YAML list or comma-separated string of globs). No `paths` = always loaded. Other fields ignored.
- Skills: `.claude/skills/<name>/SKILL.md`, frontmatter: name, description (recommended), when_to_use, argument-hint, arguments, disable-model-invocation, user-invocable, allowed-tools, disallowed-tools, model, effort, context (fork), agent, background, hooks, paths, shell, metadata, license, compatibility. Body may use `$ARGUMENTS`, `$0`, `${CLAUDE_SKILL_DIR}`, and `!`cmd`` dynamic injection (Claude-only).
- Legacy commands: `.claude/commands/<name>.md` (same frontmatter minus name/paths), subdirs -> `/dir:name`.
- `.claude/settings.json`: permissions (allow/deny/ask), hooks, env, model etc. No equivalent in Codex AGENTS.md or Cursor rules -> warn, do not drop silently (offer to emit as a commented note).
- Claude Code also reads AGENTS.md when no CLAUDE.md exists. Common bridge: CLAUDE.md containing `@AGENTS.md`.

## OpenAI Codex (developers.openai.com/codex/guides/agents-md, /codex/skills)
- `AGENTS.md` plain markdown, no frontmatter, no required fields. Nested AGENTS.md per directory; closest wins (concatenated root->cwd). `AGENTS.override.md` takes precedence over AGENTS.md in the same dir. One file per dir.
- Combined size cap `project_doc_max_bytes` default 32 KiB -> warn if output > 32768 bytes.
- No per-file glob scoping in AGENTS.md: globbed rules must be either inlined under a heading like "## When editing `src/**/*.tsx`" or emitted as a nested AGENTS.md in the glob's base directory when the glob is `dir/**` style. Warn either way.
- Skills: `.agents/skills/<name>/SKILL.md` with REQUIRED `name` and `description`. Optional `agents/openai.yaml` (policy.allow_implicit_invocation false ≈ disable-model-invocation true).
- Global: `~/.codex/AGENTS.md`. Config in `~/.codex/config.toml` (not converted).

## Cursor (cursor.com/docs/context/rules, /skills)
- Project rules: `.cursor/rules/**/*.mdc` (MUST be .mdc; .md in that folder is ignored). Frontmatter fields: `description`, `globs` (comma-separated string of patterns), `alwaysApply` (bool).
  - alwaysApply: true -> always (globs/description ignored)
  - alwaysApply false + globs -> auto-attached for matching files
  - alwaysApply false + description, no globs -> "Apply Intelligently" (agent decides)
  - none -> manual (@-mention only)
- Legacy `.cursorrules` (single plain-text/markdown file at root, deprecated but still common) = always-apply.
- Cursor also reads `AGENTS.md` (root + nested).
- `@file` mentions in rules are NOT inlined (just references).
- Skills: `.cursor/skills/<name>/SKILL.md` or `.agents/skills/`; Cursor also loads `.claude/skills/` and `.codex/skills/`. Frontmatter: name (required, lowercase-hyphen, must match folder), description (required), paths, disable-model-invocation, icon, color, metadata.
- Commands: `.cursor/commands/<name>.md` plain markdown (slash commands).

## Key mappings
- Cursor alwaysApply rule  <-> Claude `.claude/rules/x.md` without paths (or section of CLAUDE.md) <-> Codex AGENTS.md section.
- Cursor globs rule <-> Claude rule with `paths:` list (split comma string to list) <-> Codex: heading section with "Applies to: globs" note + warning (no scoping).
- Cursor description-only (intelligent) rule <-> Claude: skill (description) or rule without paths (warn: becomes always-on) ; Codex: section with warning, or skill.
- Cursor manual rule <-> Claude skill with disable-model-invocation: true / command ; Codex skill with allow_implicit_invocation false.
- Skills are near-1:1 across all three (Agent Skills standard); strip/warn about tool-specific frontmatter (Claude: allowed-tools, context, agent, hooks, model, effort, !`cmd` injection, $ARGUMENTS; Cursor: icon, color).
- Claude `@import` lines -> Codex/Cursor: inline the imported file if it was provided, else warn.
