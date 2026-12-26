import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TimezonePreference } from './timezone-preference';

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: (select: (_state: object) => unknown) => select({ userId: '@a:s', accessToken: 'matrix' }),
}));

afterEach(() => vi.unstubAllGlobals());

it('loads, changes and resets the current Matrix user timezone', async () => {
  const request = vi.fn(async (_url: string, options: RequestInit) => Response.json({
    timezone: options.body ? JSON.parse(String(options.body)).timezone : '',
    defaultTimezone: 'UTC',
  }));
  vi.stubGlobal('fetch', request);
  render(<TimezonePreference />);
  const select = await screen.findByLabelText('选择时区');
  for (const timezone of ['Asia/Shanghai', '']) {
    fireEvent.change(select, { target: { value: timezone } });
    fireEvent.click(screen.getByText('保存时区'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已保存'));
    expect(request).toHaveBeenLastCalledWith(expect.stringContaining('/api/agentteams/chat/timezone'),
      expect.objectContaining({ method: 'PUT', headers: expect.objectContaining({ Authorization: 'Bearer matrix' }),
        body: JSON.stringify({ timezone }) }));
  }
});
