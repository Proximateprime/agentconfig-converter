import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../../src/core/ir';
import type { Warning } from '../../src/core/ir';
import { parseClaude } from '../../src/core/parsers/claude';
import { parseCodex } from '../../src/core/parsers/codex';
import { parseCursor } from '../../src/core/parsers/cursor';

describe('parseCursor', () => {
  it('parses alwaysApply: true as an always-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor(
      [{ path: '.cursor/rules/general.mdc', content: '---\nalwaysApply: true\n---\n\nAlways body' }],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.rules).toHaveLength(1);
    expect(ir.rules[0].scope).toBe('always');
    expect(ir.rules[0].body).toBe('Always body');
  });

  it('parses globs + alwaysApply:false as a globs-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor(
      [
        {
          path: '.cursor/rules/react.mdc',
          content: '---\ndescription: React rules\nglobs: src/**/*.tsx,src/**/*.jsx\nalwaysApply: false\n---\n\nBody',
        },
      ],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.rules[0].scope).toBe('globs');
    expect(ir.rules[0].globs).toEqual(['src/**/*.tsx', 'src/**/*.jsx']);
    expect(ir.rules[0].description).toBe('React rules');
  });

  it('parses description-only (no globs) as an intelligent-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor(
      [{ path: '.cursor/rules/db.mdc', content: '---\ndescription: DB guidance\n---\n\nBody' }],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.rules[0].scope).toBe('intelligent');
  });

  it('parses a rule with no frontmatter fields as manual-scope', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor([{ path: '.cursor/rules/manual.mdc', content: 'Just body, no frontmatter' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('manual');
  });

  it('skips .md files inside .cursor/rules/ with a warning, since Cursor itself ignores them', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor([{ path: '.cursor/rules/ignored.md', content: 'Should be ignored' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules).toHaveLength(0);
    expect(ir.skipped).toHaveLength(1);
    expect(warnings.some((w) => w.severity === 'warn' && w.message.includes('ignored.md'))).toBe(true);
  });

  it('parses legacy .cursorrules as an always-apply rule', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor([{ path: '.cursorrules', content: 'Legacy body' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('always');
    expect(ir.rules[0].body).toBe('Legacy body');
  });

  it('parses a Cursor skill, warning when the name does not match the folder', () => {
    const warnings: Warning[] = [];
    const ir = parseCursor(
      [{ path: '.cursor/skills/pdf-helper/SKILL.md', content: '---\nname: pdf_helper\ndescription: desc\n---\n\nBody' }],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.skills).toHaveLength(1);
    expect(warnings.some((w) => w.message.includes('does not match'))).toBe(true);
  });
});

describe('parseClaude', () => {
  it('parses root CLAUDE.md as an always-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude([{ path: 'CLAUDE.md', content: 'Instructions here' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('always');
    expect(ir.rules[0].body).toBe('Instructions here');
  });

  it('marks CLAUDE.local.md as personal and warns', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude([{ path: 'CLAUDE.local.md', content: 'Personal notes' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].personal).toBe(true);
    expect(warnings.some((w) => w.message.includes('personal'))).toBe(true);
  });

  it('parses .claude/rules/*.md with paths: as a globs-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude(
      [{ path: '.claude/rules/react.md', content: '---\npaths: "src/**/*.tsx, src/**/*.jsx"\n---\n\nBody' }],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.rules[0].scope).toBe('globs');
    expect(ir.rules[0].globs).toEqual(['src/**/*.tsx', 'src/**/*.jsx']);
  });

  it('parses .claude/rules/*.md without paths as an always-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude([{ path: '.claude/rules/general.md', content: 'Body' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('always');
  });

  it('resolves an @import when the target file is provided', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude(
      [
        { path: 'CLAUDE.md', content: 'Intro\n\n@shared/style.md\n\nMore text' },
        { path: 'shared/style.md', content: 'Shared style content' },
      ],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.imports).toHaveLength(1);
    expect(ir.imports[0].resolvedPath).toBe('shared/style.md');
    expect(warnings.some((w) => w.severity === 'info' && w.message.includes('resolved'))).toBe(true);
  });

  it('warns when an @import target is not provided', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude([{ path: 'CLAUDE.md', content: '@missing/file.md' }], DEFAULT_OPTIONS, warnings);
    expect(ir.imports[0].resolvedPath).toBeUndefined();
    expect(warnings.some((w) => w.severity === 'warn' && w.message.includes('no matching file'))).toBe(true);
  });

  it('ignores @ tokens inside code fences when scanning for imports', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude([{ path: 'CLAUDE.md', content: '```\n@not/a/real/import.md\n```' }], DEFAULT_OPTIONS, warnings);
    expect(ir.imports).toHaveLength(0);
  });

  it('keeps HTML comments but adds an info warning that Claude strips them', () => {
    const warnings: Warning[] = [];
    parseClaude([{ path: 'CLAUDE.md', content: '<!-- internal note -->\n\nBody' }], DEFAULT_OPTIONS, warnings);
    expect(warnings.some((w) => w.message.includes('HTML comments'))).toBe(true);
  });

  it('parses a nested CLAUDE.md as a globs-scope rule for its directory', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude([{ path: 'packages/api/CLAUDE.md', content: 'API-specific instructions' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('globs');
    expect(ir.rules[0].globs).toEqual(['packages/api/**']);
  });

  it('parses a skill and folds nothing when there is no when_to_use, dropping unknown fields into extraFrontmatter', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude(
      [{ path: '.claude/skills/pdf-helper/SKILL.md', content: '---\nname: pdf-helper\ndescription: desc\nallowed-tools: ["Bash"]\n---\n\nBody' }],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.skills[0].name).toBe('pdf-helper');
    expect(ir.skills[0].extraFrontmatter['allowed-tools']).toEqual(['Bash']);
  });

  it('parses .claude/settings.json into the settings bucket as parsed JSON', () => {
    const warnings: Warning[] = [];
    const ir = parseClaude(
      [{ path: '.claude/settings.json', content: '{"permissions": {"deny": ["Bash(rm -rf *)"]}}' }],
      DEFAULT_OPTIONS,
      warnings
    );
    expect(ir.settings).toHaveLength(1);
    expect((ir.settings[0].content as { permissions: { deny: string[] } }).permissions.deny).toEqual(['Bash(rm -rf *)']);
  });
});

describe('parseCodex', () => {
  it('parses root AGENTS.md as an always-scope rule', () => {
    const warnings: Warning[] = [];
    const ir = parseCodex([{ path: 'AGENTS.md', content: 'Project instructions' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('always');
  });

  it('extracts a glob-scoped section marked with "Applies to files matching"', () => {
    const warnings: Warning[] = [];
    const content = '# Root\n\nAlways text\n\n## TS rules\n\n_Applies to files matching: `src/**/*.ts`_\n\nBody text';
    const ir = parseCodex([{ path: 'AGENTS.md', content }], DEFAULT_OPTIONS, warnings);
    const globRule = ir.rules.find((r) => r.scope === 'globs');
    expect(globRule?.globs).toEqual(['src/**/*.ts']);
    expect(globRule?.body).toBe('Body text');
    const alwaysRule = ir.rules.find((r) => r.scope === 'always');
    expect(alwaysRule?.body).toContain('Always text');
  });

  it('parses nested dir/AGENTS.md as a globs-scope rule for that directory', () => {
    const warnings: Warning[] = [];
    const ir = parseCodex([{ path: 'frontend/AGENTS.md', content: 'Frontend rules' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].scope).toBe('globs');
    expect(ir.rules[0].globs).toEqual(['frontend/**']);
  });

  it('marks AGENTS.override.md rules as override and warns', () => {
    const warnings: Warning[] = [];
    const ir = parseCodex([{ path: 'AGENTS.override.md', content: 'Override text' }], DEFAULT_OPTIONS, warnings);
    expect(ir.rules[0].override).toBe(true);
    expect(warnings.some((w) => w.message.includes('override'))).toBe(true);
  });

  it('requires name/description on skills and warns when missing', () => {
    const warnings: Warning[] = [];
    const ir = parseCodex([{ path: '.agents/skills/foo/SKILL.md', content: 'Body with no frontmatter' }], DEFAULT_OPTIONS, warnings);
    expect(ir.skills[0].name).toBe('foo');
    expect(warnings.filter((w) => w.severity === 'warn')).toHaveLength(2);
  });
});
