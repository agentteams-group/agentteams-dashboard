// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { changeTeamFile } from './team-file-actions';

afterEach(() => { vi.unstubAllGlobals(); });

it.each([
  ['http://192.168.1.8', 'slides.pptx'],
  ['https://example.org', '报告 +#%.pptx'],
  ['http://192.168.1.8', '报告 +#%.pptx'],
])('uploads from %s with name %s', async (origin, name) => {
  if (origin.startsWith('http:')) vi.stubGlobal('crypto', {});
  const file = new File([new Uint8Array([0, 255, 1])], name);
  const key = '资料/' + name;
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const query = new URL(url, origin).searchParams;
    expect(query.get('team')).toBe('团队');
    calls.push(init.method ?? 'GET');
    if (query.has('prefix')) {
      expect(query.get('prefix')).toBe('资料/');
      return Response.json({ objects: [] });
    }
    expect(query.get('key')).toBe(key);
    if (init.method === 'PUT') {
      expect(init.body).toBe(file);
      expect(new Headers(init.headers).get('if-none-match')).toBe('*');
      return new Response();
    }
    return new Response(file);
  });
  await changeTeamFile('团队', '上传', name, key, file);
  expect(calls).toEqual(['GET', 'PUT', 'GET']);
});

it('rejects a changed byte after the first chunk without SubtleCrypto', async () => {
  vi.stubGlobal('crypto', {});
  const bytes = new Uint8Array(1024 * 1024 + 1);
  const file = new File([bytes], '报告');
  bytes[bytes.length - 1] = 1;
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ objects: [] }))
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response(bytes)));
  await expect(changeTeamFile('t', '上传', file.name, file.name, file)).rejects.toThrow('校验失败');
});

it('creates and verifies an empty directory marker over HTTP', async () => {
  vi.stubGlobal('crypto', {});
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ objects: [] }))
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response(new Blob()));
  vi.stubGlobal('fetch', fetch);
  await changeTeamFile('t', '新建文件夹', '空目录', '空目录');
  expect(new URL(fetch.mock.calls[1][0], 'http://test').searchParams.get('key')).toBe('空目录/.keep');
  expect(fetch.mock.calls[1][1].method).toBe('PUT');
  expect(fetch.mock.calls).toHaveLength(3);
});
