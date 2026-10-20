import { describe, expect, it } from 'vitest';
import { MAX_ZIP_TOTAL_BYTES, readZip, writeZip, ZipTooLargeError } from '../../src/core/zip';
import JSZip from 'jszip';

describe('zip read/write round trip', () => {
  it('writes a set of output files and reads the same paths/content back', async () => {
    const files = [
      { path: 'AGENTS.md', content: '# Hello\n' },
      { path: '.agents/skills/foo/SKILL.md', content: '---\nname: foo\ndescription: d\n---\n\nBody' },
    ];
    const blob = await writeZip(files);
    const buf = await blob.arrayBuffer();
    const readBack = await readZip(buf);
    const byPath = new Map(readBack.map((f) => [f.path, f.content]));
    expect(byPath.get('AGENTS.md')).toBe('# Hello\n');
    expect(byPath.get('.agents/skills/foo/SKILL.md')).toContain('name: foo');
  });

  it('ignores node_modules and .git directories when reading a zip', async () => {
    const zip = new JSZip();
    zip.file('AGENTS.md', 'root content');
    zip.file('node_modules/pkg/index.js', 'should be ignored');
    zip.file('.git/HEAD', 'should be ignored');
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    const files = await readZip(buf);
    expect(files.map((f) => f.path)).toEqual(['AGENTS.md']);
  });

  it('throws ZipTooLargeError when total uncompressed content exceeds the size limit', async () => {
    const zip = new JSZip();
    zip.file('big.md', 'x'.repeat(MAX_ZIP_TOTAL_BYTES + 1000));
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    await expect(readZip(buf)).rejects.toBeInstanceOf(ZipTooLargeError);
  });
});
