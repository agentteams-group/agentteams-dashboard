'use client';

import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import type { BoardTask } from '@/hooks/use-task-board';
import { apiUrl, requestJson } from '@/lib/api-base';
import { openChatRoom } from '@/lib/open-chat-room';
import { subtasksOf } from '@/lib/task-hierarchy';
import { $t } from '@/lib/i18n';

export function TaskCollaborationActions({ task, tasks, compact = false, children: actions }: {
  task: BoardTask;
  tasks: BoardTask[];
  compact?: boolean;
  children?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const access = useChatRoomAccess();
  const children = subtasksOf(task, tasks);
  const executionTask = children.find(child => child.executionRoomId) ?? children.find(child => child.status !== 'pending') ?? task;
  const awaitingDispatch = executionTask.status === 'pending' && !executionTask.executionRoomId;
  const unavailableReason = $t('components.dashboard.sections.task-collaboration-actions.TaskCollaborationActions.1');
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function enterCollaboration() {
    setOpening(true);
    setError(null);
    try {
      // Older Controllers expose the execution room only through task meta.
      const meta = executionTask.executionRoomId ? undefined : await queryClient.fetchQuery({
        queryKey: ['task-detail', executionTask.runId, executionTask.teamId],
        queryFn: () => requestJson<{ room_id?: string }>(apiUrl(`/api/agentteams/tasks/${encodeURIComponent(executionTask.runId)}/meta${executionTask.teamId ? `?team=${encodeURIComponent(executionTask.teamId)}` : ''}`)),
        staleTime: 15000,
      });
      const roomId = (executionTask.executionRoomId || meta?.room_id)?.replace(/^room:/, '');
      if (!roomId) setError($t('components.dashboard.sections.task-collaboration-actions.enterCollaboration.1'));
      else if (access.state !== 'joined' || !access.joinedRooms?.includes(roomId)) setError($t('components.dashboard.sections.task-collaboration-actions.enterCollaboration.2'));
      else openChatRoom(roomId, task.runId);
    } catch {
      setError($t('components.dashboard.sections.task-collaboration-actions.enterCollaboration.3'));
    } finally {
      setOpening(false);
    }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex" title={awaitingDispatch ? unavailableReason : undefined} onClick={event => event.stopPropagation()}>
      <Button variant={compact ? 'ghost' : 'outline'} size={compact ? 'icon' : 'sm'} className={compact ? 'size-8 text-muted-foreground' : 'text-xs'} aria-label={$t('components.dashboard.sections.task-collaboration-actions.TaskCollaborationActions.2')} disabled={awaitingDispatch || opening || access.state !== 'joined'}
        title={awaitingDispatch ? unavailableReason : access.state !== 'joined' ? $t('components.dashboard.sections.task-collaboration-actions.TaskCollaborationActions.3') : $t('components.dashboard.sections.task-collaboration-actions.TaskCollaborationActions.4')}
        onKeyDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); void enterCollaboration(); }}>
        {opening ? <Loader2 className="size-3.5 animate-spin" /> : <MessageSquare className="size-3.5" />}{!compact && $t('components.dashboard.sections.task-collaboration-actions.TaskCollaborationActions.5')}
      </Button>
      </span>
      {actions}
    </div>
    {!compact && awaitingDispatch && <p role="status" className="text-xs text-muted-foreground">{unavailableReason}</p>}
    {error && <p role="status" className="text-xs text-muted-foreground">{error}</p>}
  </div>;
}
