import type { ConvertOptions, IR, OutputFile, Warning } from '../ir';
import {
  foldWhenToUseIntoDescription,
  allGlobsAreDirStar,
  byteLength,
  detectClaudeOnlyBodyFeatures,
  inlineImportsForTarget,
  normalizeSkillName,
} from '../utils';

const PROJECT_DOC_MAX_BYTES = 32768;
const CLAUDE_ONLY_SKILL_FIELDS = [
  'allowed-tools',
  'disallowed-tools',
  'context',
  'agent',
  'hooks',
  'model',
  'effort',
  'background',
  'shell',
  'argument-hint',
  'arguments',
];
const CURSOR_ONLY_SKILL_FIELDS = ['icon', 'color'];

export function emitCodex(
  ir: IR,
  options: ConvertOptions,
  allInputFiles: Map<string, string>,
  warnings: Warning[]
): OutputFile[] {
  const out: OutputFile[] = [];
  const mainSections: string[] = [];
  const globSections: { title: string; globs: string[]; body: string }[] = [];
  const nestedDocs = new Map<string, string[]>();
  let needsOpenAiPolicy = false;

  for (const rule of ir.rules) {
    if (rule.personal) {
      warnings.push({
        severity: 'warn',
        message: `${rule.sourcePath} is a personal/local Claude file; Codex has no equivalent concept, so it was merged into the shared AGENTS.md.`,
        sourcePath: rule.sourcePath,
      });
    }

    const inlined = inlineImportsForTarget(rule.body, rule.sourcePath, allInputFiles, false);
    for (const note of inlined.notes) {
      warnings.push({ severity: note.severity, message: note.message, sourcePath: rule.sourcePath, targetPath: 'AGENTS.md' });
    }
    const body = inlined.body;

    if (rule.scope === 'always') {
      mainSections.push(rule.title && !isGenericTitle(rule.title) ? `## ${rule.title}\n\n${body}` : body);
      continue;
    }

    if (rule.scope === 'globs') {
      const dir = options.nestedDocsForDirGlobs ? allGlobsAreDirStar(rule.globs) : undefined;
      if (dir !== undefined) {
        const arr = nestedDocs.get(dir) ?? [];
        arr.push(body);
        nestedDocs.set(dir, arr);
        warnings.push({
          severity: 'info',
          message: `Emitted nested ${dir}/AGENTS.md for directory-scoped rule "${rule.title}" instead of an inline heading.`,
          sourcePath: rule.sourcePath,
          targetPath: `${dir}/AGENTS.md`,
        });
      } else {
        globSections.push({ title: rule.title, globs: rule.globs, body });
        warnings.push({
          severity: 'warn',
          message: `Codex has no per-file glob scoping; "${rule.title}" was added as a heading noting it applies to ${rule.globs.join(', ')}. The model must follow this as a text instruction, not an enforced rule.`,
          sourcePath: rule.sourcePath,
          targetPath: 'AGENTS.md',
        });
      }
      continue;
    }

    // intelligent / manual (Cursor-origin) rules.
    if (options.intelligentRulesAsAgentsMdSections) {
      mainSections.push(`## ${rule.title}\n\n${rule.body}`);
      warnings.push({
        severity: 'warn',
        message: `"${rule.title}" was a Cursor ${rule.scope} rule; Codex has no intelligent/manual distinction, so it was added to AGENTS.md and will now always apply.`,
        sourcePath: rule.sourcePath,
        targetPath: 'AGENTS.md',
      });
    } else {
      const name = normalizeSkillName(rule.title);
      const targetPath = `.agents/skills/${name}/SKILL.md`;
      out.push({
        path: targetPath,
        content: skillFile(name, rule.description || rule.title, rule.body),
      });
      if (rule.scope === 'manual') needsOpenAiPolicy = true;
      warnings.push({
        severity: 'info',
        message: `Converted Cursor ${rule.scope} rule "${rule.title}" into a Codex skill at ${targetPath}.`,
        sourcePath: rule.sourcePath,
        targetPath,
      });
    }
  }

  for (const [dir, bodies] of nestedDocs) {
    out.push({ path: `${dir}/AGENTS.md`, content: bodies.join('\n\n').trim() + '\n' });
  }

  for (const section of globSections) {
    mainSections.push(
      `## ${section.title}\n\n_Applies to files matching: \`${section.globs.join(',')}\`_\n\n${section.body}`
    );
  }

  const guardrails = buildGuardrailsSection(ir, options);
  if (guardrails) {
    mainSections.push(guardrails);
    warnings.push({
      severity: 'info',
      message: 'Added a Guardrails section to AGENTS.md from permissions.deny. This is advisory text only; Codex does not enforce it.',
      targetPath: 'AGENTS.md',
    });
  }

  for (const settings of ir.settings) {
    const keys = typeof settings.content === 'object' && settings.content ? Object.keys(settings.content as object) : [];
    warnings.push({
      severity: 'error',
      message: `${settings.sourcePath} has no equivalent in Codex AGENTS.md and was not converted. Keys: ${keys.join(', ') || '(unparseable content)'}.`,
      sourcePath: settings.sourcePath,
    });
  }

  if (mainSections.length > 0) {
    const content = mainSections.join('\n\n').trim() + '\n';
    const size = byteLength(content);
    if (size > PROJECT_DOC_MAX_BYTES) {
      warnings.push({
        severity: 'warn',
        message: `AGENTS.md is ${size} bytes, over Codex's default project_doc_max_bytes of ${PROJECT_DOC_MAX_BYTES} (32 KiB). Codex may truncate it.`,
        targetPath: 'AGENTS.md',
      });
    }
    out.push({ path: 'AGENTS.md', content });
  }

  for (const skill of ir.skills) {
    const name = normalizeSkillName(skill.name);
    const targetPath = `.agents/skills/${name}/SKILL.md`;
    const { description, whenToUseFolded } = foldWhenToUseIntoDescription(skill.description, skill.extraFrontmatter);
    if (whenToUseFolded) {
      warnings.push({
        severity: 'info',
        message: `Folded "when_to_use" into the skill description for ${name}.`,
        sourcePath: skill.sourcePath,
        targetPath,
      });
    }
    const droppedClaude = Object.keys(skill.extraFrontmatter).filter((k) => CLAUDE_ONLY_SKILL_FIELDS.includes(k));
    const droppedCursor = Object.keys(skill.extraFrontmatter).filter((k) => CURSOR_ONLY_SKILL_FIELDS.includes(k));
    const dropped = [...droppedClaude, ...droppedCursor];
    if (dropped.length > 0) {
      warnings.push({
        severity: 'warn',
        message: `Dropped fields not supported by Codex skills: ${dropped.join(', ')}.`,
        sourcePath: skill.sourcePath,
        targetPath,
      });
    }
    const features = detectClaudeOnlyBodyFeatures(skill.body);
    if (features.length > 0) {
      warnings.push({
        severity: 'warn',
        message: `Skill body uses Claude-only features that won't work in Codex: ${features.join(', ')}.`,
        sourcePath: skill.sourcePath,
        targetPath,
      });
    }
    if (skill.disableModelInvocation) needsOpenAiPolicy = true;

    out.push({ path: targetPath, content: skillFile(name, description, skill.body) });
    for (const file of skill.files) {
      out.push({ path: `.agents/skills/${name}/${file.path}`, content: String(file.content) });
    }
  }

  for (const command of ir.commands) {
    const name = normalizeSkillName(command.name.replace(/:/g, '-'));
    const targetPath = `.agents/skills/${name}/SKILL.md`;
    const description = firstLine(command.body) || `Command: ${command.name}`;
    out.push({ path: targetPath, content: skillFile(name, description, command.body) });
    needsOpenAiPolicy = true;
    warnings.push({
      severity: 'warn',
      message: `Codex has no project-level custom prompts (they are user-level, under ~/.codex/prompts). Converted command "${command.name}" into a project skill instead.`,
      sourcePath: command.sourcePath,
      targetPath,
    });
  }

  if (needsOpenAiPolicy) {
    out.push({
      path: 'agents/openai.yaml',
      content: 'policy:\n  allow_implicit_invocation: false\n',
    });
    warnings.push({
      severity: 'warn',
      message:
        'agents/openai.yaml sets allow_implicit_invocation: false project-wide. Codex policy is not currently per-skill, so this affects every skill in the project, not just the manual/command-origin ones (documented limitation).',
      targetPath: 'agents/openai.yaml',
    });
  }

  return out;
}

function isGenericTitle(title: string): boolean {
  return title === 'Project Instructions' || title === 'Personal Instructions';
}

function skillFile(name: string, description: string, body: string): string {
  return `---\nname: ${name}\ndescription: ${yamlEscape(description)}\n---\n\n${body}`;
}

function yamlEscape(value: string): string {
  if (/[:#{}[\],&*!|>'"%@`]/.test(value) || value.trim() !== value) {
    return JSON.stringify(value);
  }
  return value;
}

function firstLine(text: string): string {
  return text.split('\n').find((l) => l.trim())?.trim() ?? '';
}

function buildGuardrailsSection(ir: IR, options: ConvertOptions): string | undefined {
  if (!options.emitGuardrails) return undefined;
  const denyEntries: string[] = [];
  for (const s of ir.settings) {
    const content = s.content as { permissions?: { deny?: unknown } } | undefined;
    const deny = content?.permissions?.deny;
    if (Array.isArray(deny)) denyEntries.push(...deny.map(String));
  }
  if (denyEntries.length === 0) return undefined;
  const lines = denyEntries.map((e) => `- Do not: ${e}`).join('\n');
  return `## Guardrails\n\n_Advisory only, generated from permissions.deny. Not enforced by Codex._\n\n${lines}`;
}
