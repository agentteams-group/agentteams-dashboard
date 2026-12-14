import { createDecipheriv, generateKeyPairSync, privateDecrypt, webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMatrixStore } from '@/lib/matrix-store';
import { SecureInputCard, secureInputId } from './secure-input-card';

const id = 'a'.repeat(32);
const marker = '[secure_input:' + id + ']';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const info = { id, provider: 'bailian', name: 'demo', model: 'demo-model', recipient: '@admin:test',
  endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', status: 'pending',
  publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useMatrixStore.setState({ accessToken: '', userId: '' }); });

it('accepts only an exact standalone card reference', () => {
  expect(secureInputId(marker)).toBe(id);
  expect(secureInputId('echo ' + marker)).toBeUndefined();
  expect(secureInputId('[secure_input:../../secret]')).toBeUndefined();
});

function mount() {
  useMatrixStore.setState({ accessToken: 'chat-auth', userId: info.recipient });
  const reply = vi.fn().mockResolvedValue(true);
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={reply}/></QueryClientProvider>);
  return reply;
}

it('encrypts the credential for this request and sends only a receipt to chat', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(info))
    .mockResolvedValueOnce(Response.json({ ...info, status: 'saved', publicKey: undefined }));
  vi.stubGlobal('fetch', fetchMock);
  const reply = mount();
  const input = await screen.findByLabelText('API Key');
  const secret = 'test-secret-' + 'k'.repeat(240);
  fireEvent.change(input, { target: { value: secret } });
  fireEvent.click(screen.getByRole('button', { name: '保存连接' }));
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
  expect(JSON.stringify(reply.mock.calls)).not.toContain(secret);
  const [path,init] = fetchMock.mock.calls[1];
  expect(path).toContain(id + '/submit');
  expect(init.body).not.toContain(secret);
  const envelope = JSON.parse(init.body);
  const dek = privateDecrypt({key: privateKey, oaepHash: 'sha256'}, Buffer.from(envelope.wrappedKey, 'base64'));
  const gcm = createDecipheriv('aes-256-gcm', dek, Buffer.from(envelope.iv, 'base64'));
  const ct = Buffer.from(envelope.ciphertext, 'base64');
  gcm.setAuthTag(ct.subarray(-16));
  gcm.setAAD(Buffer.from(id));
  expect(Buffer.concat([gcm.update(ct.subarray(0,-16)), gcm.final()]).toString()).toBe(secret);
  expect(screen.queryByLabelText('API Key')).toBeNull();
});

it('does not accept a card for another account', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...info, recipient: '@other:test' })));
  mount();
  await screen.findByText(/无权/);
  expect(screen.queryByLabelText('API Key')).toBeNull();
});

it('cancels a GitHub request without sending the typed token', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const github = { ...info, provider: 'github', endpoint: 'https://api.githubcopilot.com/mcp/', model: undefined };
  const requests = vi.fn().mockResolvedValueOnce(Response.json(github))
    .mockResolvedValueOnce(Response.json({ ...github, status: 'cancelled', publicKey: undefined }));
  vi.stubGlobal('fetch', requests);
  const reply = mount();
  fireEvent.change(await screen.findByLabelText('GitHub Token'), { target: { value: 'discard-test-value' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await screen.findByText('已取消');
  expect(requests.mock.calls[1][0]).toContain(id + '/cancel');
  expect(requests.mock.calls[1][1].body).toBe('{}');
  expect(JSON.stringify(reply.mock.calls)).not.toContain('discard-test-value');
});

it('makes expired cards read only', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 410 })));
  mount();
  await screen.findByText(/申请已过期/);
  expect(screen.queryByRole('button', { name: '保存连接' })).toBeNull();
});
