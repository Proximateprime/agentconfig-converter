import type { ConvertOptions, IR, IRRule, InputFile, RuleScope, Warning } from '../ir';
import { emptyIR } from '../ir';
import { parseFrontmatter, pathsToList } from '../frontmatter';
import {
  basenameOf,
  dirnameOf,
  findAtImports,
  groupFilesUnderPrefix,
  normalizePath,
  resolveImportTarget,
  slugify,
  splitMarkdownSections,
  titleFromSlug,
} from '../utils';

export function parseClaude(files: InputFile[], options: ConvertOptions, warnings: Warning[]): IR {
  const ir = emptyIR('claude');
  const knownPaths = files.map((f) => f.path);
  const handled = new Set<string>();

  for (const f of files) {
    const p = normalizePath(f.path);
    const lower = p.toLowerCase();

    if (lower === 'claude.md' || lower === '.claude/claude.md') {
      handled.add(f.path);
      addMemoryRules(ir, f, 'always', [], 'Project Instructions', options, warnings, knownPaths, false);
      continue;
    }
    if (lower === 'claude.local.md' || lower === '.claude/claude.local.md') {
      handled.add(f.path);
      warnings.push({
        severity: 'info',
        message: `${f.path} is a personal/local file (normally gitignored); converting it anyway.`,
        sourcePath: f.path,
      });
      addMemoryRules(ir, f, 'always', [], 'Personal Instructions', options, warnings, knownPaths, true);
      continue;
    }
    if (/\/claude\.md$/i.test(lower) && !lower.startsWith('.claude/') && !lower.includes('/.claude/')) {
      handled.add(f.path);
      const dir = dirnameOf(p);
      addMemoryRules(ir, f, 'globs', [`${dir}/**`], titleFromSlug(basenameOf(dir)), options, warnings, knownPaths, false);
      continue;
    }
    if (/^\.claude\/rules\/.*\.md$/i.test(lower)) {
      handled.add(f.path);
      const fm = parseFrontmatter(f.content);
      const paths = pathsToList(fm.data.paths);
      const scope: RuleScope = paths.length > 0 ? 'globs' : 'always';
      const title = titleFromSlug(basenameOf(p).replace(/\.md$/i, ''));
      const description = typeof fm.data.description === 'string' ? fm.data.description : undefined;
      pushRuleWithImports(
        ir,
        { id: slugify(p), title, body: fm.body, scope, globs: paths, description, sourcePath: f.path },
        warnings,
        knownPaths
      );
      continue;
    }
  }

  for (const group of groupFilesUnderPrefix(files, '.claude/skills', 'SKILL.md')) {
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

  for (const f of files) {
    const p = normalizePath(f.path);
    if (handled.has(f.path)) continue;
    const m = p.match(/^\.claude\/commands\/(.+)\.md$/i);
    if (m) {
      handled.add(f.path);
      const fm = parseFrontmatter(f.content);
      const name = m[1].split('/').join(':');
      ir.commands.push({ name, body: fm.body, extraFrontmatter: fm.data, sourcePath: f.path });
    }
  }

  for (const f of files) {
    if (handled.has(f.path)) continue;
    const p = normalizePath(f.path);
    const lower = p.toLowerCase();
    if (lower === '.claude/settings.json' || lower === '.claude/settings.local.json' || lower === '.mcp.json') {
      handled.add(f.path);
      let content: unknown = f.content;
      try {
        content = JSON.parse(f.content);
      } catch {
        // keep raw string if it doesn't parse
      }
      ir.settings.push({ sourcePath: f.path, content });
    }
  }

  for (const f of files) {
    if (handled.has(f.path)) continue;
    const p = normalizePath(f.path);
    if (p.toLowerCase().startsWith('.claude/') || /claude\.md$/i.test(p)) {
      ir.skipped.push({
        path: f.path,
        reason: 'Recognized as part of a Claude project but not a known file type (rule, skill, command, settings).',
      });
      warnings.push({ severity: 'info', message: `Skipped unrecognized Claude file: ${f.path}`, sourcePath: f.path });
    } else {
      ir.unknown.push({ path: f.path });
      warnings.push({
        severity: 'info',
        message: `Unrecognized file, not part of the Claude Code format: ${f.path}`,
        sourcePath: f.path,
      });
    }
  }

  return ir;
}

function addMemoryRules(
  ir: IR,
  file: InputFile,
  scope: RuleScope,
  globs: string[],
  fallbackTitle: string,
  options: ConvertOptions,
  warnings: Warning[],
  knownPaths: string[],
  personal: boolean
): void {
  const containsHtmlComment = /<!--[\s\S]*?-->/.test(file.content);
  if (containsHtmlComment) {
    warnings.push({
      severity: 'info',
      message: `${file.path} contains HTML comments; Claude strips these at runtime but the converter keeps them.`,
      sourcePath: file.path,
    });
  }

  if (options.splitSections) {
    const sections = splitMarkdownSections(file.content);
    if (sections.length > 1) {
      for (const section of sections) {
        const title = section.title || 'Overview';
        pushRuleWithImports(
          ir,
          {
            id: slugify(`${file.path}-${title}`),
            title,
            body: section.body,
            scope,
            globs,
            sourcePath: file.path,
            personal,
          },
          warnings,
          knownPaths
        );
      }
      return;
    }
  }

  pushRuleWithImports(
    ir,
    { id: slugify(file.path), title: fallbackTitle, body: file.content.trim(), scope, globs, sourcePath: file.path, personal },
    warnings,
    knownPaths
  );
}

function pushRuleWithImports(ir: IR, rule: IRRule, warnings: Warning[], knownPaths: string[]): void {
  const imports = findAtImports(rule.body);
  for (const imp of imports) {
    const resolved = resolveImportTarget(imp.target, rule.sourcePath, knownPaths);
    ir.imports.push({ target: imp.target, resolvedPath: resolved, sourcePath: rule.sourcePath });
    if (resolved) {
      warnings.push({
        severity: 'info',
        message: `Found import "${imp.raw}" in ${rule.sourcePath}, resolved to ${resolved}.`,
        sourcePath: rule.sourcePath,
      });
    } else {
      warnings.push({
        severity: 'warn',
        message: `Found import "${imp.raw}" in ${rule.sourcePath} but no matching file was provided; it will be left unresolved.`,
        sourcePath: rule.sourcePath,
      });
    }
  }
  ir.rules.push(rule);
}
