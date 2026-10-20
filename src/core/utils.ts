/** Shared helpers used by parsers and emitters across all three ecosystems. */
import type { InputFile } from './ir';

export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

export function dirnameOf(path: string): string {
  const p = normalizePath(path);
  const idx = p.lastIndexOf('/');
  return idx === -1 ? '' : p.slice(0, idx);
}

export function basenameOf(path: string): string {
  const p = normalizePath(path);
  const idx = p.lastIndexOf('/');
  return idx === -1 ? p : p.slice(idx + 1);
}

export function joinPath(...parts: string[]): string {
  return parts
    .filter((p) => p !== '')
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .join('/');
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Converts arbitrary text into a lowercase-hyphen slug suitable for filenames/skill names. */
export function slugify(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'untitled';
}

/** Produces a slugger that appends -2, -3, ... on collisions within one conversion run. */
export function createSlugger(): (text: string) => string {
  const used = new Map<string, number>();
  return (text: string) => {
    const base = slugify(text);
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };
}

export function titleFromSlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export interface MarkdownSection {
  title: string;
  /** Heading level (2 for `##`), 0 for the preamble before the first heading. */
  level: number;
  body: string;
}

/** Splits markdown on top-level `##` headings. Content before the first heading is the preamble (title=''). */
export function splitMarkdownSections(markdown: string): MarkdownSection[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: MarkdownSection[] = [];
  let current: MarkdownSection = { title: '', level: 0, body: '' };
  const bodyLines: string[][] = [[]];

  for (const line of lines) {
    const m = line.match(/^(#{2,6})\s+(.*)$/);
    if (m) {
      current.body = bodyLines[bodyLines.length - 1].join('\n');
      sections.push(current);
      current = { title: m[2].trim(), level: m[1].length, body: '' };
      bodyLines.push([]);
    } else {
      bodyLines[bodyLines.length - 1].push(line);
    }
  }
  current.body = bodyLines[bodyLines.length - 1].join('\n');
  sections.push(current);

  return sections
    .map((s) => ({ ...s, body: s.body.replace(/^\n+/, '').replace(/\n+$/, '') }))
    .filter((s) => s.title !== '' || s.body !== '');
}

export interface AtImportMatch {
  raw: string;
  target: string;
  line: number;
}

/** Finds `@path` import tokens in body text, ignoring code fences and inline code spans. */
export function findAtImports(body: string): AtImportMatch[] {
  const results: AtImportMatch[] = [];
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;

  lines.forEach((line, lineIdx) => {
    const fenceToggles = (line.match(/```/g) || []).length;
    const wasInFence = inFence;
    if (fenceToggles % 2 === 1) inFence = !inFence;
    if (wasInFence) return;

    const masked = line.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
    const re = /@([\w.\-/]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked))) {
      if (/[./]/.test(m[1])) {
        results.push({ raw: m[0], target: m[1], line: lineIdx });
      }
    }
  });

  return results;
}

/** Tries to resolve an `@path` import target against a set of known input file paths. */
export function resolveImportTarget(
  target: string,
  sourcePath: string,
  knownPaths: string[]
): string | undefined {
  const cleanTarget = target.replace(/^\.\//, '');
  const dir = dirnameOf(sourcePath);
  const candidates = [cleanTarget, joinPath(dir, cleanTarget)].map(normalizePath);

  for (const candidate of candidates) {
    const hit = knownPaths.find((p) => normalizePath(p) === candidate);
    if (hit) return hit;
  }
  // Fall back to matching by basename only.
  const base = basenameOf(cleanTarget);
  const hit = knownPaths.find((p) => basenameOf(p) === base);
  return hit;
}

export interface InlineImportsResult {
  body: string;
  notes: { severity: 'info' | 'warn'; message: string }[];
}

/**
 * Inlines `@path` imports for non-Claude targets. Leaves the body untouched for the Claude
 * target, since Claude natively supports `@path` imports.
 */
export function inlineImportsForTarget(
  body: string,
  sourcePath: string,
  filesByPath: Map<string, string>,
  targetIsClaude: boolean
): InlineImportsResult {
  if (targetIsClaude) {
    return { body, notes: [] };
  }

  const imports = findAtImports(body);
  if (imports.length === 0) {
    return { body, notes: [] };
  }

  const notes: InlineImportsResult['notes'] = [];
  let result = body;
  const knownPaths = Array.from(filesByPath.keys());

  for (const imp of imports) {
    const resolved = resolveImportTarget(imp.target, sourcePath, knownPaths);
    if (resolved) {
      const content = filesByPath.get(resolved) ?? '';
      result = result.split(imp.raw).join(`\n\n<!-- inlined from ${resolved} -->\n\n${content}\n`);
      notes.push({ severity: 'info', message: `Inlined import "${imp.raw}" from ${resolved} into the output.` });
    } else {
      notes.push({
        severity: 'warn',
        message: `Could not resolve import "${imp.raw}" referenced in ${sourcePath}; left as literal text.`,
      });
    }
  }

  return { body: result, notes };
}

const CLAUDE_ONLY_BODY_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\$ARGUMENTS/, label: '$ARGUMENTS' },
  { re: /\$\d+/, label: '$0/$1 positional arguments' },
  { re: /\$\{CLAUDE_SKILL_DIR\}/, label: '${CLAUDE_SKILL_DIR}' },
  { re: /!`[^`]*`/, label: 'inline shell injection (!`cmd`)' },
];

/** Detects Claude-specific dynamic body features that won't work on other platforms. */
export function detectClaudeOnlyBodyFeatures(body: string): string[] {
  const found: string[] = [];
  for (const { re, label } of CLAUDE_ONLY_BODY_PATTERNS) {
    if (re.test(body)) found.push(label);
  }
  return found;
}

/** Normalizes a skill name to Cursor/Codex's required lowercase-hyphen form. */
export function normalizeSkillName(name: string): string {
  return slugify(name);
}

/** True if every glob in the list is a `dir/**`-style directory-scoped pattern. */
export function allGlobsAreDirStar(globs: string[]): string | undefined {
  if (globs.length === 0) return undefined;
  const dirs = new Set<string>();
  for (const g of globs) {
    const m = g.match(/^([^*]+)\/\*\*$/);
    if (!m) return undefined;
    dirs.add(m[1].replace(/\/$/, ''));
  }
  return dirs.size === 1 ? Array.from(dirs)[0] : undefined;
}

const APPLIES_TO_RE = /^_Applies to files matching:\s*`(.+)`_\s*$/;

export interface AgentsMdSection {
  title: string;
  body: string;
  globs?: string[];
}

/**
 * Parses an AGENTS.md-style document into sections, pulling out the
 * `_Applies to files matching: \`a,b\`_` marker line this converter emits
 * so a round-trip back through Codex recovers per-section globs.
 */
export function parseAgentsMdSections(markdown: string): AgentsMdSection[] {
  const raw = splitMarkdownSections(markdown);
  return raw.map((s) => {
    const lines = s.body.split('\n');
    const first = lines[0]?.trim() ?? '';
    const m = first.match(APPLIES_TO_RE);
    if (m) {
      const globs = m[1]
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
      const body = lines.slice(1).join('\n').replace(/^\n+/, '');
      return { title: s.title, body, globs };
    }
    return { title: s.title, body: s.body };
  });
}

export interface GroupedDir {
  /** First path segment under the prefix (the skill/command folder name). */
  name: string;
  rootPath: string;
  mainFile?: { path: string; content: string };
  otherFiles: { path: string; content: string }[];
}

/**
 * Groups flat input files living under `prefix/<name>/...` by `<name>`, separating
 * out the main file (e.g. SKILL.md) from supporting files (scripts/, references/, etc.).
 */
export function groupFilesUnderPrefix(files: InputFile[], prefix: string, mainFilename: string): GroupedDir[] {
  const normalizedPrefix = (prefix.endsWith('/') ? prefix : `${prefix}/`).toLowerCase();
  const groups = new Map<string, GroupedDir>();

  for (const f of files) {
    const p = normalizePath(f.path);
    if (!p.toLowerCase().startsWith(normalizedPrefix)) continue;
    const rest = p.slice(normalizedPrefix.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx === -1) continue;
    const name = rest.slice(0, slashIdx);
    const relPath = rest.slice(slashIdx + 1);
    const rootPath = normalizedPrefix + name;

    let g = groups.get(name);
    if (!g) {
      g = { name, rootPath, otherFiles: [] };
      groups.set(name, g);
    }
    if (relPath.toLowerCase() === mainFilename.toLowerCase()) {
      g.mainFile = { path: relPath, content: f.content };
    } else {
      g.otherFiles.push({ path: relPath, content: f.content });
    }
  }

  return Array.from(groups.values());
}

/** Folds a Claude-style `when_to_use` frontmatter field into the description, if present. */
export function foldWhenToUseIntoDescription(
  description: string,
  extra: Record<string, unknown>
): { description: string; whenToUseFolded: boolean } {
  const whenToUse = extra.when_to_use;
  if (typeof whenToUse === 'string' && whenToUse.trim()) {
    const combined = description.trim() ? `${description.trim()} ${whenToUse.trim()}` : whenToUse.trim();
    return { description: combined, whenToUseFolded: true };
  }
  return { description, whenToUseFolded: false };
}
