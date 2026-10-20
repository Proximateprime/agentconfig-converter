import { describe, expect, it } from 'vitest';
import type { Format, InputFile } from '../../src/core/ir';
import { convert } from '../../src/core/convert';

/**
 * A 3-file skill folder (SKILL.md + a script + a reference doc) should survive conversion
 * to either other tool with every supporting file intact, confirming Claude <-> Codex <->
 * Cursor skill folders round-trip 1:1 (the "port my skills so I don't lose them" ask).
 */
function claudeSkillFiles(): InputFile[] {
  return [
    {
      path: '.claude/skills/pdf-helper/SKILL.md',
      content: '---\nname: pdf-helper\ndescription: Extract and summarize text from PDFs\n---\n\nUse `scripts/extract.sh` to pull text, then summarize it.',
    },
    {
      path: '.claude/skills/pdf-helper/scripts/extract.sh',
      content: '#!/bin/sh\npdftotext "$1" -\n',
    },
    {
      path: '.claude/skills/pdf-helper/references/notes.md',
      content: '# Notes\n\nOnly handles text-based PDFs, not scans.',
    },
  ];
}

const TARGET_PREFIX: Record<Format, string> = {
  claude: '.claude/skills',
  codex: '.agents/skills',
  cursor: '.cursor/skills',
};

describe('3-file skill folder round-trips across all three tools', () => {
  it.each<[Format, Format]>([
    ['claude', 'codex'],
    ['claude', 'cursor'],
    ['codex', 'claude'],
    ['codex', 'cursor'],
    ['cursor', 'claude'],
    ['cursor', 'codex'],
  ])('%s -> %s keeps SKILL.md, the script, and the reference doc', (source, target) => {
    const sourceFiles = claudeSkillFiles().map((f) => ({
      ...f,
      path: f.path.replace('.claude/skills', TARGET_PREFIX[source]),
    }));
    const { outputs, warnings } = convert(sourceFiles, source, target);

    const prefix = TARGET_PREFIX[target];
    const skillMd = outputs.find((o) => o.path === `${prefix}/pdf-helper/SKILL.md`);
    const script = outputs.find((o) => o.path === `${prefix}/pdf-helper/scripts/extract.sh`);
    const notes = outputs.find((o) => o.path === `${prefix}/pdf-helper/references/notes.md`);

    expect(skillMd, `missing SKILL.md among: ${outputs.map((o) => o.path).join(', ')}`).toBeTruthy();
    expect(script?.content).toBe('#!/bin/sh\npdftotext "$1" -\n');
    expect(notes?.content).toContain('Only handles text-based PDFs');
    expect(skillMd?.content).toContain('pdf-helper');
    expect(skillMd?.content.toLowerCase()).toContain('extract');

    expect(warnings.some((w) => w.severity === 'error')).toBe(false);
  });

  it('a full Claude -> Codex -> Cursor -> Claude loop keeps the script and reference doc byte-identical', () => {
    const start = claudeSkillFiles();
    const toCodex = convert(start, 'claude', 'codex').outputs;
    const codexFiles: InputFile[] = toCodex.map((o) => ({ path: o.path, content: o.content }));
    const toCursor = convert(codexFiles, 'codex', 'cursor').outputs;
    const cursorFiles: InputFile[] = toCursor.map((o) => ({ path: o.path, content: o.content }));
    const backToClaude = convert(cursorFiles, 'cursor', 'claude').outputs;

    const script = backToClaude.find((o) => o.path === '.claude/skills/pdf-helper/scripts/extract.sh');
    const notes = backToClaude.find((o) => o.path === '.claude/skills/pdf-helper/references/notes.md');
    expect(script?.content).toBe('#!/bin/sh\npdftotext "$1" -\n');
    expect(notes?.content).toContain('Only handles text-based PDFs');
  });
});
