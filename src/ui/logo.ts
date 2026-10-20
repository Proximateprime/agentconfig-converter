/**
 * Original mark: two curly braces with a two-way arrow between them, standing in for
 * "sync your config between tools". Static trusted SVG string, not user data.
 */
const LOGO_SVG = `
<svg viewBox="0 0 72 40" width="36" height="20" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
  <text x="-2" y="31" font-family="'JetBrains Mono', ui-monospace, monospace" font-size="30" font-weight="700" fill="#F5A524">{</text>
  <polygon points="30,13 22,20 30,27" fill="#F5A524"/>
  <line x1="30" y1="20" x2="42" y2="20" stroke="#F5A524" stroke-width="3" stroke-linecap="round"/>
  <polygon points="42,13 50,20 42,27" fill="#F5A524"/>
  <text x="46" y="31" font-family="'JetBrains Mono', ui-monospace, monospace" font-size="30" font-weight="700" fill="#F5A524">}</text>
</svg>
`.trim();

export function renderLogoMark(): HTMLElement {
  const span = document.createElement('span');
  span.className = 'logo-mark';
  span.innerHTML = LOGO_SVG;
  return span;
}

export function renderWordmark(): HTMLElement {
  const span = document.createElement('span');
  span.className = 'wordmark';
  span.innerHTML = '<span class="wordmark-agent">Agent</span><span class="wordmark-config">Config</span>';
  return span;
}
