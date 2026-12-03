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
import { $t } from '@/lib/i18n';

/**
 * Notification writer + optional landing deep link. Create/update/delete notifications should all jump to the matching resource tab in one click,
 * so actionUrl is lifted to the hook layer and decided by entity type; call sites needn't repeat it each time.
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
      toast.success($t('hooks.use-agentteams-mutations.useCreateWorker.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useCreateWorker.2'), message: $t('hooks.use-agentteams-mutations.useCreateWorker.3', variables.name) });
      auditMutation('worker', variables.name, 'create');
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useCreateWorker.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useCreateWorker.5'), message: formatErrorMessage(err) });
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
      toast.error($t('hooks.use-agentteams-mutations.useDeleteWorker.1', name, describeWorkerDeleteError(err, name)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useDeleteWorker.2'), message: describeWorkerDeleteError(err, name) });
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
      toast.success($t('hooks.use-agentteams-mutations.useUpdateWorker.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useUpdateWorker.2'), message: $t('hooks.use-agentteams-mutations.useUpdateWorker.3', variables.name) });
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useUpdateWorker.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useUpdateWorker.5'), message: formatErrorMessage(err) });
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
      toast.error($t('hooks.use-agentteams-mutations.useWakeWorker.1', name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useWakeWorker.2'), message: formatErrorMessage(err) });
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success($t('hooks.use-agentteams-mutations.useWakeWorker.3', name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useWakeWorker.4'), message: $t('hooks.use-agentteams-mutations.useWakeWorker.5', name) });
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
      toast.error($t('hooks.use-agentteams-mutations.useSleepWorker.1', name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useSleepWorker.2'), message: formatErrorMessage(err) });
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ['agentteams-cluster-status'] });
      toast.success($t('hooks.use-agentteams-mutations.useSleepWorker.3', name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useSleepWorker.4'), message: $t('hooks.use-agentteams-mutations.useSleepWorker.5', name) });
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
      toast.success($t('hooks.use-agentteams-mutations.useEnsureReadyWorker.1', name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useEnsureReadyWorker.2'), message: $t('hooks.use-agentteams-mutations.useEnsureReadyWorker.3', name) });
    },
    onError: (err, name) => {
      toast.error($t('hooks.use-agentteams-mutations.useEnsureReadyWorker.4', name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useEnsureReadyWorker.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useCreateTeam.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useCreateTeam.2'), message: $t('hooks.use-agentteams-mutations.useCreateTeam.3', variables.name) });
      auditMutation('team', variables.name, 'create');
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useCreateTeam.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useCreateTeam.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useDeleteTeam.1', name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useDeleteTeam.2'), message: $t('hooks.use-agentteams-mutations.useDeleteTeam.3', name) });
      auditMutation('team', name, 'delete');
    },
    onError: (err, name) => {
      toast.error($t('hooks.use-agentteams-mutations.useDeleteTeam.4', name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useDeleteTeam.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useUpdateTeam.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useUpdateTeam.2'), message: $t('hooks.use-agentteams-mutations.useUpdateTeam.3', variables.name) });
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useUpdateTeam.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useUpdateTeam.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useCreateHuman.1', variables.displayName));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useCreateHuman.2'), message: $t('hooks.use-agentteams-mutations.useCreateHuman.3', variables.displayName) });
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useCreateHuman.4', variables.displayName, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useCreateHuman.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useUpdateHuman.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useUpdateHuman.2'), message: $t('hooks.use-agentteams-mutations.useUpdateHuman.3', variables.name) });
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useUpdateHuman.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useUpdateHuman.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useDeleteHuman.1', name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useDeleteHuman.2'), message: $t('hooks.use-agentteams-mutations.useDeleteHuman.3', name) });
    },
    onError: (err, name) => {
      toast.error($t('hooks.use-agentteams-mutations.useDeleteHuman.4', name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useDeleteHuman.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useCreateManager.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useCreateManager.2'), message: $t('hooks.use-agentteams-mutations.useCreateManager.3', variables.name) });
      auditMutation('manager', variables.name, 'create');
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useCreateManager.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useCreateManager.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useDeleteManager.1', name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useDeleteManager.2'), message: $t('hooks.use-agentteams-mutations.useDeleteManager.3', name) });
      auditMutation('manager', name, 'delete');
    },
    onError: (err, name) => {
      toast.error($t('hooks.use-agentteams-mutations.useDeleteManager.4', name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useDeleteManager.5'), message: formatErrorMessage(err) });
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
      toast.success($t('hooks.use-agentteams-mutations.useUpdateManager.1', variables.name));
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useUpdateManager.2'), message: $t('hooks.use-agentteams-mutations.useUpdateManager.3', variables.name) });
    },
    onError: (err, variables) => {
      toast.error($t('hooks.use-agentteams-mutations.useUpdateManager.4', variables.name, formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useUpdateManager.5'), message: formatErrorMessage(err) });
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
        title: $t('hooks.use-agentteams-mutations.useCreateConsumer.1'),
        message: created?.api_key
          ? $t('hooks.use-agentteams-mutations.useCreateConsumer.2', variables.name, maskApiKey(created.api_key))
          : $t('hooks.use-agentteams-mutations.useCreateConsumer.3', variables.name),
      });
    },
    onError: (err) => {
      toast.error($t('hooks.use-agentteams-mutations.useCreateConsumer.4', formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useCreateConsumer.5'), message: formatErrorMessage(err) });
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
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useDeleteConsumer.1'), message: $t('hooks.use-agentteams-mutations.useDeleteConsumer.2', id) });
    },
    onError: (err) => {
      toast.error($t('hooks.use-agentteams-mutations.useDeleteConsumer.3', formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useDeleteConsumer.4'), message: formatErrorMessage(err) });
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
      addNotification({ type: 'success', title: $t('hooks.use-agentteams-mutations.useBindConsumer.1'), message: $t('hooks.use-agentteams-mutations.useBindConsumer.2', id) });
    },
    onError: (err) => {
      toast.error($t('hooks.use-agentteams-mutations.useBindConsumer.3', formatErrorMessage(err)));
      addNotification({ type: 'error', title: $t('hooks.use-agentteams-mutations.useBindConsumer.4'), message: formatErrorMessage(err) });
    },
  });
}
