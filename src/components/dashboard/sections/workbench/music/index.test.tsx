import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReviewLinks, WorkbenchReviewContext } from '../shared/review-context';
import type { NodeFile } from '../../task-node-artifacts';
import { musicLinks, musicMark } from './review';
import { musicTakes, playbackKey, takeTitle } from './music-takes';

it('keeps the selected take when an identical preview becomes a deliverable', () => {
  const draft = { task: { runId: 't1' }, key: 'draft', file: {
    name: 'music-v02-job.mp3', version: 'digest', kind: 'intermediate',
  } } as NodeFile;
  const output = { ...draft, key: 'published', file: { ...draft.file, kind: 'output' } };
  expect(takeTitle(output)).toBe('第 2 版');
  expect(playbackKey(draft)).toBe(playbackKey(output));
  expect(playbackKey(draft)).not.toBe(playbackKey({ ...output, file: { ...output.file, version: 'changed' } }));
});

afterEach(cleanup);
const take = { task: { runId: 'score' }, file: { name: 'demo.wav', version: 'v1' } } as NodeFile;

it('pairs only matching job exports and prefers MP3 playback', () => {
  const mp3 = { ...take, key: 'a', file: { ...take.file, name: 'music-abc.mp3' } };
  const wav = { ...take, key: 'b', file: { ...take.file, name: 'music-abc.wav' } };
  expect(musicTakes([wav, mp3])).toEqual([{ preview: mp3, downloads: [mp3, wav] }]);
  expect(musicTakes([wav, { ...mp3, task: { ...take.task, runId: 'other' } }])).toHaveLength(2);
  expect(musicTakes([wav, mp3, { ...mp3, key: 'c' }])).toHaveLength(3);
});

function show(tracks: NodeFile[], text: string) {
  const listen = vi.fn();
  render(<WorkbenchReviewContext.Provider value={{
    clear: vi.fn(), reviewers: [], activityHost: null,
    renderLinks: message => musicLinks(message, { tracks, active: take, listen, label: entry => entry.file.name }),
  }}><ReviewLinks text={text} /></WorkbenchReviewContext.Provider>);
  return listen;
}

it('restores the annotated take and exact range from a music message', () => {
  const mark = musicMark({ active: take, label: entry => entry.file.name, mark: { seconds: 10.5, end: 85.2 } });
  expect(mark?.request).toContain('【改歌 00:10.500–01:25.200 · demo.wav · score · v1】');
  const listen = show([take], '@leader ' + mark!.request + '调整鼓点');
  fireEvent.click(screen.getByRole('button', { name: /回听/ }));
  expect(listen).toHaveBeenCalledWith(take, 10.5, 85.2);
});

it.each([
  { tracks: [take, take], range: '00:10.000–00:20.000' },
  { tracks: [], range: '00:10.000–00:20.000' },
  { tracks: [take], range: '00:20.000–00:10.000' },
])('omits unavailable, ambiguous or reversed music links', ({ tracks, range }) => {
  show(tracks, '【改歌 ' + range + ' · demo.wav · score · v1】');
  expect(screen.queryByRole('button')).toBeNull();
});
