import { describe, expect, it } from 'vitest';
import { globsToList, listToGlobsString, parseFrontmatter, stringifyFrontmatter } from '../../src/core/frontmatter';

describe('parseFrontmatter', () => {
  it('parses a simple frontmatter block', () => {
    const { data, body, hadFrontmatter } = parseFrontmatter('---\ndescription: hello\nalwaysApply: true\n---\n\nBody text');
    expect(hadFrontmatter).toBe(true);
    expect(data.description).toBe('hello');
    expect(data.alwaysApply).toBe(true);
    expect(body).toBe('Body text');
  });

  it('returns hadFrontmatter: false and keeps the whole text as body when there is no frontmatter block', () => {
    const { data, body, hadFrontmatter } = parseFrontmatter('# Just a heading\n\nNo frontmatter here.');
    expect(hadFrontmatter).toBe(false);
    expect(data).toEqual({});
    expect(body).toBe('# Just a heading\n\nNo frontmatter here.');
  });

  it('strips a UTF-8 BOM before parsing', () => {
    const withBom = '﻿---\ndescription: bommed\n---\n\nBody';
    const { data, body } = parseFrontmatter(withBom);
    expect(data.description).toBe('bommed');
    expect(body).toBe('Body');
  });

  it('normalizes CRLF line endings in both the frontmatter block and the body', () => {
    const crlf = '---\r\ndescription: crlf test\r\nglobs: "a/**,b/**"\r\n---\r\n\r\nLine one\r\nLine two';
    const { data, body } = parseFrontmatter(crlf);
    expect(data.description).toBe('crlf test');
    expect(body).toBe('Line one\nLine two');
  });

  it('accepts quoted globs strings', () => {
    const { data } = parseFrontmatter('---\nglobs: "src/**/*.ts,src/**/*.tsx"\n---\n\nBody');
    expect(globsToList(data.globs)).toEqual(['src/**/*.ts', 'src/**/*.tsx']);
  });

  it('accepts a YAML list for globs, not just a comma string', () => {
    const { data } = parseFrontmatter('---\nglobs:\n  - src/**/*.ts\n  - src/**/*.tsx\n---\n\nBody');
    expect(globsToList(data.globs)).toEqual(['src/**/*.ts', 'src/**/*.tsx']);
  });

  it('falls back to an empty object for malformed YAML instead of throwing', () => {
    const { data, hadFrontmatter } = parseFrontmatter('---\n: : not valid yaml : :\n---\n\nBody');
    expect(hadFrontmatter).toBe(true);
    expect(data).toEqual({});
  });

  it('round-trips through stringifyFrontmatter', () => {
    const text = stringifyFrontmatter({ description: 'desc', globs: 'a/**,b/**', alwaysApply: false }, 'Body text\n');
    const parsed = parseFrontmatter(text);
    expect(parsed.data.description).toBe('desc');
    expect(parsed.data.alwaysApply).toBe(false);
    expect(parsed.body.trim()).toBe('Body text');
  });

  it('omits the frontmatter block entirely when there are no fields to write', () => {
    const text = stringifyFrontmatter({}, 'Just body');
    expect(text).toBe('Just body');
  });
});

describe('globsToList / listToGlobsString', () => {
  it('splits a comma string and trims whitespace', () => {
    expect(globsToList(' a/**, b/** ,c/**')).toEqual(['a/**', 'b/**', 'c/**']);
  });

  it('joins a list back into a comma string', () => {
    expect(listToGlobsString(['a/**', 'b/**'])).toBe('a/**,b/**');
  });

  it('returns an empty array for null/undefined', () => {
    expect(globsToList(undefined)).toEqual([]);
    expect(globsToList(null)).toEqual([]);
  });
});
