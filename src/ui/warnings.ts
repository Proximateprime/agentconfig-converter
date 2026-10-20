import type { Severity, Warning } from '../core/ir';
import { clear, h } from './dom';

const SEVERITY_ORDER: Severity[] = ['error', 'warn', 'info'];
const SEVERITY_LABEL: Record<Severity, string> = {
  error: 'Not converted',
  warn: 'Warnings',
  info: 'Info',
};

export function renderWarnings(container: HTMLElement, warnings: Warning[], onJump: (path: string) => void): void {
  clear(container);

  if (warnings.length === 0) {
    container.appendChild(
      h('p', { class: 'warnings-empty' }, ['No warnings — this conversion was lossless as far as the converter can tell.'])
    );
    return;
  }

  for (const severity of SEVERITY_ORDER) {
    const group = warnings.filter((w) => w.severity === severity);
    if (group.length === 0) continue;

    const section = h('div', { class: `warning-group severity-${severity}` });
    section.appendChild(h('h3', {}, [`${SEVERITY_LABEL[severity]} (${group.length})`]));
    const list = h('ul', {});
    for (const w of group) {
      const li = h('li', {});
      li.appendChild(document.createTextNode(w.message));
      const jumpPath = w.sourcePath || w.targetPath;
      if (jumpPath) {
        li.appendChild(document.createTextNode(' '));
        li.appendChild(
          h('button', { type: 'button', class: 'link-btn', onclick: () => onJump(jumpPath) }, [`[${jumpPath}]`])
        );
      }
      list.appendChild(li);
    }
    section.appendChild(list);
    container.appendChild(section);
  }
}
