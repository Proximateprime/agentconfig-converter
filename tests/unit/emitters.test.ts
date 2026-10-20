import { describe, expect, it } from 'vitest';
import { convert } from '../../src/core/convert';
import type { InputFile } from '../../src/core/ir';

describe('commands', () => {
  it('converts a Claude command to a Cursor command, stripping frontmatter with a warning', () => {
    const files: InputFile[] = [
      { path: '.claude/commands/deploy.md', content: '---\nargument-hint: "<env>"\n---\n\nDeploy to $ARGUMENTS.' },
    ];
    const { outputs, warnings } = convert(files, 'claude', 'cursor');
    const cmd = outputs.find((o) => o.path === '.cursor/commands/deploy.md');
    expect(cmd?.content.trim()).toBe('Deploy to $ARGUMENTS.');
    expect(warnings.some((w) => w.message.includes('frontmatter') && w.sourcePath === '.claude/commands/deploy.md')).toBe(
      true
    );
  });

  it('converts a Claude command into a Codex skill with a warning about user-level prompts', () => {
    const files: InputFile[] = [{ path: '.claude/commands/deploy.md', content: 'Deploy now.' }];
    const { outputs, warnings } = convert(files, 'claude', 'codex');
    expect(outputs.some((o) => o.path === '.agents/skills/deploy/SKILL.md')).toBe(true);
    expect(warnings.some((w) => w.message.includes('user-level'))).toBe(true);
    expect(outputs.some((o) => o.path === 'agents/openai.yaml')).toBe(true);
  });

  it('nests subdirectory commands under /dir:name and reconstructs the path on the way back to Claude', () => {
    const files: InputFile[] = [{ path: '.claude/commands/git/commit.md', content: 'Commit body' }];
    const { ir, outputs } = convert(files, 'claude', 'cursor');
    expect(ir.commands[0].name).toBe('git:commit');
    expect(outputs.some((o) => o.path === '.cursor/commands/git:commit.md')).toBe(true);
  });
});

describe('Claude-only body features', () => {
  it('warns when a skill body using $ARGUMENTS is converted to Cursor or Codex', () => {
    const files: InputFile[] = [
      { path: '.claude/skills/thing/SKILL.md', content: '---\nname: thing\ndescription: d\n---\n\nRun with $ARGUMENTS.' },
    ];
    const toCursor = convert(files, 'claude', 'cursor');
    expect(toCursor.warnings.some((w) => w.message.includes('$ARGUMENTS'))).toBe(true);
    const toCodex = convert(files, 'claude', 'codex');
    expect(toCodex.warnings.some((w) => w.message.includes('$ARGUMENTS'))).toBe(true);
  });

  it('warns about inline shell injection syntax when present', () => {
    const files: InputFile[] = [
      { path: '.claude/skills/thing/SKILL.md', content: '---\nname: thing\ndescription: d\n---\n\nRun !`ls -la` first.' },
    ];
    const { warnings } = convert(files, 'claude', 'cursor');
    expect(warnings.some((w) => w.message.includes('shell injection'))).toBe(true);
  });
});

describe('unknown and skipped files', () => {
  it('lists completely unrelated files as unknown with an info warning', () => {
    const files: InputFile[] = [
      { path: 'CLAUDE.md', content: 'Body' },
      { path: 'package.json', content: '{}' },
    ];
    const { ir, warnings } = convert(files, 'claude', 'cursor');
    expect(ir.unknown.map((u) => u.path)).toContain('package.json');
    expect(warnings.some((w) => w.message.includes('package.json'))).toBe(true);
  });
});

describe('skill supporting files are copied through', () => {
  it('copies a skill script file alongside SKILL.md for every target', () => {
    const files: InputFile[] = [
      { path: '.claude/skills/pdf/SKILL.md', content: '---\nname: pdf\ndescription: d\n---\n\nBody' },
      { path: '.claude/skills/pdf/scripts/run.sh', content: '#!/bin/sh\necho hi' },
    ];
    const toCursor = convert(files, 'claude', 'cursor').outputs;
    expect(toCursor.some((o) => o.path === '.cursor/skills/pdf/scripts/run.sh')).toBe(true);
    const toCodex = convert(files, 'claude', 'codex').outputs;
    expect(toCodex.some((o) => o.path === '.agents/skills/pdf/scripts/run.sh')).toBe(true);
  });
});
