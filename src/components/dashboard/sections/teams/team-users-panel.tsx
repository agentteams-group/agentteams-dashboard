'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { agentteamsApi, teamHumanMembers, type TeamResponse, type TeamHumanMember } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';

// An explicit member can lack a role. Only derived rows stay out of the PUT.
type MemberRow = TeamHumanMember | { name: string; accessOnly: true; role?: never };

function isExplicit(row: MemberRow): row is TeamHumanMember {
  return !('accessOnly' in row);
}

function displayRole(row: MemberRow) {
  return isExplicit(row) ? row.role || 'member' : '';
}

function teamRoles(team: TeamResponse) {
  return JSON.stringify([team.name, team.admin?.name ?? '', teamHumanMembers(team)]);
}

export function TeamUsersPanel({ team, onChanged }: { team: TeamResponse; onChanged?: () => void }) {
  const { data: humans = [], isLoading, isError } = useHumans();
  const qc = useQueryClient();
  const explicit = teamHumanMembers(team);
  const initial: MemberRow[] = [
    ...explicit,
    ...humans
      .filter((human) => human.accessibleTeams?.includes(team.name) && !explicit.some((member) => member.name === human.name))
      .map((human) => ({ name: human.name, accessOnly: true as const })),
  ];
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [admin, setAdmin] = useState(team.admin?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const incoming = { admin: team.admin?.name ?? '', members: initial, roles: teamRoles(team) };
  const [baseline, setBaseline] = useState(incoming);
  const [source, setSource] = useState({ team, rows: JSON.stringify(initial) });
  const [conflict, setConflict] = useState(false);
  const [search, setSearch] = useState('');
  const rows = members ?? baseline.members;
  // Keep access-only selectable throughout a draft, even after a role change.
  const accessOnly = new Set(baseline.members.filter((row) => !isExplicit(row)).map((row) => row.name));
  const adminChanged = admin !== baseline.admin;
  const humanMembers = rows.filter(isExplicit);
  const membersChanged = JSON.stringify(humanMembers) !== JSON.stringify(baseline.members.filter(isExplicit));
  const dirty = adminChanged || JSON.stringify(rows) !== JSON.stringify(baseline.members);
  const options = humans.filter((human) => !rows.some((member) => member.name === human.name));
  const visibleRows = rows.filter((member) => `${member.name} ${humans.find((human) => human.name === member.name)?.displayName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  function resetToServer() {
    setBaseline(incoming);
    setAdmin(incoming.admin);
    setMembers(null);
    setConflict(false);
    setMessage('');
  }

  // Keep the PUT result only until the next server snapshot. Never merge a
  // local full-list draft over a concurrently changed membership.
  if (!isLoading && !isError && (source.team !== team || source.rows !== JSON.stringify(initial))) {
    setSource({ team, rows: JSON.stringify(initial) });
    if (!dirty || source.team.name !== team.name) resetToServer();
    else if (baseline.roles !== incoming.roles || source.rows !== JSON.stringify(initial)) setConflict(true);
  }

  function changeRole(name: string, role: string) {
    const original = baseline.members.find((row) => row.name === name);
    setMembers(rows.map((row) => {
      if (row.name !== name) return row;
      if (original && displayRole(original) === role) return original;
      return isExplicit(row) ? { ...row, role } : { name, role };
    }));
  }

  async function save() {
    if (conflict || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const latestTeam = await agentteamsApi.getTeam(team.name);
      if (teamRoles(latestTeam) !== baseline.roles) {
        setConflict(true);
        return;
      }
      let roles = baseline.roles;
      if (adminChanged || membersChanged) {
        const next = await agentteamsApi.updateTeam(team.name, {
          ...(adminChanged ? { admin: admin ? { name: admin } : null } : {}),
          ...(membersChanged ? { humanMembers } : {}),
        });
        roles = teamRoles(next);
        const actual = teamHumanMembers(next);
        const rolesMatch = actual.length === humanMembers.length && humanMembers.every((row) =>
          actual.some((member) => member.name === row.name && (member.role ?? '') === (row.role ?? '')));
        if ((next.admin?.name ?? '') !== admin || (membersChanged && !rolesMatch)) {
          throw new Error('服务端未应用用户角色变更，请升级 Controller 后重试。');
        }
      }
      // accessibleTeams also grants membership; remove that source when a user is removed here.
      for (const human of humans) {
        if (human.accessibleTeams?.includes(team.name) && baseline.members.some((row) => row.name === human.name) && !rows.some((member) => member.name === human.name) && human.name !== admin) {
          const latest = await agentteamsApi.getHuman(human.name);
          await agentteamsApi.updateHuman(human.name, { accessibleTeams: (latest.accessibleTeams ?? []).filter((name) => name !== team.name) });
        }
      }
      setMembers(null);
      setBaseline({ admin, members: rows, roles });
      setMessage('用户角色已保存');
    } catch (err) {
      setMessage(formatErrorMessage(err));
    } finally {
      setSaving(false);
      void qc.invalidateQueries({ queryKey: ['agentteams-teams'] });
      void qc.invalidateQueries({ queryKey: ['agentteams-humans'] });
      onChanged?.();
    }
  }

  if (isLoading) return <p className="text-xs text-muted-foreground">正在加载用户…</p>;
  if (isError) return <p role="alert" className="text-xs text-destructive">读取用户失败，请刷新后重试。</p>;

  return <div className="space-y-3">
    <label className="grid gap-1 text-xs">Team Admin
      <NativeSelect aria-label="Team Admin" className="h-10 min-w-0 rounded-md border bg-background px-2" value={admin} disabled={saving} onChange={(event) => setAdmin(event.target.value)}>
        <option value="">未设置</option>
        {admin && !humans.some((human) => human.name === admin) && <option value={admin}>{admin}</option>}
        {humans.map((human) => <option key={human.name} value={human.name}>{human.displayName || human.name} ({human.name})</option>)}
      </NativeSelect>
    </label>
    <p className="text-xs text-muted-foreground">团队管理员可管理团队。显式指定的协调用户可在本队团队房间请 Leader 建单，作为人类负责人只读跟进本人任务，并与本队现任管理员共用一张审批卡。任一方先提交成功即生效。普通用户和仅有团队访问权的用户不会因此获得协调权限。</p>
    <p className="text-xs text-muted-foreground">撤权后，任务访问和审批接口会重新核验当前资格。Matrix 任务房间清退可能延迟，已同步的历史消息无法收回。</p>
    <Input aria-label="搜索成员" placeholder="搜索显示名称或用户名…" value={search} onChange={(event) => setSearch(event.target.value)} />
    <div className="overflow-hidden rounded-lg border">
    <table className="w-full table-fixed text-left text-sm">
      <thead className="bg-muted/40 text-xs text-muted-foreground"><tr><th className="p-3 font-medium">成员</th><th className="w-28 p-3 font-medium">角色</th><th className="w-20 p-3 font-medium">操作</th></tr></thead>
      <tbody>{visibleRows.map((member) => <tr key={member.name} className="border-t">
      <td className="min-w-0 p-3"><p className="truncate">{humans.find((human) => human.name === member.name)?.displayName || member.name}</p><p className="truncate text-xs text-muted-foreground">{member.name}</p></td>
      <td className="p-3">
      <NativeSelect aria-label={`${member.name} 的角色`} className="h-9 rounded-md border bg-background px-1 text-xs" value={displayRole(member)} disabled={saving} onChange={(event) => changeRole(member.name, event.target.value)}>
        {accessOnly.has(member.name) && <option value="">仅访问</option>}
        <option value="coordinator">协调用户</option><option value="member">普通用户</option>
        {member.role && !['coordinator', 'member'].includes(member.role) && <option value={member.role}>{member.role}</option>}
      </NativeSelect>
      </td>
      <td className="p-2"><Button size="sm" variant="ghost" disabled={saving} aria-label={`移除用户 ${member.name}`} onClick={() => setMembers(rows.filter((row) => row.name !== member.name))}>移除</Button></td>
    </tr>)}</tbody>
    </table>
    {visibleRows.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{search ? '没有匹配的成员' : '暂无普通成员，可在下方添加。'}</p>}
    </div>
    <label className="grid gap-1 text-xs">添加人类成员
    <NativeSelect aria-label="添加用户" className="h-10 w-full rounded-md border bg-background px-2 text-xs" value="" disabled={saving || options.length === 0} onChange={(event) => setMembers([...rows, { name: event.target.value, role: 'member' }])}>
      <option value="" disabled>选择用户添加…</option>
      {options.map((human) => <option key={human.name} value={human.name}>{human.displayName || human.name} ({human.name})</option>)}
    </NativeSelect>
    </label>
    {conflict && <div role="alert" className="text-xs text-destructive">团队成员或管理员已变更，请放弃草稿并按最新数据重新编辑。
      <Button size="sm" variant="ghost" disabled={saving} onClick={resetToServer}>放弃草稿并重新加载</Button>
    </div>}
    {!conflict && message && <p role="status" className="text-xs">{message}</p>}
    <Button size="sm" disabled={!dirty || saving || conflict} onClick={() => void save()}>{saving ? '保存中…' : '保存用户角色'}</Button>
  </div>;
}
