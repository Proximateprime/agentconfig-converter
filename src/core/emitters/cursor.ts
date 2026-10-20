import type { ConvertOptions, IR, OutputFile, Warning } from '../ir';
import { listToGlobsString, stringifyFrontmatter } from '../frontmatter';
import {
  createSlugger,
  detectClaudeOnlyBodyFeatures,
  foldWhenToUseIntoDescription,
  inlineImportsForTarget,
  normalizeSkillName,
} from '../utils';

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

export function emitCursor(
  ir: IR,
  options: ConvertOptions,
  allInputFiles: Map<string, string>,
  warnings: Warning[]
): OutputFile[] {
  const out: OutputFile[] = [];
  const slugger = createSlugger();
  const guardrailsText = buildGuardrailsText(ir, options);

  for (const rule of ir.rules) {
    const inlined = inlineImportsForTarget(rule.body, rule.sourcePath, allInputFiles, false);
    for (const note of inlined.notes) {
      warnings.push({ severity: note.severity, message: note.message, sourcePath: rule.sourcePath });
    }
    const body = inlined.body;

    const slug = slugger(rule.title);
    const targetPath = `.cursor/rules/${slug}.mdc`;
    const frontmatter: Record<string, unknown> = {};

    if (rule.scope === 'always') {
      frontmatter.alwaysApply = true;
    } else if (rule.scope === 'globs') {
      frontmatter.alwaysApply = false;
      frontmatter.globs = listToGlobsString(rule.globs);
      if (rule.description) frontmatter.description = rule.description;
    } else if (rule.scope === 'intelligent') {
      frontmatter.alwaysApply = false;
      frontmatter.description = rule.description || rule.title;
    } else {
      frontmatter.alwaysApply = false;
    }

    if (rule.override) {
      warnings.push({
        severity: 'warn',
        message: `${rule.sourcePath} was an override file; Cursor has no override precedence concept, so it is merged in as a normal rule.`,
        sourcePath: rule.sourcePath,
        targetPath,
      });
    }

    out.push({ path: targetPath, content: stringifyFrontmatter(frontmatter, body + '\n') });
  }

  if (guardrailsText) {
    const targetPath = '.cursor/rules/guardrails.mdc';
    out.push({
      path: targetPath,
      content: stringifyFrontmatter({ alwaysApply: true, description: 'Guardrails (advisory only)' }, guardrailsText),
    });
    warnings.push({
      severity: 'info',
      message: 'Added .cursor/rules/guardrails.mdc from permissions.deny. This is advisory text only; Cursor does not enforce it.',
      targetPath,
    });
  }

  for (const skill of ir.skills) {
    const name = normalizeSkillName(skill.name);
    const basePath = `.cursor/skills/${name}`;
    const { description, whenToUseFolded } = foldWhenToUseIntoDescription(skill.description, skill.extraFrontmatter);
    if (whenToUseFolded) {
      warnings.push({
        severity: 'info',
        message: `Folded "when_to_use" into the skill description for ${name}.`,
        sourcePath: skill.sourcePath,
        targetPath: `${basePath}/SKILL.md`,
      });
    }

    const frontmatter: Record<string, unknown> = { name, description };
    if (skill.disableModelInvocation) frontmatter['disable-model-invocation'] = true;

    const dropped = Object.keys(skill.extraFrontmatter).filter((k) => CLAUDE_ONLY_SKILL_FIELDS.includes(k));
    if (dropped.length > 0) {
      warnings.push({
        severity: 'warn',
        message: `Dropped Claude-specific skill fields not supported by Cursor: ${dropped.join(', ')}.`,
        sourcePath: skill.sourcePath,
        targetPath: `${basePath}/SKILL.md`,
      });
    }

    const features = detectClaudeOnlyBodyFeatures(skill.body);
    if (features.length > 0) {
      warnings.push({
        severity: 'warn',
        message: `Skill body uses Claude-only features that won't work in Cursor: ${features.join(', ')}.`,
        sourcePath: skill.sourcePath,
        targetPath: `${basePath}/SKILL.md`,
      });
    }

    out.push({ path: `${basePath}/SKILL.md`, content: stringifyFrontmatter(frontmatter, skill.body) });
    for (const file of skill.files) {
      out.push({ path: `${basePath}/${file.path}`, content: String(file.content) });
    }
  }

  for (const command of ir.commands) {
    const targetPath = `.cursor/commands/${command.name}.md`;
    if (Object.keys(command.extraFrontmatter).length > 0) {
      warnings.push({
        severity: 'warn',
        message: `Dropped command frontmatter (${Object.keys(command.extraFrontmatter).join(', ')}); Cursor commands are plain markdown with no frontmatter.`,
        sourcePath: command.sourcePath,
        targetPath,
      });
    }
    out.push({ path: targetPath, content: command.body });
  }

  for (const settings of ir.settings) {
    const keys = typeof settings.content === 'object' && settings.content ? Object.keys(settings.content as object) : [];
    warnings.push({
      severity: 'error',
      message: `${settings.sourcePath} has no equivalent in Cursor rules and was not converted. Keys: ${keys.join(', ') || '(unparseable content)'}.`,
      sourcePath: settings.sourcePath,
    });
  }

  return out;
}

function buildGuardrailsText(ir: IR, options: ConvertOptions): string | undefined {
  if (!options.emitGuardrails) return undefined;
  const denyEntries: string[] = [];
  for (const s of ir.settings) {
    const content = s.content as { permissions?: { deny?: unknown } } | undefined;
    const deny = content?.permissions?.deny;
    if (Array.isArray(deny)) denyEntries.push(...deny.map(String));
  }
  if (denyEntries.length === 0) return undefined;
  const lines = denyEntries.map((e) => `- Do not: ${e}`).join('\n');
  return `_Advisory only, generated from permissions.deny. Not enforced by Cursor._\n\n${lines}\n`;
}
