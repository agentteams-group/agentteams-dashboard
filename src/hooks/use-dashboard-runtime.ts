import { useQuery } from '@tanstack/react-query';
import { apiUrl } from '@/lib/api-base';
import { $t } from '@/lib/i18n';

export interface DashboardRuntimeInfo {
  repository: string;
  version: string;
  uptimeSeconds: number;
  startedAt: string;
}

export function useDashboardRuntime() {
  return useQuery<DashboardRuntimeInfo>({
    queryKey: ['dashboard-runtime'],
    queryFn: async () => {
      const response = await fetch(apiUrl('/api/dashboard/runtime'));
      if (!response.ok) throw new Error($t('hooks.use-dashboard-runtime.useDashboardRuntime.1'));
      return response.json();
    },
    refetchInterval: 60_000,
    retry: 1,
    throwOnError: false,
  });
}
