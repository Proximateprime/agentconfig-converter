import type { ConvertOptions, IR, OutputFile, Warning } from '../ir';
import { listToGlobsString, stringifyFrontmatter } from '../frontmatter';
import { createSlugger, normalizeSkillName } from '../utils';

export function emitClaude(
  ir: IR,
  options: ConvertOptions,
  allInputFiles: Map<string, string>,
  warnings: Warning[]
): OutputFile[] {
  const out: OutputFile[] = [];
  const slugger = createSlugger();

  const bridging = ir.sourceFormat === 'codex' && options.bridgeClaudeToAgentsMd;
  const bridgedRootPath = bridging
    ? ir.rules.find((r) => /agents\.md$/i.test(r.sourcePath) && !/override/i.test(r.sourcePath) && r.scope === 'always')
        ?.sourcePath
    : undefined;

  if (bridgedRootPath) {
    const original = allInputFiles.get(bridgedRootPath);
    out.push({ path: 'CLAUDE.md', content: '@AGENTS.md\n' });
    out.push({ path: 'AGENTS.md', content: original ?? '' });
    warnings.push({
      severity: 'info',
      message: `Created CLAUDE.md that imports @AGENTS.md instead of duplicating its content (bridge mode).`,
      sourcePath: bridgedRootPath,
      targetPath: 'CLAUDE.md',
    });
  }

  for (const rule of ir.rules) {
    if (bridgedRootPath && rule.sourcePath === bridgedRootPath) continue;

    if (rule.scope === 'intelligent' || rule.scope === 'manual') {
      const name = normalizeSkillName(rule.title);
      const description = rule.description || rule.title;
      const frontmatter: Record<string, unknown> = { name, description };
      if (rule.scope === 'manual') frontmatter['disable-model-invocation'] = true;
      const targetPath = `.claude/skills/${name}/SKILL.md`;
      out.push({ path: targetPath, content: stringifyFrontmatter(frontmatter, rule.body) });
      warnings.push({
        severity: 'info',
        message:
          rule.scope === 'manual'
            ? `Converted manual Cursor rule "${rule.title}" into a Claude skill with disable-model-invocation: true.`
            : `Converted intelligently-applied Cursor rule "${rule.title}" into a Claude skill invoked by the model when relevant.`,
        sourcePath: rule.sourcePath,
        targetPath,
      });
      continue;
    }

    const slug = slugger(rule.title);
    const targetPath = `.claude/rules/${slug}.md`;
    const frontmatter: Record<string, unknown> = {};
    if (rule.scope === 'globs' && rule.globs.length > 0) {
      frontmatter.paths = rule.globs;
    }
    // Claude itself ignores unrecognized frontmatter keys, but keeping the description here
    // lets this converter round-trip it losslessly if the file is converted again later.
    if (rule.description) {
      frontmatter.description = rule.description;
    }
    if (rule.override) {
      warnings.push({
        severity: 'warn',
        message: `${rule.sourcePath} was an override file; Claude has no override precedence concept, so it is merged in as a normal rule.`,
        sourcePath: rule.sourcePath,
        targetPath,
      });
    }
    out.push({ path: targetPath, content: stringifyFrontmatter(frontmatter, rule.body + '\n') });
  }

  for (const skill of ir.skills) {
    const name = normalizeSkillName(skill.name);
    const basePath = `.claude/skills/${name}`;
    const frontmatter: Record<string, unknown> = { name, description: skill.description };
    if (skill.disableModelInvocation) frontmatter['disable-model-invocation'] = true;

    const dropped = Object.keys(skill.extraFrontmatter).filter((k) => ['icon', 'color'].includes(k));
    if (dropped.length > 0) {
      warnings.push({
        severity: 'warn',
        message: `Dropped Cursor-specific skill fields not supported by Claude: ${dropped.join(', ')}.`,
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
    const parts = command.name.split(':');
    const targetPath = `.claude/commands/${parts.join('/')}.md`;
    out.push({ path: targetPath, content: stringifyFrontmatter(command.extraFrontmatter, command.body) });
  }

  for (const settings of ir.settings) {
    const content = typeof settings.content === 'string' ? settings.content : JSON.stringify(settings.content, null, 2);
    out.push({ path: settings.sourcePath, content });
  }

  return out;
}
