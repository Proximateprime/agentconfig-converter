import { FEEDBACK_MESSAGE_MAX_LENGTH, encodeFeedbackBody, isLikelySpam, validateFeedback } from '../core/feedback';
import { clear, h } from './dom';
import { createModal } from './modal';

type Status = 'idle' | 'submitting' | 'success' | 'error';

/** Creates the "What else do you need?" feedback dialog once; returns a function to open it. */
export function createFeedbackForm(getCurrentPage: () => string): { open: () => void } {
  let status: Status = 'idle';
  let lastErrors: string[] = [];

  const nameInput = h('input', { type: 'text', id: 'feedback-name', 'data-testid': 'feedback-name' }) as HTMLInputElement;
  const emailInput = h('input', { type: 'email', id: 'feedback-email', 'data-testid': 'feedback-email' }) as HTMLInputElement;
  const messageInput = h('textarea', {
    id: 'feedback-message',
    'data-testid': 'feedback-message',
    maxlength: String(FEEDBACK_MESSAGE_MAX_LENGTH),
  }) as HTMLTextAreaElement;
  // Netlify-style honeypot: a real-looking field that's invisible to people but visible to bots
  // that fill in every field. tabindex=-1 + aria-hidden keep it out of the human tab order.
  const honeypot = h('input', {
    type: 'text',
    name: 'bot-field',
    class: 'visually-hidden-input',
    tabindex: '-1',
    'aria-hidden': 'true',
    autocomplete: 'off',
    'data-testid': 'feedback-honeypot',
  }) as HTMLInputElement;

  const statusEl = h('div', { class: 'feedback-status', 'aria-live': 'polite', 'data-testid': 'feedback-status' });
  const submitBtn = h('button', { type: 'submit', class: 'primary', 'data-testid': 'feedback-submit' }, ['Send']);
  const retryBtn = h(
    'button',
    { type: 'button', 'data-testid': 'feedback-retry', onclick: () => void submit() },
    ['Retry']
  );

  const form = h('form', { class: 'feedback-form', novalidate: true, 'data-testid': 'feedback-form' }, [
    h('p', {}, ['Tell me what you need. I read every one of these myself — there’s no backend database, just a Netlify Forms inbox only I can see.']),
    h('div', { class: 'field' }, [
      h('label', { for: 'feedback-message' }, [`What else do you need? (required, up to ${FEEDBACK_MESSAGE_MAX_LENGTH} characters)`]),
      messageInput,
    ]),
    h('div', { class: 'field' }, [h('label', { for: 'feedback-name' }, ['Name (optional)']), nameInput]),
    h('div', { class: 'field' }, [h('label', { for: 'feedback-email' }, ['Email, if you want a reply (optional)']), emailInput]),
    honeypot,
    statusEl,
    h('div', { class: 'global-actions' }, [submitBtn]),
  ]);

  async function submit(): Promise<void> {
    const input = {
      message: messageInput.value,
      name: nameInput.value,
      email: emailInput.value,
      page: getCurrentPage(),
      botField: honeypot.value,
    };

    if (isLikelySpam(input)) {
      // Pretend success so automated submitters don't learn anything useful — nothing is actually sent.
      status = 'success';
      render();
      return;
    }

    const { valid, errors } = validateFeedback(input);
    if (!valid) {
      status = 'error';
      lastErrors = errors;
      render();
      return;
    }

    status = 'submitting';
    lastErrors = [];
    render();

    try {
      const res = await fetch('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: encodeFeedbackBody(input),
      });
      if (!res.ok) throw new Error(`Unexpected status ${res.status}`);
      status = 'success';
    } catch {
      status = 'error';
      lastErrors = [];
    }
    render();
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void submit();
  });

  function render(): void {
    clear(statusEl);
    submitBtn.toggleAttribute('disabled', status === 'submitting');
    if (status === 'submitting') {
      statusEl.appendChild(h('p', { class: 'feedback-status-sending' }, ['Sending…']));
    } else if (status === 'success') {
      statusEl.appendChild(h('p', { class: 'feedback-status-success' }, ['Thanks. I read every one of these.']));
    } else if (status === 'error') {
      if (lastErrors.length > 0) {
        for (const e of lastErrors) statusEl.appendChild(h('p', { class: 'feedback-status-error' }, [e]));
      } else {
        statusEl.appendChild(h('p', { class: 'feedback-status-error' }, ["That didn't send. Try again in a minute."]));
        statusEl.appendChild(retryBtn);
      }
    }
  }

  const modal = createModal('feedback-dialog', 'What else do you need?', form);

  return {
    open: () => {
      status = 'idle';
      lastErrors = [];
      render();
      modal.open();
      messageInput.focus();
    },
  };
}
