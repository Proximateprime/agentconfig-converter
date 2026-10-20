/** Pure validation + encoding for the feedback form. No DOM, no fetch — see src/ui/feedback-form.ts. */

export const FEEDBACK_MESSAGE_MAX_LENGTH = 2000;

export interface FeedbackInput {
  message: string;
  name?: string;
  email?: string;
  page?: string;
  /** Honeypot field — must stay empty for real submissions. */
  botField?: string;
}

export interface FeedbackValidation {
  valid: boolean;
  errors: string[];
}

export function validateFeedback(input: FeedbackInput): FeedbackValidation {
  const errors: string[] = [];
  const message = input.message.trim();

  if (!message) {
    errors.push('Tell me what you need — this field can’t be empty.');
  } else if (message.length > FEEDBACK_MESSAGE_MAX_LENGTH) {
    errors.push(`Keep it under ${FEEDBACK_MESSAGE_MAX_LENGTH} characters (currently ${message.length}).`);
  }

  if (input.email && input.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.push('That doesn’t look like a valid email — leave it blank if you’d rather not share one.');
  }

  return { valid: errors.length === 0, errors };
}

/** Bot submissions fill every field, including ones no human sees — treat a non-empty honeypot as spam. */
export function isLikelySpam(input: FeedbackInput): boolean {
  return Boolean(input.botField && input.botField.trim());
}

/** Builds the application/x-www-form-urlencoded body Netlify Forms expects. */
export function encodeFeedbackBody(input: FeedbackInput): string {
  const params = new URLSearchParams();
  params.set('form-name', 'feedback');
  params.set('message', input.message.trim());
  params.set('name', input.name?.trim() ?? '');
  params.set('email', input.email?.trim() ?? '');
  params.set('page', input.page?.trim() ?? '');
  params.set('bot-field', input.botField?.trim() ?? '');
  return params.toString();
}
