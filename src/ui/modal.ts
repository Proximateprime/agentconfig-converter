import { h } from './dom';

/** A native <dialog>-backed modal: built-in focus handling, Esc-to-close, and a backdrop click to close. */
export function createModal(testId: string, titleText: string, body: HTMLElement): { dialog: HTMLDialogElement; open: () => void; close: () => void } {
  const closeBtn = h('button', { type: 'button', class: 'modal-close', 'aria-label': `Close ${titleText}` }, ['×']);
  const header = h('div', { class: 'modal-header' }, [h('h2', {}, [titleText]), closeBtn]);
  const dialog = h('dialog', { class: 'modal', 'data-testid': testId }, [header, body]) as HTMLDialogElement;

  closeBtn.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });

  document.body.appendChild(dialog);

  return {
    dialog,
    open: () => dialog.showModal(),
    close: () => dialog.close(),
  };
}
