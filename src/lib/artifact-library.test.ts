// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { digest, moveItem, removeItem, safeName } from './artifact-library';
import { findCopies, readBounded } from './artifact-copies';
import { humanFilesApi } from './human-files-api';
import * as collaboration from './collaboration-files';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('moves descendants and references together without permitting cycles or collisions', async () => {
  const lib = {
    folders: ['A', 'A/B', 'C'],
    locations: { 'upload:file': 'A/B', other: 'C' },
    uploads: ['file'],
  };
  expect(moveItem(lib, 'folder:A', 'A/B')).toBeUndefined();
  expect(moveItem(lib, 'folder:A', 'C')).toEqual({
    ...lib,
    folders: ['C/A', 'C/A/B', 'C'],
    locations: { 'upload:file': 'C/A/B', other: 'C' },
  });
  expect(moveItem(lib, 'upload:file', '')?.locations).toEqual({ other: 'C' });
  expect(safeName('../test')).toBe(false);
  expect(await digest('a', 'b')).not.toBe(await digest('ab'));
});

it('matches renamed personal and team copies but skips the source, unrelated sizes and inaccessible teams', async () => {
  vi.spyOn(humanFilesApi, 'listRecursive').mockResolvedValue({
    entries: [
      { path: 'saved.md', size: 3 },
      { path: 'big.md', size: 9 },
    ],
  });
  vi.spyOn(collaboration, 'listCollaborationFiles')
    .mockRejectedValueOnce(new Error('403'))
    .mockResolvedValue({
      root: '',
      objects: ['tasks/t/workspace/doc.md', 'copy.md', 'different.md'].map((key) => ({
        key,
        size: 3,
        isPrefix: false,
        lastModified: '',
      })),
    });
  const fetcher = vi.fn(async (url: string) => new Response(url.includes('different') ? 'xyz' : 'abc'));
  vi.stubGlobal('fetch', fetcher);
  const result = await findCopies(
    [{ key: 'k', taskId: 't', teamId: 'prod', sourcePath: 'doc.md', url: '/source' }],
    'alice',
    ['unavailable', 'prod'],
    new AbortController().signal,
  );
  expect(result.k.map((f) => f.path)).toEqual(['saved.md', 'copy.md']);
  expect(fetcher.mock.calls.flat().join(' ')).not.toContain('big.md');
});

it('stops reading oversized data without a content length', async () => {
  vi.stubGlobal('fetch', async () => new Response('too big'));
  await expect(readBounded('/file', 3, new AbortController().signal)).rejects.toThrow('上限');
});

it('removes a personal subtree without affecting siblings or forgetting prior removals', () => {
  const original = { folders: ['A', 'A/B', 'AA'], uploads: ['file'], removed: ['old'],
    locations: { 'task:x': 'A/B', 'upload:file': 'A', 'task:y': 'AA' } };
  const after = removeItem(original, 'folder:A');
  expect(after).toEqual({folders:['AA'], uploads:[], removed:['old','task:x'], locations:{'task:y':'AA'}});
  expect(removeItem(after, 'folder:A')).toEqual(after);
  expect(original.uploads).toEqual(['file']);
});
