import { expect, it } from 'vitest';
import type { NodeFile } from '../../task-node-artifacts';
import { liveDraft, readPosition } from './live-preview';

function entry(runId: string, version: string) {
  return { key: runId + version, task: { runId, status: 'in_progress' },
    file: { version, name: 'preview/draft', kind: 'intermediate' } } as NodeFile;
}

it('follows a single published draft, never auto-opening sensitive or ambiguous files', () => {
  const first = entry('a', 'v1');
  const next = entry('a', 'v2');
  const another = entry('b', 'v1');
  expect(liveDraft([next, another], first)).toBe(next);
  expect(liveDraft([next, another], entry('c', 'v1'))).toBeUndefined();
  next.file.sensitive = true;
  expect(liveDraft([next], first)).toBeUndefined();
  another.task.status = 'completed';
  expect(liveDraft([another], first)).toBeUndefined();
});

it('reads only a valid location bound to the exact snapshot', () => {
  const file = entry('a', 'v2');
  const position = (fields: object) => readPosition(JSON.stringify({ name: file.file.name, version: 'v2', ...fields }), file);
  expect(position({ page: 3 })).toEqual({ page: 3 });
  expect(position({ seconds: 0 })).toEqual({ seconds: 0 });
  expect(position({ location: { page: 2 } })).toEqual({ page: 2 });
  const range = { seconds: 0.5, endSeconds: 4 };
  expect(position({ location: range })).toEqual(range);
  expect(position({ location: range, version: 'old' })).toBeUndefined();
  for (const location of [null, [], { line: 1 }, { page: 1, seconds: 2 }, { seconds: 4, endSeconds: 4 },
    { seconds: 4, endSeconds: '5' }]) expect(position({ location, page: 3 })).toBeUndefined();
  for (const invalid of [{ page: 0 }, { page: 2.5 }, { seconds: -1 }, { page: 4, seconds: 2 },
    { page: 1, version: 'v1' }, { page: 2, name: 'different' }]) expect(position(invalid)).toBeUndefined();
  expect(readPosition('{', file)).toBeUndefined();
});
