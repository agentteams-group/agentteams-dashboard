import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { builtInAvatarCatalog } from '@/lib/avatars';
import { AvatarEditor } from './avatar-editor';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderEditor(kind: 'human' | 'team', onClose: () => void, name = 'deepteam') {
  const client = new QueryClient();
  client.setQueryData(['avatar-presets', 'human'], builtInAvatarCatalog('human'));
  render(
    <QueryClientProvider client={client}>
      <AvatarEditor kind={kind} name={name} onClose={onClose} />
    </QueryClientProvider>,
  );
}

async function savePreset(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
  fireEvent.click(screen.getByRole('button', { name: '保存头像' }));
}

it('shows twelve male portraits on the left and twelve female portraits on the right', () => {
  const client = new QueryClient();
  client.setQueryData(['avatar-presets', 'human'], builtInAvatarCatalog('human'));
  render(
    <QueryClientProvider client={client}>
      <AvatarEditor kind="human" name="alice" onClose={() => {}} />
    </QueryClientProvider>,
  );

  const gallery = within(screen.getByRole('group', { name: '预设头像' }));
  const [men, women] = gallery.getAllByRole('group');
  const portraitIds = (group: HTMLElement) => within(group).getAllByRole('button').map(button => button.getAttribute('aria-label'));
  expect(men.getAttribute('aria-label')).toBe('男生');
  expect(women.getAttribute('aria-label')).toBe('女生');
  expect(portraitIds(men)).toEqual([4, 5, 6, 9, 11, 12, 14, 17, 18, 21, 23, 24].map(id => `手绘人物 ${id}`));
  expect(portraitIds(women)).toEqual([1, 2, 3, 7, 8, 10, 13, 15, 16, 19, 20, 22].map(id => `手绘人物 ${id}`));

  fireEvent.click(screen.getByRole('button', { name: '几何图形' }));
  expect(gallery.queryAllByRole('group')).toHaveLength(0);
  expect(gallery.getAllByRole('button')).toHaveLength(6);
});


it('keeps a saved Team avatar and offers a retry when Matrix sync fails', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true, matrixSynced: false, matrixError: 'room state failed' }))
    .mockResolvedValueOnce(Response.json({ ok: true, matrixSynced: true }));
  vi.stubGlobal('fetch', fetcher);
  const onClose = vi.fn();
  renderEditor('team', onClose);
  await savePreset('狐狸');

  expect(await screen.findByText('头像已保存，但尚未同步到其他设备')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '重试同步' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ preset: 'animal-1' }) });
});

it('keeps a reset Team avatar and offers a retry when reset sync fails', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true, matrixSynced: false, matrixError: 'clear failed' }))
    .mockResolvedValueOnce(Response.json({ ok: true, matrixSynced: true }));
  vi.stubGlobal('fetch', fetcher);
  const onClose = vi.fn();
  renderEditor('team', onClose);

  fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
  expect(await screen.findByText('头像已重置，但尚未同步到其他设备')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '重试同步' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'DELETE' });
});

it('closes without a sync hint when Team save/reset syncs or an older Controller answers an empty 204', async () => {
  const scenarios: Array<{ action: 'save' | 'reset'; response: () => Response }> = [
    { action: 'save', response: () => Response.json({ ok: true, matrixSynced: true }) },
    { action: 'save', response: () => new Response(null, { status: 204 }) },
    { action: 'reset', response: () => Response.json({ ok: true, matrixSynced: true }) },
    { action: 'reset', response: () => new Response(null, { status: 204 }) },
  ];
  for (const scenario of scenarios) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(scenario.response()));
    const onClose = vi.fn();
    renderEditor('team', onClose);
    if (scenario.action === 'save') await savePreset('狐狸');
    else fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/但尚未同步到其他设备/)).toBeNull();
    cleanup();
  }
});

it('keeps the existing human partial-save hint when only the Matrix profile fails', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ matrixSynced: false })));
  const onClose = vi.fn();
  renderEditor('human', onClose, 'alice');

  await savePreset('手绘人物 4');
  expect(await screen.findByText('网页头像已保存，聊天头像同步失败，请重新保存。')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '重试同步' })).toBeNull();
});
