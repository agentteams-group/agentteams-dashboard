'use client';

import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { MatrixEvent } from '@/lib/matrix-api';
import { AccountAvatar } from '../../../account-avatar';
import { taskCalls, type TaskCall } from './task-activity';

function ActivityCard({ sender, call }: { sender: string; call?: TaskCall }) {
  const name = sender.split(':')[0].slice(1);
  return <div className="group flex w-fit items-center rounded-full border border-emerald-500 bg-background p-0.5 shadow-sm hover:rounded-xl focus:rounded-xl" tabIndex={0}
    aria-label={name + ' 任务执行中' + (call ? ' · ' + call.tool : '')}>
    <AccountAvatar kind="agent" name={name} className="size-7 shrink-0 rounded-full bg-white" activity="working" />
    <div className="sr-only text-foreground group-hover:not-sr-only group-focus:not-sr-only group-hover:mx-2 group-focus:mx-2">
      <strong className="block max-w-44 truncate text-xs font-medium">{name}</strong>
      <div className="max-w-44 truncate text-xs text-muted-foreground" title={call?.tool}>
        任务执行中{call && ' · ' + call.tool}
      </div>
    </div>
  </div>;
}

export function TaskActivityView({ events, workers, live, host }: {
  events: MatrixEvent[];
  workers: string[];
  live: { agent_id: string; messageRunId: string }[];
  host: HTMLElement | null;
}) {
  const calls = useMemo(() => taskCalls(events, workers), [events, workers]);
  if (!host || !live.length) return null;
  return createPortal(
    <div className="pointer-events-auto w-fit max-w-full space-y-1" role="status" aria-label="任务活动">
      {live.map(({ agent_id, messageRunId }) => <ActivityCard key={agent_id} sender={agent_id}
        call={calls.findLast(c => c.sender === agent_id && c.run === JSON.stringify([agent_id, messageRunId]) && c.status === 'running')} />)}
    </div>, host);
}
