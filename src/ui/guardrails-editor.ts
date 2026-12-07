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
import { copyWithFeedback } from './clipboard';
import { reveal, toast } from './toast';
import syncScriptSource from '../../scripts/sync-guardrails.mjs?raw';

type RuleKind = 'commands' | 'fileRead' | 'fileWrite' | 'webFetch';

const RULE_SECTIONS: { key: RuleKind; title: string; placeholder: string; decisions: Decision[] }[] = [
  { key: 'commands', title: 'Commands', placeholder: 'e.g. npm run *', decisions: ['allow', 'ask', 'deny'] },
  { key: 'fileRead', title: 'File reads', placeholder: 'e.g. ./.env*', decisions: ['allow', 'deny'] },
  { key: 'fileWrite', title: 'File writes / edits', placeholder: 'e.g. src/**', decisions: ['allow', 'deny'] },
  { key: 'webFetch', title: 'Web fetch domains', placeholder: 'e.g. docs.github.com', decisions: ['allow', 'ask', 'deny'] },
];

/** A realistic Claude Code settings.json used by "Try an example". */
export const EXAMPLE_CLAUDE_SETTINGS = JSON.stringify(
  {
    permissions: {
      allow: ['Bash(npm run test *)', 'Bash(npm run lint *)', 'Bash(git commit *)', 'Read(./src/**)', 'WebFetch(domain:docs.github.com)'],
      ask: ['Bash(git push *)'],
      deny: ['Bash(rm -rf *)', 'Read(./.env*)', 'Edit(./.env*)'],
    },
    defaultMode: 'default',
    sandbox: { enabled: true, network: false },
  },
  null,
  2
);

type ImportFormat = 'claude' | 'codex' | 'cursor';
const IMPORT_LABEL: Record<ImportFormat, string> = {
  claude: 'Claude settings.json',
  codex: 'Codex config.toml',
  cursor: 'Cursor cli.json',
};

/** Best-effort guess of what was pasted/uploaded, so people don't have to pick a format by hand. */
export function guessImportFormat(text: string, fileName = ''): ImportFormat | undefined {
  const name = fileName.toLowerCase();
  if (name.endsWith('.toml') || name.endsWith('.rules')) return 'codex';
  if (name.endsWith('cli.json')) return 'cursor';
  const t = text.trim();
  if (!t) return undefined;
  if (t.startsWith('{')) return /"(Shell|Read|Write)\(/.test(t) && !/"(Bash|Edit|WebFetch)\(/.test(t) ? 'cursor' : 'claude';
  if (/^\s*(approval_policy|sandbox_mode|model|\[)/m.test(t) || /prefix_rule\(/.test(t)) return 'codex';
  return undefined;
}

function countRules(m: GuardrailsModel): number {
  return m.commands.length + m.fileRead.length + m.fileWrite.length + m.webFetch.length;
}

export function renderGuardrailsTab(): HTMLElement {
  let model: GuardrailsModel = emptyGuardrails();
  const root = h('div', { class: 'guardrails-layout' });

  // ---- Start here: one obvious first step ----
  const start = h('section', { class: 'guardrails-section start-card', 'data-testid': 'start-card' });
  start.appendChild(h('h2', {}, ['Start here']));
  start.appendChild(h('p', { class: 'start-sub' }, ['Pick one. Everything happens in your browser — nothing is uploaded.']));
  const choices = h('div', { class: 'start-choices' });
  const choice = (testId: string, title: string, sub: string, primary: boolean, onclick: () => void) =>
    h('button', { type: 'button', class: primary ? 'start-choice primary' : 'start-choice', 'data-testid': testId, onclick }, [
      h('strong', {}, [title]),
      h('span', {}, [sub]),
    ]);
  choices.appendChild(
    choice('start-example', 'Try an example', 'See a real settings.json turned into Codex and Cursor files', true, () => {
      importFormat.value = 'claude';
      mainTextarea.value = EXAMPLE_CLAUDE_SETTINGS;
      rulesTextarea.value = '';
      updateDetectedHint();
      if (doImport('Loaded an example Claude settings.json. Here it is for all three tools ↓')) reveal(previewSection);
    })
  );
  choices.appendChild(
    choice('start-import', 'Paste or upload your config', 'settings.json, config.toml or cli.json', false, () => {
      reveal(importSection);
      mainTextarea.focus({ preventScroll: true });
      toast('Paste your file into the box, or press “Upload a file”.', 'info');
    })
  );
  choices.appendChild(
    choice('start-scratch', 'Start from scratch', 'An empty editor — add rules one by one', false, () => {
      model = emptyGuardrails();
      clear(importWarnings);
      render();
      reveal(rulesSection);
      (rulesSection.querySelector('[data-testid="add-commands-rule"]') as HTMLElement | null)?.focus({ preventScroll: true });
      toast('Blank editor ready. Add your first rule below.', 'info');
    })
  );
  start.appendChild(choices);
  const starterRow = h('div', { class: 'starter-row', 'data-testid': 'starter-row' }, [h('span', { class: 'field-hint' }, ['Or load a starter:'])]);
  for (const starter of STARTER_TEMPLATES) {
    starterRow.appendChild(
      h(
        'button',
        {
          type: 'button',
          'data-testid': `starter-${starter.id}`,
          onclick: () => {
            model = starter.build();
            clear(importWarnings);
            render();
            reveal(rulesSection);
            toast(`Loaded “${starter.label.replace(/^Starter:\s*/, '')}” — ${countRules(model)} rules. Edit them below.`);
          },
        },
        [starter.label.replace(/^Starter:\s*/, '')]
      )
    );
  }
  start.appendChild(starterRow);
  root.appendChild(start);

  // ---- Import ----
  const importSection = h('section', { class: 'guardrails-section', 'data-testid': 'import-section' });
  importSection.appendChild(h('h2', {}, ['Paste or upload your config']));
  const importFormat = h(
    'select',
    { 'aria-label': 'Import format', 'data-testid': 'import-format', id: 'import-format' },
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
    placeholder: 'Codex only, optional: paste .codex/rules/*.rules content here…',
    'data-testid': 'import-rules-textarea',
  }) as HTMLTextAreaElement;
  const importWarnings = h('div', { class: 'import-warnings', 'data-testid': 'import-warnings', 'aria-live': 'polite' });
  const detectedHint = h('span', { class: 'field-hint', 'data-testid': 'import-detected' });
  let formatPickedByHand = false;
  importFormat.addEventListener('change', () => {
    formatPickedByHand = true;
    updateDetectedHint();
  });
  function updateDetectedHint(): void {
    rulesTextarea.hidden = importFormat.value !== 'codex' && !rulesTextarea.value.trim();
    const guess = guessImportFormat(mainTextarea.value);
    detectedHint.textContent = guess && !formatPickedByHand ? `Looks like a ${IMPORT_LABEL[guess]}.` : '';
  }
  mainTextarea.addEventListener('input', () => {
    const guess = guessImportFormat(mainTextarea.value);
    if (guess && !formatPickedByHand) importFormat.value = guess;
    updateDetectedHint();
  });

  const fileInput = h('input', {
    type: 'file',
    id: 'import-file-input',
    class: 'visually-hidden-input',
    accept: '.json,.toml,.rules,application/json,text/plain',
    multiple: true,
    'data-testid': 'import-file-input',
  }) as HTMLInputElement;
  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files ?? []);
    fileInput.value = '';
    if (files.length === 0) return;
    try {
      for (const f of files) {
        const text = await f.text(); // read locally; never sent anywhere
        if (f.name.toLowerCase().endsWith('.rules')) {
          rulesTextarea.value = text;
          importFormat.value = 'codex';
        } else {
          mainTextarea.value = text;
          const guess = guessImportFormat(text, f.name);
          if (guess) importFormat.value = guess;
        }
      }
      formatPickedByHand = false;
      updateDetectedHint();
      if (doImport(`Imported ${files.map((f) => f.name).join(' + ')}`)) reveal(rulesSection);
    } catch (e) {
      showImportError(`Couldn't read that file: ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  importBox.appendChild(
    h('div', { class: 'import-top-row' }, [
      h('button', { type: 'button', 'data-testid': 'import-upload-btn', onclick: () => fileInput.click() }, ['Upload a file…']),
      fileInput,
      h('div', { class: 'field inline-field' }, [h('label', { for: 'import-format' }, ['Format']), importFormat]),
      detectedHint,
    ])
  );
  importBox.appendChild(mainTextarea);
  importBox.appendChild(rulesTextarea);

  function showImportError(msg: string): void {
    clear(importWarnings);
    importWarnings.appendChild(h('p', { class: 'severity-error', role: 'alert' }, [msg]));
    toast(msg, 'error', 5000);
  }

  /** Parses the import box into the editor. Returns true on success. Never wipes the editor on bad input. */
  function doImport(successMsg?: string): boolean {
    clear(importWarnings);
    const fmt = importFormat.value as ImportFormat;
    if (!mainTextarea.value.trim() && !(fmt === 'codex' && rulesTextarea.value.trim())) {
      showImportError('Nothing to import yet — paste a file into the box above or press “Upload a file”.');
      mainTextarea.focus();
      return false;
    }
    let result: { output: GuardrailsModel; warnings: string[] };
    try {
      if (fmt === 'claude') {
        result = fromClaudeSettings(JSON.parse(mainTextarea.value));
      } else if (fmt === 'codex') {
        const rulesFiles = rulesTextarea.value.trim() ? [{ path: CODEX_RULES_PATH, content: rulesTextarea.value }] : [];
        result = fromCodex(mainTextarea.value, rulesFiles);
      } else {
        result = fromCursorCli(JSON.parse(mainTextarea.value));
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      const guess = guessImportFormat(mainTextarea.value);
      const hint = guess && guess !== fmt ? ` It looks like a ${IMPORT_LABEL[guess]} — switch Format to that and try again.` : ' Check for a missing comma, quote or bracket.';
      showImportError(`That isn't a valid ${IMPORT_LABEL[fmt]} (${detail}).${hint}`);
      return false;
    }
    model = result.output;
    for (const w of result.warnings) importWarnings.appendChild(h('p', {}, [w]));
    render();
    toast(successMsg ?? `Imported ${countRules(model)} rules from your ${IMPORT_LABEL[fmt]}. Edit them below.`);
    return true;
  }

  importBox.appendChild(
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        'data-testid': 'import-btn',
        onclick: () => {
          if (doImport()) reveal(rulesSection);
        },
      },
      ['Import into editor']
    )
  );
  importBox.appendChild(importWarnings);
  importSection.appendChild(importBox);
  root.appendChild(importSection);
  updateDetectedHint();

  // ---- Rule tables ----
  const rulesSection = h('section', { class: 'guardrails-section', 'data-testid': 'rules-section' });
  rulesSection.appendChild(h('h2', {}, ['Your guardrails']));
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
  const previewSection = h('section', { class: 'guardrails-section', 'data-testid': 'preview-section' });
  previewSection.appendChild(h('h2', {}, ['Your files for each tool']));
  const globalActions = h('div', { class: 'global-actions' });
  globalActions.appendChild(
    h(
      'button',
      {
        type: 'button',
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
        class: 'primary',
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
  scriptSection.appendChild(h('h2', {}, ['Optional: keep them synced at commit time']));
  scriptSection.appendChild(
    h('p', {}, [
      'Copy this script into your repo as ',
      h('code', {}, ['scripts/sync-guardrails.mjs']),
      '. It has no dependencies and reads the ',
      h('code', {}, ['guardrails.json']),
      ' you just downloaded to write all three tool files — run it from a pre-commit hook so the files can never drift apart.',
    ])
  );
  const scriptPre = h('pre', { 'data-testid': 'sync-script-pre' }, [syncScriptSource]);
  // The script is long; keep it folded so the page ends with the actions, not 150 lines of code.
  const scriptDetails = h('details', { class: 'script-details' }, [
    h('summary', {}, ['Show the script and the pre-commit line']),
    scriptPre,
  ]);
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
        'data-testid': 'copy-sync-script',
        onclick: (ev: Event) =>
          void copyWithFeedback(syncScriptSource, ev.currentTarget as HTMLElement, 'the sync script', scriptPre).then((ok) => {
            // If the browser blocked copying, unfold the script so the selected text is visible.
            if (!ok) scriptDetails.open = true;
          }),
      },
      ['Copy script']
    )
  );
  scriptSection.appendChild(scriptActions);
  scriptDetails.appendChild(h('p', {}, ['Sample pre-commit hook line (e.g. in .husky/pre-commit):']));
  scriptDetails.appendChild(
    h('pre', {}, ['node scripts/sync-guardrails.mjs && git add .claude/settings.json config.toml .codex/rules/guardrails.rules .cursor/cli.json'])
  );
  scriptSection.appendChild(scriptDetails);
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
    if (rules.length === 0) {
      container.appendChild(h('p', { class: 'empty-hint' }, ['No rules yet — press “+ Add rule”.']));
    } else {
      container.appendChild(table);
    }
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
            const inputs = tableContainers[kind].querySelectorAll<HTMLInputElement>('input[type="text"]');
            inputs[inputs.length - 1]?.focus();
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
          'data-testid': `${opts.testId}-copy`,
          onclick: (ev: Event) =>
            void copyWithFeedback(
              opts.files.map((f) => f.content).join('\n'),
              ev.currentTarget as HTMLElement,
              opts.files.map((f) => f.label).join(' + '),
              card.querySelector('pre')
            ),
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
