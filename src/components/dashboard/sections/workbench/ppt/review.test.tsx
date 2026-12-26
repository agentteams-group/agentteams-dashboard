import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { NodeFile } from '../../task-node-artifacts';
import { pptLinks, pptMark } from './review';

it('navigates back to the annotated slide from the outgoing review message', () => {
  const active = { task: { runId: 'task' }, file: { name: 'demo.pptx', version: 'v1' } } as NodeFile;
  const label = (entry: NodeFile) => entry.file.name;
  const go = vi.fn();
  const review = pptMark({ active, label, mark: { page: 4 } });
  expect(review?.caption).toBe('第 4 页');
  render(pptLinks(review!.request + '更新标题', { active, label, decks: [active], go }));
  fireEvent.click(screen.getByRole('button', { name: /回看第 4 页/ }));
  expect(go).toHaveBeenCalledWith(active, 4);
});
