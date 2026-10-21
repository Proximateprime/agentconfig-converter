import { h } from './dom';
import { createModal } from './modal';

/** Creates the Privacy dialog once; returns a function to open it. `openFeedback` lets the deletion-request link jump straight to the feedback form. */
export function createPrivacyModal(openFeedback: () => void): { open: () => void; close: () => void } {
  const body = h('div', { class: 'privacy-body' }, [
    h('p', {}, [
      'AgentConfig runs entirely in your browser. Everything on the Guardrails, Rules & skills, and Check sync tabs — files you paste or drop, the guardrails you build, every conversion — stays on your device. None of it is sent anywhere, ever.',
    ]),
    h('h3', {}, ['The one exception: the feedback form']),
    h('p', {}, [
      'If you use the ',
      h('strong', {}, ['“What else do you need?”']),
      ' form, I store what you submit — your message, and your name/email only if you chose to give them — using Netlify Forms, the same host that serves this site. That submission is the only network request this app ever makes, and only happens when you press Send.',
    ]),
    h('h3', {}, ['Who can see it']),
    h('p', {}, ['Only me (the person who built this). There’s no team, no database I run separately, and no analytics tool watching you use the app.']),
    h('h3', {}, ['What it’s used for']),
    h('p', {}, ['Deciding what to build next. Nothing is sold, shared, or used for ads or retargeting — I don’t have an ads account for this project.']),
    h('h3', {}, ['Asking me to delete your submission']),
    h('p', {}, [
      'Use the feedback form and say you’d like a prior submission removed (mention roughly when you sent it, or what it said). I’ll delete it.',
    ]),
    h(
      'button',
      { type: 'button', class: 'primary', 'data-testid': 'privacy-open-feedback', onclick: () => openFeedback() },
      ['Open the feedback form']
    ),
  ]);

  const modal = createModal('privacy-dialog', 'Privacy', body);
  return { open: () => modal.open(), close: () => modal.close() };
}
