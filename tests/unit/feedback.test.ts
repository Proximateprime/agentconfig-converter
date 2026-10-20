import { describe, expect, it } from 'vitest';
import { FEEDBACK_MESSAGE_MAX_LENGTH, encodeFeedbackBody, isLikelySpam, validateFeedback } from '../../src/core/feedback';

describe('validateFeedback', () => {
  it('rejects an empty or whitespace-only message', () => {
    expect(validateFeedback({ message: '' }).valid).toBe(false);
    expect(validateFeedback({ message: '   ' }).valid).toBe(false);
  });

  it('accepts a message with no optional fields', () => {
    const result = validateFeedback({ message: 'Please add Windsurf support.' });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it(`rejects a message over ${FEEDBACK_MESSAGE_MAX_LENGTH} characters`, () => {
    const result = validateFeedback({ message: 'x'.repeat(FEEDBACK_MESSAGE_MAX_LENGTH + 1) });
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain(String(FEEDBACK_MESSAGE_MAX_LENGTH));
  });

  it(`accepts a message exactly at ${FEEDBACK_MESSAGE_MAX_LENGTH} characters`, () => {
    expect(validateFeedback({ message: 'x'.repeat(FEEDBACK_MESSAGE_MAX_LENGTH) }).valid).toBe(true);
  });

  it('accepts a blank email (optional field)', () => {
    expect(validateFeedback({ message: 'hi', email: '' }).valid).toBe(true);
    expect(validateFeedback({ message: 'hi' }).valid).toBe(true);
  });

  it('rejects a malformed email but keeps it optional', () => {
    const result = validateFeedback({ message: 'hi', email: 'not-an-email' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.toLowerCase().includes('email'))).toBe(true);
  });

  it('accepts a well-formed email', () => {
    expect(validateFeedback({ message: 'hi', email: 'dev@example.com' }).valid).toBe(true);
  });

  it('trims the message before checking emptiness and length', () => {
    expect(validateFeedback({ message: '  hello  ' }).valid).toBe(true);
  });
});

describe('isLikelySpam (honeypot)', () => {
  it('is false when the honeypot field is empty or absent', () => {
    expect(isLikelySpam({ message: 'hi' })).toBe(false);
    expect(isLikelySpam({ message: 'hi', botField: '' })).toBe(false);
    expect(isLikelySpam({ message: 'hi', botField: '   ' })).toBe(false);
  });

  it('is true when the honeypot field was filled in', () => {
    expect(isLikelySpam({ message: 'hi', botField: 'http://spam.example' })).toBe(true);
  });
});

describe('encodeFeedbackBody', () => {
  it('encodes the message plus form-name for Netlify Forms', () => {
    const body = encodeFeedbackBody({ message: 'Add Windsurf support please' });
    const params = new URLSearchParams(body);
    expect(params.get('form-name')).toBe('feedback');
    expect(params.get('message')).toBe('Add Windsurf support please');
    expect(params.get('name')).toBe('');
    expect(params.get('email')).toBe('');
    expect(params.get('bot-field')).toBe('');
  });

  it('includes optional name/email/page when provided', () => {
    const body = encodeFeedbackBody({ message: 'hi', name: 'Sam', email: 'sam@example.com', page: 'guardrails' });
    const params = new URLSearchParams(body);
    expect(params.get('name')).toBe('Sam');
    expect(params.get('email')).toBe('sam@example.com');
    expect(params.get('page')).toBe('guardrails');
  });

  it('trims whitespace from every field', () => {
    const body = encodeFeedbackBody({ message: '  hi  ', name: '  Sam  ' });
    const params = new URLSearchParams(body);
    expect(params.get('message')).toBe('hi');
    expect(params.get('name')).toBe('Sam');
  });
});
