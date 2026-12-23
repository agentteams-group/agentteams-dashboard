'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { isTeamAdmin } from '@/lib/team-access';
import { useMatrixStore } from '@/lib/matrix-store';
import { Textarea } from '@/components/ui/textarea';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import type { TaskMetaDetail } from './task-detail-sheet';

const states: Record<string, string> = {
  pending: '等待巡检', tracking: '跟进中', checking: '核对目标', unavailable: '读取失败',
};

export function TaskPersist({ id, team, meta }: { id: string; team?: string; meta: TaskMetaDetail }) {
  const [show, setShow] = useState(false);
  const [goal, setGoal] = useState('');
  const client = useQueryClient();
  const level = useAgentTeamsStore(s => s.userLevel);
  const user = useAgentTeamsStore(s => s.sessionUser);
  const mxid = useMatrixStore(s => s.userId);
  const { data } = useTeams();
  const matches = data?.filter(t => t.name === team || t.teamName === team);
  const editable = level === 3 || (level === 2 && matches?.length === 1 && isTeamAdmin(matches[0], user, mxid));
  const watch = meta.persist;
  const change = useMutation({
    mutationFn: async (mode: 'off' | 'follow_up') => {
      const query = team ? `?team=${encodeURIComponent(team)}` : '';
      const url = apiUrl(`/api/agentteams/tasks/${encodeURIComponent(id)}/persist${query}`);
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, goal: mode === 'follow_up' ? goal.trim() : '' }) });
      if (!response.ok) throw new Error(await extractErrorDetail(response, '持续模式设置失败'));
      const { task } = await response.json();
      if (task?.id !== id || (team && task.team !== team) || (task.persist?.mode ?? 'off') !== mode ||
          (mode === 'follow_up' && goal.trim() && task.persist?.goal !== goal.trim()))
        throw new Error('无法确认保存结果，请刷新任务。');
      return task.persist as TaskMetaDetail['persist'];
    },
    onSuccess: async persist => {
      setShow(false);
      setGoal('');
      const queryKey = ['task-detail', id, team];
      await client.cancelQueries({ queryKey });
      client.setQueryData<TaskMetaDetail>(queryKey, old => old && { ...old, persist });
      await client.invalidateQueries({ queryKey });
    },
  });
  return <section className="space-y-2 rounded-xl border bg-card p-4 text-sm" aria-label="持续模式">
    <div className="flex flex-wrap items-center gap-2">
      {watch && <RefreshCw aria-hidden className={`size-4 text-black dark:text-white ${meta.status === 'blocked' || watch.state === 'unavailable' ? '' : 'motion-safe:animate-[spin_5s_linear_infinite]'}`} />}
      <span className="font-medium">持续模式</span>
      <span role="status" className="text-muted-foreground">{watch ? (meta.status === 'blocked' ? '已暂停' : states[watch.state] ?? '已开启') : '未开启'}</span>
      {editable && <Button className="ml-auto" variant="outline" size="sm" disabled={change.isPending || (!watch && meta.status === 'blocked')}
        onClick={() => watch ? change.mutate('off') : setShow(!show)}>{watch ? '关闭' : show ? '收起' : '设置'}</Button>}
    </div>
    {watch && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {watch.goal && <span className="whitespace-pre-wrap break-words">{watch.goal}</span>}
      {!!watch.details?.total && <span>步骤 {watch.details.done}/{watch.details.total}</span>}
      {watch.checkedAt && <span>最近回报 {new Date(watch.checkedAt).toLocaleString()}</span>}
    </div>}
    {editable && !watch && show && <>
      <p className="text-muted-foreground">Leader 根据目标持续跟进，达标后停止巡检。开启不会增加操作权限。</p>
      <Textarea value={goal} aria-label="目标与验收条件" placeholder="目标与验收条件（留空沿用任务目标）" onChange={e => setGoal(e.target.value)} />
      <Button size="sm" disabled={change.isPending} onClick={() => change.mutate('follow_up')}>开启持续模式</Button>
    </>}
    {change.error && <p role="alert" className="text-destructive">{change.error.message}</p>}
  </section>;
}
