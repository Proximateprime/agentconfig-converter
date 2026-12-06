import './styles.css';
import type { ConvertOptions, Format, InputFile, OutputFile, Warning } from './core/ir';
import { DEFAULT_OPTIONS } from './core/ir';
import { detectFormat } from './core/detect';
import { convert } from './core/convert';
import { ZipTooLargeError } from './core/zip';
import { clear, h } from './ui/dom';
import { renderFileTree } from './ui/tree';
import { renderViewer } from './ui/viewer';
import { renderWarnings } from './ui/warnings';
import { downloadTextFile, downloadZip } from './ui/download';
import { filesFromDataTransferItems, filesFromFileList } from './ui/dnd';
import { getExample } from './ui/examples';
import { renderDocs } from './ui/docs';
import { renderLogoMark, renderWordmark } from './ui/logo';
import { renderTabs } from './ui/tabs';
import { renderGuardrailsTab } from './ui/guardrails-editor';
import { renderCheckSyncTab } from './ui/check-sync';
import { createFeedbackForm } from './ui/feedback-form';
import { createPrivacyModal } from './ui/privacy';
import { reveal, toast } from './ui/toast';

const FORMAT_LABEL: Record<Format, string> = {
  claude: 'Claude Code',
  codex: 'OpenAI Codex',
  cursor: 'Cursor',
};

const BASE_TITLE = 'AgentConfig · Sync Claude Code, Codex and Cursor settings';

function buildRulesAndSkillsTab(): HTMLElement {
  interface AppState {
    files: InputFile[];
    sourceChoice: Format | 'auto';
    target: Format;
    options: ConvertOptions;
    selectedInputPath?: string;
    selectedOutputPath?: string;
    error?: string;
  }

  const state: AppState = {
    files: [],
    sourceChoice: 'auto',
    target: 'cursor',
    options: { ...DEFAULT_OPTIONS },
  };

  let outputs: OutputFile[] = [];
  let warnings: Warning[] = [];

  function effectiveSource(): Format | undefined {
    if (state.sourceChoice === 'auto') return detectFormat(state.files);
    return state.sourceChoice;
  }

  function allowedTargets(): Format[] {
    const src = effectiveSource();
    return (['claude', 'codex', 'cursor'] as Format[]).filter((f) => f !== src);
  }

  function runConversion(): void {
    state.error = undefined;
    const src = effectiveSource();
    if (!src || state.files.length === 0) {
      outputs = [];
      warnings = [];
      return;
    }
    const targets = allowedTargets();
    if (!targets.includes(state.target)) {
      state.target = targets[0];
    }
    try {
      const result = convert(state.files, src, state.target, state.options);
      outputs = result.outputs;
      warnings = result.warnings;
    } catch (e) {
      outputs = [];
      warnings = [];
      state.error = e instanceof Error ? e.message : String(e);
    }
  }

  const root = h('div', {});
  root.appendChild(h('p', { class: 'tab-intro' }, ['Convert CLAUDE.md, AGENTS.md, .cursor/rules and skills between tools.']));

  const controls = h('section', { class: 'controls', 'aria-labelledby': 'controls-heading' });
  controls.appendChild(h('h2', { id: 'controls-heading' }, ['1. Add your files']));

  const examplesRow = h('div', { class: 'examples-row' }, [h('strong', {}, ['Try an example:'])]);
  for (const fmt of ['claude', 'codex', 'cursor'] as Format[]) {
    examplesRow.appendChild(
      h(
        'button',
        {
          type: 'button',
          'data-testid': `example-btn-${fmt}`,
          onclick: () => {
            state.files = getExample(fmt);
            state.sourceChoice = fmt;
            state.selectedInputPath = state.files[0]?.path;
            state.selectedOutputPath = undefined;
            render();
            reveal(panels);
            toast(`Loaded the ${FORMAT_LABEL[fmt]} example (${state.files.length} files). Converted output is on the right ↓`);
          },
        },
        [FORMAT_LABEL[fmt]]
      )
    );
  }
  controls.appendChild(examplesRow);

  const pasteContainer = h('div', { 'data-testid': 'paste-container' });
  controls.appendChild(pasteContainer);

  let pastedPaths = new Set<string>();

  function addPasteFileRow(initialPath = '', initialContent = ''): void {
    const row = h('div', { class: 'paste-file' });
    const pathInput = h('input', {
      type: 'text',
      'aria-label': 'File path (e.g. CLAUDE.md or .cursor/rules/react.mdc)',
      placeholder: 'File path, e.g. CLAUDE.md',
      value: initialPath,
      'data-testid': 'paste-filename-input',
    }) as HTMLInputElement;
    const removeBtn = h('button', {
      type: 'button',
      'aria-label': 'Remove this pasted file',
      onclick: () => {
        row.remove();
        syncPasteFilesIntoState();
        if (!pasteContainer.querySelector('.paste-file')) addPasteFileRow();
      },
    });
    removeBtn.textContent = 'Remove';
    const rowHeader = h('div', { class: 'paste-file-header' }, [pathInput, removeBtn]);

    const textarea = h('textarea', {
      'aria-label': 'File content',
      placeholder: 'Paste file content here…',
      'data-testid': 'paste-content-textarea',
    }) as HTMLTextAreaElement;
    textarea.value = initialContent;

    pathInput.addEventListener('input', syncPasteFilesIntoState);
    textarea.addEventListener('input', syncPasteFilesIntoState);

    row.appendChild(rowHeader);
    row.appendChild(textarea);
    pasteContainer.appendChild(row);
  }

  function syncPasteFilesIntoState(): void {
    const rows = Array.from(pasteContainer.querySelectorAll('.paste-file'));
    const pasted: InputFile[] = rows
      .map((row) => {
        const path = (row.querySelector('input[type="text"]') as HTMLInputElement).value.trim();
        const content = (row.querySelector('textarea') as HTMLTextAreaElement).value;
        return { path, content };
      })
      .filter((f) => f.path);

    const nonPastedFiles = state.files.filter((f) => !pastedPaths.has(f.path));
    pastedPaths = new Set(pasted.map((f) => f.path));
    state.files = [...nonPastedFiles, ...pasted];
    render();
  }

  const fileActionsRow = h('div', { class: 'file-actions-row' }, [
    h('button', {
      type: 'button',
      onclick: () => {
        addPasteFileRow();
        (pasteContainer.lastElementChild?.querySelector('input') as HTMLInputElement | null)?.focus();
      },
    }, ['+ Add another pasted file']),
  ]);
  controls.appendChild(fileActionsRow);

  const filePickerInput = h('input', {
    type: 'file',
    multiple: true,
    id: 'file-picker-input-el',
    class: 'visually-hidden-input',
    'data-testid': 'file-picker-input',
  }) as HTMLInputElement;
  filePickerInput.addEventListener('change', async () => {
    if (!filePickerInput.files) return;
    await ingestFiles(filePickerInput.files);
    filePickerInput.value = '';
  });

  const folderPickerInput = h('input', {
    type: 'file',
    multiple: true,
    webkitdirectory: true,
    id: 'folder-picker-input-el',
    class: 'visually-hidden-input',
    'data-testid': 'folder-picker-input',
  }) as HTMLInputElement;
  folderPickerInput.addEventListener('change', async () => {
    if (!folderPickerInput.files) return;
    await ingestFiles(folderPickerInput.files);
    folderPickerInput.value = '';
  });

  const dropzone = h(
    'div',
    {
      class: 'dropzone',
      'data-testid': 'dropzone',
      ondragover: (ev: Event) => {
        ev.preventDefault();
        dropzone.classList.add('dragover');
      },
      ondragleave: () => dropzone.classList.remove('dragover'),
      ondrop: async (ev: Event) => {
        ev.preventDefault();
        dropzone.classList.remove('dragover');
        const dt = (ev as DragEvent).dataTransfer;
        if (!dt) return;
        try {
          const dropped = dt.items && dt.items.length > 0 ? await filesFromDataTransferItems(dt.items) : await filesFromFileList(dt.files);
          mergeFiles(dropped);
        } catch (e) {
          state.error = e instanceof ZipTooLargeError ? e.message : `Could not read the dropped files: ${e instanceof Error ? e.message : e}`;
          render();
          toast(state.error, 'error', 5000);
        }
      },
    },
    ['Drag & drop files, folders, or a .zip here']
  );
  controls.appendChild(dropzone);

  const fileInputRow = h('div', { class: 'file-actions-row' }, [
    h('div', { class: 'file-input-group' }, [
      h('label', { class: 'btn', for: 'file-picker-input-el' }, ['Choose files']),
      filePickerInput,
      h('span', { class: 'file-input-label' }, ['Pick one or more files, or a .zip']),
    ]),
    h('div', { class: 'file-input-group' }, [
      h('label', { class: 'btn', for: 'folder-picker-input-el' }, ['Choose folder']),
      folderPickerInput,
      h('span', { class: 'file-input-label' }, ['Pick a whole project folder']),
    ]),
  ]);
  controls.appendChild(fileInputRow);

  async function ingestFiles(fileList: FileList): Promise<void> {
    try {
      const files = await filesFromFileList(fileList);
      mergeFiles(files);
    } catch (e) {
      state.error = e instanceof ZipTooLargeError ? e.message : `Could not read the selected files: ${e instanceof Error ? e.message : e}`;
      render();
      toast(state.error, 'error', 5000);
    }
  }

  function mergeFiles(newFiles: InputFile[]): void {
    if (newFiles.length === 0) {
      toast('No readable files found in what you picked.', 'error');
      return;
    }
    const byPath = new Map(state.files.map((f) => [f.path, f] as const));
    for (const f of newFiles) byPath.set(f.path, f);
    state.files = Array.from(byPath.values());
    if (!state.selectedInputPath && state.files.length > 0) {
      state.selectedInputPath = state.files[0].path;
    }
    render();
    reveal(panels);
    const src = effectiveSource();
    if (src) {
      toast(`Added ${newFiles.length} file${newFiles.length === 1 ? '' : 's'} (${FORMAT_LABEL[src]}). Output is ready ↓`);
    } else if (newFiles.some((f) => /settings\.json$|config\.toml$|cli\.json$/.test(f.path))) {
      toast('That looks like a permissions file — those go in the Guardrails tab. This tab converts CLAUDE.md / AGENTS.md / rules / skills.', 'info', 7000);
    } else {
      toast('Added the files, but I could not tell which tool they are for. Pick a Source format below.', 'info', 6000);
    }
  }

  const formatRow = h('div', { class: 'controls-row' });
  const detectedLabel = h('span', { class: 'field-hint', 'data-testid': 'detected-source-label' });
  const targetHint = h('span', { class: 'field-hint' });

  const sourceSelect = h('select', {
    'aria-label': 'Source format',
    'data-testid': 'source-select',
    onchange: (ev: Event) => {
      state.sourceChoice = (ev.target as HTMLSelectElement).value as Format | 'auto';
      render();
    },
  }) as HTMLSelectElement;

  const targetSelect = h('select', {
    'aria-label': 'Target format',
    'data-testid': 'target-select',
    onchange: (ev: Event) => {
      state.target = (ev.target as HTMLSelectElement).value as Format;
      render();
    },
  }) as HTMLSelectElement;

  formatRow.appendChild(h('div', { class: 'field' }, [h('label', { for: 'source-select' }, ['Source format']), sourceSelect, detectedLabel]));
  formatRow.appendChild(h('div', { class: 'field' }, [h('label', { for: 'target-select' }, ['Target format']), targetSelect, targetHint]));
  controls.appendChild(h('h2', {}, ['2. Choose formats']));
  controls.appendChild(formatRow);

  const optionsRow = h('div', { class: 'options-row' });
  const optionDefs: { key: keyof ConvertOptions; label: string }[] = [
    { key: 'splitSections', label: 'Split CLAUDE.md/AGENTS.md sections into separate Cursor rules' },
    { key: 'intelligentRulesAsAgentsMdSections', label: 'Put intelligent/manual rules into AGENTS.md instead of a skill' },
    { key: 'emitGuardrails', label: 'Add advisory Guardrails section from permissions.deny' },
    { key: 'bridgeClaudeToAgentsMd', label: 'Claude: import @AGENTS.md instead of copying it' },
    { key: 'nestedDocsForDirGlobs', label: 'Emit nested dir/AGENTS.md for directory-scoped rules' },
  ];
  for (const def of optionDefs) {
    const checkbox = h('input', { type: 'checkbox' }) as HTMLInputElement;
    checkbox.checked = state.options[def.key];
    checkbox.addEventListener('change', () => {
      state.options = { ...state.options, [def.key]: checkbox.checked };
      render();
    });
    optionsRow.appendChild(h('label', {}, [checkbox, def.label]));
  }
  controls.appendChild(h('h2', {}, ['3. Options']));
  controls.appendChild(optionsRow);

  root.appendChild(controls);

  const errorBanner = h('div', { class: 'error-banner', style: 'display:none' });
  root.appendChild(errorBanner);

  const panels = h('section', { class: 'panels' });
  const inputPanel = h('div', { class: 'panel' });
  inputPanel.appendChild(h('h2', {}, ['Input']));
  const inputBody = h('div', { class: 'panel-body' });
  const inputTreeWrap = h('div', { class: 'tree-wrap', 'data-testid': 'input-tree' });
  const inputViewer = h('div', { class: 'viewer', 'data-testid': 'input-viewer' });
  inputBody.appendChild(inputTreeWrap);
  inputBody.appendChild(inputViewer);
  inputPanel.appendChild(inputBody);

  const outputPanel = h('div', { class: 'panel' });
  outputPanel.appendChild(h('h2', {}, ['Output']));
  const outputBody = h('div', { class: 'panel-body' });
  const outputTreeWrap = h('div', { class: 'tree-wrap', 'data-testid': 'output-tree' });
  const outputViewer = h('div', { class: 'viewer', 'data-testid': 'output-viewer' });
  outputBody.appendChild(outputTreeWrap);
  outputBody.appendChild(outputViewer);
  outputPanel.appendChild(outputBody);

  const downloadRow = h('div', { class: 'download-row' });
  outputPanel.appendChild(downloadRow);

  panels.appendChild(inputPanel);
  panels.appendChild(outputPanel);
  root.appendChild(panels);

  const warningsSection = h('section', { class: 'warnings', 'aria-labelledby': 'warnings-heading', 'data-testid': 'warnings-panel' });
  warningsSection.appendChild(h('h2', { id: 'warnings-heading' }, ['Warnings']));
  const warningsBody = h('div', {});
  warningsSection.appendChild(warningsBody);
  root.appendChild(warningsSection);

  root.appendChild(renderDocs());

  addPasteFileRow();

  function render(): void {
    runConversion();

    clear(sourceSelect);
    sourceSelect.appendChild(h('option', { value: 'auto' }, ['Auto-detect']));
    for (const fmt of ['claude', 'codex', 'cursor'] as Format[]) {
      sourceSelect.appendChild(h('option', { value: fmt }, [FORMAT_LABEL[fmt]]));
    }
    sourceSelect.value = state.sourceChoice;

    const detected = effectiveSource();
    detectedLabel.textContent =
      state.sourceChoice === 'auto'
        ? detected
          ? `Detected: ${FORMAT_LABEL[detected]}`
          : state.files.length > 0
            ? 'Could not auto-detect — pick a format manually.'
            : ''
        : '';

    clear(targetSelect);
    for (const fmt of allowedTargets()) {
      targetSelect.appendChild(h('option', { value: fmt }, [FORMAT_LABEL[fmt]]));
    }
    targetSelect.value = state.target;
    targetHint.textContent = '';

    if (state.error) {
      errorBanner.textContent = state.error;
      errorBanner.setAttribute('style', 'display:block');
    } else {
      errorBanner.setAttribute('style', 'display:none');
    }

    clear(inputTreeWrap);
    inputTreeWrap.appendChild(
      renderFileTree(state.files.map((f) => f.path), state.selectedInputPath, (path) => {
        state.selectedInputPath = path;
        render();
      })
    );
    const selectedInput = state.files.find((f) => f.path === state.selectedInputPath);
    renderViewer(inputViewer, selectedInput?.path, selectedInput?.content);

    if (!state.selectedOutputPath || !outputs.some((o) => o.path === state.selectedOutputPath)) {
      state.selectedOutputPath = outputs[0]?.path;
    }
    clear(outputTreeWrap);
    outputTreeWrap.appendChild(
      renderFileTree(outputs.map((o) => o.path), state.selectedOutputPath, (path) => {
        state.selectedOutputPath = path;
        render();
      })
    );
    const selectedOutput = outputs.find((o) => o.path === state.selectedOutputPath);
    renderViewer(outputViewer, selectedOutput?.path, selectedOutput?.content);

    clear(downloadRow);
    if (outputs.length === 1) {
      downloadRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            'data-testid': 'download-file-btn',
            onclick: () => downloadTextFile(outputs[0].path, outputs[0].content),
          },
          [`Download ${outputs[0].path}`]
        )
      );
    }
    if (outputs.length > 0) {
      downloadRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: outputs.length > 1 ? 'primary' : '',
            'data-testid': 'download-zip-btn',
            onclick: () => downloadZip(outputs),
          },
          ['Download all as .zip']
        )
      );
    }

    renderWarnings(warningsBody, warnings, (path) => {
      if (state.files.some((f) => f.path === path)) {
        state.selectedInputPath = path;
      } else if (outputs.some((o) => o.path === path)) {
        state.selectedOutputPath = path;
      }
      render();
    });
  }

  render();
  return root;
}

// ---------- App shell ----------

const app = document.getElementById('app')!;

let activeTabId = 'guardrails';
const TAB_TITLES: Record<string, string> = {
  guardrails: 'Guardrails',
  rules: 'Rules & skills',
  sync: 'Check sync',
};

const feedbackForm = createFeedbackForm(() => TAB_TITLES[activeTabId] ?? activeTabId);
const privacyModal = createPrivacyModal(() => {
  privacyModal.close();
  feedbackForm.open();
});

// Hero diagram: one guardrails file fans out to the three tool files it generates.
function heroFlow(): HTMLElement {
  const target = (tool: string, name: string, file: string) =>
    h('li', { class: 'flow-target', 'data-tool': tool }, [h('span', { class: 'flow-tool' }, [name]), h('code', {}, [file])]);
  return h('div', { class: 'hero-flow', 'aria-hidden': 'true' }, [
    h('div', { class: 'flow-source' }, [h('span', { class: 'flow-tool' }, ['Your rules']), h('code', {}, ['guardrails.json'])]),
    h('div', { class: 'flow-wires' }, []),
    h('ul', { class: 'flow-targets' }, [
      target('claude', 'Claude Code', '.claude/settings.json'),
      target('codex', 'OpenAI Codex', 'config.toml'),
      target('cursor', 'Cursor', '.cursor/cli.json'),
    ]),
  ]);
}

const header = h('header', { class: 'site-header' }, [
  h('div', { class: 'brand-row' }, [renderLogoMark(), renderWordmark()]),
  h('div', { class: 'hero' }, [
    h('div', { class: 'hero-copy' }, [
      h('h1', {}, ['One set of guardrails for Claude Code, Codex and Cursor.']),
      h('p', { class: 'tagline' }, [
        'Paste the settings.json or config.toml you already have (or try the example) and get matching permission files for Claude Code, Codex and Cursor — so you’re not hand-maintaining three separate files.',
      ]),
      h('p', { class: 'privacy-line', 'data-testid': 'privacy-banner' }, ['Runs in your browser. No uploads, no tracking. Free while in early access.']),
    ]),
    heroFlow(),
  ]),
]);
app.appendChild(header);

const main = h('main', {});
app.appendChild(main);

const guardrailsPanel = h('div', { class: 'tab-panel', 'data-testid': 'tab-panel-guardrails' }, [renderGuardrailsTab()]);
const rulesPanel = h('div', { class: 'tab-panel', 'data-testid': 'tab-panel-rules' }, [buildRulesAndSkillsTab()]);
const syncPanel = h('div', { class: 'tab-panel', 'data-testid': 'tab-panel-sync' }, [
  h('p', { class: 'tab-intro' }, ['Paste the Claude and Codex files you already have and see exactly where they disagree.']),
  renderCheckSyncTab(),
]);

const bar = renderTabs(
  [
    { id: 'guardrails', label: 'Guardrails', panel: guardrailsPanel },
    { id: 'rules', label: 'Rules & skills', panel: rulesPanel },
    { id: 'sync', label: 'Check sync', panel: syncPanel },
  ],
  'guardrails'
);
app.insertBefore(bar, main);

for (const btn of Array.from(bar.querySelectorAll('.tab-btn'))) {
  btn.addEventListener('click', () => {
    const id = (btn as HTMLElement).dataset.testid?.replace('tab-', '');
    if (id) {
      activeTabId = id;
      document.title = `${BASE_TITLE} · ${TAB_TITLES[id]}`;
    }
  });
}
document.title = `${BASE_TITLE} · ${TAB_TITLES.guardrails}`;

main.appendChild(guardrailsPanel);
main.appendChild(rulesPanel);
main.appendChild(syncPanel);

app.appendChild(
  h('footer', { class: 'site-footer' }, [
    h('p', {}, ['AgentConfig is an independent, open tool built by one person. Not affiliated with Anthropic, OpenAI, or Cursor.']),
    h('p', { class: 'footer-links' }, [
      h('button', { type: 'button', class: 'link-btn', 'data-testid': 'open-feedback-btn', onclick: () => feedbackForm.open() }, [
        'What else do you need?',
      ]),
      ' · ',
      h('button', { type: 'button', class: 'link-btn', 'data-testid': 'open-privacy-btn', onclick: () => privacyModal.open() }, ['Privacy']),
    ]),
  ])
);
