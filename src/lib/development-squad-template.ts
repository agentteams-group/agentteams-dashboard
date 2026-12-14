import { apiUrl, requestJson } from './api-base';
import { developmentSquadNameError } from './development-squad-repository';

export const SQUAD_BASE = 'https://agentteams.cloud/skills/development-squad/';

export const DEVELOPMENT_ROLES = [
  { id: 'leader', title: '研发 Leader', skillName: 'dev-squad-leader', description: '组织 Issue 分析、开发、独立测试与 PR 交付。' },
  { id: 'developer', title: '开发工程师', skillName: 'dev-squad-developer', description: '按需求实现代码、补充测试，并提交可评审的变更。' },
  { id: 'reviewer', title: 'Issue 分析员', skillName: 'dev-squad-reviewer', description: '分析需求、实现方案、影响范围和验收标准。' },
  { id: 'tester', title: '测试工程师', skillName: 'dev-squad-tester', description: '验证功能、边界与回归，并输出可复现的测试报告。' },
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Only project validated identifiers into the Manager prompt, never remote instructions.
export function parseSquadManifest(raw: unknown) {
  const invalid = new Error('开发小队清单不兼容或缺少角色配置，未发送部署请求。');
  if (!record(raw) || typeof raw.version !== 'string' || !/^1\.\d+\.\d+$/.test(raw.version)) throw invalid;
  const { version, skills } = raw;
  const legacy = version === '1.2.2' && !('agents' in raw || 'team' in raw || 'mcps' in raw);
  const team = legacy ? { name: 'dev-team' } : raw.team;
  const agents = legacy ? DEVELOPMENT_ROLES.map(({ id }) => ({ role: id, runtime: 'codex' })) : raw.agents;
  const mcps = legacy ? [{ name: 'github', secureInput: { provider: 'github' } }] : raw.mcps;
  if (!record(team) || typeof team.name !== 'string' || developmentSquadNameError(team.name)
    || !Array.isArray(agents) || agents.length !== DEVELOPMENT_ROLES.length
    || !Array.isArray(skills) || skills.length !== agents.length
    || !Array.isArray(mcps) || mcps.length !== 1 || mcps[0]?.name !== 'github'
    || mcps[0]?.secureInput?.provider !== 'github') throw invalid;

  const roles = DEVELOPMENT_ROLES.map(role => {
    const agent = agents.find(a => a?.role === role.id);
    const skill = skills.find(s => s?.role === role.id);
    if (agent?.runtime !== 'codex' || skill?.name !== role.skillName || typeof skill.path !== 'string'
      || !/^v[1-9]\d*\//.test(skill.path) || skill.path.slice(skill.path.indexOf('/')) !== `/${role.skillName}/SKILL.md`) throw invalid;
    return { ...role, runtime: agent.runtime as string, path: skill.path as string };
  });
  return { version, team: { name: team.name }, agents: roles, provider: mcps[0].secureInput.provider as string };
}

export type SquadManifest = ReturnType<typeof parseSquadManifest>;

export async function loadSquadManifest(signal: AbortSignal) {
  return parseSquadManifest(await requestJson<unknown>(apiUrl('/api/agentteams/development-squad'), signal));
}
