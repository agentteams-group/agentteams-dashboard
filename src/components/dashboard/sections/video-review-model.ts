import type { NodeFile } from './task-node-artifacts';

export type Position = { seconds: number; x?: number; y?: number };
export type Shot = { id: string; title: string; start: number; end: number };

const pad = (n: number) => String(n).padStart(2, '0');
export function clock(seconds: number, precise = true) {
  const ms = Math.round(seconds * 1000);
  return pad(Math.floor(ms / 60000)) + ':' + pad(Math.floor(ms / 1000) % 60)
    + (precise ? '.' + String(ms % 1000).padStart(3, '0') : '');
}

export function readShots(text: string, duration: number): Shot[] {
  if (!duration) return [];
  const shots = storyboardShots(text);
  return Math.abs((shots.at(-1)?.end ?? 0) - duration) < 0.25 ? shots : [];
}

export function storyboardShots(text: string): Shot[] {
  const shots: Shot[] = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*#{1,6}\s+([Ss]\d+)[｜|:：\s-]+(.+?)[（(·｜|\s]+(\d+):(\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+):(\d{2}(?:\.\d+)?)/);
    if (!match) continue;
    const [, id, title, m, s, m2, s2] = match;
    const start = Number(m) * 60 + Number(s);
    const end = Number(m2) * 60 + Number(s2);
    if (end <= start || start !== (shots.at(-1)?.end ?? 0)) return [];
    shots.push({ id: id.toUpperCase(), title: title.trim(), start, end });
  }
  return shots;
}

export function segments(duration: number): Shot[] {
  const n = Math.min(20, Math.ceil(duration / 4));
  return Array.from({ length: n }, (_, i) => ({
    id: pad(i + 1), title: '片段 ' + pad(i + 1),
    start: duration * i / n, end: duration * (i + 1) / n,
  }));
}

// Only match a standalone clip with one explicit shot ID. A combined cut
// cannot establish which individual planned clips have been published.
export function clipShotId(name: string) {
  const stem = name.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
  const match = stem.match(/^(S\d+)(?:[ _.-]|$)/i);
  return match && !/[ _.-]S\d+/i.test(stem) ? match[1].toUpperCase() : undefined;
}

export function reference({ task, file }: NodeFile) {
  return [file.name.replace(/[\n\r】]/g, '_'), task.runId, file.artifactId?.slice(0, 12), file.version?.slice(0, 12)]
    .filter(Boolean).join(' · ');
}

export function annotation(entry: NodeFile, { seconds, x, y }: Position) {
  return '【审片 ' + clock(seconds) + (x == null ? '' : ' · 左起' + x + '% 顶起' + y + '%') + ' · ' + reference(entry) + '】';
}

export function parseAnnotation(text: string, files: NodeFile[]) {
  const match = text.match(/【审片 (\d{2,6}):([0-5]\d\.\d{3})(?: · 左起(\d{1,3})% 顶起(\d{1,3})%)? · ([^】\n]+)】/);
  if (!match) return;
  const [, minutes, rest, x, y, id] = match;
  const entries = files.filter(file => reference(file) === id);
  if (entries.length !== 1 || Number(x) > 100 || Number(y) > 100) return;
  return { entry: entries[0], position: { seconds: Number(minutes) * 60 + Number(rest), ...(x && { x: Number(x), y: Number(y) }) }, token: match[0] };
}
