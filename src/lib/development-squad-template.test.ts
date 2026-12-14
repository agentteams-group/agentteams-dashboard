import { describe, expect, it } from 'vitest';
import { DEVELOPMENT_ROLES, parseSquadManifest } from './development-squad-template';

const skills = DEVELOPMENT_ROLES.map(({ id, skillName }) => ({ role: id, name: skillName, path: `v1/${skillName}/SKILL.md` }));
const manifest = {
  version: '1.3.0', team: { name: 'dev-lab' },
  agents: skills.map(({ role }) => ({ role, runtime: 'codex' })),
  mcps: [{ name: 'github', secureInput: { provider: 'github' } }], skills,
};

describe('development squad manifest', () => {
  it('maps role skills by role, accepts the published legacy manifest during rollout', () => {
    const template = parseSquadManifest({ ...manifest, skills: [...skills].reverse() });
    expect(template.team.name).toBe('dev-lab');
    expect(template.agents[0].path).toBe('v1/dev-squad-leader/SKILL.md');
    expect(parseSquadManifest({ version: '1.2.2', skills }).team.name).toBe('dev-team');
  });
  it.each([
    null, { ...manifest, version: '2.0.0' }, { ...manifest, team: { name: 'bad\ntext' } },
    { ...manifest, agents: manifest.agents.slice(1) },
    { ...manifest, agents: manifest.agents.map(agent => ({ ...agent, runtime: 'other' })) },
    { ...manifest, skills: [skills[1], ...skills.slice(1)] },
    { ...manifest, skills: [{ ...skills[0], path: 'https://other.test/SKILL.md' }, ...skills.slice(1)] },
    { ...manifest, mcps: [{ name: 'github', secureInput: { provider: 'other' } }] },
  ])('blocks an invalid template %#', bad => {
    expect(() => parseSquadManifest(bad)).toThrow('清单');
  });
});
