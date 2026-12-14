import { apiUrl, requestJson } from './api-base';
import { developmentSquadNameError } from './development-squad-repository';

export const SQUAD_ROOT = 'https://agentteams.cloud/skills/';

export const DEVELOPMENT_ROLES = [
  { id: 'leader', title: '研发 Leader', skillName: 'dev-squad-leader', description: '组织 Issue 分析、开发、独立测试与 PR 交付。' },
  { id: 'developer', title: '开发工程师', skillName: 'dev-squad-developer', description: '按需求实现代码、补充测试，并提交可评审的变更。' },
  { id: 'reviewer', title: 'Issue 分析员', skillName: 'dev-squad-reviewer', description: '分析需求、实现方案、影响范围和验收标准。' },
  { id: 'tester', title: '测试工程师', skillName: 'dev-squad-tester', description: '验证功能、边界与回归，并输出可复现的测试报告。' },
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const legacyForm = {
  title: '部署开发小队', description: 'Manager 将创建四个 Codex Agent、分发技能并组建团队。', submitLabel: '一键部署',
  fields: [{ key: 'name', label: '小队标识' }, { key: 'repository', label: '负责仓库' }, { key: 'model', label: '统一模型（选填）' }],
};
export const squadId = /^[a-z][a-z0-9-]{0,47}$/;
const modelId = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 120 && !/[<>\r\n]/.test(value);
}

type Field = { key: 'name' | 'repository' | 'model'; label: string; options?: string[] };

// Only approved identifiers go into the Manager prompt. Display copy stays in the UI.
export function parseSquadManifest(raw: unknown, id = 'development-squad') {
  const invalid = new Error('小队清单不兼容或缺少角色配置。');
  if (!squadId.test(id) || !record(raw) || typeof raw.version !== 'string' || !/^1\.\d+\.\d+$/.test(raw.version)) throw invalid;
  const { version, skills } = raw;
  const development = id === 'development-squad';
  const legacy = development && version === '1.2.2' && !('agents' in raw || 'team' in raw || 'mcps' in raw);
  const team = legacy ? { name: 'dev-team' } : raw.team;
  const agents = legacy ? DEVELOPMENT_ROLES.map(({ id }) => ({ role: id, runtime: 'codex' })) : raw.agents;
  const mcps = legacy ? [{ name: 'github', secureInput: { provider: 'github' } }] : raw.mcps;
  if (!record(team) || typeof team.name !== 'string' || developmentSquadNameError(team.name)
    || !Array.isArray(agents) || !agents.length || agents.length > 12
    || !Array.isArray(skills) || skills.length !== agents.length || !Array.isArray(mcps)) throw invalid;
  if (development ? (agents.length !== DEVELOPMENT_ROLES.length || mcps.length !== 1
    || mcps[0]?.name !== 'github' || mcps[0]?.secureInput?.provider !== 'github') : mcps.length !== 0) throw invalid;

  const form = development && raw.form === undefined ? legacyForm : raw.form;
  if (!record(form) || !label(form.title) || !label(form.description) || !label(form.submitLabel) || !Array.isArray(form.fields)) throw invalid;
  const keys = new Set<string>();
  const fields = form.fields.map((f): Field => {
    if (!record(f) || !label(f.label) || (f.key !== 'name' && f.key !== 'repository' && f.key !== 'model')
      || keys.has(f.key) || Object.keys(f).some(k => !['key', 'label', 'options'].includes(k))) throw invalid;
    keys.add(f.key);
    const options = f.options;
    if (options !== undefined && (f.key !== 'model' || !Array.isArray(options) || !options.length || options.length > 64
      || options.some(o => typeof o !== 'string' || !modelId.test(o)))) throw invalid;
    return { key: f.key, label: f.label, options };
  });
  if (!keys.has('name') || keys.has('repository') !== development) throw invalid;

  const seen = new Set<string>();
  const roles = agents.map(agent => {
    if (!record(agent) || agent.runtime !== 'codex' || typeof agent.role !== 'string'
      || !/^[a-z][a-z0-9-]{0,30}$/.test(agent.role) || seen.has(agent.role)) throw invalid;
    const role = agent.role;
    seen.add(role);
    const known = development ? DEVELOPMENT_ROLES.find(item => item.id === role) : undefined;
    const skill = skills.find(s => s?.role === role);
    const title = agent.title ?? known?.title;
    if ((development && (!known || skill?.name !== known.skillName)) || !label(title)
      || typeof skill?.name !== 'string' || !squadId.test(skill.name) || typeof skill.path !== 'string'
      || !/^v[1-9]\d*\//.test(skill.path) || skill.path.slice(skill.path.indexOf('/')) !== '/' + skill.name + '/SKILL.md') throw invalid;
    return { id: role, title, description: known?.description, runtime: agent.runtime, skillName: skill.name as string, path: skill.path as string };
  });
  if (!seen.has('leader')) throw invalid;
  return { id, version, team: { name: team.name }, agents: roles, provider: development ? 'github' : undefined,
    form: { title: form.title, description: form.description, submitLabel: form.submitLabel, fields } };
}

export type SquadManifest = ReturnType<typeof parseSquadManifest>;

export function loadSquadManifests(signal: AbortSignal) {
  return requestJson<SquadManifest[]>(apiUrl('/api/agentteams/development-squad'), signal);
}
