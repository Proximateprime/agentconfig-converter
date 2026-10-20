#!/usr/bin/env node
/**
 * Reads guardrails.json (the canonical model exported by the AgentConfig Guardrails editor)
 * and writes the matching .claude/settings.json, config.toml + .codex/rules/guardrails.rules,
 * and .cursor/cli.json files — so your guardrails stay in sync at commit time, not just
 * whenever you remember to re-export from the browser.
 *
 * Zero dependencies on purpose, so it can run in any Node 18+ environment (CI, pre-commit,
 * pre-push) without an `npm install` step. The emit logic here is a plain-JS duplicate of
 * src/core/guardrails.ts's toClaudeSettings/toCodex/toCursorCli; tests/unit/sync-script.test.ts
 * asserts the two stay byte-for-byte identical.
 *
 * Usage:
 *   node scripts/sync-guardrails.mjs [guardrails.json] [outDir]
 *
 * Pre-commit hook (e.g. in .husky/pre-commit or a plain git hook):
 *   node scripts/sync-guardrails.mjs && git add .claude/settings.json config.toml .codex/rules/guardrails.rules .cursor/cli.json
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const CODEX_RULES_PATH = '.codex/rules/guardrails.rules';

const GENERIC_DECISION_TO_CODEX = { allow: 'allow', ask: 'prompt', deny: 'forbidden' };

function tomlString(s) {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function stringifySimpleToml(doc) {
  const lines = [];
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

export function toClaudeSettings(model) {
  const warnings = [];
  const allow = [];
  const ask = [];
  const deny = [];
  const push = (tool, rule, formatPattern = (p) => p) => {
    const text = `${tool}(${formatPattern(rule.pattern)})`;
    (rule.decision === 'allow' ? allow : rule.decision === 'ask' ? ask : deny).push(text);
  };
  for (const r of model.commands) push('Bash', r);
  for (const r of model.fileRead) push('Read', r);
  for (const r of model.fileWrite) push('Edit', r);
  for (const r of model.webFetch) push('WebFetch', r, (p) => `domain:${p}`);

  const defaultMode = model.approval === 'always' ? 'default' : model.approval === 'on-risk' ? 'auto' : 'bypassPermissions';
  if (model.approval === 'never') {
    warnings.push('"never ask" was written as defaultMode "bypassPermissions", which also skips protected-path checks — double-check this is what you want.');
  }

  const settings = { permissions: { allow, ask, deny }, defaultMode };
  if (model.sandbox === 'read-only') {
    settings.sandbox = { enabled: true };
    deny.push('Edit(**)');
    warnings.push('Claude has no native "read-only" sandbox_mode; approximated with sandbox.enabled plus a blanket Edit(**) deny rule.');
  } else if (model.sandbox === 'workspace-write') {
    settings.sandbox = { enabled: true, network: { allow: model.network } };
  } else {
    settings.sandbox = { enabled: false };
    warnings.push('"full access" sandbox was written as sandbox.enabled=false — Bash runs with no OS-level sandbox; rely on the command/file rules above for safety.');
  }

  return { output: JSON.stringify(settings, null, 2) + '\n', warnings };
}

export function toCodex(model) {
  const warnings = [];

  const approvalPolicy = model.approval === 'never' ? 'never' : 'on-request';
  if (model.approval === 'always') {
    warnings.push('"ask always" has no exact Codex equivalent; written as approval_policy = "on-request" (Codex asks for risky actions, not literally every action).');
  }

  const sandboxMode = model.sandbox === 'read-only' ? 'read-only' : model.sandbox === 'workspace-write' ? 'workspace-write' : 'danger-full-access';

  const writableRoots = model.fileWrite
    .filter((r) => r.decision === 'allow')
    .map((r) => r.pattern.replace(/\/\*\*$/, '').replace(/\/\*$/, '') || '.');
  if (model.fileWrite.some((r) => r.decision === 'deny')) {
    warnings.push('Codex has no per-file write DENY rule; file-write deny patterns were not carried over. Keep sensitive paths out of writable_roots, or out of the workspace entirely.');
  }
  if (model.fileRead.length > 0) {
    warnings.push('Codex has no per-file read allow/deny rule outside the beta permissions-profile system; file-read rules were not carried over. Keep secrets out of the sandboxed workspace.');
  }
  if (model.webFetch.length > 0) {
    warnings.push('Codex has no per-domain web-fetch allow/deny list; network access is all-or-nothing via sandbox_workspace_write.network_access. Domain rules were not carried over.');
  }

  const configToml = stringifySimpleToml({
    approval_policy: approvalPolicy,
    sandbox_mode: sandboxMode,
    sandbox_workspace_write:
      sandboxMode === 'workspace-write' ? { network_access: model.network, writable_roots: writableRoots.length ? writableRoots : ['.'] } : undefined,
  });

  const ruleLines = [
    '# Generated by AgentConfig — see FORMATS.md for the prefix_rule() mapping notes.',
    '# prefix_rule() matches a literal token PREFIX, so a trailing "*" in the source pattern is dropped',
    '# (the prefix rule already matches anything after it); other "*" tokens are approximated by truncation.',
  ];
  for (const r of model.commands) {
    const allTokens = r.pattern.split(/\s+/).filter(Boolean);
    const wildcardIdx = allTokens.findIndex((t) => t.includes('*'));
    const tokens = wildcardIdx === -1 ? allTokens : allTokens.slice(0, wildcardIdx);
    if (tokens.length === 0) {
      warnings.push(`Command rule "${r.pattern}" had no literal tokens left after removing wildcards; skipped in the Codex rules file.`);
      continue;
    }
    if (tokens.length < allTokens.length) {
      warnings.push(`Command rule "${r.pattern}" was truncated to the literal prefix "${tokens.join(' ')}" for Codex's prefix_rule().`);
    }
    const patternList = tokens.map(tomlString).join(', ');
    ruleLines.push(`prefix_rule(pattern=[${patternList}], decision="${GENERIC_DECISION_TO_CODEX[r.decision]}")`);
  }

  return { output: { configToml, rulesFile: ruleLines.join('\n') + '\n' }, warnings };
}

export function toCursorCli(model) {
  const warnings = [];
  const allow = [];
  const deny = [];
  const push = (tool, r) => {
    if (r.decision === 'ask') {
      warnings.push(`Rule "${tool}(${r.pattern})" is set to "ask", but Cursor's cli.json has no ask/prompt tier; it was omitted, so Cursor's default prompting behavior applies to it instead.`);
      return;
    }
    (r.decision === 'allow' ? allow : deny).push(`${tool}(${r.pattern})`);
  };
  for (const r of model.commands) push('Shell', r);
  for (const r of model.fileRead) push('Read', r);
  for (const r of model.fileWrite) push('Write', r);
  for (const r of model.webFetch) push('WebFetch', r);

  warnings.push('Cursor cli.json has no sandbox/network/approval-mode fields; those settings were not written.');

  const json = { permissions: { allow, deny } };
  return { output: JSON.stringify(json, null, 2) + '\n', warnings };
}

function main() {
  const [, , inputArg, outDirArg] = process.argv;
  const inputPath = inputArg || 'guardrails.json';
  const outDir = outDirArg || '.';

  const model = JSON.parse(readFileSync(inputPath, 'utf8'));
  const allWarnings = [];

  const claude = toClaudeSettings(model);
  const codex = toCodex(model);
  const cursor = toCursorCli(model);
  allWarnings.push(...claude.warnings, ...codex.warnings, ...cursor.warnings);

  writeFile(join(outDir, '.claude/settings.json'), claude.output);
  writeFile(join(outDir, 'config.toml'), codex.output.configToml);
  writeFile(join(outDir, CODEX_RULES_PATH), codex.output.rulesFile);
  writeFile(join(outDir, '.cursor/cli.json'), cursor.output);

  console.log(`Wrote .claude/settings.json, config.toml, ${CODEX_RULES_PATH}, and .cursor/cli.json from ${inputPath}`);
  if (allWarnings.length > 0) {
    console.log(`\n${allWarnings.length} lossy-mapping warning(s):`);
    for (const w of allWarnings) console.log(`  - ${w}`);
  }
}

function writeFile(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
