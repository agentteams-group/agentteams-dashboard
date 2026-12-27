import type { NodeFile } from '../../task-node-artifacts';

export const pad = (n: number) => String(n).padStart(2, '0');
export function clock(seconds: number, precise = true) {
  const ms = Math.round(seconds * 1000);
  return pad(Math.floor(ms / 60000)) + ':' + pad(Math.floor(ms / 1000) % 60)
    + (precise ? '.' + String(ms % 1000).padStart(3, '0') : '');
}

export function reference({ task, file }: NodeFile) {
  return [file.name.replace(/[\n\r】]/g, '_'), task.runId, file.artifactId?.slice(0, 12), file.version?.slice(0, 12)]
    .filter(Boolean).join(' · ');
}
