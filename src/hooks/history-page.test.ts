import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { matrixApi } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { historyPage } from './history-page';

it('shares scans and pulls at one cursor and isolates other rooms and logins', async () => {
  const client = new QueryClient();
  const session = useMatrixStore.getState();
  const get = vi.spyOn(matrixApi, 'getRoomMessages').mockResolvedValue({ chunk: [], start: 'a', end: 'b' });
  try {
    await Promise.all([historyPage(client, session, 'room', 'a', 200), historyPage(client, session, 'room', 'a', 50)]);
    expect((await historyPage(client, session, 'room', 'a', 50)).end).toBe('b');
    expect(get).toHaveBeenCalledTimes(1);
    await historyPage(client, session, 'other', 'a', 50);
    await historyPage(client, { ...session, syncGeneration: session.syncGeneration + 1 }, 'room', 'a', 50);
    expect(get).toHaveBeenCalledTimes(3);
  } finally {
    get.mockRestore();
    client.clear();
  }
});
