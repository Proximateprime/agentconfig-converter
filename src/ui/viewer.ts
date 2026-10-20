import { clear, h } from './dom';

export function renderViewer(container: HTMLElement, path: string | undefined, content: string | undefined): void {
  clear(container);
  const toolbar = h('div', { class: 'viewer-toolbar' });
  toolbar.appendChild(h('span', {}, [path ?? 'Select a file to preview it.']));

  if (path !== undefined && content !== undefined) {
    const copyBtn = h('button', {
      type: 'button',
      onclick: async () => {
        await navigator.clipboard.writeText(content);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
      },
    });
    copyBtn.textContent = 'Copy';
    toolbar.appendChild(copyBtn);
  }
  container.appendChild(toolbar);

  const pre = h('pre', { class: 'viewer-content' });
  pre.textContent = content ?? '';
  container.appendChild(pre);
}
