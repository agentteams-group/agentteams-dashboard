import { tr } from '@/lib/tr';
import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { agentteamsApi } from '@/lib/agentteams-api';
import type {
  CreateWorkerRequest,
  UpdateWorkerRequest,
  CreateTeamRequest,
  UpdateTeamRequest,
  CreateHumanRequest,
  UpdateHumanRequest,
  CreateManagerRequest,
  UpdateManagerRequest,
  CreateConsumerRequest,
  WorkerResponse,
  WorkerPhase,
  TeamResponse,
} from '@/lib/agentteams-api';
import { toast } from 'sonner';
import { useNotificationStore, type NewNotification } from '@/lib/notification-store';
import { resourceHash } from '@/lib/nav-hash';
import { formatErrorMessage, describeWorkerDeleteError } from '@/lib/api-error';
import { auditMutation } from '@/lib/audit-store';

/**
 * 通知写入器 + 可选的落地深链。增删改这类动作通知都应能一键跳到对应资源 tab，
 * 所以 actionUrl 上收到 hook 层、由实体类型决定，调用点不必每条重复写。
 */
function useNotify(actionUrl?: string) {
  const addNotification = useNotificationStore((s) => s.addNotification);
  return useCallback(
    (notification: NewNotification) =>
      addNotification(actionUrl ? { ...notification, actionUrl } : notification),
    [addNotification, actionUrl],
  );
}

// Persisted notifications are stored in localStorage, so only a masked
// credential should ever be written into them. The full key is surfaced
// once via a non-persisted toast at creation time.
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return '••••••••';
  return `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}`;
}

// Worker Mutations
export function useCreateWorker() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('workers'));

  return useMutation({
    mutationFn: (data: CreateWorkerRequest) => agentteamsApi.createWorker(data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Worker "{1}" 创建成功', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('Worker 创建成功'), message: tr('Worker "{1}" 已创建', { 1: String(variables.name) }) });
      auditMutation('worker', variables.name, 'create');
    },
    onError: (err, variables) => {
      toast.error(tr('Worker "{1}" 创建失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Worker 创建失败'), message: formatErrorMessage(err) });
      auditMutation('worker', variables.name, 'create-failed', formatErrorMessage(err), 'error');
    },
  });
}

export function useDeleteWorker() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('workers'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteWorker(name),
    onError: (err, name) => {
      toast.error(tr('Worker "{1}" 删除失败: {2}', { 1: String(name), 2: String(describeWorkerDeleteError(err, name)) }));
      addNotification({ type: 'error', title: tr('Worker 删除失败'), message: describeWorkerDeleteError(err, name) });
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      auditMutation('worker', name, 'delete');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] }),
  });
}

export function useUpdateWorker() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('workers'));

  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: UpdateWorkerRequest }) =>
      agentteamsApi.updateWorker(name, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-worker-detail', variables.name] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Worker "{1}" 更新成功', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('Worker 更新成功'), message: tr('Worker "{1}" 已更新', { 1: String(variables.name) }) });
    },
    onError: (err, variables) => {
      toast.error(tr('Worker "{1}" 更新失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Worker 更新失败'), message: formatErrorMessage(err) });
    },
  });
}

export function useWakeWorker() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('workers'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.wakeWorker(name),
    onMutate: async (name) => {
      await queryClient.cancelQueries({ queryKey: ['agentteams-workers'] });
      const previous = queryClient.getQueryData<WorkerResponse[]>(['agentteams-workers']);
      queryClient.setQueryData<WorkerResponse[]>(['agentteams-workers'], (old) =>
        old?.map((w) => w.name === name ? { ...w, phase: 'Pending' as WorkerPhase } : w)
      );
      return { previous };
    },
    onError: (err, name, context) => {
      if (context?.previous) queryClient.setQueryData(['agentteams-workers'], context.previous);
      toast.error(tr('Worker "{1}" 唤醒失败: {2}', { 1: String(name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Worker 唤醒失败'), message: formatErrorMessage(err) });
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Worker "{1}" 已唤醒', { 1: String(name) }));
      addNotification({ type: 'success', title: tr('Worker 已唤醒'), message: tr('Worker "{1}" 已唤醒', { 1: String(name) }) });
      auditMutation('worker', name, 'wake');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] }),
  });
}

export function useSleepWorker() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('workers'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.sleepWorker(name),
    onMutate: async (name) => {
      await queryClient.cancelQueries({ queryKey: ['agentteams-workers'] });
      const previous = queryClient.getQueryData<WorkerResponse[]>(['agentteams-workers']);
      queryClient.setQueryData<WorkerResponse[]>(['agentteams-workers'], (old) =>
        old?.map((w) => w.name === name ? { ...w, phase: 'Pending' as WorkerPhase } : w)
      );
      return { previous };
    },
    onError: (err, name, context) => {
      if (context?.previous) queryClient.setQueryData(['agentteams-workers'], context.previous);
      toast.error(tr('Worker "{1}" 休眠失败: {2}', { 1: String(name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Worker 休眠失败'), message: formatErrorMessage(err) });
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Worker "{1}" 已休眠', { 1: String(name) }));
      addNotification({ type: 'success', title: tr('Worker 已休眠'), message: tr('Worker "{1}" 已休眠', { 1: String(name) }) });
      auditMutation('worker', name, 'sleep');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] }),
  });
}

export function useEnsureReadyWorker() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('workers'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.ensureReadyWorker(name),
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Worker "{1}" 已请求就绪', { 1: String(name) }));
      addNotification({ type: 'success', title: tr('Worker 就绪请求已发送'), message: tr('Worker "{1}" 已请求就绪', { 1: String(name) }) });
    },
    onError: (err, name) => {
      toast.error(tr('Worker "{1}" 就绪请求失败: {2}', { 1: String(name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Worker 就绪请求失败'), message: formatErrorMessage(err) });
    },
  });
}

// Team Mutations
export function useCreateTeam() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('teams'));

  return useMutation({
    mutationFn: (data: CreateTeamRequest) => agentteamsApi.createTeam(data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-teams'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('团队 "{1}" 创建成功', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('团队创建成功'), message: tr('团队 "{1}" 已创建', { 1: String(variables.name) }) });
      auditMutation('team', variables.name, 'create');
    },
    onError: (err, variables) => {
      toast.error(tr('团队 "{1}" 创建失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('团队创建失败'), message: formatErrorMessage(err) });
      auditMutation('team', variables.name, 'create-failed', formatErrorMessage(err), 'error');
    },
  });
}

export function useDeleteTeam() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('teams'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteTeam(name),
    onSuccess: (_, name) => {
      // Optimistically drop the team so the table updates immediately even if
      // the follow-up refetch is slow or the controller is still converging.
      queryClient.setQueryData<TeamResponse[]>(['agentteams-teams'], (old) =>
        (old ?? []).filter((team) => team.name !== name),
      );
      queryClient.invalidateQueries({ queryKey: ['agentteams-teams'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('团队 "{1}" 已删除', { 1: String(name) }));
      addNotification({ type: 'success', title: tr('团队已删除'), message: tr('团队 "{1}" 已删除', { 1: String(name) }) });
      auditMutation('team', name, 'delete');
    },
    onError: (err, name) => {
      toast.error(tr('团队 "{1}" 删除失败: {2}', { 1: String(name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('团队删除失败'), message: formatErrorMessage(err) });
      auditMutation('team', name, 'delete-failed', formatErrorMessage(err), 'error');
    },
  });
}

export function useUpdateTeam() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('teams'));

  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: UpdateTeamRequest }) =>
      agentteamsApi.updateTeam(name, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-teams'] });
      toast.success(tr('团队 "{1}" 更新成功', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('团队更新成功'), message: tr('团队 "{1}" 已更新', { 1: String(variables.name) }) });
    },
    onError: (err, variables) => {
      toast.error(tr('团队 "{1}" 更新失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('团队更新失败'), message: formatErrorMessage(err) });
    },
  });
}

// Human Mutations
export function useCreateHuman() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('humans'));

  return useMutation({
    mutationFn: (data: CreateHumanRequest) => agentteamsApi.createHuman(data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-humans'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('人类用户 "{1}" 创建成功', { 1: String(variables.displayName) }));
      addNotification({ type: 'success', title: tr('用户创建成功'), message: tr('用户 "{1}" 已创建', { 1: String(variables.displayName) }) });
    },
    onError: (err, variables) => {
      toast.error(tr('用户 "{1}" 创建失败: {2}', { 1: String(variables.displayName), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('用户创建失败'), message: formatErrorMessage(err) });
    },
  });
}

export function useUpdateHuman() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('humans'));

  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: UpdateHumanRequest }) =>
      agentteamsApi.updateHuman(name, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-humans'] });
      toast.success(tr('用户 "{1}" 已更新', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('用户更新成功'), message: tr('用户 "{1}" 已更新', { 1: String(variables.name) }) });
    },
    onError: (err, variables) => {
      toast.error(tr('用户 "{1}" 更新失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('用户更新失败'), message: formatErrorMessage(err) });
    },
  });
}

export function useDeleteHuman() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('humans'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteHuman(name),
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-humans'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('用户 "{1}" 已删除', { 1: String(name) }));
      addNotification({ type: 'success', title: tr('用户已删除'), message: tr('用户 "{1}" 已删除', { 1: String(name) }) });
    },
    onError: (err, name) => {
      toast.error(tr('用户 "{1}" 删除失败: {2}', { 1: String(name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('用户删除失败'), message: formatErrorMessage(err) });
    },
  });
}

// Manager Mutations
export function useCreateManager() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('managers'));

  return useMutation({
    mutationFn: (data: CreateManagerRequest) => agentteamsApi.createManager(data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-managers'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Manager "{1}" 创建成功', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('Manager 创建成功'), message: tr('Manager "{1}" 已创建', { 1: String(variables.name) }) });
      auditMutation('manager', variables.name, 'create');
    },
    onError: (err, variables) => {
      toast.error(tr('Manager "{1}" 创建失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Manager 创建失败'), message: formatErrorMessage(err) });
      auditMutation('manager', variables.name, 'create-failed', formatErrorMessage(err), 'error');
    },
  });
}

export function useDeleteManager() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('managers'));

  return useMutation({
    mutationFn: (name: string) => agentteamsApi.deleteManager(name),
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-managers'] });
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success(tr('Manager "{1}" 已删除', { 1: String(name) }));
      addNotification({ type: 'success', title: tr('Manager 已删除'), message: tr('Manager "{1}" 已删除', { 1: String(name) }) });
      auditMutation('manager', name, 'delete');
    },
    onError: (err, name) => {
      toast.error(tr('Manager "{1}" 删除失败: {2}', { 1: String(name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Manager 删除失败'), message: formatErrorMessage(err) });
      auditMutation('manager', name, 'delete-failed', formatErrorMessage(err), 'error');
    },
  });
}

export function useUpdateManager() {
  const queryClient = useQueryClient();
  const addNotification = useNotify(resourceHash('managers'));

  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: UpdateManagerRequest }) =>
      agentteamsApi.updateManager(name, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-managers'] });
      toast.success(tr('Manager "{1}" 更新成功', { 1: String(variables.name) }));
      addNotification({ type: 'success', title: tr('Manager 更新成功'), message: tr('Manager "{1}" 已更新', { 1: String(variables.name) }) });
    },
    onError: (err, variables) => {
      toast.error(tr('Manager "{1}" 更新失败: {2}', { 1: String(variables.name), 2: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Manager 更新失败'), message: formatErrorMessage(err) });
    },
  });
}

// Gateway Mutations
export function useCreateConsumer() {
  const queryClient = useQueryClient();
  const addNotification = useNotify();

  return useMutation({
    mutationFn: (data: CreateConsumerRequest) => agentteamsApi.createConsumer(data),
    onSuccess: (created, variables) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-consumers'] });
      // The full key is shown once by the caller via a non-persisted toast;
      // the persisted notification only carries a masked credential.
      addNotification({
        type: 'success',
        title: tr('Consumer 创建成功'),
        message: created?.api_key
          ? tr('Consumer "{1}" 已创建，API Key: {2}', { 1: String(variables.name), 2: String(maskApiKey(created.api_key)) })
          : tr('Consumer "{1}" 已创建', { 1: String(variables.name) }),
      });
    },
    onError: (err) => {
      toast.error(tr('Consumer 创建失败: {1}', { 1: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Consumer 创建失败'), message: formatErrorMessage(err) });
    },
  });
}

export function useDeleteConsumer() {
  const queryClient = useQueryClient();
  const addNotification = useNotify();

  return useMutation({
    mutationFn: (id: string) => agentteamsApi.deleteConsumer(id),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-consumers'] });
      addNotification({ type: 'success', title: tr('Consumer 已删除'), message: tr('Consumer {1} 已删除', { 1: String(id) }) });
    },
    onError: (err) => {
      toast.error(tr('Consumer 删除失败: {1}', { 1: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Consumer 删除失败'), message: formatErrorMessage(err) });
    },
  });
}

export function useBindConsumer() {
  const queryClient = useQueryClient();
  const addNotification = useNotify();

  return useMutation({
    mutationFn: (id: string) => agentteamsApi.bindConsumer(id),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-consumers'] });
      addNotification({ type: 'success', title: tr('Consumer 已绑定'), message: tr('Consumer {1} 已授权访问 AI 路由', { 1: String(id) }) });
    },
    onError: (err) => {
      toast.error(tr('Consumer 绑定失败: {1}', { 1: String(formatErrorMessage(err)) }));
      addNotification({ type: 'error', title: tr('Consumer 绑定失败'), message: formatErrorMessage(err) });
    },
  });
}
