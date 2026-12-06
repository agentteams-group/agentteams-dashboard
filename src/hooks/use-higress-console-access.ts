import { useQuery } from '@tanstack/react-query';
import { apiUrl } from '@/lib/api-base';
import { $t } from '@/lib/i18n';

interface SessionResponse {
  authenticated: boolean;
  level?: number;
}

async function getControllerSession(): Promise<SessionResponse> {
  const response = await fetch(apiUrl('/api/auth/session'), { credentials: 'same-origin' });
  if (!response.ok) return { authenticated: false };
  return response.json();
}

export function useHigressConsoleAccess() {
  const session = useQuery({
    queryKey: ['higress-console-session'],
    queryFn: getControllerSession,
    refetchInterval: 30_000,
    retry: false,
    throwOnError: false,
  });
  const canManage = session.data?.authenticated === true && session.data.level === 3;
  const reason = session.isLoading ? undefined
    : !session.data?.authenticated ? $t('hooks.use-higress-console-access.useHigressConsoleAccess.1')
    : !canManage ? $t('hooks.use-higress-console-access.useHigressConsoleAccess.2') : undefined;
  return { canManage, isLoading: session.isLoading, reason };
}
