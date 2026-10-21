import type { OutputFile } from '../core/ir';
import { writeZip } from '../core/zip';
import { toast } from './toast';

export function downloadTextFile(path: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, path.split('/').pop() || 'output.txt');
}

export async function downloadZip(files: OutputFile[], zipName = 'agentconfig-output.zip'): Promise<void> {
  try {
    const blob = await writeZip(files);
    triggerDownload(blob, zipName, `${files.length} files`);
  } catch (e) {
    toast(`Couldn't build the .zip: ${e instanceof Error ? e.message : String(e)}`, 'error', 5000);
  }
}

function triggerDownload(blob: Blob, filename: string, detail?: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Downloaded ${filename}${detail ? ` (${detail})` : ''} — check your Downloads folder.`);
}
