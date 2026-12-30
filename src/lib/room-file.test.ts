import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { PUT } from '@/app/api/matrix/rooms/[roomId]/send/route';
import { personalDraft, ROOM_FILE, ROOM_URI, roomAttachment } from './room-file';
import { matrixApi } from './matrix-api';

const roomId = '!room:test';
const ref = createHash('sha256').update(roomId).digest('hex') + '/' + 'a'.repeat(32);
const file = new File(['abcd'], 'report.txt');
const upload = () => matrixApi.uploadMedia('http://127.0.0.1:6167', 'token', roomId, file);
afterEach(() => vi.unstubAllGlobals());

it('keeps exact-limit attachments on Matrix and routes excess directly to the room', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ 'm.upload.size': 4 }))
    .mockResolvedValueOnce(Response.json({ content_uri: 'mxc://hs/id' }))
    .mockResolvedValueOnce(Response.json({ 'm.upload.size': 3 }))
    .mockResolvedValueOnce(Response.json({ ref, size: 4 }));
  vi.stubGlobal('fetch', fetcher);
  expect(await upload()).toEqual({ content_uri: 'mxc://hs/id' });
  expect(await upload()).toEqual({ content_uri: ROOM_URI + ref });
  expect(fetcher.mock.calls[3][0]).toContain('room-file');
  expect(fetcher.mock.calls[3][1].body).toBe(file);
});

it('only falls back on a size rejection when the limit is unavailable', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response(null, { status: 413 }))
    .mockResolvedValueOnce(Response.json({ ref, size: 4 }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ error: 'denied' }, { status: 403 }));
  vi.stubGlobal('fetch', fetcher);
  expect(await upload()).toEqual({ content_uri: ROOM_URI + ref });
  await expect(upload()).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it('copies only at send time and rejects a truncated result', async () => {
  const source = { human: 'alice', path: 'private/report.txt', size: 4 };
  const draft = personalDraft(file.name, source);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ ref, size: 3 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(matrixApi.uploadMedia('hs', 'token', roomId, draft)).rejects.toThrow('未完整');
  expect(fetcher.mock.calls[0][0]).toContain('copy=1');
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual(source);
});

it('sends text for agents with a structured download for members and rejects a different room', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ event_id: '$event' }));
  vi.stubGlobal('fetch', fetcher);
  const send = (room: string) => PUT(new NextRequest('http://localhost/send?homeserver=http%3A%2F%2F127.0.0.1%3A6167', {
    method: 'PUT', headers: { Authorization: 'Bearer fixture' },
    body: JSON.stringify({ body: '请检查', msgtype: 'm.file', filename: file.name, url: ROOM_URI + ref, info: { size: 4 } }),
  }), { params: Promise.resolve({ roomId: room }) });
  expect((await send('!other:test')).status).toBe(400);
  expect((await send(roomId)).status).toBe(200);
  const event = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(roomAttachment(event)).toEqual({ ref, name: file.name, size: 4 });
  expect(event.msgtype).toBe('m.text');
  expect(event.body).toContain('/api/v1/room-files/' + ref);
  expect(event.url).toBeUndefined();
  expect(roomAttachment({ [ROOM_FILE]: { ...event[ROOM_FILE], ref: '../x' } })).toBeUndefined();
});
