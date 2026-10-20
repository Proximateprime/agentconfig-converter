import type { Format, InputFile } from '../core/ir';

// Two extra patterns per example: a bare `**/*` only matches non-dot path segments
// (tinyglobby, like most glob libs, treats a leading dot as hidden unless the pattern
// itself starts with a dot), so `.*/**/*` and `.*` patterns are needed to pick up
// .claude/.cursor/.agents directories and any top-level dotfiles.
const claudeFiles = {
  ...(import.meta.glob('../../fixtures/claude-example/**/*', { eager: true, query: '?raw', import: 'default' }) as Record<
    string,
    string
  >),
  ...(import.meta.glob('../../fixtures/claude-example/.*/**/*', {
    eager: true,
    query: '?raw',
    import: 'default',
  }) as Record<string, string>),
  ...(import.meta.glob('../../fixtures/claude-example/.*', { eager: true, query: '?raw', import: 'default' }) as Record<
    string,
    string
  >),
};
const codexFiles = {
  ...(import.meta.glob('../../fixtures/codex-example/**/*', { eager: true, query: '?raw', import: 'default' }) as Record<
    string,
    string
  >),
  ...(import.meta.glob('../../fixtures/codex-example/.*/**/*', {
    eager: true,
    query: '?raw',
    import: 'default',
  }) as Record<string, string>),
  ...(import.meta.glob('../../fixtures/codex-example/.*', { eager: true, query: '?raw', import: 'default' }) as Record<
    string,
    string
  >),
};
const cursorFiles = {
  ...(import.meta.glob('../../fixtures/cursor-example/**/*', { eager: true, query: '?raw', import: 'default' }) as Record<
    string,
    string
  >),
  ...(import.meta.glob('../../fixtures/cursor-example/.*/**/*', {
    eager: true,
    query: '?raw',
    import: 'default',
  }) as Record<string, string>),
  ...(import.meta.glob('../../fixtures/cursor-example/.*', { eager: true, query: '?raw', import: 'default' }) as Record<
    string,
    string
  >),
};

function toInputFiles(glob: Record<string, string>, prefix: string): InputFile[] {
  return Object.entries(glob)
    .map(([path, content]) => ({ path: path.replace(prefix, ''), content }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function getExample(format: Format): InputFile[] {
  switch (format) {
    case 'claude':
      return toInputFiles(claudeFiles, '../../fixtures/claude-example/');
    case 'codex':
      return toInputFiles(codexFiles, '../../fixtures/codex-example/');
    case 'cursor':
      return toInputFiles(cursorFiles, '../../fixtures/cursor-example/');
  }
}
