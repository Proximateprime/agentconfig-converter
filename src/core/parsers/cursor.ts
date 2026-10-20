import type { ConvertOptions, IR, InputFile, RuleScope, Warning } from '../ir';
import { emptyIR } from '../ir';
import { parseFrontmatter, globsToList } from '../frontmatter';
import {
  basenameOf,
  dirnameOf,
  groupFilesUnderPrefix,
  normalizePath,
  parseAgentsMdSections,
  slugify,
  titleFromSlug,
} from '../utils';

const SKILL_PREFIXES = ['.cursor/skills', '.agents/skills', '.claude/skills', '.codex/skills'];

export function parseCursor(files: InputFile[], options: ConvertOptions, warnings: Warning[]): IR {
  const ir = emptyIR('cursor');
  const handled = new Set<string>();

  for (const f of files) {
    const p = normalizePath(f.path);
    const lower = p.toLowerCase();

    if (lower === '.cursorrules') {
      handled.add(f.path);
      ir.rules.push({
        id: 'cursorrules',
        title: 'Project Rules',
        body: f.content.trim(),
        scope: 'always',
        globs: [],
        sourcePath: f.path,
      });
      warnings.push({
        severity: 'info',
        message: `${f.path} uses the deprecated .cursorrules format; treated as an always-apply rule.`,
        sourcePath: f.path,
      });
      continue;
    }

    if (lower.startsWith('.cursor/rules/')) {
      if (lower.endsWith('.mdc')) {
        handled.add(f.path);
        const fm = parseFrontmatter(f.content);
        const globs = globsToList(fm.data.globs);
        const description = typeof fm.data.description === 'string' ? fm.data.description : undefined;
        const alwaysApply = fm.data.alwaysApply === true;
        let scope: RuleScope;
        if (alwaysApply) scope = 'always';
        else if (globs.length > 0) scope = 'globs';
        else if (description) scope = 'intelligent';
        else scope = 'manual';

        const title = titleFromSlug(basenameOf(p).replace(/\.mdc$/i, ''));
        ir.rules.push({
          id: slugify(p),
          title,
          body: fm.body,
          scope,
          globs,
          description,
          sourcePath: f.path,
        });
      } else if (lower.endsWith('.md')) {
        handled.add(f.path);
        ir.skipped.push({
          path: f.path,
          reason: 'Cursor only loads .mdc files under .cursor/rules/; .md files in that folder are ignored by Cursor itself.',
        });
        warnings.push({
          severity: 'warn',
          message: `${f.path} is a .md file inside .cursor/rules/ — Cursor ignores it (only .mdc is loaded). Skipped.`,
          sourcePath: f.path,
        });
      }
      continue;
    }

    if (lower === 'agents.md' || /\/agents\.md$/.test(lower)) {
      handled.add(f.path);
      const dir = dirnameOf(p);
      const isRoot = dir === '';
      const sections = parseAgentsMdSections(f.content);
      for (const section of sections) {
        if (section.globs) {
          ir.rules.push({
            id: slugify(`${f.path}-${section.title}`),
            title: section.title || 'Project Instructions',
            body: section.body,
            scope: 'globs',
            globs: section.globs,
            sourcePath: f.path,
          });
        } else if (section.body.trim() || section.title) {
          ir.rules.push({
            id: slugify(`${f.path}-${section.title || 'root'}`),
            title: section.title || (isRoot ? 'Project Instructions' : titleFromSlug(basenameOf(dir))),
            body: section.title ? `## ${section.title}\n\n${section.body}` : section.body,
            scope: isRoot ? 'always' : 'globs',
            globs: isRoot ? [] : [`${dir}/**`],
            sourcePath: f.path,
          });
        }
      }
      continue;
    }
  }

  for (const prefix of SKILL_PREFIXES) {
    for (const group of groupFilesUnderPrefix(files, prefix, 'SKILL.md')) {
      for (const other of group.otherFiles) handled.add(`${group.rootPath}/${other.path}`);
      if (!group.mainFile) {
        warnings.push({
          severity: 'warn',
          message: `Skill folder ${group.rootPath}/ has no SKILL.md; skipping.`,
          sourcePath: group.rootPath,
        });
        continue;
      }
      handled.add(`${group.rootPath}/SKILL.md`);
      const fm = parseFrontmatter(group.mainFile.content);
      const name = typeof fm.data.name === 'string' ? fm.data.name : group.name;
      const description = typeof fm.data.description === 'string' ? fm.data.description : '';
      if (name !== group.name) {
        warnings.push({
          severity: 'warn',
          message: `Skill name "${name}" at ${group.rootPath} does not match its folder name "${group.name}"; Cursor requires them to match.`,
          sourcePath: `${group.rootPath}/SKILL.md`,
        });
      }
      const { name: _n, description: _d, ['disable-model-invocation']: disableFlag, ...rest } = fm.data as Record<
        string,
        unknown
      >;
      ir.skills.push({
        name,
        description,
        body: fm.body,
        extraFrontmatter: rest,
        disableModelInvocation: Boolean(disableFlag),
        sourcePath: `${group.rootPath}/SKILL.md`,
        files: group.otherFiles.map((o) => ({ path: o.path, content: o.content })),
      });
    }
  }

  for (const f of files) {
    if (handled.has(f.path)) continue;
    const p = normalizePath(f.path);
    const m = p.match(/^\.cursor\/commands\/(.+)\.md$/i);
    if (m) {
      handled.add(f.path);
      const fm = parseFrontmatter(f.content);
      ir.commands.push({ name: m[1], body: fm.body, extraFrontmatter: fm.data, sourcePath: f.path });
    }
  }

  for (const f of files) {
    if (handled.has(f.path)) continue;
    const p = normalizePath(f.path);
    if (p.toLowerCase().startsWith('.cursor/')) {
      ir.skipped.push({
        path: f.path,
        reason: 'Recognized as part of a Cursor project but not a known file type (rule, skill, command).',
      });
      warnings.push({ severity: 'info', message: `Skipped unrecognized Cursor file: ${f.path}`, sourcePath: f.path });
    } else {
      ir.unknown.push({ path: f.path });
      warnings.push({
        severity: 'info',
        message: `Unrecognized file, not part of the Cursor format: ${f.path}`,
        sourcePath: f.path,
      });
    }
  }

  return ir;
}
