import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface FrontmatterResult {
  /** Parsed frontmatter fields, or {} if there was none. */
  data: Record<string, unknown>;
  /** Body content after the frontmatter block (leading blank lines trimmed). */
  body: string;
  /** Whether a frontmatter block was actually present. */
  hadFrontmatter: boolean;
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/;

/**
 * Tolerant frontmatter parser: strips a UTF-8 BOM, normalizes CRLF -> LF,
 * and parses the YAML block between the first pair of `---` lines.
 * Falls back to an empty object (not a throw) when the YAML is malformed,
 * since hand-edited rule files are often slightly invalid.
 */
export function parseFrontmatter(raw: string): FrontmatterResult {
  let text = stripBom(raw);
  // Normalize line endings so the regex and downstream line-splitting are consistent.
  text = text.replace(/\r\n/g, '\n');

  const match = text.match(FRONTMATTER_RE);
  if (!match) {
    return { data: {}, body: text, hadFrontmatter: false };
  }

  const yamlBlock = match[1];
  const rest = text.slice(match[0].length);
  let data: Record<string, unknown> = {};
  try {
    const parsed = parseYaml(yamlBlock);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    data = {};
  }

  return { data, body: rest.replace(/^\n+/, ''), hadFrontmatter: true };
}

export function stripBom(text: string): string {
  if (text.charCodeAt(0) === 0xfeff) {
    return text.slice(1);
  }
  return text;
}

/**
 * Serializes frontmatter fields + body back into a `---`-delimited document.
 * Omits the block entirely if `data` has no own keys.
 */
export function stringifyFrontmatter(data: Record<string, unknown>, body: string): string {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  if (keys.length === 0) {
    return body;
  }
  const filtered: Record<string, unknown> = {};
  for (const k of keys) filtered[k] = data[k];
  const yamlText = stringifyYaml(filtered).trimEnd();
  const trimmedBody = body.replace(/^\n+/, '');
  return `---\n${yamlText}\n---\n\n${trimmedBody}`;
}

/**
 * Cursor's `globs` frontmatter field is a comma-separated string, but hand-written
 * files sometimes use a YAML list instead. Accept both; always emit the comma-string form.
 */
export function globsToList(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function listToGlobsString(globs: string[]): string {
  return globs.join(',');
}

/**
 * `.claude/rules/*.md` `paths:` field: YAML list OR comma-separated string.
 */
export function pathsToList(value: unknown): string[] {
  return globsToList(value);
}
