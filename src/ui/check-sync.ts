import { CODEX_RULES_PATH, diffGuardrails, emptyGuardrails, fromClaudeSettings, fromCodex, toClaudeSettings, toCodex, type GuardrailsModel, type SyncRow } from '../core/guardrails';
import { clear, h } from './dom';
import { copyWithFeedback } from './clipboard';
import { reveal, toast } from './toast';
import { EXAMPLE_CLAUDE_SETTINGS } from './guardrails-editor';

const EXAMPLE_CODEX_TOML = 'approval_policy = "never"\nsandbox_mode = "workspace-write"\n\n[sandbox_workspace_write]\nnetwork_access = true\n';
const EXAMPLE_CODEX_RULES = 'prefix_rule(pattern=["npm", "run", "test"], decision="allow")\nprefix_rule(pattern=["git", "push"], decision="allow")\n';

const KIND_LABEL: Record<SyncRow['kind'], string> = {
  command: 'Command',
  fileRead: 'File read',
  fileWrite: 'File write',
  webFetch: 'Web fetch',
  network: 'Setting',
  sandbox: 'Setting',
  approval: 'Setting',
};

function decisionCell(value: unknown): HTMLElement {
  if (value === undefined) return h('td', { class: 'decision-missing' }, ['(not set)']);
  const text = String(value);
  const cls = text === 'allow' ? 'decision-allow' : text === 'deny' ? 'decision-deny' : text === 'ask' ? 'decision-ask' : '';
  return h('td', { class: cls }, [text]);
}

export function renderCheckSyncTab(): HTMLElement {
  const root = h('div', {});

  const inputSection = h('section', { class: 'guardrails-section' });
  inputSection.appendChild(h('h2', {}, ['Paste what you have']));
  inputSection.appendChild(
    h('p', {}, ['Paste your current Claude settings.json and Codex config.toml (plus its .rules file, if you have one). This shows exactly where they disagree — it never leaves your browser.'])
  );

  const grid = h('div', { class: 'sync-grid' });
  const claudeTextarea = h('textarea', {
    'aria-label': 'Claude .claude/settings.json',
    placeholder: 'Paste .claude/settings.json here…',
    'data-testid': 'sync-claude-input',
  }) as HTMLTextAreaElement;
  const codexTomlTextarea = h('textarea', {
    'aria-label': 'Codex config.toml',
    placeholder: 'Paste config.toml here…',
    'data-testid': 'sync-codex-toml-input',
  }) as HTMLTextAreaElement;
  const codexRulesTextarea = h('textarea', {
    'aria-label': 'Codex .rules file (optional)',
    placeholder: 'Optional: paste .codex/rules/*.rules content here…',
    'data-testid': 'sync-codex-rules-input',
  }) as HTMLTextAreaElement;

  const copyBtn = (ta: HTMLTextAreaElement, what: string, testId: string) =>
    h('button', {
      type: 'button',
      class: 'small',
      'data-testid': testId,
      onclick: (ev: Event) => {
        if (!ta.value.trim()) return toast(`The ${what} box is empty — nothing to copy.`, 'error');
        void copyWithFeedback(ta.value, ev.currentTarget as HTMLElement, what, ta);
      },
    }, ['Copy']);
  grid.appendChild(
    h('div', { class: 'field' }, [
      h('div', { class: 'label-row' }, [h('label', { for: 'sync-claude' }, ['Claude .claude/settings.json']), copyBtn(claudeTextarea, 'settings.json', 'sync-copy-claude')]),
      claudeTextarea,
    ])
  );
  claudeTextarea.id = 'sync-claude';
  codexTomlTextarea.id = 'sync-codex-toml';
  const codexCol = h('div', { class: 'field' }, [
    h('div', { class: 'label-row' }, [h('label', { for: 'sync-codex-toml' }, ['Codex config.toml (+ .rules below)']), copyBtn(codexTomlTextarea, 'config.toml', 'sync-copy-codex-toml')]),
    codexTomlTextarea,
    h('div', { class: 'label-row' }, [h('span', { class: 'field-hint' }, ['.rules file (optional)']), copyBtn(codexRulesTextarea, '.rules file', 'sync-copy-codex-rules')]),
    codexRulesTextarea,
  ]);
  grid.appendChild(codexCol);
  inputSection.appendChild(grid);

  const compareBtn = h(
    'button',
    {
      type: 'button',
      class: 'primary',
      'data-testid': 'compare-btn',
      onclick: () => {
        const n = render();
        reveal(resultSection);
        if (n === undefined) toast('Paste at least one file first, or press “Try an example”.', 'error');
        else toast(n === 0 ? 'Checked: no mismatches.' : `Checked: ${n} mismatch${n === 1 ? '' : 'es'} found.`, n === 0 ? 'success' : 'info');
      },
    },
    ['Check sync']
  );
  const exampleBtn = h(
    'button',
    {
      type: 'button',
      'data-testid': 'sync-example-btn',
      onclick: () => {
        claudeTextarea.value = EXAMPLE_CLAUDE_SETTINGS;
        codexTomlTextarea.value = EXAMPLE_CODEX_TOML;
        codexRulesTextarea.value = EXAMPLE_CODEX_RULES;
        const n = render();
        reveal(resultSection);
        toast(`Loaded an example pair that disagrees — ${n ?? 0} mismatches highlighted.`, 'info');
      },
    },
    ['Try an example']
  );
  inputSection.appendChild(h('div', { class: 'global-actions' }, [compareBtn, exampleBtn]));
  const parseError = h('p', { class: 'severity-error', 'data-testid': 'sync-parse-error', role: 'alert' });
  inputSection.appendChild(parseError);
  root.appendChild(inputSection);

  const resultSection = h('section', { class: 'guardrails-section', 'data-testid': 'sync-result-section' });
  resultSection.appendChild(h('h2', {}, ['Where they disagree']));
  const actionsRow = h('div', { class: 'global-actions' });

  function parseClaudeOrExplain(): GuardrailsModel | undefined {
    if (!claudeTextarea.value.trim()) {
      parseError.textContent = 'Paste your Claude settings.json first — there is nothing to copy from.';
      return undefined;
    }
    try {
      return fromClaudeSettings(JSON.parse(claudeTextarea.value)).output;
    } catch (e) {
      parseError.textContent = `Your Claude settings.json isn't valid JSON (${e instanceof Error ? e.message : String(e)}). Fix it first — nothing was changed.`;
      return undefined;
    }
  }

  const makeCodexMatchBtn = h(
    'button',
    {
      type: 'button',
      'data-testid': 'make-codex-match-claude',
      onclick: () => {
        clear(parseError);
        const claudeModel = parseClaudeOrExplain();
        if (!claudeModel) return toast(parseError.textContent ?? '', 'error', 5000);
        const codexOut = toCodex(claudeModel);
        codexTomlTextarea.value = codexOut.output.configToml;
        codexRulesTextarea.value = codexOut.output.rulesFile;
        render();
        reveal(codexCol);
        toast('Codex config.toml and .rules now match Claude. Use the Copy buttons to grab them.');
      },
    },
    ['Make Codex match Claude']
  );
  const makeClaudeMatchBtn = h(
    'button',
    {
      type: 'button',
      'data-testid': 'make-claude-match-codex',
      onclick: () => {
        clear(parseError);
        if (!codexTomlTextarea.value.trim() && !codexRulesTextarea.value.trim()) {
          parseError.textContent = 'Paste your Codex config.toml first — there is nothing to copy from.';
          return toast(parseError.textContent, 'error', 5000);
        }
        const codexModel = fromCodex(codexTomlTextarea.value, codexRulesTextarea.value.trim() ? [{ path: CODEX_RULES_PATH, content: codexRulesTextarea.value }] : []).output;
        const claudeOut = toClaudeSettings(codexModel);
        claudeTextarea.value = claudeOut.output;
        render();
        reveal(claudeTextarea.parentElement);
        toast('Claude settings.json now matches Codex. Use the Copy button to grab it.');
      },
    },
    ['Make Claude match Codex']
  );
  actionsRow.appendChild(makeCodexMatchBtn);
  actionsRow.appendChild(makeClaudeMatchBtn);
  resultSection.appendChild(actionsRow);

  const tableWrap = h('div', { class: 'table-scroll', 'data-testid': 'sync-table-wrap' });
  resultSection.appendChild(tableWrap);
  root.appendChild(resultSection);

  /** Renders the diff. Returns the mismatch count, or undefined when nothing has been pasted yet. */
  function render(): number | undefined {
    clear(parseError);
    if (!claudeTextarea.value.trim() && !codexTomlTextarea.value.trim() && !codexRulesTextarea.value.trim()) {
      clear(tableWrap);
      tableWrap.appendChild(
        h('p', { class: 'empty-hint', 'data-testid': 'sync-empty' }, ['Nothing to compare yet. Paste your files above and press “Check sync”, or press “Try an example”.'])
      );
      return undefined;
    }
    let claudeModel: GuardrailsModel;
    let codexModel: GuardrailsModel;
    try {
      claudeModel = claudeTextarea.value.trim() ? fromClaudeSettings(JSON.parse(claudeTextarea.value)).output : emptyGuardrails();
    } catch (e) {
      parseError.textContent = `Your Claude settings.json isn't valid JSON (${e instanceof Error ? e.message : String(e)}) — it was compared as empty. Check for a missing comma, quote or bracket.`;
      claudeModel = emptyGuardrails();
    }
    const rulesFiles = codexRulesTextarea.value.trim() ? [{ path: CODEX_RULES_PATH, content: codexRulesTextarea.value }] : [];
    codexModel = fromCodex(codexTomlTextarea.value, rulesFiles).output;

    const rows = diffGuardrails(claudeModel, codexModel);
    clear(tableWrap);
    const table = h('table', { class: 'sync-table', 'data-testid': 'sync-table' });
    table.appendChild(h('thead', {}, [h('tr', {}, [h('th', {}, ['Kind']), h('th', {}, ['Rule']), h('th', {}, ['Claude']), h('th', {}, ['Codex'])])]));
    const tbody = h('tbody', {});
    for (const row of rows) {
      const tr = h('tr', { class: row.mismatch ? 'mismatch' : '' }, [
        h('td', {}, [KIND_LABEL[row.kind]]),
        h('td', {}, [row.pattern]),
        decisionCell(row.claude),
        decisionCell(row.codex),
      ]);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    const mismatchCount = rows.filter((r) => r.mismatch).length;
    tableWrap.appendChild(
      h('p', { 'data-testid': 'sync-mismatch-count' }, [
        mismatchCount === 0 ? 'No mismatches — Claude and Codex agree on every rule.' : `${mismatchCount} mismatch(es) found.`,
      ])
    );
    return mismatchCount;
  }

  render();
  return root;
}
