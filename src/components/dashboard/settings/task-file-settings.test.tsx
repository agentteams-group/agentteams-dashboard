import { afterEach, expect, it, vi } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import { TaskFileSettings } from './task-file-settings';
import { checkMediaSize } from '@/lib/chat-media-limit';

const auth = { homeserver: 'https://matrix.test', accessToken: 'fixture' };
vi.mock('@/lib/matrix-write', () => ({ currentMatrixAuth: () => auth }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows independent limits and saves the current revision without changing Matrix', async () => {
  const calls: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('media-config')) return Response.json({ 'm.upload.size': 24 << 20 });
    if (options.body) calls.push(JSON.parse(String(options.body)));
    return Response.json({ maxBytes: (calls.length === 1 ? 512 : 256) << 20, revision: 'rev' + calls.length,
      defaultBytes: 256 << 20, overridden: calls.length === 1 });
  }));
  render(<TaskFileSettings />);
  await screen.findByText('单文件上限 24 MiB');
  const input = await screen.findByRole('spinbutton');
  fireEvent.change(input, { target: { value: '5121' } });
  expect((screen.getByText('保存上限') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: '512' } });
  fireEvent.click(screen.getByText('保存上限'));
  await screen.findByText('当前生效 512 MiB');
  fireEvent.click(screen.getByText(/恢复默认/));
  await screen.findByText('当前生效 256 MiB');
  expect(calls).toEqual([{ revision:'rev0', maxBytes:512 << 20 }, { revision:'rev1', reset:true }]);
});

it('checks actual Matrix limits, allowing exact size and unknown limits', async () => {
  const file = new File(['abcd'], 'a.txt');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ 'm.upload.size': 3 }))
    .mockResolvedValueOnce(Response.json({ 'm.upload.size': 4 })).mockResolvedValueOnce(Response.json({})));
  await expect(checkMediaSize(auth, file)).rejects.toThrow('超过聊天附件上限');
  await expect(checkMediaSize(auth, file)).resolves.toBeUndefined();
  await expect(checkMediaSize(auth, file)).resolves.toBeUndefined();
});
