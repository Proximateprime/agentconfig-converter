import { flashLabel, toast } from './toast';

function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.opacity = '0';
  // Inside an open <dialog> the textarea must live in the dialog to be focusable.
  (document.querySelector('dialog[open]') ?? document.body).appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

function selectContents(el: Element): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * Copies text with visible feedback on the button. Tries the async Clipboard API, falls back to execCommand,
 * and if both are blocked selects `selectTarget` so the user can press Ctrl+C themselves.
 */
export async function copyWithFeedback(text: string, btn: HTMLElement, what: string, selectTarget?: Element | null): Promise<boolean> {
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) ok = legacyCopy(text);
  if (ok) {
    flashLabel(btn, 'Copied!');
    toast(`Copied ${what} to your clipboard.`);
  } else {
    if (selectTarget) selectContents(selectTarget);
    flashLabel(btn, 'Press Ctrl+C', 2500);
    toast(`Your browser blocked automatic copying. ${selectTarget ? 'The text is selected — press Ctrl+C (⌘C on Mac).' : 'Select the text and press Ctrl+C.'}`, 'error', 5000);
  }
  return ok;
}
