import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { DevelopmentSquadDialog } from './development-squad-dialog';
import { deployDevelopmentSquad } from '@/lib/development-squad';
import { DEVELOPMENT_ROLES, loadSquadManifest, parseSquadManifest } from '@/lib/development-squad-template';
vi.mock('@/lib/development-squad', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/development-squad')>(), deployDevelopmentSquad: vi.fn(),
}));
vi.mock('@/lib/development-squad-template', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/development-squad-template')>(), loadSquadManifest: vi.fn(),
}));
const template = parseSquadManifest({ version: '1.2.2',
  skills: DEVELOPMENT_ROLES.map(r => ({ role: r.id, name: r.skillName, path: `v1/${r.skillName}/SKILL.md` })),
});
beforeEach(() => { vi.mocked(loadSquadManifest).mockResolvedValue(template); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
describe('development squad request dialog', () => {
  it('shows four Codex roles and requires a repository before sending', async () => {
    render(<DevelopmentSquadDialog open onOpenChange={() => {}} onRequested={() => {}} />);
    await screen.findByDisplayValue('dev-team');
    for (const name of ['研发 Leader', '开发工程师', 'Issue 分析员', '测试工程师']) expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '一键部署' })).toBeDisabled();
    expect(screen.getByText(/四个角色统一使用 Codex/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('留空使用当前集群默认模型')).toBeInTheDocument();
  });
  it('sends a single request on double click and hands off the real Manager receipt', async () => {
    let finish!: (_value: Awaited<ReturnType<typeof deployDevelopmentSquad>>) => void;
    vi.mocked(deployDevelopmentSquad).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const onRequested = vi.fn();
    render(<DevelopmentSquadDialog open onOpenChange={() => {}} onRequested={onRequested} />);
    await screen.findByDisplayValue('dev-team');
    fireEvent.change(screen.getByLabelText('负责仓库'), { target: { value: 'https://github.com/owner/demo' } });
    fireEvent.change(screen.getByLabelText('统一模型（选填）'), { target: { value: 'qwen3.8-plus' } });
    const button = screen.getByRole('button', { name: '一键部署' });
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(deployDevelopmentSquad).toHaveBeenCalledOnce());
    expect(deployDevelopmentSquad).toHaveBeenCalledWith(expect.objectContaining({ repository: 'owner/demo', model: 'qwen3.8-plus' }));
    expect(screen.queryByText(/Skill 已同步/)).not.toBeInTheDocument();
    const receipt = { teamName: 'dev-team', managerName: 'default', roomId: '!manager:test', eventId: '$sent' };
    finish(receipt);
    await waitFor(() => expect(onRequested).toHaveBeenCalledWith(receipt));
  });
  it('keeps credential entry in the Manager chat and preserves the token creation guide', async () => {
    render(<DevelopmentSquadDialog open onOpenChange={() => {}} onRequested={() => {}} />);
    await screen.findByDisplayValue('dev-team');
    fireEvent.change(screen.getByLabelText('负责仓库'), { target: { value: 'https://github.com/owner/demo' } });
    expect(screen.getByText(/安全输入卡片/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('如何创建令牌？'));
    const link = screen.getByRole('link', { name: '前往 GitHub 创建 Token' });
    expect(new URL(link.getAttribute('href')!).searchParams.get('target_name')).toBe('owner');
    fireEvent.click(screen.getByRole('button', { name: '一键部署' }));
    expect(screen.queryByLabelText('GitHub Token')).toBeNull();
    expect(deployDevelopmentSquad).toHaveBeenCalledWith(expect.objectContaining({ manifest: template, repository: 'owner/demo' }));
  });
  it('blocks deployment until the manifest loads and allows retry', async () => {
    vi.mocked(loadSquadManifest).mockRejectedValueOnce(new Error('offline'));
    render(<DevelopmentSquadDialog open onOpenChange={() => {}} onRequested={() => {}} />);
    fireEvent.change(screen.getByLabelText('负责仓库'), { target: { value: 'owner/demo' } });
    const retry = await screen.findByRole('button', { name: '重新加载' });
    expect(screen.getByRole('button', { name: '一键部署' })).toBeDisabled();
    fireEvent.click(retry);
    await screen.findByDisplayValue('dev-team');
    expect(screen.getByRole('button', { name: '一键部署' })).toBeEnabled();
  });
  it('keeps uncertain delivery visible and reuses the request ID on a manual retry', async () => {
    vi.mocked(deployDevelopmentSquad).mockRejectedValue(new Error('delivery unknown'));
    render(<DevelopmentSquadDialog open onOpenChange={() => {}} onRequested={() => {}} />);
    await screen.findByDisplayValue('dev-team');
    fireEvent.change(screen.getByLabelText('负责仓库'), { target: { value: 'owner/demo' } });
    fireEvent.click(screen.getByRole('button', { name: '一键部署' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('请先查看 Manager 会话'));
    fireEvent.click(screen.getByRole('button', { name: '一键部署' }));
    await waitFor(() => expect(deployDevelopmentSquad).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(deployDevelopmentSquad).mock.calls;
    expect(calls[0][0].requestId).toEqual(calls[1][0].requestId);
  });
});
