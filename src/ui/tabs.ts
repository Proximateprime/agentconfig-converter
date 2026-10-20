import { h } from './dom';

export interface TabDef {
  id: string;
  label: string;
  panel: HTMLElement;
}

/** Renders a tab bar + the given panels, toggling `.active` on click. Returns the tab bar element. */
export function renderTabs(tabs: TabDef[], initialId: string): HTMLElement {
  const bar = h('div', { class: 'tab-bar', role: 'tablist' });
  const buttons = new Map<string, HTMLButtonElement>();

  function activate(id: string): void {
    for (const tab of tabs) {
      const isActive = tab.id === id;
      tab.panel.classList.toggle('active', isActive);
      buttons.get(tab.id)?.classList.toggle('active', isActive);
      buttons.get(tab.id)?.setAttribute('aria-selected', String(isActive));
    }
  }

  for (const tab of tabs) {
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'tab-btn',
        role: 'tab',
        'data-testid': `tab-${tab.id}`,
        onclick: () => activate(tab.id),
      },
      [tab.label]
    ) as HTMLButtonElement;
    buttons.set(tab.id, btn);
    bar.appendChild(btn);
  }

  activate(initialId);
  return bar;
}
