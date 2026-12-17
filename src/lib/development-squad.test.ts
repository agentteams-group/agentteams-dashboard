import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agentteamsApi, type ManagerResponse } from './agentteams-api';
import { matrixApi } from './matrix-api';
import { useMatrixStore } from './matrix-store';
import { DEVELOPMENT_ROLES, parseSquadManifest } from './development-squad-template';
import { deployDevelopmentSquad, developmentSquadPrompt } from './development-squad';

vi.mock('./agentteams-api', () => ({ agentteamsApi: { listManagers: vi.fn(), createWorker: vi.fn(), createTeam: vi.fn(), createSkill: vi.fn() } }));
vi.mock('./matrix-api', () => ({ matrixApi: { getJoinedRooms: vi.fn(), sendMessage: vi.fn() } }));
vi.mock('./matrix-store', () => ({ useMatrixStore: { getState: vi.fn() } }));
const manifest = parseSquadManifest({
  version: '1.3.0', team: { name: 'dev-team' },
  agents: DEVELOPMENT_ROLES.map(r => ({ role: r.id, runtime: 'codex' })),
  mcps: [{ name: 'github', secureInput: { provider: 'github' } }],
  skills: DEVELOPMENT_ROLES.map(r => ({ role: r.id, name: r.skillName, path: `v2/${r.skillName}/SKILL.md` })),
});
const request = { manifest, name: 'dev-team', repository: 'owner/demo', requestId: 'request-1' };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useMatrixStore.getState).mockReturnValue({ isLoggedIn: true, homeserver: 'https://matrix.test', accessToken: 'test-only' } as ReturnType<typeof useMatrixStore.getState>);
  vi.mocked(agentteamsApi.listManagers).mockResolvedValue([{ name: 'default', phase: 'Running', roomID: '!manager:test', matrixUserID: '@manager:test' }] as ManagerResponse[]);
  vi.mocked(matrixApi.getJoinedRooms).mockResolvedValue({ joined_rooms: ['!manager:test'] });
  vi.mocked(matrixApi.sendMessage).mockResolvedValue({ event_id: '$request' });
});
describe('Manager-owned development squad provisioning', () => {
  it('sends one mentioned request to the default Manager and never provisions resources in the Dashboard', async () => {
    expect(await deployDevelopmentSquad(request)).toEqual({ teamName: 'dev-team', managerName: 'default', roomId: '!manager:test', eventId: '$request' });
    expect(matrixApi.sendMessage).toHaveBeenCalledWith('https://matrix.test', 'test-only', '!manager:test', expect.stringContaining('Codex runtime（codex）'), { mentions: { user_ids: ['@manager:test'] } });
    expect(agentteamsApi.createWorker).not.toHaveBeenCalled();
    expect(agentteamsApi.createTeam).not.toHaveBeenCalled();
    expect(agentteamsApi.createSkill).not.toHaveBeenCalled();
  });
  it('states default model inheritance and confirmation before creating an Issue Task', () => {
    const prompt = developmentSquadPrompt(request);
    expect(prompt).toContain('当前集群默认模型');
    expect(prompt).toContain('未确认时不得创建 Task');
    expect(prompt).toContain('稳定 ID 的主 Task');
    expect(prompt).toContain('request-1');
    expect(prompt).toContain('https://github.com/owner/demo');
    expect(prompt).toContain('[官网清单 v1.3.0](https://agentteams.cloud/skills/development-squad/manifest.json)');
    expect(prompt).toContain('https://agentteams.cloud/skills/development-squad/v2/dev-squad-tester/SKILL.md');
    expect(prompt).toContain('不依赖额外安装名为 development-squad 的 Skill');
    expect(prompt).toContain('spec 中设置 approvalMode: allow');
    expect(prompt).toContain('先发布四份角色 Skill 到「资产中心 → 技能」');
    expect(prompt).toContain('新成员的 `spec.skills` 只填写清单中该角色的技能名');
    expect(prompt).toContain('不得跳过发布或复用检查');
    expect(prompt).toContain('agt skill publish -f <技能名>.zip');
    expect(prompt).toContain('scope=deployment');
    expect(prompt).toContain('四份均通过读回才报告 Skill 部署完成');
    expect(prompt).toContain('agt gateway mcps list');
    expect(prompt).toContain("agt gateway secure-input github github-dev-team --recipient '<发送者完整MatrixID>'");
    expect(prompt).toContain('单独一条纯文本消息');
    expect(prompt).toContain('续接同一请求');
    expect(prompt).toContain('失败时停止绑定和巡检');
    expect(prompt.indexOf('agt gateway mcps call')).toBeLessThan(prompt.indexOf('agt gateway mcps bind'));
    expect(prompt).not.toContain('回到团队页');
    expect(prompt).toContain('验证通过后再开始仓库巡检');
  });
  it('plans development and test design in parallel before testing and marking the PR ready', () => {
    const prompt = developmentSquadPrompt(request);
    expect(prompt).toContain('规划五个执行节点');
    expect(prompt).toContain('开发并创建草稿 PR、测试设计并行');
    expect(prompt).toContain('独立测试依赖开发和测试设计两个节点');
    expect(prompt).toContain('最后一个节点由同一开发 Worker 负责，依赖独立测试节点');
  });
  it('keeps the repository in deployment context without requiring a Team field', () => {
    const prompt = developmentSquadPrompt(request);
    expect(prompt).not.toMatch(/githubRepository/i);
    expect(prompt).toContain('负责仓库：[owner/demo](https://github.com/owner/demo)');
    expect(prompt).toContain('确认 owner/demo 可读');
    expect(prompt).not.toContain('仓库绑定');
    expect(prompt).toContain('不把缺少该字段列为异常或待确认项');
    expect(prompt).toContain('目标仓库的只读验证结果');
    expect(prompt).toContain('逐一报告四个 Worker 的 GitHub MCP 授权验证结果');
    expect(prompt).toContain('使用当前助手提醒周期');
    expect(prompt).not.toContain('每 30 分钟');
    expect(prompt).not.toContain('spec.leaderResponsibilities');
    expect(prompt).not.toContain('spec.agents');
    expect(prompt).not.toContain('agt assistant remember-business');
  });
  it('requires the saved model connection and a completed probe for every squad member', () => {
    for (const template of [manifest, { ...manifest, id: 'debate-squad', provider: undefined }]) {
      const prompt = developmentSquadPrompt({ ...request, manifest: template });
      expect(prompt).toContain('agt get humans -o json');
      expect(prompt).toContain('agt create team --admin');
      expect(prompt).toContain('agt skill list');
      expect(prompt).toContain('skillWarnings');
      expect(prompt).toContain('不得报告部署完成');
      expect(prompt).not.toMatch(/mc stat|push-worker-skills/);
      expect(prompt).toContain('modelProvider');
      expect(prompt).toContain('agt gateway models verify --worker');
      expect(prompt).toContain('pending');
      expect(prompt).toContain('status=ok');
    }
  });
  it('preserves an explicit model and requires verification without silently changing it', () => {
    const prompt = developmentSquadPrompt({ ...request, model: 'qwen3.8-plus' });
    expect(prompt).toContain('统一指定模型：qwen3.8-plus');
    expect(prompt).toContain('不要换模型');
  });
  it('normalizes the pasted GitHub URL before handing it to Manager', async () => {
    await deployDevelopmentSquad({ ...request, repository: 'https://github.com/owner/demo/' });
    expect(matrixApi.sendMessage).toHaveBeenCalledWith('https://matrix.test', 'test-only', '!manager:test',
      expect.stringContaining('负责仓库：[owner/demo](https://github.com/owner/demo)\n'), expect.anything());
  });
  it('rejects invalid names, repositories or model text before sending', async () => {
    await expect(deployDevelopmentSquad({ ...request, repository: 'https://evil.test/repo' })).rejects.toThrow('owner/repository');
    await expect(deployDevelopmentSquad({ ...request, name: '../other' })).rejects.toThrow('1–10');
    await expect(deployDevelopmentSquad({ ...request, model: 'model\nother instructions' })).rejects.toThrow('模型名称');
    expect(matrixApi.sendMessage).not.toHaveBeenCalled();
  });
  it('does not send without a Matrix identity or membership in the Manager room', async () => {
    vi.mocked(useMatrixStore.getState).mockReturnValue({ isLoggedIn: false } as ReturnType<typeof useMatrixStore.getState>);
    await expect(deployDevelopmentSquad(request)).rejects.toThrow('连接对话');
    vi.mocked(useMatrixStore.getState).mockReturnValue({ isLoggedIn: true, homeserver: 'hs', accessToken: 'test-only' } as ReturnType<typeof useMatrixStore.getState>);
    vi.mocked(matrixApi.getJoinedRooms).mockResolvedValue({ joined_rooms: [] });
    await expect(deployDevelopmentSquad(request)).rejects.toThrow('尚未加入');
    expect(matrixApi.sendMessage).not.toHaveBeenCalled();
  });
  it('does not fall back to another Manager or report success on delivery failure', async () => {
    vi.mocked(agentteamsApi.listManagers).mockResolvedValue([{ name: 'other', phase: 'Running' }] as ManagerResponse[]);
    await expect(deployDevelopmentSquad(request)).rejects.toThrow('默认 Manager');
    vi.mocked(agentteamsApi.listManagers).mockResolvedValue([{ name: 'default', phase: 'Running', roomID: '!manager:test', matrixUserID: '@manager:test' }] as ManagerResponse[]);
    vi.mocked(matrixApi.sendMessage).mockRejectedValue(new Error('delivery unknown'));
    await expect(deployDevelopmentSquad(request)).rejects.toThrow('delivery unknown');
    expect(matrixApi.sendMessage).toHaveBeenCalledOnce();
  });
});
