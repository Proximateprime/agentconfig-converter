import JSZip from 'jszip';
import type { InputFile, OutputFile } from './ir';
import { byteLength } from './utils';

export const MAX_ZIP_TOTAL_BYTES = 5 * 1024 * 1024;
const IGNORED_DIR_SEGMENTS = new Set(['node_modules', '.git']);

export class ZipTooLargeError extends Error {}

/** Reads a zip archive, skipping node_modules/.git, and enforcing a total size limit. */
export async function readZip(data: Blob | ArrayBuffer): Promise<InputFile[]> {
  const zip = await JSZip.loadAsync(data);
  const entries = Object.values(zip.files).filter((e) => !e.dir);

  const relevant = entries.filter((e) => {
    const segments = e.name.split('/');
    return !segments.some((s) => IGNORED_DIR_SEGMENTS.has(s));
  });

  let total = 0;
  const files: InputFile[] = [];
  for (const entry of relevant) {
    const content = await entry.async('string');
    total += byteLength(content);
    if (total > MAX_ZIP_TOTAL_BYTES) {
      throw new ZipTooLargeError(
        `This zip's contents exceed the ${(MAX_ZIP_TOTAL_BYTES / (1024 * 1024)).toFixed(0)} MB limit.`
      );
    }
    files.push({ path: entry.name, content });
  }
  return files;
}

export async function writeZip(files: OutputFile[]): Promise<Blob> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.path, f.content);
  }
  return zip.generateAsync({ type: 'blob' });
}
