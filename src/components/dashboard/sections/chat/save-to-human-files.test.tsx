import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { agentteamsApi } from '@/lib/agentteams-api';
import { humanFilesApi } from '@/lib/human-files-api';
import type { TeamResponse } from '@/lib/agentteams-api';
import { AttachmentTeamsContext, SaveTaskFile, SaveToHumanFiles } from './save-to-human-files';

vi.mock('@/lib/agentteams-api', () => ({ agentteamsApi: { getHuman: vi.fn(), listHumans: vi.fn(), listTeams: vi.fn() } }));
vi.mock('@/lib/human-files-api', () => ({ humanFilesApi: { uploadFile: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  useAgentTeamsStore.setState({ sessionUser: 'alice', userLevel: 2 });
  useMatrixStore.setState({ userId: '@alice:test', accessToken: 'matrix-token' });
  vi.mocked(agentteamsApi.getHuman).mockResolvedValue({ name: 'alice', matrixUserID: '@alice:test' } as Awaited<ReturnType<typeof agentteamsApi.getHuman>>);
  vi.mocked(agentteamsApi.listHumans).mockResolvedValue([{ name: 'owner', matrixUserID: '@alice:test' } as Awaited<ReturnType<typeof agentteamsApi.getHuman>>]);
  vi.mocked(humanFilesApi.uploadFile).mockResolvedValue({ path: '', size: 3, etag: '', via: 'direct' });
  vi.stubGlobal('confirm', vi.fn(() => true));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['abc']) }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function show(filename = 'report.md') {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(<QueryClientProvider client={client}><SaveToHumanFiles filename={filename} mediaUrl="mxc://test/media" homeserver="http://test" /></QueryClientProvider>);
  return invalidate;
}

describe('SaveToHumanFiles', () => {
  it('keeps video saves private until a team is explicitly chosen and confirmed', async () => {
    const teams = [{ name: 'alpha', teamName: '甲组' }] as TeamResponse[];
    render(<QueryClientProvider client={new QueryClient()}><AttachmentTeamsContext.Provider value={{ teams, preferredTeam: 'alpha' }}>
      <SaveToHumanFiles filename="clip.mp4" mediaUrl="mxc://test/media" homeserver="http://test" stacked />
    </AttachmentTeamsContext.Provider></QueryClientProvider>);
    expect(screen.getByRole('button', { name: '个人文件' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '团队文件区' }));
    fireEvent.click(await screen.findByRole('button', { name: '甲组' }));
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '甲组' }));
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['abc']) } as Response)
      .mockResolvedValueOnce(Response.json({ key: '聊天附件/clip.mp4' }));
    fireEvent.click(screen.getByRole('button', { name: '保存到 甲组' }));
    expect(await screen.findByRole('button', { name: '已保存到 甲组' })).toBeDisabled();
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
  });

  it('asks for a destination when the account has multiple teams and saves only to the chosen team', async () => {
    const teams = [{ name: 'alpha', teamName: '甲组' }, { name: 'beta', teamName: '乙组' }] as TeamResponse[];
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['abc'], { type: 'text/markdown' }) } as Response)
      .mockResolvedValueOnce(Response.json({ key: '聊天附件/saved.md' }));
    render(<QueryClientProvider client={new QueryClient()}><AttachmentTeamsContext.Provider value={{ teams }}>
      <SaveToHumanFiles filename="report.md" mediaUrl="mxc://test/media" homeserver="http://test" />
    </AttachmentTeamsContext.Provider></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: '保存到团队文件区' }));
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: '乙组' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/report.md.*乙组.*团队成员可查看/));
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '保存到团队文件区' }));
    fireEvent.click(screen.getByRole('button', { name: '乙组' }));
    expect(await screen.findByRole('button', { name: '已保存到 乙组' })).toBeDisabled();
    const [uploadUrl, uploadOptions] = vi.mocked(fetch).mock.calls[1];
    expect(new URL(uploadUrl as string, 'http://localhost').searchParams.get('team')).toBe('beta');
    expect((uploadOptions?.body as FormData).get('file')).toMatchObject({ name: 'report.md', size: 3 });
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
  });

  it('copies authenticated media to the current Human and refreshes their file queries', async () => {
    const invalidate = show('../report.md');
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    expect(await screen.findByRole('button', { name: '已保存到我的文件' })).toBeDisabled();
    expect(agentteamsApi.getHuman).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/matrix/media/'), expect.objectContaining({ headers: { Authorization: 'Bearer matrix-token' } }));
    expect(humanFilesApi.uploadFile).toHaveBeenCalledWith('alice', expect.stringMatching(/^聊天附件\/\d+-report\.md$/), expect.any(Blob), { fileName: 'report.md' });
    expect(invalidate).toHaveBeenCalled();
  });

  it('does not write to a Human whose Matrix identity differs from the current account', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    vi.mocked(agentteamsApi.listHumans).mockResolvedValue([{ name: 'alice', matrixUserID: '@someone-else:test' } as Awaited<ReturnType<typeof agentteamsApi.getHuman>>]);
    show();
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Human');
    expect(fetch).not.toHaveBeenCalled();
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
  });

  it('reports failed media downloads and permits retry without claiming success', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 403 } as Response);
    show();
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('403');
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '保存到我的文件' })).toBeEnabled();
  });

  it('does not expose the Matrix token to external attachment URLs', async () => {
    render(<QueryClientProvider client={new QueryClient()}><SaveToHumanFiles filename="report.md" mediaUrl="https://example.org/report.md" homeserver="http://test" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    await screen.findByRole('button', { name: '已保存到我的文件' });
    expect(fetch).toHaveBeenCalledWith('https://example.org/report.md', { headers: {} });
  });

  it('reports upload failure without showing a saved result', async () => {
    vi.mocked(humanFilesApi.uploadFile).mockRejectedValue(new Error('配额不足'));
    show();
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('配额不足');
    expect(screen.queryByRole('button', { name: '已保存到我的文件' })).toBeNull();
  });

  it('reports an admin personal area that is not ready without asking for manual binding', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    vi.mocked(agentteamsApi.listHumans).mockResolvedValue([]);
    show();
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('尚未就绪');
    expect(fetch).not.toHaveBeenCalled();
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
  });

  it('resolves the admin personal area by Matrix identity even when its Human name differs', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    show();
    fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
    await screen.findByRole('button', { name: '已保存到我的文件' });
    expect(humanFilesApi.uploadFile).toHaveBeenCalledWith('owner', expect.any(String), expect.any(Blob), { fileName: 'report.md' });
  });
});


it('saves a selected task file to personal or team storage outside its task directory', async () => {
  const url = '/dashboard/api/agentteams/tasks/exec-1/files/?name=report.md';
  vi.mocked(agentteamsApi.listTeams).mockResolvedValue([
    { name: 'alpha', teamName: '甲组', admin: { name: 'alice' } } as TeamResponse,
  ]);
  vi.mocked(fetch).mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['abc']) } as Response)
    .mockResolvedValueOnce({ ok: true, blob: async () => new Blob(['abc']) } as Response)
    .mockResolvedValueOnce(Response.json({ key: '任务文件/saved.md' }));
  render(<QueryClientProvider client={new QueryClient()}><SaveTaskFile filename="reports/report.md" url={url} team="甲组" /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: '保存到我的文件' }));
  await screen.findByRole('button', { name: '已保存到我的文件' });
  expect(humanFilesApi.uploadFile).toHaveBeenCalledWith('alice', expect.stringMatching(/^任务文件\/\d+-report\.md$/), expect.any(Blob), { fileName: 'report.md' });
  fireEvent.click(await screen.findByRole('button', { name: '保存到团队文件区' }));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('甲组'));
  await screen.findByRole('button', { name: '已保存到 甲组' });
  expect(fetch).toHaveBeenNthCalledWith(1, url, { headers: {} });
  expect(fetch).toHaveBeenNthCalledWith(2, url, { headers: {} });
  const target = new URL(String(vi.mocked(fetch).mock.calls[2][0]), 'http://localhost');
  expect(target.searchParams.get('team')).toBe('alpha');
  expect(target.searchParams.get('prefix')).toBe('任务文件/');
});
