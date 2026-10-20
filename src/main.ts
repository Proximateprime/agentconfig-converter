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

const FORMAT_LABEL: Record<Format, string> = {
  claude: 'Claude Code',
  codex: 'OpenAI Codex',
  cursor: 'Cursor',
};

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

// ---------- DOM building ----------

const app = document.getElementById('app')!;

const header = h('header', { class: 'site-header' }, [
  h('h1', {}, ['AgentConfig Converter']),
  h('p', { class: 'tagline' }, ['Convert AI coding-agent config files between Claude Code, OpenAI Codex, and Cursor.']),
  h('div', { class: 'privacy-banner', 'data-testid': 'privacy-banner' }, [
    '🔒 Runs entirely in your browser. Your files never leave this page. No upload, no analytics, no tracking.',
  ]),
]);

const main = h('main', {});

// --- Controls section ---
const controls = h('section', { class: 'controls', 'aria-labelledby': 'controls-heading' });
controls.appendChild(h('h2', { id: 'controls-heading' }, ['1. Add your files']));

const examplesRow = h('div', { class: 'examples-row' }, [h('strong', {}, ['Load example:'])]);
for (const fmt of ['claude', 'codex', 'cursor'] as Format[]) {
  const btn = h(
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
      },
    },
    [FORMAT_LABEL[fmt]]
  );
  examplesRow.appendChild(btn);
}
controls.appendChild(examplesRow);

const pasteContainer = h('div', { 'data-testid': 'paste-container' });
controls.appendChild(pasteContainer);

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
    },
  });
  removeBtn.textContent = 'Remove';
  const header = h('div', { class: 'paste-file-header' }, [pathInput, removeBtn]);

  const textarea = h('textarea', {
    'aria-label': 'File content',
    placeholder: 'Paste file content here…',
    'data-testid': 'paste-content-textarea',
  }) as HTMLTextAreaElement;
  textarea.value = initialContent;

  pathInput.addEventListener('input', syncPasteFilesIntoState);
  textarea.addEventListener('input', syncPasteFilesIntoState);

  row.appendChild(header);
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

let pastedPaths = new Set<string>();

const fileActionsRow = h('div', { class: 'file-actions-row' }, [
  h(
    'button',
    {
      type: 'button',
      onclick: () => {
        addPasteFileRow();
      },
    },
    ['+ Add another pasted file']
  ),
]);
controls.appendChild(fileActionsRow);

const filePickerInput = h('input', {
  type: 'file',
  multiple: true,
  'aria-label': 'Choose files or a .zip archive',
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
  'aria-label': 'Choose a folder',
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
      const dropped = dt.items && dt.items.length > 0 ? await filesFromDataTransferItems(dt.items) : await filesFromFileList(dt.files);
      mergeFiles(dropped);
    },
  },
  ['Drag & drop files, folders, or a .zip here']
);
controls.appendChild(dropzone);
controls.appendChild(h('div', { class: 'file-actions-row' }, [filePickerInput, folderPickerInput]));

async function ingestFiles(fileList: FileList): Promise<void> {
  try {
    const files = await filesFromFileList(fileList);
    mergeFiles(files);
  } catch (e) {
    state.error = e instanceof ZipTooLargeError ? e.message : `Could not read the selected files: ${e instanceof Error ? e.message : e}`;
    render();
  }
}

function mergeFiles(newFiles: InputFile[]): void {
  const byPath = new Map(state.files.map((f) => [f.path, f] as const));
  for (const f of newFiles) byPath.set(f.path, f);
  state.files = Array.from(byPath.values());
  if (!state.selectedInputPath && state.files.length > 0) {
    state.selectedInputPath = state.files[0].path;
  }
  render();
}

// --- format/options row ---
const formatRow = h('div', { class: 'controls-row' });

const detectedLabel = h('span', { 'data-testid': 'detected-source-label' });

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

formatRow.appendChild(
  h('div', { class: 'field' }, [h('label', { for: 'source-select' }, ['Source format']), sourceSelect, detectedLabel])
);
formatRow.appendChild(h('div', { class: 'field' }, [h('label', { for: 'target-select' }, ['Target format']), targetSelect]));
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

main.appendChild(controls);

// --- Error banner ---
const errorBanner = h('div', { class: 'error-banner', style: 'display:none' });
main.appendChild(errorBanner);

// --- Panels ---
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
main.appendChild(panels);

// --- Warnings ---
const warningsSection = h('section', { class: 'warnings', 'aria-labelledby': 'warnings-heading', 'data-testid': 'warnings-panel' });
warningsSection.appendChild(h('h2', { id: 'warnings-heading' }, ['Warnings']));
const warningsBody = h('div', {});
warningsSection.appendChild(warningsBody);
main.appendChild(warningsSection);

// --- Docs ---
main.appendChild(renderDocs());

app.appendChild(header);
app.appendChild(main);
app.appendChild(
  h('footer', { class: 'site-footer' }, [
    'AgentConfig Converter is an independent, open tool. Not affiliated with Anthropic, OpenAI, or Cursor.',
  ])
);

addPasteFileRow();

// ---------- Render ----------

function render(): void {
  runConversion();

  // Format selects.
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

  // Error banner.
  if (state.error) {
    errorBanner.textContent = state.error;
    errorBanner.setAttribute('style', 'display:block');
  } else {
    errorBanner.setAttribute('style', 'display:none');
  }

  // Input tree + viewer.
  clear(inputTreeWrap);
  inputTreeWrap.appendChild(
    renderFileTree(state.files.map((f) => f.path), state.selectedInputPath, (path) => {
      state.selectedInputPath = path;
      render();
    })
  );
  const selectedInput = state.files.find((f) => f.path === state.selectedInputPath);
  renderViewer(inputViewer, selectedInput?.path, selectedInput?.content);

  // Output tree + viewer.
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

  // Download buttons.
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

  // Warnings.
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
