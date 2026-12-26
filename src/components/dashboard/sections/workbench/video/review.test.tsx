import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { NodeFile } from '../../task-node-artifacts';
import { videoLinks, videoMark } from './review';

it('navigates back to the annotated frame from the outgoing review message', () => {
  const active = { task: { runId: 'task' }, file: { name: 'demo.mp4', version: 'v1' } } as NodeFile;
  const label = (entry: NodeFile) => entry.file.name;
  const jump = vi.fn();
  const mark = { seconds: 1.25, x: 30, y: 50 };
  const shots = [{ id: 'S1', title: '开场', start: 0, end: 5 }];
  const review = videoMark({ active, label, mark, shots });
  expect(review?.caption).toBe('00:01.250 · S1');
  expect(review?.request).toContain('请安排返工（S1 开场）');
  render(videoLinks(review!.request + '调整构图', { active, label, videos: [active], frames: [], shots, jump }));
  fireEvent.click(screen.getByRole('button'));
  expect(jump).toHaveBeenCalledWith(active, mark);
});
