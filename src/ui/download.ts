import type { OutputFile } from '../core/ir';
import { writeZip } from '../core/zip';

export function downloadTextFile(path: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, path.split('/').pop() || 'output.txt');
}

export async function downloadZip(files: OutputFile[], zipName = 'agentconfig-output.zip'): Promise<void> {
  const blob = await writeZip(files);
  triggerDownload(blob, zipName);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
