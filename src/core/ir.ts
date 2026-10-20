/**
 * Neutral intermediate representation (IR) that all three ecosystems
 * (Claude Code, OpenAI Codex, Cursor) are parsed into and emitted from.
 */

export type Format = 'claude' | 'codex' | 'cursor';

export type RuleScope = 'always' | 'globs' | 'intelligent' | 'manual';

export interface InputFile {
  /** Path relative to the root of the uploaded/pasted set, using forward slashes. */
  path: string;
  content: string;
}

export interface IRRule {
  id: string;
  title: string;
  body: string;
  scope: RuleScope;
  globs: string[];
  description?: string;
  /** True if this rule should disable automatic model invocation (Cursor "manual"). */
  manual?: boolean;
  sourcePath: string;
  /** Marks rules that came from a personal/local file (e.g. CLAUDE.local.md). */
  personal?: boolean;
  /** Marks rules that came from an override file (e.g. AGENTS.override.md). */
  override?: boolean;
}

export interface IRSkillFile {
  path: string;
  content: string | Uint8Array;
  binary?: boolean;
}

export interface IRSkill {
  name: string;
  description: string;
  body: string;
  /** Raw frontmatter flags that could not be mapped generically; kept for warnings. */
  extraFrontmatter: Record<string, unknown>;
  disableModelInvocation?: boolean;
  sourcePath: string;
  /** Supporting files (scripts/, references/, etc.) relative to the skill folder. */
  files: IRSkillFile[];
}

export interface IRCommand {
  name: string;
  body: string;
  extraFrontmatter: Record<string, unknown>;
  sourcePath: string;
}

export interface IRSettingsBlob {
  sourcePath: string;
  /** Parsed JSON content (or raw string if it couldn't be parsed). */
  content: unknown;
}

export interface IRImport {
  /** The raw import target as written (e.g. "AGENTS.md", "./shared/style.md"). */
  target: string;
  /** Resolved input file path if we found a matching file among the inputs. */
  resolvedPath?: string;
  sourcePath: string;
}

export interface IR {
  rules: IRRule[];
  skills: IRSkill[];
  commands: IRCommand[];
  settings: IRSettingsBlob[];
  imports: IRImport[];
  /** Files we recognized as belonging to the source format but didn't map to any bucket above. */
  skipped: { path: string; reason: string }[];
  /** Files we didn't recognize at all. */
  unknown: { path: string }[];
  sourceFormat: Format;
}

export type Severity = 'info' | 'warn' | 'error';

export interface Warning {
  severity: Severity;
  message: string;
  sourcePath?: string;
  targetPath?: string;
}

export interface OutputFile {
  path: string;
  content: string;
}

export interface ConvertOptions {
  /** Split CLAUDE.md/AGENTS.md top-level `##` sections into separate Cursor rules. Default false. */
  splitSections: boolean;
  /** Put Cursor "intelligent" (description-only) rules into AGENTS.md body instead of a skill. Default false. */
  intelligentRulesAsAgentsMdSections: boolean;
  /** Add a human-readable "Guardrails" section derived from permissions.deny. Default true. */
  emitGuardrails: boolean;
  /** When target is Claude and source is Codex, emit CLAUDE.md with `@AGENTS.md` import instead of copying content. Default false. */
  bridgeClaudeToAgentsMd: boolean;
  /** When a rule's globs are all `dir/**`-style, emit a nested dir/AGENTS.md or dir/CLAUDE.md instead of a heading/section. Default false. */
  nestedDocsForDirGlobs: boolean;
}

export const DEFAULT_OPTIONS: ConvertOptions = {
  splitSections: false,
  intelligentRulesAsAgentsMdSections: false,
  emitGuardrails: true,
  bridgeClaudeToAgentsMd: false,
  nestedDocsForDirGlobs: false,
};

export function emptyIR(sourceFormat: Format): IR {
  return {
    rules: [],
    skills: [],
    commands: [],
    settings: [],
    imports: [],
    skipped: [],
    unknown: [],
    sourceFormat,
  };
}
