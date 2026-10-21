import { clear, h } from './dom';
import { copyWithFeedback } from './clipboard';

export function renderViewer(container: HTMLElement, path: string | undefined, content: string | undefined): void {
  clear(container);
  const toolbar = h('div', { class: 'viewer-toolbar' });
  const pre = h('pre', { class: 'viewer-content' });
  toolbar.appendChild(h('span', {}, [path ?? 'No file selected yet.']));

  if (path !== undefined && content !== undefined) {
    const copyBtn = h('button', {
      type: 'button',
      onclick: () => void copyWithFeedback(content, copyBtn, path, pre),
    });
    copyBtn.textContent = 'Copy';
    toolbar.appendChild(copyBtn);
  }
  container.appendChild(toolbar);
  pre.textContent = content ?? '';
  container.appendChild(pre);
}
