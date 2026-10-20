import { describe, expect, it } from 'vitest';
import { convert } from '../../src/core/convert';
import type { InputFile } from '../../src/core/ir';

function find(outputs: { path: string; content: string }[], path: string) {
  const f = outputs.find((o) => o.path === path);
  if (!f) throw new Error(`Expected output file ${path} not found among: ${outputs.map((o) => o.path).join(', ')}`);
  return f;
}

describe('convert: Cursor -> Claude -> Cursor round-trip', () => {
  const cursorFiles: InputFile[] = [
    { path: '.cursor/rules/general.mdc', content: '---\nalwaysApply: true\n---\n\nAlways-on body' },
    {
      path: '.cursor/rules/react.mdc',
      content: '---\ndescription: React rules\nglobs: src/**/*.tsx,src/**/*.jsx\nalwaysApply: false\n---\n\nReact body',
    },
  ];

  it('preserves alwaysApply, globs, and description through Cursor -> Claude -> Cursor', () => {
    const toClaude = convert(cursorFiles, 'cursor', 'claude');
    const claudeOutputs = toClaude.outputs;

    const backToCursor = convert(
      claudeOutputs.map((o) => ({ path: o.path, content: o.content })),
      'claude',
      'cursor'
    );
    const outputs = backToCursor.outputs;

    const always = outputs.find((o) => o.content.includes('Always-on body'));
    expect(always?.content).toMatch(/alwaysApply: true/);

    const reactRule = outputs.find((o) => o.content.includes('React body'));
    expect(reactRule?.content).toMatch(/globs: src\/\*\*\/\*\.tsx,src\/\*\*\/\*\.jsx/);
    expect(reactRule?.content).toMatch(/description: React rules/);
    expect(reactRule?.content).toMatch(/alwaysApply: false/);
  });
});

describe('convert: Claude -> Cursor', () => {
  it('converts a manual Cursor-originated rule into a Claude skill with disable-model-invocation', () => {
    const files: InputFile[] = [{ path: '.cursor/rules/manual.mdc', content: 'Manual-only body, no frontmatter' }];
    const { outputs, warnings } = convert(files, 'cursor', 'claude');
    const skill = outputs.find((o) => o.path.includes('.claude/skills/'));
    expect(skill?.content).toMatch(/disable-model-invocation: true/);
    expect(warnings.some((w) => w.message.includes('manual Cursor rule'))).toBe(true);
  });

  it('converts an intelligent Cursor rule into a Codex skill by default', () => {
    const files: InputFile[] = [{ path: '.cursor/rules/db.mdc', content: '---\ndescription: DB guidance\n---\n\nBody' }];
    const { outputs } = convert(files, 'cursor', 'codex');
    expect(outputs.some((o) => o.path === '.agents/skills/db-guidance/SKILL.md' || o.path.startsWith('.agents/skills/'))).toBe(
      true
    );
  });

  it('puts intelligent Cursor rules into AGENTS.md when the option is enabled', () => {
    const files: InputFile[] = [{ path: '.cursor/rules/db.mdc', content: '---\ndescription: DB guidance\n---\n\nSchema body' }];
    const { outputs } = convert(files, 'cursor', 'codex', { intelligentRulesAsAgentsMdSections: true });
    const agentsMd = find(outputs, 'AGENTS.md');
    expect(agentsMd.content).toContain('Schema body');
    expect(outputs.some((o) => o.path.startsWith('.agents/skills/'))).toBe(false);
  });

  it('avoids filename collisions by slugging duplicate titles', () => {
    const filesSameTitle: InputFile[] = [
      { path: '.cursor/rules/testing.mdc', content: '---\nalwaysApply: true\n---\n\nFirst' },
      { path: '.cursor/rules/Testing.mdc', content: '---\nalwaysApply: true\n---\n\nSecond' },
    ];
    const { outputs } = convert(filesSameTitle, 'cursor', 'claude');
    const paths = outputs.map((o) => o.path).sort();
    expect(paths).toEqual(['.claude/rules/testing-2.md', '.claude/rules/testing.md']);
  });
});

describe('convert: settings and guardrails', () => {
  const files: InputFile[] = [
    { path: 'CLAUDE.md', content: 'Instructions' },
    { path: '.claude/settings.json', content: JSON.stringify({ permissions: { deny: ['Bash(rm -rf *)'] } }) },
  ];

  it('emits an error-severity warning listing settings keys for targets with no equivalent', () => {
    const { warnings } = convert(files, 'claude', 'codex');
    const settingsWarning = warnings.find((w) => w.severity === 'error');
    expect(settingsWarning?.message).toContain('permissions');
  });

  it('adds an advisory Guardrails section to AGENTS.md by default', () => {
    const { outputs } = convert(files, 'claude', 'codex');
    const agentsMd = find(outputs, 'AGENTS.md');
    expect(agentsMd.content).toContain('Guardrails');
    expect(agentsMd.content).toContain('Bash(rm -rf *)');
  });

  it('skips the Guardrails section when emitGuardrails is disabled', () => {
    const { outputs } = convert(files, 'claude', 'codex', { emitGuardrails: false });
    const agentsMd = find(outputs, 'AGENTS.md');
    expect(agentsMd.content).not.toContain('Guardrails');
  });
});

describe('convert: AGENTS.md size warning', () => {
  it('warns when the emitted AGENTS.md exceeds the 32 KiB default limit', () => {
    const bigBody = 'x'.repeat(40000);
    const files: InputFile[] = [{ path: 'CLAUDE.md', content: bigBody }];
    const { warnings } = convert(files, 'claude', 'codex');
    expect(warnings.some((w) => w.message.includes('32 KiB'))).toBe(true);
  });

  it('does not warn when AGENTS.md is comfortably under the limit', () => {
    const files: InputFile[] = [{ path: 'CLAUDE.md', content: 'Short instructions.' }];
    const { warnings } = convert(files, 'claude', 'codex');
    expect(warnings.some((w) => w.message.includes('32 KiB'))).toBe(false);
  });
});

describe('convert: skill name normalization', () => {
  it('normalizes a skill name with spaces/caps into lowercase-hyphen form across all targets', () => {
    const files: InputFile[] = [
      { path: '.claude/skills/PDF Helper/SKILL.md', content: '---\nname: "PDF Helper"\ndescription: desc\n---\n\nBody' },
    ];
    const toCodex = convert(files, 'claude', 'codex').outputs;
    const toCursor = convert(files, 'claude', 'cursor').outputs;
    expect(toCodex.some((o) => o.path === '.agents/skills/pdf-helper/SKILL.md')).toBe(true);
    expect(toCursor.some((o) => o.path === '.cursor/skills/pdf-helper/SKILL.md')).toBe(true);
  });
});

describe('convert: imports inlined for non-Claude targets', () => {
  const files: InputFile[] = [
    { path: 'CLAUDE.md', content: 'Intro\n\n@shared/style.md\n\nOutro' },
    { path: 'shared/style.md', content: 'SHARED STYLE CONTENT' },
  ];

  it('inlines the import for a Cursor target', () => {
    const { outputs } = convert(files, 'claude', 'cursor');
    const rule = outputs.find((o) => o.content.includes('SHARED STYLE CONTENT'));
    expect(rule).toBeDefined();
  });

  it('leaves the @import untouched for a Claude target (native support)', () => {
    const { outputs } = convert(files, 'claude', 'claude');
    const rule = find(outputs, '.claude/rules/project-instructions.md');
    expect(rule.content).toContain('@shared/style.md');
    expect(rule.content).not.toContain('SHARED STYLE CONTENT');
  });
});

describe('convert: Codex nested AGENTS.md option', () => {
  it('emits a nested dir/AGENTS.md when all globs for a rule are dir/**-style and the option is enabled', () => {
    const files: InputFile[] = [
      { path: '.cursor/rules/frontend.mdc', content: '---\nglobs: frontend/**\nalwaysApply: false\n---\n\nFrontend rules' },
    ];
    const { outputs } = convert(files, 'cursor', 'codex', { nestedDocsForDirGlobs: true });
    const nested = find(outputs, 'frontend/AGENTS.md');
    expect(nested.content).toContain('Frontend rules');
  });
});

describe('convert: Claude <-> AGENTS.md bridge', () => {
  it('emits CLAUDE.md with an @AGENTS.md import instead of copying when bridging is enabled', () => {
    const files: InputFile[] = [{ path: 'AGENTS.md', content: 'Root Codex instructions' }];
    const { outputs } = convert(files, 'codex', 'claude', { bridgeClaudeToAgentsMd: true });
    const claudeMd = find(outputs, 'CLAUDE.md');
    expect(claudeMd.content.trim()).toBe('@AGENTS.md');
    const agentsMd = find(outputs, 'AGENTS.md');
    expect(agentsMd.content).toBe('Root Codex instructions');
  });
});
