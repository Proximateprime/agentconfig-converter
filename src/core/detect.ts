import type { Format, InputFile } from './ir';

/**
 * Auto-detects the source ecosystem from a set of input file paths.
 * Returns the format with the most matching signals, or undefined if
 * nothing recognizable was found (caller should fall back to manual choice).
 */
export function detectFormat(files: InputFile[]): Format | undefined {
  const scores: Record<Format, number> = { claude: 0, codex: 0, cursor: 0 };

  for (const f of files) {
    const p = normalize(f.path);

    if (p === 'claude.md' || p.endsWith('/claude.md') || p === 'claude.local.md' || p.endsWith('/claude.local.md')) {
      scores.claude += 2;
    }
    if (p.startsWith('.claude/')) {
      scores.claude += 2;
    }
    if (p === 'agents.md' || p.endsWith('/agents.md') || p === 'agents.override.md' || p.endsWith('/agents.override.md')) {
      scores.codex += 2;
    }
    if (p.startsWith('.agents/')) {
      scores.codex += 2;
    }
    if (p === '.cursorrules') {
      scores.cursor += 2;
    }
    if (p.startsWith('.cursor/')) {
      scores.cursor += 2;
    }
  }

  let best: Format | undefined;
  let bestScore = 0;
  for (const fmt of Object.keys(scores) as Format[]) {
    if (scores[fmt] > bestScore) {
      bestScore = scores[fmt];
      best = fmt;
    }
  }
  return bestScore > 0 ? best : undefined;
}

function normalize(path: string): string {
  return path.replace(/^\.?\//, '').toLowerCase();
}
