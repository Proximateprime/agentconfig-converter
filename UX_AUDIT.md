# UX audit — AgentConfig (live site), 2026-10-21

Method: `scripts/ux-walkthrough.mjs` drives the LIVE site (https://agentconfig-converter.netlify.app) with real
Playwright clicks (`locator.click`, file chooser, keyboard) at 1280x800 and 390x844, as a first-time visitor with no
files. For each control it records whether the page visibly changed (DOM mutation / download / dialog) within ~1s,
plus console errors and CSP violations. Raw results: `screenshots/ux-audit-before/results.json`; screenshots in
`screenshots/ux-audit-before/`.

Why the existing tests passed: they use `getByTestId(...).click()` (which auto-scrolls to the target), then assert on
DOM text anywhere on the page. They never check that the user can *see* a result, never run behind Netlify's injected
badge (local `vite preview` has none), never run as the site owner (owner HUD), and treat a silent `Copy` as passing.

## Problems found (before)

| # | Where | What a person sees | Root cause |
|---|-------|--------------------|-----------|
| 1 | Guardrails: **Starter: cautious / let it run tests / Start from scratch** (the first buttons on the page) | Click → nothing happens. | The editor and previews they change are 1–2 screens below the fold (`desktop-01-landing.png`). No scroll, no toast, no selected state. "Start from scratch" on a fresh page changes literally nothing (model is already empty). **This is the main "buttons don't work".** |
| 2 | Rules & skills: **Load example: Claude Code / OpenAI Codex / Cursor** | Click → nothing visible. | Same: input/output panels render far below the paste boxes, options and dropzone. |
| 3 | Guardrails preview cards: **Copy** (x3) and **Copy script** | Click → nothing. | `navigator.clipboard?.writeText(...).catch(() => {})` — no "Copied!" feedback, and any failure (no permission, not focused, older Edge policy) is swallowed with no fallback. Walkthrough: 0 DOM change for every Copy. |
| 4 | Rules viewer **Copy** | Works when clipboard is allowed; when it is not, an unhandled promise rejection and no message. | `await navigator.clipboard.writeText` with no try/catch or fallback. |
| 5 | Every **Download** button | File appears in the browser's download tray only; nothing on the page. | No in-page confirmation; errors in zip creation would be silent. |
| 6 | Bottom-right controls (mobile: the footer **Privacy** link; desktop: anything scrolled under the badge) | Click → nothing (Playwright: "`iframe#nl-badge-frame` intercepts pointer events"). | Netlify's free-tier "Powered by Netlify" badge is a fixed iframe at z-index 2147483645 in the bottom-right. The page had no bottom clearance, so the last controls on the page sit permanently under it at 390px. Local preview has no badge, so tests never saw it. |
| 7 | Site owner only (Mark, logged into Netlify) | CSP error in console: inline script refused. | The CSP allows the sha256 of the **public** badge's inline script only. Owners get the `owner-private` HUD, whose srcdoc inline script hashes to `sha256-Ob/z7smzKJGFdMGHiYHvik0pzOqdUCQ9Qa2zSrkvshs=` — blocked by both the header CSP and the `<meta>` CSP (srcdoc iframes inherit the page CSP). Harmless to the app's buttons but noisy, and exactly the kind of thing only a real owner session sees. |
| 8 | Guardrails **Import into editor** with an empty box | Click → editor silently wiped. | Empty input is parsed as `{}` and replaces the model with no message. |
| 9 | Guardrails import | Must pick the right "Format" by hand; no way to upload a file even though the tagline says "paste the settings.json and config.toml you already have". | No upload control, no format auto-detection. |
| 10 | Check sync, fresh page | Already says "No mismatches — Claude and Codex agree on every rule." before anything is pasted. | `render()` runs on load and diffs two empty defaults. |
| 11 | Check sync **Make Codex match Claude / Make Claude match Codex** | With an empty or invalid side, silently overwrites the other box with defaults (data loss). Invalid JSON is treated as `{}` without telling you. | `safeJson()` swallows parse errors; no guard on empty source; no confirmation of what changed. |
| 12 | Landing (someone arriving from an X reply) | Three tabs, five numbered sections, a long tagline; no single obvious first step, no example that shows value. | No "get started" choice; primary styling on three different buttons in the Guardrails tab. |
| 13 | Privacy → **Open the feedback form** | Feedback opens stacked over Privacy; closing it lands back in Privacy. | Privacy dialog not closed before opening feedback. |

No CSP violations or console errors were seen for an anonymous visitor in Chromium (desktop or mobile); `form-action 'none'`
does not affect feedback because it is sent with `fetch` (connect-src 'self').

## Fixes
See "After" section below (filled in after deploy).
