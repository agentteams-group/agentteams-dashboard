'use client';

import { queryOptions } from '@tanstack/react-query';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';

export type StatusMember = { name: string; provider: string; phase: string };

export function authorizationStopped(phase: string) {
  return phase === 'Sleeping' || phase === 'Stopped' || phase === 'Failed';
}

// One read-only status per viewer, provider, member and lifecycle phase.
// Checking a subscription must never create a login ticket or wake a member.
export function useNativeStatusOptions() {
  const user = useMatrixStore(state => state.userId);
  const token = useMatrixStore(state => state.accessToken);
  return ({ provider, name, phase }: StatusMember) => queryOptions({
    queryKey: ['native-status', user, provider, name, phase] as const,
    enabled: !authorizationStopped(phase),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(apiUrl('/api/agentteams/native-status/' + provider + '/' + encodeURIComponent(name)),
        { signal, headers: token ? { Authorization: 'Bearer ' + token } : {}, cache: 'no-store', redirect: 'error' });
      if (!response.ok) throw new Error(String(response.status));
      const result = await response.json();
      if (typeof result.authenticated !== 'boolean') throw new Error('invalid status');
      return result.authenticated as boolean;
    },
  });
}
