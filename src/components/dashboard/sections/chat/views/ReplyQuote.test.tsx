import { TooltipProvider } from "@/components/ui/tooltip";
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { ReplyQuote } from './ReplyQuote';

vi.mock('@/lib/matrix-store', () => ({ useMatrixStore: () => ({ userId: '@me:test' }) }));
afterEach(cleanup);

it.each([['main_task_ready', '任务验收提醒'], ['other', '原消息不可用']])('renders a safe quote for %s', (kind, label) => {
  const client = new QueryClient();
  client.setQueryData(['matrix-reply-target', undefined, '@me:test', '!task', '$source'], {
    type: 'org.agentteams.coordination', sender: '@bot:test', event_id: '$source',
    content: { body: 'private details', 'org.agentteams.coordination': { channel_meta: { teamharness_coordination: { kind } } } },
  });
  render(<QueryClientProvider client={client}><TooltipProvider><ReplyQuote roomId="!task" eventId="$source" onJump={vi.fn()} /></TooltipProvider></QueryClientProvider>);
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.queryByText('private details')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
