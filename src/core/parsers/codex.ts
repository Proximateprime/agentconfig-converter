import type { ConvertOptions, IR, IRRule, InputFile, RuleScope, Warning } from '../ir';
import { emptyIR } from '../ir';
import { parseFrontmatter } from '../frontmatter';
import { parse as parseYaml } from 'yaml';
import {
  basenameOf,
  dirnameOf,
  groupFilesUnderPrefix,
  normalizePath,
  parseAgentsMdSections,
  slugify,
  titleFromSlug,
} from '../utils';

export function parseCodex(files: InputFile[], options: ConvertOptions, warnings: Warning[]): IR {
  const ir = emptyIR('codex');
  const handled = new Set<string>();

  for (const f of files) {
    const p = normalizePath(f.path);
    const lower = p.toLowerCase();
    const base = basenameOf(lower);

    if (base === 'agents.md' || base === 'agents.override.md') {
      handled.add(f.path);
      const isOverride = base === 'agents.override.md';
      const dir = dirnameOf(p);
      const isRoot = dir === '';
      const baseScope: RuleScope = isRoot ? 'always' : 'globs';
      const baseGlobs = isRoot ? [] : [`${dir}/**`];

      if (isOverride) {
        warnings.push({
          severity: 'warn',
          message: `${f.path} is an AGENTS.override.md file, which takes precedence over AGENTS.md in the same directory. The converter treats it like a regular AGENTS.md but flags it as higher-precedence.`,
          sourcePath: f.path,
        });
      }

      emitSectionRules(ir, f.path, f.content, baseScope, baseGlobs, isOverride, options, warnings, isRoot ? 'Project Instructions' : titleFromSlug(basenameOf(dir)));
      continue;
    }
  }

  for (const group of groupFilesUnderPrefix(files, '.agents/skills', 'SKILL.md')) {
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
    if (!fm.data.name) {
      warnings.push({
        severity: 'warn',
        message: `Skill at ${group.rootPath} is missing a required "name" field; using folder name "${name}".`,
        sourcePath: `${group.rootPath}/SKILL.md`,
      });
    }
    if (!fm.data.description) {
      warnings.push({
        severity: 'warn',
        message: `Skill at ${group.rootPath} is missing a required "description" field.`,
        sourcePath: `${group.rootPath}/SKILL.md`,
      });
    }
    const { name: _n, description: _d, ...rest } = fm.data as Record<string, unknown>;
    ir.skills.push({
      name,
      description,
      body: fm.body,
      extraFrontmatter: rest,
      sourcePath: `${group.rootPath}/SKILL.md`,
      files: group.otherFiles.map((o) => ({ path: o.path, content: o.content })),
    });
  }

  for (const f of files) {
    if (handled.has(f.path)) continue;
    const p = normalizePath(f.path);
    if (p.toLowerCase() === 'agents/openai.yaml') {
      handled.add(f.path);
      let parsed: unknown;
      try {
        parsed = parseYaml(f.content);
      } catch {
        parsed = undefined;
      }
      const allowImplicit = (parsed as { policy?: { allow_implicit_invocation?: boolean } } | undefined)?.policy
        ?.allow_implicit_invocation;
      if (allowImplicit === false) {
        warnings.push({
          severity: 'info',
          message: `${f.path} sets policy.allow_implicit_invocation: false; the converter applies this project-wide as "manual" skill invocation.`,
          sourcePath: f.path,
        });
        for (const skill of ir.skills) skill.disableModelInvocation = true;
      }
      ir.settings.push({ sourcePath: f.path, content: parsed ?? f.content });
    }
  }

  for (const f of files) {
    if (handled.has(f.path)) continue;
    const p = normalizePath(f.path);
    if (p.toLowerCase().startsWith('.agents/') || /agents(\.override)?\.md$/i.test(p)) {
      ir.skipped.push({
        path: f.path,
        reason: 'Recognized as part of a Codex project but not a known file type (AGENTS.md, skill).',
      });
      warnings.push({ severity: 'info', message: `Skipped unrecognized Codex file: ${f.path}`, sourcePath: f.path });
    } else {
      ir.unknown.push({ path: f.path });
      warnings.push({
        severity: 'info',
        message: `Unrecognized file, not part of the Codex format: ${f.path}`,
        sourcePath: f.path,
      });
    }
  }

  return ir;
}

function emitSectionRules(
  ir: IR,
  sourcePath: string,
  content: string,
  baseScope: RuleScope,
  baseGlobs: string[],
  isOverride: boolean,
  options: ConvertOptions,
  warnings: Warning[],
  fallbackTitle: string
): void {
  const sections = parseAgentsMdSections(content);
  const plain: { title: string; body: string }[] = [];

  for (const section of sections) {
    if (section.globs) {
      pushRule(ir, {
        id: slugify(`${sourcePath}-${section.title}`),
        title: section.title || fallbackTitle,
        body: section.body,
        scope: 'globs',
        globs: section.globs,
        sourcePath,
        override: isOverride,
      });
    } else if (section.body.trim() || section.title) {
      plain.push({ title: section.title, body: section.body });
    }
  }

  if (plain.length === 0) return;

  if (options.splitSections && plain.length > 1) {
    for (const section of plain) {
      pushRule(ir, {
        id: slugify(`${sourcePath}-${section.title || 'section'}`),
        title: section.title || fallbackTitle,
        body: section.body,
        scope: baseScope,
        globs: baseGlobs,
        sourcePath,
        override: isOverride,
      });
    }
  } else {
    const merged = plain.map((s) => (s.title ? `## ${s.title}\n\n${s.body}` : s.body)).join('\n\n');
    pushRule(ir, {
      id: slugify(sourcePath),
      title: fallbackTitle,
      body: merged.trim(),
      scope: baseScope,
      globs: baseGlobs,
      sourcePath,
      override: isOverride,
    });
  }
}

function pushRule(ir: IR, rule: IRRule): void {
  ir.rules.push(rule);
}
