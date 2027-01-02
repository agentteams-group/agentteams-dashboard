import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { WorkerResponse } from '@/lib/agentteams-api';
import { WorkerEnvCard } from './worker-env-card';

vi.mock('@/hooks/use-agentteams-mutations', () => ({ useUpdateWorker: () => ({ isPending: false }) }));
afterEach(cleanup);

it('shows secure names outside the editable variables only to authorized viewers', () => {
  const client = new QueryClient();
  const card = (envEditable: boolean) => <QueryClientProvider client={client}><TooltipProvider>
    <WorkerEnvCard worker={{ name: 'demo', envEditable, secureEnvKeys: ['EXAMPLE_API_KEY'] } as WorkerResponse} />
  </TooltipProvider></QueryClientProvider>;
  const { rerender } = render(card(true));
  expect(screen.getByText('EXAMPLE_API_KEY')).toBeTruthy();
  expect(screen.getByText('已配置 · 值已隐藏')).toBeTruthy();
  expect(screen.queryByDisplayValue('EXAMPLE_API_KEY')).toBeNull();
  rerender(card(false));
  expect(screen.queryByText('EXAMPLE_API_KEY')).toBeNull();
});
