import { CODEX_RULES_PATH, diffGuardrails, emptyGuardrails, fromClaudeSettings, fromCodex, toClaudeSettings, toCodex, type GuardrailsModel, type SyncRow } from '../core/guardrails';
import { clear, h } from './dom';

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

  grid.appendChild(h('div', { class: 'field' }, [h('label', {}, ['Claude .claude/settings.json']), claudeTextarea]));
  const codexCol = h('div', { class: 'field' }, [h('label', {}, ['Codex config.toml (+ .rules below)']), codexTomlTextarea, codexRulesTextarea]);
  grid.appendChild(codexCol);
  inputSection.appendChild(grid);

  const compareBtn = h(
    'button',
    { type: 'button', class: 'primary', 'data-testid': 'compare-btn', onclick: () => render() },
    ['Check sync']
  );
  inputSection.appendChild(compareBtn);
  const parseError = h('p', { class: 'severity-error', 'data-testid': 'sync-parse-error' });
  inputSection.appendChild(parseError);
  root.appendChild(inputSection);

  const resultSection = h('section', { class: 'guardrails-section' });
  resultSection.appendChild(h('h2', {}, ['Where they disagree']));
  const actionsRow = h('div', { class: 'global-actions' });
  const makeCodexMatchBtn = h(
    'button',
    {
      type: 'button',
      'data-testid': 'make-codex-match-claude',
      onclick: () => {
        const claudeModel = fromClaudeSettings(safeJson(claudeTextarea.value)).output;
        const codexOut = toCodex(claudeModel);
        codexTomlTextarea.value = codexOut.output.configToml;
        codexRulesTextarea.value = codexOut.output.rulesFile;
        render();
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
        const codexModel = fromCodex(codexTomlTextarea.value, codexRulesTextarea.value.trim() ? [{ path: CODEX_RULES_PATH, content: codexRulesTextarea.value }] : []).output;
        const claudeOut = toClaudeSettings(codexModel);
        claudeTextarea.value = claudeOut.output;
        render();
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

  function safeJson(text: string): unknown {
    if (!text.trim()) return {};
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  }

  function render(): void {
    clear(parseError);
    let claudeModel: GuardrailsModel;
    let codexModel: GuardrailsModel;
    try {
      claudeModel = claudeTextarea.value.trim() ? fromClaudeSettings(JSON.parse(claudeTextarea.value)).output : emptyGuardrails();
    } catch (e) {
      parseError.textContent = `Could not parse Claude settings.json: ${e instanceof Error ? e.message : String(e)}`;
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
  }

  render();
  return root;
}
