import { describe, expect, it } from 'vitest';
import { parseSquadManifest } from './development-squad-template';
import { developmentSquadPrompt } from './development-squad';

const raw = {
  version: '1.4.0', team: { name: 'docs' },
  form: { title: '部署文档小队', description: '准备产品文档。', submitLabel: '创建小队',
    fields: [{ key: 'model', label: '写作模型', options: ['qwen3.6-plus', 'qwen3.8-plus'] },
      { key: 'name', label: '团队标识' }] },
  agents: [{ role: 'leader', title: '主编', runtime: 'codex' }, { role: 'writer', title: '撰稿人', runtime: 'codex' }],
  skills: ['leader', 'writer'].map(role => ({ role, name: 'docs-' + role, path: 'v1/docs-' + role + '/SKILL.md' })),
  mcps: [],
};
describe('squad template forms', () => {
  it('uses the declared fields and agents without leaking field labels or development policy into the prompt', () => {
    const manifest = parseSquadManifest(raw, 'docs-squad');
    expect(manifest.form.fields.map(f => f.key)).toEqual(['model', 'name']);
    expect(manifest.agents.map(a => a.title)).toEqual(['主编', '撰稿人']);
    const prompt = developmentSquadPrompt({ manifest, name: 'docs', requestId: 'id', model: 'qwen3.6-plus' });
    expect(prompt).toContain('| docs-writer | codex | [docs-writer](https://agentteams.cloud/skills/docs-squad/v1/docs-writer/SKILL.md) |');
    expect(prompt).toContain('<summary>部署要求与验收步骤</summary>');
    expect(prompt).not.toMatch(/主编|撰稿人/);
    expect(prompt).toContain('qwen3.6-plus');
    expect(prompt).not.toMatch(/GitHub|仓库|secure-input|写作模型|approvalMode: allow|四个/);
  });
  it.each([
    [{ key: 'token', label: 'Token' }], [{ key: 'name', label: '重复' }],
    [{ key: 'model', label: '模型', type: 'password' }],
    [{ key: 'model', label: '模型', options: ['bad\ncommand'] }],
    [{ key: 'model', label: '<script>secret</script>' }],
  ])('rejects unsupported field #%#', extra => {
    const form = { ...raw.form, fields: [raw.form.fields[1], extra] };
    expect(() => parseSquadManifest({ ...raw, form }, 'docs-squad')).toThrow('清单');
  });
  it('refuses arbitrary hosts and mixing an unrelated manifest into the development workflow', () => {
    expect(() => parseSquadManifest(raw, '../other')).toThrow();
    expect(() => parseSquadManifest(raw)).toThrow();
  });
});
