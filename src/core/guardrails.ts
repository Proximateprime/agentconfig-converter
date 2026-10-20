/**
 * Canonical guardrails/permissions model shared by Claude Code, OpenAI Codex, and Cursor,
 * plus pure parse/emit functions for each. See FORMATS.md for the researched format notes
 * and exactly which parts of each mapping are lossy.
 *
 * No runtime TOML dependency: Codex's config.toml subset we read/write (flat keys, one
 * `[sandbox_workspace_write]` table, string/bool/string-array values) is small enough to
 * hand-roll, which also lets `scripts/sync-guardrails.mjs` duplicate this logic with zero
 * npm dependencies. Tests validate our TOML output against the `smol-toml` library instead.
 */

export type Decision = 'allow' | 'ask' | 'deny';
export type SandboxLevel = 'read-only' | 'workspace-write' | 'full-access';
export type ApprovalMode = 'always' | 'on-risk' | 'never';

export interface PatternRule {
  pattern: string;
  decision: Decision;
}

export interface GuardrailsModel {
  version: 1;
  commands: PatternRule[];
  fileRead: PatternRule[];
  fileWrite: PatternRule[];
  webFetch: PatternRule[];
  network: boolean;
  sandbox: SandboxLevel;
  approval: ApprovalMode;
}

export interface GuardrailsResult<T> {
  output: T;
  warnings: string[];
}

export function emptyGuardrails(): GuardrailsModel {
  return {
    version: 1,
    commands: [],
    fileRead: [],
    fileWrite: [],
    webFetch: [],
    network: true,
    sandbox: 'workspace-write',
    approval: 'on-risk',
  };
}

export const STARTER_TEMPLATES: { id: string; label: string; build: () => GuardrailsModel }[] = [
  {
    id: 'cautious',
    label: 'Starter: cautious',
    build: () => ({
      version: 1,
      commands: [
        { pattern: 'npm run *', decision: 'allow' },
        { pattern: 'git commit *', decision: 'allow' },
        { pattern: 'git push *', decision: 'ask' },
        { pattern: 'rm *', decision: 'deny' },
      ],
      fileRead: [{ pattern: './.env*', decision: 'deny' }],
      fileWrite: [{ pattern: './.env*', decision: 'deny' }],
      webFetch: [],
      network: false,
      sandbox: 'workspace-write',
      approval: 'always',
    }),
  },
  {
    id: 'let-it-run-tests',
    label: 'Starter: let it run tests',
    build: () => ({
      version: 1,
      commands: [
        { pattern: 'npm *', decision: 'allow' },
        { pattern: 'npx *', decision: 'allow' },
        { pattern: 'git *', decision: 'allow' },
        { pattern: 'git push *', decision: 'ask' },
        { pattern: 'rm -rf *', decision: 'deny' },
        { pattern: 'curl *', decision: 'ask' },
      ],
      fileRead: [{ pattern: './.env*', decision: 'deny' }],
      fileWrite: [{ pattern: './.env*', decision: 'deny' }],
      webFetch: [{ pattern: '*', decision: 'ask' }],
      network: true,
      sandbox: 'workspace-write',
      approval: 'on-risk',
    }),
  },
];

function warn(list: string[], message: string): void {
  list.push(message);
}

// ---------------------------------------------------------------------------
// Claude Code — .claude/settings.json
// ---------------------------------------------------------------------------

const RULE_RE = /^([A-Za-z_]+)(?:\((.*)\))?$/;

function stripDomainPrefix(specifier: string): string {
  return specifier.startsWith('domain:') ? specifier.slice('domain:'.length) : specifier;
}

export function fromClaudeSettings(json: unknown): GuardrailsResult<GuardrailsModel> {
  const warnings: string[] = [];
  const model = emptyGuardrails();
  if (typeof json !== 'object' || json === null) {
    warn(warnings, 'Input was not a JSON object; starting from an empty guardrails model.');
    return { output: model, warnings };
  }
  const obj = json as Record<string, unknown>;
  const permissions = (obj.permissions as Record<string, unknown>) ?? {};

  const tiers: { key: string; decision: Decision }[] = [
    { key: 'deny', decision: 'deny' },
    { key: 'ask', decision: 'ask' },
    { key: 'allow', decision: 'allow' },
  ];
  for (const { key, decision } of tiers) {
    const rules = permissions[key];
    if (!Array.isArray(rules)) continue;
    for (const rule of rules) {
      if (typeof rule !== 'string') continue;
      const m = rule.match(RULE_RE);
      if (!m) {
        warn(warnings, `Could not parse permission rule "${rule}"; skipped.`);
        continue;
      }
      const [, tool, specifier] = m;
      const pattern = specifier ?? '*';
      if (tool === 'Bash' || tool === 'PowerShell') {
        model.commands.push({ pattern, decision });
      } else if (tool === 'Read') {
        model.fileRead.push({ pattern, decision });
      } else if (tool === 'Edit') {
        model.fileWrite.push({ pattern, decision });
      } else if (tool === 'WebFetch') {
        model.webFetch.push({ pattern: stripDomainPrefix(pattern), decision });
      } else {
        warn(
          warnings,
          `Rule "${rule}" targets ${tool}, which isn't part of the guardrails model (commands/files/web only); it was not imported and will be dropped if you re-export from the editor.`
        );
      }
    }
  }

  const defaultMode = typeof obj.defaultMode === 'string' ? obj.defaultMode : undefined;
  switch (defaultMode) {
    case undefined:
    case 'default':
    case 'manual':
      model.approval = 'always';
      break;
    case 'plan':
      model.approval = 'always';
      warn(warnings, '"plan" mode (read-only exploration, no edits) has no equivalent approval level here; approximated as "ask always".');
      break;
    case 'acceptEdits':
      model.approval = 'on-risk';
      warn(warnings, '"acceptEdits" mode (auto-accept edits, still ask for risky Bash) was approximated as "ask on risky actions".');
      break;
    case 'auto':
      model.approval = 'on-risk';
      break;
    case 'dontAsk':
      model.approval = 'on-risk';
      warn(
        warnings,
        '"dontAsk" mode auto-DENIES anything that would otherwise prompt (not auto-allow); no tier here captures that. Review command/file rules manually.'
      );
      break;
    case 'bypassPermissions':
      model.approval = 'never';
      warn(warnings, '"bypassPermissions" skips prompts for protected paths (.git, .claude) too; that extra behavior is not captured here.');
      break;
    default:
      model.approval = 'always';
      warn(warnings, `Unknown defaultMode "${defaultMode}"; defaulted to "ask always".`);
  }

  const sandbox = obj.sandbox as Record<string, unknown> | undefined;
  if (sandbox && typeof sandbox === 'object') {
    const enabled = sandbox.enabled !== false;
    model.sandbox = enabled ? 'workspace-write' : 'full-access';
    const net = sandbox.network as Record<string, unknown> | boolean | undefined;
    if (typeof net === 'boolean') model.network = net;
    else if (net && typeof net === 'object' && Array.isArray(net.allow)) model.network = net.allow.length > 0;
    else model.network = enabled;
    warn(
      warnings,
      'Claude\'s "sandbox" setting is an OS-level boundary around Bash only, not a per-tool permission; the read-only/workspace-write/full-access level here is an approximation.'
    );
  } else {
    model.sandbox = 'full-access';
    model.network = true;
    warn(warnings, 'No "sandbox" key found; assumed no OS-level sandbox (full access) for this import.');
  }

  return { output: model, warnings };
}

export function toClaudeSettings(model: GuardrailsModel): GuardrailsResult<string> {
  const warnings: string[] = [];
  const allow: string[] = [];
  const ask: string[] = [];
  const deny: string[] = [];
  const push = (tool: string, rule: PatternRule, formatPattern: (p: string) => string = (p) => p) => {
    const text = `${tool}(${formatPattern(rule.pattern)})`;
    (rule.decision === 'allow' ? allow : rule.decision === 'ask' ? ask : deny).push(text);
  };
  for (const r of model.commands) push('Bash', r);
  for (const r of model.fileRead) push('Read', r);
  for (const r of model.fileWrite) push('Edit', r);
  for (const r of model.webFetch) push('WebFetch', r, (p) => `domain:${p}`);

  const defaultMode =
    model.approval === 'always' ? 'default' : model.approval === 'on-risk' ? 'auto' : 'bypassPermissions';
  if (model.approval === 'never') {
    warn(warnings, '"never ask" was written as defaultMode "bypassPermissions", which also skips protected-path checks — double-check this is what you want.');
  }

  const settings: Record<string, unknown> = {
    permissions: { allow, ask, deny },
    defaultMode,
  };
  if (model.sandbox === 'read-only') {
    settings.sandbox = { enabled: true };
    deny.push('Edit(**)');
    warn(warnings, 'Claude has no native "read-only" sandbox_mode; approximated with sandbox.enabled plus a blanket Edit(**) deny rule.');
  } else if (model.sandbox === 'workspace-write') {
    settings.sandbox = { enabled: true, network: { allow: model.network } };
  } else {
    settings.sandbox = { enabled: false };
    warn(warnings, '"full access" sandbox was written as sandbox.enabled=false — Bash runs with no OS-level sandbox; rely on the command/file rules above for safety.');
  }

  return { output: JSON.stringify(settings, null, 2) + '\n', warnings };
}

// ---------------------------------------------------------------------------
// OpenAI Codex — config.toml + .codex/rules/*.rules
// ---------------------------------------------------------------------------

export const CODEX_RULES_PATH = '.codex/rules/guardrails.rules';

/** Minimal hand-rolled TOML parser for the flat-keys + one-table subset Codex config.toml uses here. */
function parseSimpleToml(text: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  let currentTable: Record<string, unknown> = result;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const tableMatch = line.match(/^\[([\w.-]+)\]$/);
    if (tableMatch) {
      const path = tableMatch[1].split('.');
      let node = result;
      for (const seg of path) {
        if (typeof node[seg] !== 'object' || node[seg] === null) node[seg] = {};
        node = node[seg] as Record<string, unknown>;
      }
      currentTable = node;
      continue;
    }
    const kv = line.match(/^([\w.-]+)\s*=\s*(.+)$/);
    if (!kv) continue;
    currentTable[kv[1]] = parseTomlValue(kv[2].trim());
  }
  return result;
}

function parseTomlValue(raw: string): unknown {
  const v = raw.replace(/\s*#.*$/, '').trim();
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^".*"$/.test(v) || /^'.*'$/.test(v)) return v.slice(1, -1);
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    return inner
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => parseTomlValue(s));
  }
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function tomlString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Hand-rolled TOML serializer for the same subset `parseSimpleToml` reads. */
function stringifySimpleToml(doc: {
  approval_policy: string;
  sandbox_mode: string;
  sandbox_workspace_write?: { network_access: boolean; writable_roots: string[] };
}): string {
  const lines: string[] = [];
  lines.push(`approval_policy = ${tomlString(doc.approval_policy)}`);
  lines.push(`sandbox_mode = ${tomlString(doc.sandbox_mode)}`);
  if (doc.sandbox_workspace_write) {
    lines.push('');
    lines.push('[sandbox_workspace_write]');
    lines.push(`network_access = ${doc.sandbox_workspace_write.network_access}`);
    lines.push(`writable_roots = [${doc.sandbox_workspace_write.writable_roots.map(tomlString).join(', ')}]`);
  }
  return lines.join('\n') + '\n';
}

const PREFIX_RULE_RE = /prefix_rule\(\s*pattern\s*=\s*\[([^\]]*)\]\s*,\s*decision\s*=\s*"(allow|prompt|forbidden)"[^)]*\)/g;

function parsePrefixRuleTokens(rawList: string): string[] {
  return rawList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'));
}

const CODEX_DECISION_TO_GENERIC: Record<string, Decision> = { allow: 'allow', prompt: 'ask', forbidden: 'deny' };
const GENERIC_DECISION_TO_CODEX: Record<Decision, 'allow' | 'prompt' | 'forbidden'> = {
  allow: 'allow',
  ask: 'prompt',
  deny: 'forbidden',
};

export function fromCodex(configToml: string, rulesFiles: { path: string; content: string }[] = []): GuardrailsResult<GuardrailsModel> {
  const warnings: string[] = [];
  const model = emptyGuardrails();

  const parsed = configToml.trim() ? parseSimpleToml(configToml) : {};

  const approvalPolicy = parsed.approval_policy;
  if (typeof approvalPolicy === 'string') {
    if (approvalPolicy === 'never') model.approval = 'never';
    else if (approvalPolicy === 'on-request') model.approval = 'on-risk';
    else warn(warnings, `Unknown approval_policy "${approvalPolicy}"; defaulted to "ask on risky actions".`);
  } else if (approvalPolicy && typeof approvalPolicy === 'object') {
    model.approval = 'on-risk';
    warn(warnings, 'approval_policy is a granular table (per-category booleans); approximated as "ask on risky actions" — the per-category detail was not imported.');
  }

  const sandboxMode = parsed.sandbox_mode;
  if (sandboxMode === 'read-only') model.sandbox = 'read-only';
  else if (sandboxMode === 'workspace-write') model.sandbox = 'workspace-write';
  else if (sandboxMode === 'danger-full-access') model.sandbox = 'full-access';
  else if (sandboxMode !== undefined) warn(warnings, `Unknown sandbox_mode "${String(sandboxMode)}"; left at the default.`);

  if (parsed.default_permissions !== undefined || parsed.permissions !== undefined) {
    warn(warnings, 'This config.toml uses the beta `default_permissions`/[permissions.*] profile system instead of sandbox_mode; that beta format is not imported here (see FORMATS.md). Switch to sandbox_mode/sandbox_workspace_write to use this editor.');
  }

  const sww = parsed.sandbox_workspace_write as Record<string, unknown> | undefined;
  if (model.sandbox === 'workspace-write' && sww) {
    model.network = sww.network_access === true;
    if (Array.isArray(sww.writable_roots)) {
      for (const root of sww.writable_roots) {
        if (typeof root === 'string' && root !== '.') {
          model.fileWrite.push({ pattern: `${root}/**`, decision: 'allow' });
        }
      }
    }
  } else if (model.sandbox === 'full-access') {
    model.network = true;
  } else {
    model.network = false;
  }

  for (const file of rulesFiles) {
    let m: RegExpExecArray | null;
    PREFIX_RULE_RE.lastIndex = 0;
    while ((m = PREFIX_RULE_RE.exec(file.content))) {
      const tokens = parsePrefixRuleTokens(m[1]);
      if (tokens.length === 0) continue;
      const decision = CODEX_DECISION_TO_GENERIC[m[2]];
      model.commands.push({ pattern: `${tokens.join(' ')} *`, decision });
    }
  }
  if (rulesFiles.length > 0 && model.commands.length === 0) {
    warn(warnings, 'No `prefix_rule(...)` calls were found in the provided .rules file(s).');
  }
  warn(
    warnings,
    'Codex prefix_rule() matches a literal command prefix; imported commands are widened to a trailing-wildcard pattern (e.g. "npm run *"), which may be broader than the original Claude/Cursor rule.'
  );

  return { output: model, warnings };
}

export interface CodexOutput {
  configToml: string;
  rulesFile: string;
}

export function toCodex(model: GuardrailsModel): GuardrailsResult<CodexOutput> {
  const warnings: string[] = [];

  const approvalPolicy = model.approval === 'never' ? 'never' : 'on-request';
  if (model.approval === 'always') {
    warn(warnings, '"ask always" has no exact Codex equivalent; written as approval_policy = "on-request" (Codex asks for risky actions, not literally every action).');
  }

  const sandboxMode: 'read-only' | 'workspace-write' | 'danger-full-access' =
    model.sandbox === 'read-only' ? 'read-only' : model.sandbox === 'workspace-write' ? 'workspace-write' : 'danger-full-access';

  const writableRoots = model.fileWrite
    .filter((r) => r.decision === 'allow')
    .map((r) => r.pattern.replace(/\/\*\*$/, '').replace(/\/\*$/, '') || '.');
  if (model.fileWrite.some((r) => r.decision === 'deny')) {
    warn(warnings, 'Codex has no per-file write DENY rule; file-write deny patterns were not carried over. Keep sensitive paths out of writable_roots, or out of the workspace entirely.');
  }
  if (model.fileRead.length > 0) {
    warn(warnings, 'Codex has no per-file read allow/deny rule outside the beta permissions-profile system; file-read rules were not carried over. Keep secrets out of the sandboxed workspace.');
  }
  if (model.webFetch.length > 0) {
    warn(warnings, 'Codex has no per-domain web-fetch allow/deny list; network access is all-or-nothing via sandbox_workspace_write.network_access. Domain rules were not carried over.');
  }

  const configToml = stringifySimpleToml({
    approval_policy: approvalPolicy,
    sandbox_mode: sandboxMode,
    sandbox_workspace_write:
      sandboxMode === 'workspace-write' ? { network_access: model.network, writable_roots: writableRoots.length ? writableRoots : ['.'] } : undefined,
  });

  const ruleLines: string[] = [
    '# Generated by AgentConfig — see FORMATS.md for the prefix_rule() mapping notes.',
    '# prefix_rule() matches a literal token PREFIX, so a trailing "*" in the source pattern is dropped',
    '# (the prefix rule already matches anything after it); other "*" tokens are approximated by truncation.',
  ];
  for (const r of model.commands) {
    const allTokens = r.pattern.split(/\s+/).filter(Boolean);
    const wildcardIdx = allTokens.findIndex((t) => t.includes('*'));
    const tokens = wildcardIdx === -1 ? allTokens : allTokens.slice(0, wildcardIdx);
    if (tokens.length === 0) {
      warn(warnings, `Command rule "${r.pattern}" had no literal tokens left after removing wildcards; skipped in the Codex rules file.`);
      continue;
    }
    if (tokens.length < allTokens.length) {
      warn(warnings, `Command rule "${r.pattern}" was truncated to the literal prefix "${tokens.join(' ')}" for Codex's prefix_rule().`);
    }
    const patternList = tokens.map(tomlString).join(', ');
    ruleLines.push(`prefix_rule(pattern=[${patternList}], decision="${GENERIC_DECISION_TO_CODEX[r.decision]}")`);
  }

  return { output: { configToml, rulesFile: ruleLines.join('\n') + '\n' }, warnings };
}

// ---------------------------------------------------------------------------
// Cursor CLI — .cursor/cli.json
// ---------------------------------------------------------------------------

const CURSOR_RULE_RE = /^([A-Za-z_]+)\((.*)\)$/;

export function fromCursorCli(json: unknown): GuardrailsResult<GuardrailsModel> {
  const warnings: string[] = [];
  const model = emptyGuardrails();
  model.network = true;
  model.sandbox = 'full-access';
  model.approval = 'always';
  warn(warnings, 'Cursor CLI permissions have no sandbox/network/approval-mode settings; defaults were assumed on import.');

  if (typeof json !== 'object' || json === null) {
    warn(warnings, 'Input was not a JSON object; starting from an empty guardrails model.');
    return { output: model, warnings };
  }
  const obj = json as Record<string, unknown>;
  const permissions = (obj.permissions as Record<string, unknown>) ?? {};

  const tiers: { key: string; decision: Decision }[] = [
    { key: 'deny', decision: 'deny' },
    { key: 'allow', decision: 'allow' },
  ];
  for (const { key, decision } of tiers) {
    const rules = permissions[key];
    if (!Array.isArray(rules)) continue;
    for (const rule of rules) {
      if (typeof rule !== 'string') continue;
      const m = rule.match(CURSOR_RULE_RE);
      if (!m) {
        warn(warnings, `Could not parse permission rule "${rule}"; skipped.`);
        continue;
      }
      const [, tool, pattern] = m;
      if (tool === 'Shell') model.commands.push({ pattern, decision });
      else if (tool === 'Read') model.fileRead.push({ pattern, decision });
      else if (tool === 'Write') model.fileWrite.push({ pattern, decision });
      else if (tool === 'WebFetch') model.webFetch.push({ pattern, decision });
      else warn(warnings, `Rule "${rule}" targets ${tool} (e.g. Mcp), which isn't part of the guardrails model; it was not imported.`);
    }
  }

  return { output: model, warnings };
}

export function toCursorCli(model: GuardrailsModel): GuardrailsResult<string> {
  const warnings: string[] = [];
  const allow: string[] = [];
  const deny: string[] = [];
  const push = (tool: string, r: PatternRule) => {
    if (r.decision === 'ask') {
      warn(warnings, `Rule "${tool}(${r.pattern})" is set to "ask", but Cursor's cli.json has no ask/prompt tier; it was omitted, so Cursor's default prompting behavior applies to it instead.`);
      return;
    }
    (r.decision === 'allow' ? allow : deny).push(`${tool}(${r.pattern})`);
  };
  for (const r of model.commands) push('Shell', r);
  for (const r of model.fileRead) push('Read', r);
  for (const r of model.fileWrite) push('Write', r);
  for (const r of model.webFetch) push('WebFetch', r);

  warn(warnings, 'Cursor cli.json has no sandbox/network/approval-mode fields; those settings were not written.');

  const json = { permissions: { allow, deny } };
  return { output: JSON.stringify(json, null, 2) + '\n', warnings };
}

// ---------------------------------------------------------------------------
// Sync / diff
// ---------------------------------------------------------------------------

export interface SyncRow {
  kind: 'command' | 'fileRead' | 'fileWrite' | 'webFetch' | 'network' | 'sandbox' | 'approval';
  pattern: string;
  claude?: Decision | boolean | SandboxLevel | ApprovalMode;
  codex?: Decision | boolean | SandboxLevel | ApprovalMode;
  mismatch: boolean;
}

function diffPatternList(kind: SyncRow['kind'], a: PatternRule[], b: PatternRule[]): SyncRow[] {
  const patterns = Array.from(new Set([...a.map((r) => r.pattern), ...b.map((r) => r.pattern)]));
  return patterns.map((pattern) => {
    const claude = a.find((r) => r.pattern === pattern)?.decision;
    const codex = b.find((r) => r.pattern === pattern)?.decision;
    return { kind, pattern, claude, codex, mismatch: claude !== codex };
  });
}

export function diffGuardrails(claude: GuardrailsModel, codex: GuardrailsModel): SyncRow[] {
  const rows: SyncRow[] = [
    ...diffPatternList('command', claude.commands, codex.commands),
    ...diffPatternList('fileRead', claude.fileRead, codex.fileRead),
    ...diffPatternList('fileWrite', claude.fileWrite, codex.fileWrite),
    ...diffPatternList('webFetch', claude.webFetch, codex.webFetch),
    { kind: 'network', pattern: 'network access', claude: claude.network, codex: codex.network, mismatch: claude.network !== codex.network },
    { kind: 'sandbox', pattern: 'sandbox level', claude: claude.sandbox, codex: codex.sandbox, mismatch: claude.sandbox !== codex.sandbox },
    { kind: 'approval', pattern: 'approval mode', claude: claude.approval, codex: codex.approval, mismatch: claude.approval !== codex.approval },
  ];
  return rows;
}
