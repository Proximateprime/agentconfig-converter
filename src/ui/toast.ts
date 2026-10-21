import { h } from './dom';

type ToastKind = 'success' | 'error' | 'info';

let region: HTMLElement | undefined;

function getRegion(): HTMLElement {
  if (!region) {
    // Top-centre, so it never sits under Netlify's bottom-right badge.
    region = h('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite', 'data-testid': 'toast-region' });
    document.body.appendChild(region);
  }
  return region;
}

/** Shows a short message at the top of the screen. Every click that has no on-screen result should call this. */
export function toast(message: string, kind: ToastKind = 'success', ms = 3200): void {
  const el = h('div', { class: `toast toast-${kind}`, 'data-testid': 'toast' }, [message]);
  const r = getRegion();
  while (r.children.length >= 3) r.firstElementChild?.remove();
  r.appendChild(el);
  setTimeout(() => el.classList.add('toast-out'), ms - 300);
  setTimeout(() => el.remove(), ms);
}

/** Scrolls an element into view and briefly highlights it, so the user sees where their click landed. */
export function reveal(el: Element | null | undefined): void {
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  el.classList.remove('flash');
  void (el as HTMLElement).offsetWidth;
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1400);
}

/** Temporarily swaps a button's label (e.g. "Copied!") as inline confirmation. */
export function flashLabel(btn: HTMLElement, text: string, ms = 1500): void {
  const original = btn.dataset.label ?? btn.textContent ?? '';
  btn.dataset.label = original;
  btn.textContent = text;
  clearTimeout(Number(btn.dataset.timer));
  btn.dataset.timer = String(
    window.setTimeout(() => {
      btn.textContent = original;
      delete btn.dataset.label;
    }, ms)
  );
}
