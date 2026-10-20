import { h } from './dom';

export function renderDocs(): HTMLElement {
  const section = h('section', { class: 'docs', 'aria-labelledby': 'docs-heading' });
  section.appendChild(h('h2', { id: 'docs-heading' }, ['How concepts map across tools']));

  const table = h('table');
  const thead = h('thead', {}, [
    h('tr', {}, [h('th', {}, ['Concept']), h('th', {}, ['Claude Code']), h('th', {}, ['OpenAI Codex']), h('th', {}, ['Cursor'])]),
  ]);
  const rows: [string, string, string, string][] = [
    ['Always-on project instructions', 'CLAUDE.md / .claude/rules/*.md (no paths)', 'AGENTS.md', '.cursor/rules/*.mdc (alwaysApply: true) or legacy .cursorrules'],
    ['Instructions scoped to file patterns', '.claude/rules/*.md with paths:', 'AGENTS.md heading + "Applies to" note (not enforced) or nested dir/AGENTS.md', '.cursor/rules/*.mdc with globs:'],
    ['Model decides when to apply', '.claude/skills/<name>/SKILL.md', '.agents/skills/<name>/SKILL.md', '.cursor/rules/*.mdc with description, no globs ("Apply Intelligently")'],
    ['Only invoked manually / by mention', 'Skill with disable-model-invocation: true', 'Skill + agents/openai.yaml policy.allow_implicit_invocation: false', '.mdc rule with no globs/description, or a skill with disable-model-invocation: true'],
    ['Reusable agent capability ("skill")', '.claude/skills/<name>/SKILL.md', '.agents/skills/<name>/SKILL.md', '.cursor/skills/<name>/SKILL.md'],
    ['Slash commands', '.claude/commands/<name>.md', 'User-level ~/.codex/prompts (no project equivalent)', '.cursor/commands/<name>.md'],
    ['Cross-file includes', '@path imports inside CLAUDE.md', 'No native syntax (nested AGENTS.md per directory instead)', '@file mentions are references only, never inlined'],
    ['Permissions / guardrails', '.claude/settings.json permissions.allow/deny/ask', 'Not supported (no project policy file for tool permissions)', 'Not supported'],
  ];
  const tbody = h('tbody', {}, rows.map((r) => h('tr', {}, r.map((cell) => h('td', {}, [cell])))));
  table.appendChild(thead);
  table.appendChild(tbody);
  section.appendChild(h('div', { class: 'table-scroll' }, [table]));

  section.appendChild(h('h2', {}, ['FAQ']));
  const faqs: [string, string][] = [
    ['Is anything uploaded anywhere?', 'No. Parsing, conversion, and zip reading/writing all happen in your browser using JavaScript. There is no backend and no analytics.'],
    ['Why do I get warnings on almost every conversion?', 'The three ecosystems don’t have 1:1 features. Glob scoping, override precedence, and settings/permissions in particular have no exact equivalent outside their native tool, so the converter tells you exactly what changed or couldn’t be carried over.'],
    ['What happens to Claude @imports?', 'If the imported file was included in your upload, it’s inlined into the Codex/Cursor output (Claude natively supports the import, so it’s left as-is there). If the file wasn’t provided, you get a warning instead of a silent gap.'],
    ['Can I convert Codex or Cursor back to the same format?', 'The tool only offers the two other ecosystems as targets, since converting a format to itself is a no-op. The underlying engine can normalize a format through itself if you need that (e.g. for testing round-trips).'],
  ];
  for (const [q, a] of faqs) {
    section.appendChild(h('h3', {}, [q]));
    section.appendChild(h('p', {}, [a]));
  }

  section.appendChild(h('h2', {}, ['Limitations']));
  const limitations = [
    'Codex AGENTS.md has no per-file glob scoping; scoped rules become a text note the model is expected to follow, or (optionally) a nested directory AGENTS.md.',
    'AGENTS.override.md precedence and Cursor/Claude rule "always wins" semantics aren’t enforced identically across tools — the converter flattens overrides into regular rules with a warning.',
    '.claude/settings.json, settings.local.json, and .mcp.json have no equivalent in Codex or Cursor; their keys are listed as not converted. Permission denials can optionally be added as an advisory "Guardrails" note.',
    'Binary or non-UTF-8 files inside skills/zips are decoded as text; genuinely binary assets may not round-trip byte-for-byte.',
    'A shared agents/openai.yaml policy file applies allow_implicit_invocation project-wide in this converter, not per skill.',
  ];
  section.appendChild(h('ul', {}, limitations.map((l) => h('li', {}, [l]))));

  return section;
}
