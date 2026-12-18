'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { apiUrl, extractErrorDetail, requestJson } from '@/lib/api-base';

type HandoffNotice = { status: string; error?: string; retryNativeId?: string };

export function TaskHandoffRetry({ taskId, teamId }: { taskId: string; teamId?: string }) {
  const query = teamId ? `?team=${encodeURIComponent(teamId)}` : '';
  const url = apiUrl(`/api/agentteams/tasks/${encodeURIComponent(taskId)}/retry-handoff${query}`);
  const detail = useQuery({
    queryKey: ['task-handoff', taskId, teamId],
    queryFn: ({ signal }) => requestJson<{ task: { notifications?: { handoff?: HandoffNotice } } }>(url, signal),
    refetchInterval: 5000,
    retry: false,
  });
  const notice = detail.data?.task.notifications?.handoff;
  const retry = useMutation({
    mutationFn: async (nativeId: string) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nativeId }),
      });
      if (!response.ok) {
        throw new Error(await extractErrorDetail(response, '无法重新派发任务。'));
      }
    },
    onSuccess: () => detail.refetch(),
  });
  if (notice?.status !== 'failed') return null;

  const attempt = notice.retryNativeId;
  return (
    <div className="rounded-lg border border-destructive/30 p-3 text-sm">
      <p role="status" className="font-medium text-destructive">任务启动失败</p>
      {notice.error && <p className="mt-1 text-muted-foreground">{notice.error}</p>}
      {attempt && <Button type="button" variant="outline" size="sm" className="mt-2"
        disabled={retry.isPending} onClick={() => retry.mutate(attempt)}>
        {retry.isPending ? '正在派发…' : '重新派发原任务'}
      </Button>}
      {retry.error && <p role="alert" className="mt-1 text-destructive">{retry.error.message}</p>}
    </div>
  );
}
