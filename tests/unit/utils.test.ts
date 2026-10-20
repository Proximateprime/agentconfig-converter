import { describe, expect, it } from 'vitest';
import {
  allGlobsAreDirStar,
  createSlugger,
  findAtImports,
  slugify,
  splitMarkdownSections,
} from '../../src/core/utils';

describe('slugify / createSlugger', () => {
  it('lowercases, hyphenates, and strips punctuation', () => {
    expect(slugify('React Components!')).toBe('react-components');
  });

  it('avoids collisions by appending -2, -3, ...', () => {
    const slugger = createSlugger();
    expect(slugger('Testing')).toBe('testing');
    expect(slugger('Testing')).toBe('testing-2');
    expect(slugger('Testing')).toBe('testing-3');
  });

  it('falls back to "untitled" for empty/unsluggable input', () => {
    expect(slugify('   ')).toBe('untitled');
  });
});

describe('splitMarkdownSections', () => {
  it('splits on ## headings and keeps a preamble section', () => {
    const sections = splitMarkdownSections('Intro text\n\n## First\n\nFirst body\n\n## Second\n\nSecond body');
    expect(sections.map((s) => s.title)).toEqual(['', 'First', 'Second']);
    expect(sections[1].body).toBe('First body');
    expect(sections[2].body).toBe('Second body');
  });

  it('returns a single preamble-only section when there are no headings', () => {
    const sections = splitMarkdownSections('Just plain text, no headings.');
    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBe('');
  });
});

describe('findAtImports', () => {
  it('finds an @path import on its own line', () => {
    const imports = findAtImports('Some text\n\n@shared/style.md\n\nMore text');
    expect(imports.map((i) => i.target)).toEqual(['shared/style.md']);
  });

  it('ignores @ tokens inside fenced code blocks', () => {
    const body = 'Text\n\n```\n@not/an/import.md\n```\n\n@real/import.md';
    const imports = findAtImports(body);
    expect(imports.map((i) => i.target)).toEqual(['real/import.md']);
  });

  it('ignores @ tokens inside inline code spans', () => {
    const body = 'Use `@not/an/import.md` as an example, but import @real/import.md for real.';
    const imports = findAtImports(body);
    expect(imports.map((i) => i.target)).toEqual(['real/import.md']);
  });
});

describe('allGlobsAreDirStar', () => {
  it('returns the shared directory when every glob is dir/**', () => {
    expect(allGlobsAreDirStar(['src/**', 'src/**'])).toBe('src');
  });

  it('returns undefined when globs point at different directories', () => {
    expect(allGlobsAreDirStar(['src/**', 'lib/**'])).toBeUndefined();
  });

  it('returns undefined for non dir/** patterns', () => {
    expect(allGlobsAreDirStar(['src/**/*.ts'])).toBeUndefined();
  });
});
