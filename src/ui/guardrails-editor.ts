import {
  CODEX_RULES_PATH,
  STARTER_TEMPLATES,
  emptyGuardrails,
  fromClaudeSettings,
  fromCodex,
  fromCursorCli,
  toClaudeSettings,
  toCodex,
  toCursorCli,
  type ApprovalMode,
  type Decision,
  type GuardrailsModel,
  type PatternRule,
  type SandboxLevel,
} from '../core/guardrails';
import { downloadTextFile, downloadZip } from './download';
import { clear, h } from './dom';
import syncScriptSource from '../../scripts/sync-guardrails.mjs?raw';

type RuleKind = 'commands' | 'fileRead' | 'fileWrite' | 'webFetch';

const RULE_SECTIONS: { key: RuleKind; title: string; placeholder: string; decisions: Decision[] }[] = [
  { key: 'commands', title: 'Commands', placeholder: 'e.g. npm run *', decisions: ['allow', 'ask', 'deny'] },
  { key: 'fileRead', title: 'File reads', placeholder: 'e.g. ./.env*', decisions: ['allow', 'deny'] },
  { key: 'fileWrite', title: 'File writes / edits', placeholder: 'e.g. src/**', decisions: ['allow', 'deny'] },
  { key: 'webFetch', title: 'Web fetch domains', placeholder: 'e.g. docs.github.com', decisions: ['allow', 'ask', 'deny'] },
];

export function renderGuardrailsTab(): HTMLElement {
  let model: GuardrailsModel = emptyGuardrails();
  const root = h('div', {});

  const header = h('section', { class: 'guardrails-section' });
  header.appendChild(h('h2', {}, ['1. Starter templates']));
  const starterRow = h('div', { class: 'starter-row', 'data-testid': 'starter-row' });
  for (const starter of STARTER_TEMPLATES) {
    starterRow.appendChild(
      h(
        'button',
        {
          type: 'button',
          'data-testid': `starter-${starter.id}`,
          onclick: () => {
            model = starter.build();
            render();
          },
        },
        [starter.label]
      )
    );
  }
  starterRow.appendChild(
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          model = emptyGuardrails();
          render();
        },
      },
      ['Start from scratch']
    )
  );
  header.appendChild(starterRow);
  root.appendChild(header);

  // ---- Import ----
  const importSection = h('section', { class: 'guardrails-section' });
  importSection.appendChild(h('h2', {}, ['2. Or import an existing file']));
  const importFormat = h(
    'select',
    { 'aria-label': 'Import format', 'data-testid': 'import-format' },
    [
      h('option', { value: 'claude' }, ['Claude settings.json']),
      h('option', { value: 'codex' }, ['Codex config.toml (+ .rules)']),
      h('option', { value: 'cursor' }, ['Cursor cli.json']),
    ]
  ) as HTMLSelectElement;
  const importBox = h('div', { class: 'import-box' });
  const mainTextarea = h('textarea', {
    'aria-label': 'Paste file content to import',
    placeholder: 'Paste settings.json / config.toml / cli.json content here…',
    'data-testid': 'import-main-textarea',
  }) as HTMLTextAreaElement;
  const rulesTextarea = h('textarea', {
    'aria-label': 'Paste .rules file content (Codex only)',
    placeholder: 'Optional: paste .codex/rules/*.rules content here…',
    'data-testid': 'import-rules-textarea',
  }) as HTMLTextAreaElement;
  const importWarnings = h('div', { class: 'import-warnings', 'data-testid': 'import-warnings' });
  importBox.appendChild(h('div', { class: 'field' }, [h('label', {}, ['Format']), importFormat]));
  importBox.appendChild(mainTextarea);
  importBox.appendChild(rulesTextarea);
  importBox.appendChild(
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        'data-testid': 'import-btn',
        onclick: () => {
          clear(importWarnings);
          let result: { output: GuardrailsModel; warnings: string[] };
          try {
            if (importFormat.value === 'claude') {
              result = fromClaudeSettings(JSON.parse(mainTextarea.value || '{}'));
            } else if (importFormat.value === 'codex') {
              const rulesFiles = rulesTextarea.value.trim()
                ? [{ path: CODEX_RULES_PATH, content: rulesTextarea.value }]
                : [];
              result = fromCodex(mainTextarea.value, rulesFiles);
            } else {
              result = fromCursorCli(JSON.parse(mainTextarea.value || '{}'));
            }
          } catch (e) {
            importWarnings.appendChild(
              h('p', { class: 'severity-error' }, [`Could not parse: ${e instanceof Error ? e.message : String(e)}`])
            );
            return;
          }
          model = result.output;
          for (const w of result.warnings) {
            importWarnings.appendChild(h('p', {}, [w]));
          }
          render();
        },
      },
      ['Import into editor']
    )
  );
  importBox.appendChild(importWarnings);
  importSection.appendChild(importBox);
  root.appendChild(importSection);

  // ---- Rule tables ----
  const rulesSection = h('section', { class: 'guardrails-section' });
  rulesSection.appendChild(h('h2', {}, ['3. Guardrails']));
  const tableContainers: Record<RuleKind, HTMLElement> = {
    commands: h('div', {}),
    fileRead: h('div', {}),
    fileWrite: h('div', {}),
    webFetch: h('div', {}),
  };
  for (const section of RULE_SECTIONS) {
    rulesSection.appendChild(h('h3', {}, [section.title]));
    rulesSection.appendChild(tableContainers[section.key]);
  }

  const toggleRow = h('div', { class: 'toggle-row' });
  const networkSelect = h(
    'select',
    { 'data-testid': 'network-select', 'aria-label': 'Network access' },
    [h('option', { value: 'on' }, ['On']), h('option', { value: 'off' }, ['Off'])]
  ) as HTMLSelectElement;
  networkSelect.addEventListener('change', () => {
    model = { ...model, network: networkSelect.value === 'on' };
    renderPreview();
  });
  const sandboxSelect = h(
    'select',
    { 'data-testid': 'sandbox-select', 'aria-label': 'Sandbox level' },
    [
      h('option', { value: 'read-only' }, ['Read-only']),
      h('option', { value: 'workspace-write' }, ['Workspace write']),
      h('option', { value: 'full-access' }, ['Full access']),
    ]
  ) as HTMLSelectElement;
  sandboxSelect.addEventListener('change', () => {
    model = { ...model, sandbox: sandboxSelect.value as SandboxLevel };
    renderPreview();
  });
  const approvalSelect = h(
    'select',
    { 'data-testid': 'approval-select', 'aria-label': 'Approval mode' },
    [
      h('option', { value: 'always' }, ['Ask always']),
      h('option', { value: 'on-risk' }, ['Ask on risky actions']),
      h('option', { value: 'never' }, ['Never ask']),
    ]
  ) as HTMLSelectElement;
  approvalSelect.addEventListener('change', () => {
    model = { ...model, approval: approvalSelect.value as ApprovalMode };
    renderPreview();
  });
  toggleRow.appendChild(h('div', { class: 'toggle-field' }, [h('label', {}, ['Network']), networkSelect]));
  toggleRow.appendChild(h('div', { class: 'toggle-field' }, [h('label', {}, ['Sandbox']), sandboxSelect]));
  toggleRow.appendChild(h('div', { class: 'toggle-field' }, [h('label', {}, ['Approval']), approvalSelect]));
  rulesSection.appendChild(toggleRow);
  root.appendChild(rulesSection);

  // ---- Preview ----
  const previewSection = h('section', { class: 'guardrails-section' });
  previewSection.appendChild(h('h2', {}, ['4. Preview & download']));
  const globalActions = h('div', { class: 'global-actions' });
  globalActions.appendChild(
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        'data-testid': 'download-guardrails-json',
        onclick: () => downloadTextFile('guardrails.json', JSON.stringify(model, null, 2) + '\n'),
      },
      ['Download guardrails.json']
    )
  );
  globalActions.appendChild(
    h(
      'button',
      {
        type: 'button',
        'data-testid': 'download-all-zip',
        onclick: async () => {
          const claude = toClaudeSettings(model);
          const codex = toCodex(model);
          const cursor = toCursorCli(model);
          await downloadZip(
            [
              { path: '.claude/settings.json', content: claude.output },
              { path: 'config.toml', content: codex.output.configToml },
              { path: CODEX_RULES_PATH, content: codex.output.rulesFile },
              { path: '.cursor/cli.json', content: cursor.output },
              { path: 'guardrails.json', content: JSON.stringify(model, null, 2) + '\n' },
            ],
            'guardrails.zip'
          );
        },
      },
      ['Download all as .zip']
    )
  );
  previewSection.appendChild(globalActions);

  const grid = h('div', { class: 'preview-grid', 'data-testid': 'guardrails-preview-grid' });
  previewSection.appendChild(grid);
  root.appendChild(previewSection);

  // ---- Sync script ----
  const scriptSection = h('section', { class: 'guardrails-section sync-script-box' });
  scriptSection.appendChild(h('h2', {}, ['5. Keep it synced at commit time']));
  scriptSection.appendChild(
    h('p', {}, [
      'Copy this script into your repo as ',
      h('code', {}, ['scripts/sync-guardrails.mjs']),
      '. It has no dependencies and reads the ',
      h('code', {}, ['guardrails.json']),
      ' you just downloaded to write all three tool files — run it from a pre-commit hook so the files can never drift apart.',
    ])
  );
  scriptSection.appendChild(
    h('pre', { 'data-testid': 'sync-script-pre' }, [syncScriptSource])
  );
  const scriptActions = h('div', { class: 'card-actions' });
  scriptActions.appendChild(
    h(
      'button',
      {
        type: 'button',
        onclick: () => downloadTextFile('sync-guardrails.mjs', syncScriptSource),
      },
      ['Download sync-guardrails.mjs']
    )
  );
  scriptActions.appendChild(
    h(
      'button',
      {
        type: 'button',
        onclick: () =>
          navigator.clipboard?.writeText(syncScriptSource).catch(() => {
            /* clipboard API unavailable; nothing to fall back to in a CSP-locked page */
          }),
      },
      ['Copy script']
    )
  );
  scriptSection.appendChild(scriptActions);
  scriptSection.appendChild(h('p', {}, ['Sample pre-commit hook line (e.g. in .husky/pre-commit):']));
  scriptSection.appendChild(
    h('pre', {}, ['node scripts/sync-guardrails.mjs && git add .claude/settings.json config.toml .codex/rules/guardrails.rules .cursor/cli.json'])
  );
  root.appendChild(scriptSection);

  function renderRuleTable(kind: RuleKind, decisions: Decision[], placeholder: string): void {
    const container = tableContainers[kind];
    clear(container);
    const rules = model[kind];
    const table = h('table', { class: 'rule-table', 'data-testid': `rule-table-${kind}` });
    const tbody = h('tbody', {});
    rules.forEach((rule, idx) => {
      const patternInput = h('input', {
        type: 'text',
        value: rule.pattern,
        placeholder,
        'aria-label': `${kind} pattern ${idx + 1}`,
      }) as HTMLInputElement;
      patternInput.addEventListener('input', () => {
        const next = [...model[kind]];
        next[idx] = { ...next[idx], pattern: patternInput.value };
        model = { ...model, [kind]: next };
        renderPreview();
      });
      const decisionSelect = h(
        'select',
        { 'aria-label': `${kind} decision ${idx + 1}` },
        decisions.map((d) => h('option', { value: d }, [d]))
      ) as HTMLSelectElement;
      decisionSelect.value = rule.decision;
      decisionSelect.addEventListener('change', () => {
        const next = [...model[kind]];
        next[idx] = { ...next[idx], decision: decisionSelect.value as Decision };
        model = { ...model, [kind]: next };
        renderPreview();
      });
      const removeBtn = h(
        'button',
        {
          type: 'button',
          'aria-label': `Remove ${kind} rule ${idx + 1}`,
          onclick: () => {
            model = { ...model, [kind]: model[kind].filter((_, i) => i !== idx) };
            render();
          },
        },
        ['Remove']
      );
      tbody.appendChild(h('tr', {}, [h('td', {}, [patternInput]), h('td', {}, [decisionSelect]), h('td', {}, [removeBtn])]));
    });
    table.appendChild(tbody);
    container.appendChild(table);
    container.appendChild(
      h(
        'button',
        {
          type: 'button',
          'data-testid': `add-${kind}-rule`,
          onclick: () => {
            const next: PatternRule[] = [...model[kind], { pattern: '', decision: 'allow' }];
            model = { ...model, [kind]: next };
            render();
          },
        },
        [`+ Add rule`]
      )
    );
  }

  function previewCard(opts: {
    testId: string;
    title: string;
    files: { label: string; content: string }[];
    warnings: string[];
  }): HTMLElement {
    const card = h('div', { class: 'preview-card', 'data-testid': opts.testId });
    card.appendChild(h('h3', {}, [opts.title]));
    for (const file of opts.files) {
      card.appendChild(h('div', { class: 'file-label' }, [file.label]));
      card.appendChild(h('pre', {}, [file.content]));
    }
    const actions = h('div', { class: 'card-actions' });
    actions.appendChild(
      h(
        'button',
        {
          type: 'button',
          onclick: () => navigator.clipboard?.writeText(opts.files.map((f) => f.content).join('\n')).catch(() => {}),
        },
        ['Copy']
      )
    );
    for (const file of opts.files) {
      actions.appendChild(
        h(
          'button',
          { type: 'button', onclick: () => downloadTextFile(file.label, file.content) },
          [`Download ${file.label}`]
        )
      );
    }
    card.appendChild(actions);
    if (opts.warnings.length > 0) {
      const warnList = h('ul', { class: 'card-warnings' });
      for (const w of opts.warnings) warnList.appendChild(h('li', {}, [w]));
      card.appendChild(warnList);
    }
    return card;
  }

  function renderPreview(): void {
    clear(grid);
    const claude = toClaudeSettings(model);
    const codex = toCodex(model);
    const cursor = toCursorCli(model);

    grid.appendChild(
      previewCard({
        testId: 'preview-claude',
        title: 'Claude Code',
        files: [{ label: '.claude/settings.json', content: claude.output }],
        warnings: claude.warnings,
      })
    );
    grid.appendChild(
      previewCard({
        testId: 'preview-codex',
        title: 'OpenAI Codex',
        files: [
          { label: 'config.toml', content: codex.output.configToml },
          { label: CODEX_RULES_PATH, content: codex.output.rulesFile },
        ],
        warnings: codex.warnings,
      })
    );
    grid.appendChild(
      previewCard({
        testId: 'preview-cursor',
        title: 'Cursor',
        files: [{ label: '.cursor/cli.json', content: cursor.output }],
        warnings: cursor.warnings,
      })
    );
  }

  function render(): void {
    networkSelect.value = model.network ? 'on' : 'off';
    sandboxSelect.value = model.sandbox;
    approvalSelect.value = model.approval;
    for (const section of RULE_SECTIONS) {
      renderRuleTable(section.key, section.decisions, section.placeholder);
    }
    renderPreview();
  }

  render();
  return root;
}
