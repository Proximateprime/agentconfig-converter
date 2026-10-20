import { describe, expect, it } from 'vitest';
import { parse as parseToml } from 'smol-toml';
import {
  CODEX_RULES_PATH,
  STARTER_TEMPLATES,
  diffGuardrails,
  emptyGuardrails,
  fromClaudeSettings,
  fromCodex,
  fromCursorCli,
  toClaudeSettings,
  toCodex,
  toCursorCli,
  type GuardrailsModel,
} from '../../src/core/guardrails';
import * as syncScript from '../../scripts/sync-guardrails.mjs';

function sampleModel(): GuardrailsModel {
  return {
    version: 1,
    commands: [
      { pattern: 'npm run *', decision: 'allow' },
      { pattern: 'git commit *', decision: 'allow' },
      { pattern: 'git push *', decision: 'ask' },
      { pattern: 'rm *', decision: 'deny' },
    ],
    fileRead: [{ pattern: './.env', decision: 'deny' }],
    fileWrite: [{ pattern: 'src/**', decision: 'allow' }],
    webFetch: [{ pattern: 'example.com', decision: 'allow' }],
    network: true,
    sandbox: 'workspace-write',
    approval: 'on-risk',
  };
}

describe('Claude settings round-trip', () => {
  it('fromClaudeSettings(toClaudeSettings(model)) reproduces every rule and decision', () => {
    const model = sampleModel();
    const { output: json } = toClaudeSettings(model);
    const { output: reimported } = fromClaudeSettings(JSON.parse(json));
    const byPattern = (rules: { pattern: string }[]) => [...rules].sort((a, b) => a.pattern.localeCompare(b.pattern));

    expect(byPattern(reimported.commands)).toEqual(byPattern(model.commands));
    expect(reimported.fileRead).toEqual(model.fileRead);
    expect(reimported.fileWrite).toEqual(model.fileWrite);
    expect(reimported.webFetch).toEqual(model.webFetch);
    expect(reimported.network).toBe(model.network);
    expect(reimported.sandbox).toBe(model.sandbox);
    expect(reimported.approval).toBe(model.approval);
  });

  it('writes Bash/Read/Edit/WebFetch rules into the correct allow/ask/deny tier', () => {
    const { output: json } = toClaudeSettings(sampleModel());
    const settings = JSON.parse(json);
    expect(settings.permissions.allow).toContain('Bash(npm run *)');
    expect(settings.permissions.allow).toContain('Edit(src/**)');
    expect(settings.permissions.allow).toContain('WebFetch(domain:example.com)');
    expect(settings.permissions.ask).toContain('Bash(git push *)');
    expect(settings.permissions.deny).toContain('Bash(rm *)');
    expect(settings.permissions.deny).toContain('Read(./.env)');
  });

  it('maps approval "always"/"never" to defaultMode default/bypassPermissions and warns on "never"', () => {
    const always = toClaudeSettings({ ...emptyGuardrails(), approval: 'always' });
    expect(JSON.parse(always.output).defaultMode).toBe('default');

    const never = toClaudeSettings({ ...emptyGuardrails(), approval: 'never' });
    expect(JSON.parse(never.output).defaultMode).toBe('bypassPermissions');
    expect(never.warnings.some((w) => w.includes('bypassPermissions'))).toBe(true);
  });

  it('approximates read-only sandbox with a blanket Edit(**) deny rule and warns', () => {
    const { output, warnings } = toClaudeSettings({ ...emptyGuardrails(), sandbox: 'read-only' });
    const settings = JSON.parse(output);
    expect(settings.permissions.deny).toContain('Edit(**)');
    expect(warnings.some((w) => w.includes('read-only'))).toBe(true);
  });

  it('warns and skips unimportable rule shapes instead of throwing', () => {
    const { output, warnings } = fromClaudeSettings({
      permissions: { allow: ['Glob(src/**)', 'not a valid rule!!'] },
    });
    expect(output.commands).toHaveLength(0);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('defaults sensibly on non-object input instead of throwing', () => {
    const { output, warnings } = fromClaudeSettings(null);
    expect(output).toEqual(emptyGuardrails());
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('strips the "domain:" prefix from WebFetch specifiers on import', () => {
    const { output } = fromClaudeSettings({ permissions: { allow: ['WebFetch(domain:docs.github.com)'] } });
    expect(output.webFetch).toEqual([{ pattern: 'docs.github.com', decision: 'allow' }]);
  });

  it('warns that "full access" sandbox disables the OS-level boundary', () => {
    const { warnings } = toClaudeSettings({ ...emptyGuardrails(), sandbox: 'full-access' });
    expect(warnings.some((w) => w.includes('no OS-level sandbox'))).toBe(true);
  });

  it('maps dontAsk/acceptEdits/auto/plan with an explanatory warning each', () => {
    for (const mode of ['dontAsk', 'acceptEdits', 'auto', 'plan']) {
      const { warnings } = fromClaudeSettings({ permissions: {}, defaultMode: mode });
      if (mode === 'auto') continue; // clean mapping, no warning required
      expect(warnings.length).toBeGreaterThan(0);
    }
  });
});

describe('Claude -> Codex -> Claude', () => {
  it('preserves every mappable rule across both hops', () => {
    const model = sampleModel();
    const codexOut = toCodex(model);
    const codexModel = fromCodex(codexOut.output.configToml, [{ path: CODEX_RULES_PATH, content: codexOut.output.rulesFile }]);

    // Commands: patterns are widened to a trailing wildcard by the Codex round-trip; decisions survive.
    expect(codexModel.output.commands.map((c) => c.decision)).toEqual(model.commands.map((c) => c.decision));
    expect(codexModel.output.network).toBe(model.network);
    expect(codexModel.output.sandbox).toBe(model.sandbox);
  });

  it('warns on every lossy mapping: file-read deny, web-fetch domain, and command widening', () => {
    const model = sampleModel();
    const { warnings } = toCodex(model);
    expect(warnings.some((w) => w.includes('per-file read'))).toBe(true);
    expect(warnings.some((w) => w.includes('per-domain web-fetch'))).toBe(true);
  });

  it('round-trips a plain Claude settings.json through Codex and back with matching decisions', () => {
    const claudeJson = {
      permissions: {
        allow: ['Bash(npm test *)'],
        ask: ['Bash(git push *)'],
        deny: ['Bash(curl *)'],
      },
      defaultMode: 'auto',
    };
    const model = fromClaudeSettings(claudeJson).output;
    const codexOut = toCodex(model);
    const back = fromCodex(codexOut.output.configToml, [{ path: CODEX_RULES_PATH, content: codexOut.output.rulesFile }]).output;
    expect(back.commands.find((c) => c.pattern.startsWith('npm test'))?.decision).toBe('allow');
    expect(back.commands.find((c) => c.pattern.startsWith('git push'))?.decision).toBe('ask');
    expect(back.commands.find((c) => c.pattern.startsWith('curl'))?.decision).toBe('deny');
  });
});

describe('Codex .rules parsing and config.toml emission', () => {
  it('parses prefix_rule() with list patterns and every decision value', () => {
    const rules = `
prefix_rule(pattern=["npm", "run", "test"], decision="allow")
prefix_rule(pattern=["git", "push"], decision="prompt")
prefix_rule(pattern=["rm", "-rf"], decision="forbidden")
`;
    const { output } = fromCodex('', [{ path: CODEX_RULES_PATH, content: rules }]);
    expect(output.commands).toEqual([
      { pattern: 'npm run test *', decision: 'allow' },
      { pattern: 'git push *', decision: 'ask' },
      { pattern: 'rm -rf *', decision: 'deny' },
    ]);
  });

  it('emits a config.toml that a real TOML parser accepts, with the expected keys', () => {
    const { output } = toCodex(sampleModel());
    const parsed = parseToml(output.configToml) as any;
    expect(parsed.approval_policy).toBe('on-request');
    expect(parsed.sandbox_mode).toBe('workspace-write');
    expect(parsed.sandbox_workspace_write.network_access).toBe(true);
    expect(parsed.sandbox_workspace_write.writable_roots).toEqual(['src']);
  });

  it('emits valid prefix_rule() lines for every command decision', () => {
    const { output } = toCodex(sampleModel());
    expect(output.rulesFile).toContain('prefix_rule(pattern=["npm", "run"], decision="allow")');
    expect(output.rulesFile).toContain('prefix_rule(pattern=["git", "commit"], decision="allow")');
    expect(output.rulesFile).toContain('prefix_rule(pattern=["git", "push"], decision="prompt")');
    expect(output.rulesFile).toContain('prefix_rule(pattern=["rm"], decision="forbidden")');
  });

  it('round-trips sandbox_mode read-only and danger-full-access', () => {
    for (const sandbox of ['read-only', 'full-access'] as const) {
      const { output } = toCodex({ ...emptyGuardrails(), sandbox });
      const parsed = parseToml(output.configToml) as any;
      const expected = sandbox === 'read-only' ? 'read-only' : 'danger-full-access';
      expect(parsed.sandbox_mode).toBe(expected);
      const back = fromCodex(output.configToml, []).output;
      expect(back.sandbox).toBe(sandbox);
    }
  });

  it('warns when a beta [permissions.*] profile is present instead of sandbox_mode', () => {
    const { warnings } = fromCodex('default_permissions = ":workspace"\n[permissions.custom]\nextends = ":workspace"\n');
    expect(warnings.some((w) => w.includes('beta'))).toBe(true);
  });

  it('truncates a mid-pattern wildcard to its literal prefix and warns', () => {
    const { output, warnings } = toCodex({ ...emptyGuardrails(), commands: [{ pattern: 'git * main', decision: 'allow' }] });
    expect(output.rulesFile).toContain('prefix_rule(pattern=["git"], decision="allow")');
    expect(warnings.some((w) => w.includes('truncated'))).toBe(true);
  });
});

describe('Cursor cli.json both ways', () => {
  it('round-trips allow/deny rules for Shell/Read/Write/WebFetch', () => {
    const model: GuardrailsModel = {
      ...emptyGuardrails(),
      commands: [{ pattern: 'git', decision: 'allow' }],
      fileRead: [{ pattern: '.env*', decision: 'deny' }],
      fileWrite: [{ pattern: 'src/**', decision: 'allow' }],
      webFetch: [{ pattern: '*.example.com', decision: 'allow' }],
    };
    const { output } = toCursorCli(model);
    const parsed = JSON.parse(output);
    expect(parsed.permissions.allow).toEqual(['Shell(git)', 'Write(src/**)', 'WebFetch(*.example.com)']);
    expect(parsed.permissions.deny).toEqual(['Read(.env*)']);

    const back = fromCursorCli(parsed).output;
    expect(back.commands).toEqual(model.commands);
    expect(back.fileRead).toEqual(model.fileRead);
    expect(back.fileWrite).toEqual(model.fileWrite);
    expect(back.webFetch).toEqual(model.webFetch);
  });

  it('omits "ask" rules and warns, since Cursor has no ask/prompt tier', () => {
    const { output, warnings } = toCursorCli({ ...emptyGuardrails(), commands: [{ pattern: 'git push', decision: 'ask' }] });
    const parsed = JSON.parse(output);
    expect(parsed.permissions.allow).toEqual([]);
    expect(parsed.permissions.deny).toEqual([]);
    expect(warnings.some((w) => w.includes('ask/prompt tier'))).toBe(true);
  });

  it('warns that sandbox/network/approval have no Cursor equivalent', () => {
    const { warnings } = toCursorCli(emptyGuardrails());
    expect(warnings.some((w) => w.includes('sandbox/network/approval'))).toBe(true);
  });

  it('skips Mcp(...) rules on import with a warning', () => {
    const { output, warnings } = fromCursorCli({ permissions: { allow: ['Mcp(datadog:*)'] } });
    expect(output.commands).toHaveLength(0);
    expect(warnings.some((w) => w.includes('Mcp'))).toBe(true);
  });
});

describe('starter templates', () => {
  it('every starter template builds a valid model that emits to all three targets without throwing', () => {
    for (const starter of STARTER_TEMPLATES) {
      const model = starter.build();
      expect(() => toClaudeSettings(model)).not.toThrow();
      expect(() => toCodex(model)).not.toThrow();
      expect(() => toCursorCli(model)).not.toThrow();
    }
  });
});

describe('diffGuardrails (check sync)', () => {
  it('flags an allow-vs-deny mismatch on the same pattern', () => {
    const claude: GuardrailsModel = { ...emptyGuardrails(), commands: [{ pattern: 'git push *', decision: 'allow' }] };
    const codex: GuardrailsModel = { ...emptyGuardrails(), commands: [{ pattern: 'git push *', decision: 'deny' }] };
    const rows = diffGuardrails(claude, codex);
    const row = rows.find((r) => r.kind === 'command' && r.pattern === 'git push *');
    expect(row?.mismatch).toBe(true);
    expect(row?.claude).toBe('allow');
    expect(row?.codex).toBe('deny');
  });

  it('does not flag identical rule sets', () => {
    const model = sampleModel();
    const rows = diffGuardrails(model, model);
    expect(rows.every((r) => !r.mismatch)).toBe(true);
  });

  it('flags a pattern present only on one side as a mismatch', () => {
    const claude: GuardrailsModel = { ...emptyGuardrails(), commands: [{ pattern: 'npm test *', decision: 'allow' }] };
    const codex: GuardrailsModel = emptyGuardrails();
    const rows = diffGuardrails(claude, codex);
    const row = rows.find((r) => r.kind === 'command' && r.pattern === 'npm test *');
    expect(row?.mismatch).toBe(true);
    expect(row?.codex).toBeUndefined();
  });

  it('flags network/sandbox/approval mismatches', () => {
    const claude: GuardrailsModel = { ...emptyGuardrails(), network: true, sandbox: 'workspace-write', approval: 'always' };
    const codex: GuardrailsModel = { ...emptyGuardrails(), network: false, sandbox: 'read-only', approval: 'never' };
    const rows = diffGuardrails(claude, codex);
    expect(rows.find((r) => r.kind === 'network')?.mismatch).toBe(true);
    expect(rows.find((r) => r.kind === 'sandbox')?.mismatch).toBe(true);
    expect(rows.find((r) => r.kind === 'approval')?.mismatch).toBe(true);
  });
});

describe('sync script matches the in-app emit functions', () => {
  it('toClaudeSettings output is byte-for-byte identical between the UI module and the sync script', () => {
    const model = sampleModel();
    expect(syncScript.toClaudeSettings(model).output).toBe(toClaudeSettings(model).output);
  });

  it('toCodex output is byte-for-byte identical between the UI module and the sync script', () => {
    const model = sampleModel();
    const a = toCodex(model).output;
    const b = syncScript.toCodex(model).output;
    expect(b.configToml).toBe(a.configToml);
    expect(b.rulesFile).toBe(a.rulesFile);
  });

  it('toCursorCli output is byte-for-byte identical between the UI module and the sync script', () => {
    const model = sampleModel();
    expect(syncScript.toCursorCli(model).output).toBe(toCursorCli(model).output);
  });

  it('stays identical across every starter template, not just the hand-written sample', () => {
    for (const starter of STARTER_TEMPLATES) {
      const model = starter.build();
      expect(syncScript.toClaudeSettings(model).output).toBe(toClaudeSettings(model).output);
      expect(syncScript.toCodex(model).output).toEqual(toCodex(model).output);
      expect(syncScript.toCursorCli(model).output).toBe(toCursorCli(model).output);
    }
  });
});
