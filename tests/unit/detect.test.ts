import { describe, expect, it } from 'vitest';
import { detectFormat } from '../../src/core/detect';

describe('detectFormat', () => {
  it('detects Claude from CLAUDE.md and .claude/**', () => {
    expect(detectFormat([{ path: 'CLAUDE.md', content: '' }])).toBe('claude');
    expect(detectFormat([{ path: '.claude/rules/x.md', content: '' }])).toBe('claude');
  });

  it('detects Codex from AGENTS.md and .agents/**', () => {
    expect(detectFormat([{ path: 'AGENTS.md', content: '' }])).toBe('codex');
    expect(detectFormat([{ path: '.agents/skills/x/SKILL.md', content: '' }])).toBe('codex');
  });

  it('detects Cursor from .cursorrules and .cursor/**', () => {
    expect(detectFormat([{ path: '.cursorrules', content: '' }])).toBe('cursor');
    expect(detectFormat([{ path: '.cursor/rules/x.mdc', content: '' }])).toBe('cursor');
  });

  it('returns undefined when nothing is recognizable', () => {
    expect(detectFormat([{ path: 'README.md', content: '' }])).toBeUndefined();
  });

  it('picks the format with the strongest signal when files are mixed', () => {
    const files = [
      { path: 'README.md', content: '' },
      { path: '.cursor/rules/a.mdc', content: '' },
      { path: '.cursor/rules/b.mdc', content: '' },
      { path: 'AGENTS.md', content: '' },
    ];
    expect(detectFormat(files)).toBe('cursor');
  });
});
