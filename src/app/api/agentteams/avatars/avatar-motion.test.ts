// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { AVATAR_MOTION_HEADER } from '@/lib/avatars';
import { readAvatarPreset, writeAvatar } from '@/lib/avatar-storage';
import { GET, PUT } from './[kind]/[name]/route';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  execFile: vi.fn(),
  worker: vi.fn(),
}));

vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<object>()), after: mocks.after }));
vi.mock('node:child_process', async importOriginal => ({ ...(await importOriginal<object>()), execFile: mocks.execFile }));
vi.mock('../proxy-helper', () => ({ getControllerUrl: () => 'http://controller', proxyToAgentTeams: mocks.worker }));

const base = 'http://dashboard.test/api/agentteams/avatars/agent/lead/';
const params = { params: Promise.resolve({ kind: 'agent', name: 'lead' }) };
const headers = { 'x-agentteams-user': 'admin', 'x-agentteams-user-level': '3' };
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'avatar-motion-test-'));
  vi.stubEnv('DASHBOARD_CONFIG_FILE', join(directory, 'config.json'));
  vi.stubEnv('AGENTTEAMS_AVATAR_MOTION_PYTHON', 'python3');
  mocks.worker.mockImplementation(async () => Response.json({ team: 'team-1', role: 'team_leader' }));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  await rm(directory, { recursive: true, force: true });
});

async function upload(color = 'red') {
  const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: color } }).png().toBuffer();
  return PUT(new NextRequest(base, {
    method: 'PUT', headers: { ...headers, 'content-type': 'image/png' }, body: new Uint8Array(image),
  }), params);
}

function read(motion = true) {
  return GET(new NextRequest(base + (motion ? '?motion=1' : ''), { headers }), params);
}

it('returns a versioned pose sheet without requiring Python or replacing the normal avatar', async () => {
  vi.stubEnv('AGENTTEAMS_AVATAR_MOTION_PYTHON','');
  const original = await readAvatarPreset('animal-1');
  await writeAvatar('agent','lead',original);
  const fetchPoses = () => GET(new NextRequest(base + '?motion=poses-v2', { headers }),params);
  const response = await fetchPoses();
  expect(response.headers.get(AVATAR_MOTION_HEADER)).toBe('poses-v2');
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(await sharp(bytes).metadata()).toMatchObject({ width:384, height:480, format:'png' });
  const frame = (i:number) => sharp(bytes).extract({left:i%4*96,top:Math.floor(i/4)*96,width:96,height:96}).raw().toBuffer();
  const neutral = await frame(0);
  const left = await frame(15);
  const right = await frame(19);
  expect(left.equals(right)).toBe(false);
  for (const glance of [left,right]) {
    expect(glance.equals(neutral)).toBe(false);
    for (let y=0; y<96; y++) {
      const offset = y*96*4;
      expect(glance.subarray(offset,offset+16).equals(neutral.subarray(offset,offset+16))).toBe(true);
    }
  }
  expect(await frame(2)).not.toEqual(await frame(0));
  expect(await frame(5)).not.toEqual(await frame(2));
  // The highlighted key should follow the tapping hand across the keyboard.
  const pressed = (pixels: Buffer, x: number) => {
    const offset = (84*96+x)*4;
    return pixels[offset+1] - pixels[offset] > 100;
  };
  const first = await frame(6);
  const second = await frame(7);
  expect([pressed(first,29),pressed(first,64)]).toEqual([true,false]);
  expect([pressed(second,29),pressed(second,64)]).toEqual([false,true]);
  expect(Buffer.from(await (await read(false)).arrayBuffer())).toEqual(original);
  await writeAvatar('agent','lead',await readAvatarPreset('agentteams'));
  expect(Buffer.from(await (await fetchPoses()).arrayBuffer()).equals(bytes)).toBe(false);
  expect(mocks.execFile).not.toHaveBeenCalled();
});

function renderer(result: Buffer) {
  mocks.execFile.mockImplementation((_path, _args, _options, finish) => {
    queueMicrotask(() => finish(null, result));
    return { stdin: { on: vi.fn(), end: vi.fn() } };
  });
}

it('returns the static upload before starting inference and serves motion only to the opted-in surface', async () => {
  const pixels = Buffer.concat([Buffer.alloc(16 * 16 * 3, 40), Buffer.alloc(16 * 16 * 3, 200)]);
  const webp = await sharp(pixels, { raw: { width: 16, height: 32, pageHeight: 16, channels: 3 } })
    .webp({ delay: [400, 150] }).toBuffer();
  renderer(webp);
  const response = await upload();
  expect(response.status).toBe(204);
  expect(response.headers.get(AVATAR_MOTION_HEADER)).toBe('pending');
  expect(mocks.execFile).not.toHaveBeenCalled();
  expect((await read()).headers.get('content-type')).toBe('image/png');

  await mocks.after.mock.calls[0][0]();
  const animated = await read();
  expect(animated.headers.get(AVATAR_MOTION_HEADER)).toBe('ready');
  expect(await sharp(Buffer.from(await animated.arrayBuffer()), { animated: true }).metadata())
    .toMatchObject({ format: 'webp', pages: 2 });
  expect((await read(false)).headers.get('content-type')).toBe('image/png');
});

it('keeps unsupported images static and skips inference for other Workers', async () => {
  renderer(Buffer.alloc(0));
  expect((await upload()).status).toBe(204);
  await mocks.after.mock.calls[0][0]();
  const unchanged = await read();
  expect(unchanged.headers.get(AVATAR_MOTION_HEADER)).toBe('static');
  expect(unchanged.headers.get('content-type')).toBe('image/png');

  mocks.worker.mockResolvedValueOnce(Response.json({ team: 'team-1', role: 'worker' }));
  expect((await upload('blue')).status).toBe(204);
  await mocks.after.mock.calls[1][0]();
  expect(mocks.execFile).toHaveBeenCalledTimes(1);
  expect((await read()).headers.get('content-type')).toBe('image/png');
});

it('never attaches a late result to a newer upload', async () => {
  let complete!: () => void;
  const started = new Promise<void>(resolve => {
    mocks.execFile.mockImplementation((_path, _args, _options, finish) => {
      complete = () => finish(null, Buffer.alloc(0));
      resolve();
      return { stdin: { on: vi.fn(), end: vi.fn() } };
    });
  });
  await upload();
  const background = mocks.after.mock.calls[0][0]();
  await started;
  const replacement = await upload('blue');
  expect(replacement.status).toBe(204);
  complete();
  await background;

  const newer = await read();
  expect(newer.headers.get(AVATAR_MOTION_HEADER)).toBeNull();
  const { data } = await sharp(Buffer.from(await newer.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
  expect([...data.subarray(0, 3)]).toEqual([0, 0, 255]);
});
