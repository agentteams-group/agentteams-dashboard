import { expect, it } from 'vitest';
import type { NodeFile } from '../../task-node-artifacts';
import { clock } from '../shared/media';
import { annotation, clipShotId, parseAnnotation, readShots, segments, storyboardShots } from './video-review-model';

const board = '### S01｜第一镜 · 00:00–00:04｜4.0s\n### S02｜第二镜（00:04–00:09，5.0 秒）';
it('shows a storyboard before playback and only binds explicitly named clips', () => {
  expect(storyboardShots(board)).toHaveLength(2);
  expect(clipShotId('preview/S01_第一镜.mp4')).toBe('S01');
  expect(clipShotId('s02.mp4')).toBe('S02');
  expect(clipShotId('S01-S02.mp4')).toBeUndefined();
  expect(clipShotId('成片.mp4')).toBeUndefined();
});
it('uses actual storyboard cuts only if they cover the selected version', () => {
  expect(readShots(board, 9)).toEqual([
    { id: 'S01', title: '第一镜', start: 0, end: 4 },
    { id: 'S02', title: '第二镜', start: 4, end: 9 },
  ]);
  expect(readShots(board, 4)).toEqual([]);
  expect(readShots(board.replace('00:04–', '00:05–'), 9)).toEqual([]);
  expect(segments(20)[2]).toEqual({ id: '03', title: '片段 03', start: 8, end: 12 });
  expect(clock(59.9999)).toBe('01:00.000');
});

it('binds annotations to a single known version, with or without a marker', () => {
  const entry = { task: { runId: 'exec-a' }, file: { name: '成片.mp4', version: 'v1', artifactId: 'a' } } as NodeFile;
  const other = { ...entry, file: { ...entry.file, version: 'v2' } };
  for (const point of [{ seconds: 8 }, { seconds: 13.125, x: 0, y: 89 }]) {
    const token = annotation(entry, point);
    expect(parseAnnotation('@导演 ' + token + ' 修改灯具', [other, entry])).toEqual({ entry, position: point, token });
    expect(parseAnnotation(token, [other])).toBeUndefined();
    expect(parseAnnotation(token, [entry, entry])).toBeUndefined();
  }
  expect(parseAnnotation(annotation(entry, { seconds: 3, x: 120, y: 50 }), [entry])).toBeUndefined();
});
