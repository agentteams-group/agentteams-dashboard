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
  expired: '已暂停 · 已到截止时间', budget_reached: '已暂停 · Token 预算已用完',
  usage_unavailable: '等待用量上报，暂缓巡检',
};

export function pauseReason(watch: TaskMetaDetail['persist']) {
  if (watch?.state === 'budget_reached') return watch.state;
  if (watch?.state === 'expired' || (watch?.deadline && Date.parse(watch.deadline) <= Date.now())) return 'expired';
}

export function TaskPersist({ id, team, meta }: { id: string; team?: string; meta: TaskMetaDetail }) {
  const [show, setShow] = useState(false);
  const [goal, setGoal] = useState('');
  const [deadline, setDeadline] = useState('');
  const [budget, setBudget] = useState('');
  const client = useQueryClient();
  const level = useAgentTeamsStore(s => s.userLevel);
  const user = useAgentTeamsStore(s => s.sessionUser);
  const mxid = useMatrixStore(s => s.userId);
  const { data } = useTeams();
  const matches = data?.filter(t => t.name === team || t.teamName === team);
  const editable = level === 3 || (level === 2 && matches?.length === 1 && isTeamAdmin(matches[0], user, mxid));
  const watch = meta.persist;
  const reason = pauseReason(watch);
  const needsTime = reason === 'expired' || !!(watch?.deadline && Date.parse(watch.deadline) <= Date.now());
  const needsTokens = reason === 'budget_reached';
  const change = useMutation({
    mutationFn: async (mode: 'off' | 'follow_up') => {
      const query = team ? `?team=${encodeURIComponent(team)}` : '';
      const url = apiUrl(`/api/agentteams/tasks/${encodeURIComponent(id)}/persist${query}`);
      const resume = mode === 'follow_up' && !!reason;
      const body = { mode, goal: mode === 'follow_up' ? watch?.goal ?? goal.trim() : '',
        ...(reason && { generation: watch?.generation }),
        ...(resume && needsTime && { deadline: new Date(deadline).toISOString() }),
        ...(resume && needsTokens && { maxTokens: Number(budget) }) };
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await extractErrorDetail(response, '持续模式设置失败'));
      const { task } = await response.json();
      if (task?.id !== id || (team && task.team !== team) || (task.persist?.mode ?? 'off') !== mode ||
          (mode === 'follow_up' && body.goal && task.persist?.goal !== body.goal) ||
          (resume && (task.status === 'paused' || task.persist?.generation === watch?.generation)))
        throw new Error('无法确认保存结果，请刷新任务。');
      return task.persist as TaskMetaDetail['persist'];
    },
    onSuccess: async persist => {
      setShow(false);
      setGoal('');
      setDeadline('');
      setBudget('');
      void client.invalidateQueries({ queryKey: ['agentteams-task-index'] });
      const queryKey = ['task-detail', id, team];
      await client.cancelQueries({ queryKey });
      client.setQueryData<TaskMetaDetail>(queryKey, old => old && { ...old, persist });
      await client.invalidateQueries({ queryKey });
    },
  });
  return <section className="space-y-2 rounded-xl border bg-card p-4 text-sm" aria-label="持续模式">
    <div className="flex flex-wrap items-center gap-2">
      {watch && !reason && <RefreshCw aria-hidden className={`size-4 text-black dark:text-white ${meta.status === 'blocked' || watch.state.endsWith('unavailable') ? '' : 'motion-safe:animate-[spin_5s_linear_infinite]'}`} />}
      <span className="font-medium">持续模式</span>
      <span role="status" className="text-muted-foreground">{watch ? (meta.status === 'blocked' ? '已暂停' : states[reason ?? watch.state] ?? '已开启') : '未开启'}</span>
      {editable && <Button className="ml-auto" variant="outline" size="sm" disabled={change.isPending || (!watch && meta.status === 'blocked')}
        onClick={() => watch ? change.mutate('off') : setShow(!show)}>{reason ? '关闭持续模式并恢复任务' : watch ? '关闭' : show ? '收起' : '设置'}</Button>}
    </div>
    {reason && watch && <div className="space-y-2 rounded-lg border border-status-waiting/30 bg-status-waiting/5 p-3">
      {needsTime && watch.deadline && <p>截止时间为 {new Date(watch.deadline).toLocaleString()}（本地时间），请延长截止时间。</p>}
      {needsTokens && <p>已上报 {watch.tokensUsed} Token，总预算为 {watch.maxTokens} Token。请提高总预算。</p>}
      <p>已完成的工作会保留。进行中的步骤仍可提交结果，恢复后再派发新步骤。</p>
      {editable && <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); change.mutate('follow_up'); }}>
        {needsTime && <label className="grid gap-1">新的截止时间（本地时间）
          <input type="datetime-local" required value={deadline} onChange={e => setDeadline(e.target.value)} className="rounded-md border bg-background p-2" /></label>}
        {needsTokens && <label className="grid gap-1">新的 Token 总预算
          <input type="number" min={(watch.tokensUsed ?? 0) + 1} max={Number.MAX_SAFE_INTEGER} required value={budget} onChange={e => setBudget(e.target.value)} className="rounded-md border bg-background p-2" /></label>}
        <Button type="submit" size="sm" disabled={change.isPending || (needsTime && !(Date.parse(deadline) > Date.now())) || (needsTokens && !(Number(budget) > (watch.tokensUsed ?? 0)))}>调整并恢复</Button>
      </form>}
    </div>}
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
