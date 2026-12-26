import { expect, it } from 'vitest';
import type { NodeFile } from '../../task-node-artifacts';
import { reviewDecks } from './decks';

it('opens the accepted revision across rework nodes and keeps old chat targets', () => {
  const ref = { name: 'talk.pptx', version: 'new', artifactId: 'asset', taskId: 'final' };
  const deck = (runId: string, version: string, name = ref.name) =>
    ({ task: { runId }, file: { name, artifactId: ref.artifactId, version } }) as NodeFile;
  const old = deck('first', 'old');
  const other = deck('other', 'new');
  const final = deck('final', 'new');
  const draft = deck('editing', 'next', 'preview/talk.pptx');
  const files = [draft, old, other, final, deck('report', 'report', 'report.md')];
  expect(reviewDecks(files, [ref])).toEqual([final, old, other, draft]);
  expect(reviewDecks(files, [{ ...ref, version: 'unknown' }])).toEqual([old, other, final, draft]);
  expect(reviewDecks(files)[0]).toBe(old);
});
