import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_RECEIPT_TYPE } from '@/lib/message-read-status';
import { matrixApi } from '@/lib/matrix-api';
import { GET } from './route';

afterEach(() => vi.restoreAllMocks());

it('retains session receipts on normal room history requests', async () => {
  const message = { type: 'm.room.message', event_id: '$message', content: { body: 'hello' } };
  const events = [
    ...Array.from({ length: 2 }, (_, i) => ({ type: SESSION_RECEIPT_TYPE, event_id: `$receipt-${i}`, content: {} })),
    message,
  ];
  const upstream = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const query = new URL(String(input)).searchParams;
    const filter = JSON.parse(query.get('filter') || '{}');
    const visible = events.filter(event => !filter.not_types?.includes(event.type));
    return Response.json({ chunk: visible.slice(0, Number(query.get('limit'))), start: 'start', end: 'older' });
  });
  const request = new NextRequest('http://dashboard.test/api/matrix/rooms/r/messages?homeserver=http%3A%2F%2F127.0.0.1%3A6167&limit=50&from=older%2Fcursor', {
    headers: { Authorization: 'Bearer test-token' },
  });
  const response = await GET(request, { params: Promise.resolve({ roomId: '!room:test' }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ chunk: events, start: 'start', end: 'older' });
  const query = new URL(String(upstream.mock.calls[0][0])).searchParams;
  expect(query.get('from')).toBe('older/cursor');
  expect(query.get('dir')).toBe('b');
});


it('continues past a receipt-only page without discarding the receipts', async () => {
  const receipt = { type: SESSION_RECEIPT_TYPE, event_id: '$seen', content: {} };
  const message = { type: 'm.room.message', event_id: '$message', content: { body: 'hello' } };
  const upstream = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ start: 'now', chunk: [receipt], end: 'older' }))
    .mockResolvedValueOnce(Response.json({ start: 'older', chunk: [message], end: 'oldest' }));
  const page = await matrixApi.getRoomMessages('http://localhost', 'token', '!r:test', { limit: 1 });
  expect(page).toEqual({ start: 'now', chunk: [receipt, message], end: 'oldest' });
  expect(String(upstream.mock.calls[1][0])).toContain('from=older');
});
