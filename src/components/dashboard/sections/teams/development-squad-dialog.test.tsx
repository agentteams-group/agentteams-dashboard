import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DevelopmentSquadDialog, SquadLauncher } from './development-squad-dialog';
import { MarkdownMessage } from '../chat/markdown-message';
import { deployDevelopmentSquad, developmentSquadPrompt } from '@/lib/development-squad';
import { DEVELOPMENT_ROLES, loadSquadManifests, parseSquadManifest } from '@/lib/development-squad-template';
vi.mock('@/lib/development-squad', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/development-squad')>(), deployDevelopmentSquad: vi.fn(),
}));
vi.mock('@/lib/development-squad-template', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/development-squad-template')>(), loadSquadManifests: vi.fn(),
}));
const template = parseSquadManifest({ version: '1.2.2',
  skills: DEVELOPMENT_ROLES.map(r => ({ role: r.id, name: r.skillName, path: `v1/${r.skillName}/SKILL.md` })),
});

afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });
describe('development squad request dialog', () => {
  it('renders a compact request with linked skills and expandable Manager instructions', () => {
    const content = developmentSquadPrompt({ manifest: template, name: 'dev-team', repository: 'owner/demo', requestId: 'request-1' });
    const { container } = render(<QueryClientProvider client={new QueryClient()}>
      <MarkdownMessage content={content} mentionedUserIds={['@manager:test']} />
    </QueryClientProvider>);
    expect(container.querySelector('p')).toHaveTextContent('@manager 请部署开发小队 dev-team');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(screen.getByRole('link', { name: 'dev-squad-tester' })).toHaveAttribute('href',
      'https://agentteams.cloud/skills/development-squad/v1/dev-squad-tester/SKILL.md');
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details).toHaveTextContent('request-1');
    expect(details).toHaveTextContent('agt gateway secure-input github github-dev-team');
    fireEvent.click(details.querySelector('summary')!);
    expect(details.open).toBe(true);
  });
  it('shows four Codex roles and requires a repository before sending', async () => {
    render(<DevelopmentSquadDialog manifest={template} open onOpenChange={() => {}} onRequested={() => {}} />);
    await screen.findByDisplayValue('dev-team');
    for (const name of ['研发 Leader', '开发工程师', 'Issue 分析员', '测试工程师']) expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '一键部署' })).toBeDisabled();
    expect(screen.getByText(/四个角色统一使用 Codex/)).toBeInTheDocument();
    expect(screen.getByText(/先发布或复用四份角色技能，再创建成员/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('留空使用当前集群默认模型')).toBeInTheDocument();
  });
  it('sends a single request on double click and hands off the real Manager receipt', async () => {
    let finish!: (_value: Awaited<ReturnType<typeof deployDevelopmentSquad>>) => void;
    vi.mocked(deployDevelopmentSquad).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const onRequested = vi.fn();
    render(<DevelopmentSquadDialog manifest={template} open onOpenChange={() => {}} onRequested={onRequested} />);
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
    render(<DevelopmentSquadDialog manifest={template} open onOpenChange={() => {}} onRequested={() => {}} />);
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
  it('hides the launcher when there are no valid manifests', async () => {
    vi.mocked(loadSquadManifests).mockResolvedValue([]);
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><SquadLauncher disabled={false} onRequested={vi.fn()} /></QueryClientProvider>);
    await waitFor(() => expect(client.getQueryData(['squad-catalog'])).toEqual([]));
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('offers a menu for multiple templates and renders only the selected fields', async () => {
    const docs = parseSquadManifest({
      version: '1.3.0', team: { name: 'docs' },
      form: { title: '部署文档小队', description: '整理文档', submitLabel: '开始', fields: [{ key: 'name', label: '团队标识' }] },
      agents: [{ role: 'leader', title: '主编', runtime: 'codex' }],
      skills: [{ role: 'leader', name: 'editor', path: 'v1/editor/SKILL.md' }], mcps: [],
    }, 'docs-squad');
    vi.mocked(loadSquadManifests).mockResolvedValue([template, docs]);
    render(<QueryClientProvider client={new QueryClient()}><SquadLauncher disabled={false} onRequested={vi.fn()} /></QueryClientProvider>);
    fireEvent.keyDown(await screen.findByRole('button', { name: '部署小队' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: '部署文档小队' }));
    expect(await screen.findByLabelText('团队标识')).toHaveValue('docs');
    expect(screen.queryByLabelText('负责仓库')).toBeNull();
    expect(screen.queryByText('GitHub 授权')).toBeNull();
    expect(screen.getByRole('button', { name: '开始' })).toBeEnabled();
  });
  it('reuses the request ID on a manual retry without native randomUUID', async () => {
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
    vi.mocked(deployDevelopmentSquad).mockRejectedValue(new Error('delivery unknown'));
    render(<DevelopmentSquadDialog manifest={template} open onOpenChange={() => {}} onRequested={() => {}} />);
    await screen.findByDisplayValue('dev-team');
    fireEvent.change(screen.getByLabelText('负责仓库'), { target: { value: 'owner/demo' } });
    fireEvent.click(screen.getByRole('button', { name: '一键部署' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('请先查看 Manager 会话'));
    fireEvent.click(screen.getByRole('button', { name: '一键部署' }));
    await waitFor(() => expect(deployDevelopmentSquad).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(deployDevelopmentSquad).mock.calls;
    expect(calls[0][0].requestId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    expect(calls[0][0].requestId).toEqual(calls[1][0].requestId);
    fireEvent.change(screen.getByLabelText('负责仓库'), { target: { value: 'owner/another' } });
    fireEvent.click(screen.getByRole('button', { name: '一键部署' }));
    await waitFor(() => expect(deployDevelopmentSquad).toHaveBeenCalledTimes(3));
    expect(calls[2][0].requestId).not.toEqual(calls[0][0].requestId);
  });
});
