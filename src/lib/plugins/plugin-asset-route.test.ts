// @vitest-environment node
import AdmZip from 'adm-zip';
import { getRewrittenUrl, unstable_getResponseFromNextConfig } from 'next/experimental/testing/server';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import servePluginAsset from '@/pages/api/plugin-assets/[...asset]';
import nextConfig from '../../../next.config';
import { installPluginPackage, removePluginPackage } from './server-package';

let directory: string;
let server: Server;
let origin: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'dashboard-plugin-route-'));
  vi.spyOn(process, 'cwd').mockReturnValue(directory);
  server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    const asset = url.pathname.slice('/plugins/'.length).split('/').map(decodeURIComponent);
    void servePluginAsset(Object.assign(req, { query: { asset } }), res).catch(() => res.writeHead(500).end());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
  origin = 'http://127.0.0.1:' + address.port;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

it('serves an installed manifest and nested module immediately and stops serving them on removal', async () => {
  const manifest = { id: 'example', name: 'Example', version: '1.0.0', entry: { dashboard: 'dist/main.mjs' } };
  const source = 'export const version = 1;';
  const zip = new AdmZip();
  zip.addFile('plugin.json', Buffer.from(JSON.stringify(manifest)));
  zip.addFile('dist/main.mjs', Buffer.from(source));

  const { manifestUrl } = await installPluginPackage(zip.toBuffer());
  const url = origin + manifestUrl;
  const rewrite = await unstable_getResponseFromNextConfig({ url, nextConfig });
  expect(getRewrittenUrl(rewrite)).toBe(origin + '/api/plugin-assets/example/plugin.json');
  const response = await fetch(url);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(manifest);

  const entry = new URL(manifest.entry.dashboard, url);
  const entryResponse = await fetch(entry);
  expect(entryResponse.headers.get('content-type')).toMatch(/javascript/);
  expect(await entryResponse.text()).toBe(source);
  const head = await fetch(entry, { method: 'HEAD' });
  expect(head.headers.get('content-length')).toBe(String(Buffer.byteLength(source)));
  expect(await head.text()).toBe('');
  const range = await fetch(entry, { headers: { Range: 'bytes=0-5' } });
  expect(range.status).toBe(206);
  expect(await range.text()).toBe('export');

  await removePluginPackage(manifest.id);
  expect((await fetch(url)).status).toBe(404);
  expect((await fetch(entry)).status).toBe(404);
});
