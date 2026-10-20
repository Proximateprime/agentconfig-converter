import type { InputFile } from '../core/ir';
import { readZip, ZipTooLargeError } from '../core/zip';

const IGNORED_DIR_NAMES = new Set(['node_modules', '.git']);

async function expandIfZip(file: File): Promise<InputFile[] | undefined> {
  if (!file.name.toLowerCase().endsWith('.zip')) return undefined;
  const buf = await file.arrayBuffer();
  return readZip(buf);
}

/** Reads a plain `<input type=file>` FileList (optionally with webkitdirectory). */
export async function filesFromFileList(fileList: FileList): Promise<InputFile[]> {
  const results: InputFile[] = [];
  for (const file of Array.from(fileList)) {
    const zipFiles = await expandIfZip(file);
    if (zipFiles) {
      results.push(...zipFiles);
      continue;
    }
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const content = await file.text();
    results.push({ path, content });
  }
  return results;
}

function readEntry(entry: FileSystemEntry, basePath: string): Promise<InputFile[]> {
  return new Promise((resolve, reject) => {
    if (entry.isFile) {
      (entry as FileSystemFileEntry).file(async (file) => {
        try {
          const zipFiles = await expandIfZip(file);
          if (zipFiles) {
            resolve(zipFiles);
            return;
          }
          const content = await file.text();
          resolve([{ path: basePath ? `${basePath}/${entry.name}` : entry.name, content }]);
        } catch (e) {
          reject(e);
        }
      }, reject);
    } else if (entry.isDirectory) {
      if (IGNORED_DIR_NAMES.has(entry.name)) {
        resolve([]);
        return;
      }
      const dirReader = (entry as FileSystemDirectoryEntry).createReader();
      const collected: FileSystemEntry[] = [];
      const readBatch = (): void => {
        dirReader.readEntries((entries) => {
          if (entries.length === 0) {
            const nextBase = basePath ? `${basePath}/${entry.name}` : entry.name;
            Promise.all(collected.map((e) => readEntry(e, nextBase)))
              .then((nested) => resolve(nested.flat()))
              .catch(reject);
            return;
          }
          collected.push(...entries);
          readBatch();
        }, reject);
      };
      readBatch();
    } else {
      resolve([]);
    }
  });
}

/** Reads dropped files/folders via the webkitGetAsEntry API, preserving relative paths. */
export async function filesFromDataTransferItems(items: DataTransferItemList): Promise<InputFile[]> {
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(items)) {
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  if (entries.length === 0) return [];
  const nested = await Promise.all(entries.map((e) => readEntry(e, '')));
  return nested.flat();
}

export { ZipTooLargeError };
