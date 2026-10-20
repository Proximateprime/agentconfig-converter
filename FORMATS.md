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

## Guardrails / permissions formats (researched 2026-10-20 from official docs)

### Claude Code — `code.claude.com/docs/en/permissions`, `/docs/en/settings`, `/docs/en/sandboxing` (fetched 2026-10-20)
- `.claude/settings.json` -> `permissions.allow` / `permissions.ask` / `permissions.deny`: arrays of rule strings `Tool` or `Tool(specifier)`.
  - `Bash(npm run *)`, `Bash(git commit *)` — prefix match, trailing `*` (or `:*` suffix) matches any text after the space; a bare `*` at the end with a leading space also matches the bare command.
  - `Read(./.env)`, `Read(~/Documents/*.pdf)`, `Read(//abs/path/**)` — gitignore-style globs; `//path` = absolute, `~/path` = home-relative, `/path` = relative to the settings file's directory, `path`/`./path` = relative to cwd.
  - `Edit(docs/**)` — same path syntax, governs Edit/Write/NotebookEdit-equivalent file modification (Claude Code only actually *checks* `Edit`/`Read` rules; `Write`/`NotebookEdit`-named rules are accepted but ignored — we always emit `Edit(...)`).
  - `WebFetch(domain:example.com)` — domain match; bare `WebFetch` matches all.
  - Evaluation order: **deny, then ask, then allow** — first match wins; a broad deny beats a narrow allow regardless of specificity.
  - `defaultMode`: `default`/`manual` (ask on first use of each tool), `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`.
  - `additionalDirectories`: array of extra working directories treated like the project root for read-only/acceptEdits purposes.
  - `sandbox` key (`/docs/en/sandboxing`): OS-level boundary around Bash/PowerShell only (not Claude's own file tools). Shape: `{ enabled: boolean, network: { allow: [...domains], allowUnixSockets: [...] }, allowWritePaths: [...] }` (exact nested keys vary by version; we only read/write `enabled` and `network.allow` as a domain allowlist, and treat `enabled` as the read-only/workspace-write toggle). This is a different control from `permissions.*` — it restricts *what runs*, not *what's asked*. We map it approximately onto our single `sandbox` level and warn that the mapping is approximate.
- Rules are enforced by Claude Code, not the model; `CLAUDE.md` text doesn't substitute for them.

### OpenAI Codex — `developers.openai.com/codex/config-reference` (redirects to `learn.chatgpt.com/docs/config-file/config-reference`), `/docs/agent-configuration/rules`, `/docs/permissions` (fetched 2026-10-20)
- **Stable path** — `config.toml`:
  - `approval_policy = "on-request" | "never"` (the old `"untrusted"` value is removed), or a granular table of booleans (`sandbox_approval`, `rules`, `mcp_elicitations`, `request_permissions`, `skill_approval`).
  - `sandbox_mode = "read-only" | "workspace-write" | "danger-full-access"`.
  - `[sandbox_workspace_write]` (only read when `sandbox_mode = "workspace-write"`): `network_access` (bool), `writable_roots` (array of paths), `exclude_slash_tmp` (bool), `exclude_tmpdir_env_var` (bool).
- **Execpolicy rules files** (`/docs/agent-configuration/rules`) — plain-text `.rules` files, e.g. `~/.codex/rules/default.rules`, containing one or more `prefix_rule(...)` calls:
  ```
  prefix_rule(pattern=["npm", "run", "test"], decision="allow", justification="test runner")
  prefix_rule(pattern=["git", "push"], decision="prompt")
  prefix_rule(pattern=["rm", "-rf"], decision="forbidden")
  ```
  - `pattern`: non-empty list of literal command tokens (a *prefix* — matches that exact token sequence at the start of the command; there is no documented in-token wildcard, so a Claude-style `Bash(npm run *)` can only be approximated as the prefix `["npm", "run"]`, which is wider than "test:* only" — we warn about this every time).
  - `decision`: `"allow"` (default) | `"prompt"` | `"forbidden"`.
  - When multiple rules match, the most restrictive wins: `forbidden > prompt > allow`.
  - Validated with `codex execpolicy check --rules <file> <command>`.
  - We could not fetch a documented default *directory name/extension* beyond the one example path above; we write ours to `.codex/rules/guardrails.rules` (project-local, mirroring the `~/.codex/rules/*.rules` shape) and call this out as a convention, not a confirmed requirement.
- **Beta permission profiles** (`/docs/permissions`, explicitly "under active development and may change", and **mutually exclusive** with `sandbox_mode`/`sandbox_workspace_write` in the same file): `default_permissions = ":read-only" | ":workspace" | ":danger-full-access" | "<custom>"`, with custom profiles under `[permissions.<name>]` (`filesystem`, `network`, `workspace_roots`, `extends`). This is the only documented Codex mechanism anywhere close to Claude's per-glob file read/write deny rules. Because it's beta and incompatible with the stable sandbox keys, **we do not emit it**; `toCodex()` always uses the stable `sandbox_mode`/`sandbox_workspace_write` path and warns that per-file read/write rules have no supported Codex equivalent today.
- Codex has **no domain allow/deny list** for outbound requests anywhere in the fetched docs — `network_access` is an on/off switch for the whole sandbox, not a per-domain rule. `webFetch` rules are always lossy going to Codex; we write them as a commented block in `config.toml` for human reference only.

### Cursor CLI — `cursor.com/docs/cli/reference/permissions` (fetched 2026-10-20)
- `.cursor/cli.json` (project) or `~/.cursor/cli-config.json` (global): `permissions.allow` / `permissions.deny` — **no `ask`/prompt list is documented**; anything not matched falls back to the CLI's own default prompting behavior.
  - `Shell(commandBase)` — e.g. `Shell(git)`. The fetched page shows bare-command matching (`Shell(git)`, `Shell(rm)`); it does not document a Bash-style `*` wildcard token grammar the way Claude's does, so we pass patterns through literally and warn when a pattern contains a space or `*` that Cursor may not interpret the same way.
  - `Read(pathOrGlob)` / `Write(pathOrGlob)` — glob patterns (`**`, `*`, `?`).
  - `WebFetch(domainOrPattern)` — exact domain, `*.example.com`, or `*` for all.
  - `Mcp(server:tool)` — not modeled in our guardrails IR (out of scope: command/file/web/network/sandbox/approval only).
  - Precedence: **deny beats allow** when both match (no third ask tier).
  - No documented `sandbox_mode`, `network` on/off, or `approval_policy`/`defaultMode` equivalent — `toCursorCli()` never invents one; `network`, `sandbox`, and `approval` are always reported as lossy/not-written for this target.

### Honesty notes for the UI/warnings
- Every one of the three formats has at least one axis the others don't support exactly. The sync/export code always emits an explicit warning line (not a silent drop) for: Codex per-file read/write rules, Codex/Cursor web-domain-vs-sandbox-network distinctions, Cursor ask/prompt tier, and any wildcard pattern that gets widened or narrowed when crossing formats.
- Nothing above should be read as "exact" — see the mapping table in `README.md` for the exact-vs-lossy summary.
