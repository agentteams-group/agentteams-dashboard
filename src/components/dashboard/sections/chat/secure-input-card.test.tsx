import { createDecipheriv, generateKeyPairSync, privateDecrypt, webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMatrixStore } from '@/lib/matrix-store';
import { secureReceipts, SecureInputCard, secureInputId, secureInputMessage } from './secure-input-card';

const id = 'a'.repeat(32);
const marker = '[secure_input:' + id + ']';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const info = { id, display: { title: '添加推理服务', description: '用于研发团队的模型调用', label: 'API Key', placeholder: '粘贴密钥', submitLabel: '保存连接' }, provider: 'bailian', name: 'demo', model: 'demo-model', recipient: '@admin:test',
  endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', status: 'pending',
  publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useMatrixStore.setState({ accessToken: '', userId: '' }); });

it('accepts only an exact standalone card reference', () => {
  expect(secureInputId(marker)).toBe(id);
  expect(secureInputId('echo ' + marker)).toBeUndefined();
  expect(secureInputId('[secure_input:../../secret]')).toBeUndefined();
});

it('ignores ambiguous, quoted, embedded and fenced references', () => {
  for (const text of [marker + '\n\n' + marker, '> quote\n\n' + marker, '说明\n' + marker,
    '说明\n\n    ' + marker, '~~~\n\n' + marker, '~~~\n\n' + marker + '\n\n~~~']) {
    expect(secureInputMessage(text)).toBeUndefined();
  }
});

function mount() {
  useMatrixStore.setState({ accessToken: 'chat-auth', userId: info.recipient });
  const reply = vi.fn().mockResolvedValue(true);
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={reply}/></QueryClientProvider>);
  return reply;
}

function openEnvelope(body: string) {
  const envelope = JSON.parse(body);
  const dek = privateDecrypt({key: privateKey, oaepHash: 'sha256'}, Buffer.from(envelope.wrappedKey, 'base64'));
  const gcm = createDecipheriv('aes-256-gcm', dek, Buffer.from(envelope.iv, 'base64'));
  const ct = Buffer.from(envelope.ciphertext, 'base64');
  gcm.setAuthTag(ct.subarray(-16));
  gcm.setAAD(Buffer.from(id));
  return Buffer.concat([gcm.update(ct.subarray(0, -16)), gcm.final()]).toString();
}

it('encrypts the credential for this request and sends only a receipt to chat', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(info))
    .mockResolvedValueOnce(Response.json({ ...info, status: 'saved', publicKey: undefined }));
  vi.stubGlobal('fetch', fetchMock);
  const reply = mount();
  const input = await screen.findByLabelText('API Key');
  expect(screen.getByText('添加推理服务')).toBeTruthy();
  expect(screen.getByText('用于研发团队的模型调用')).toBeTruthy();
  const privacyNote = screen.getByText('凭证加密提交，不会发到聊天，也不会作为模型输入。');
  expect(input.getAttribute('aria-describedby')).toBe(privacyNote.id);
  expect(input.compareDocumentPosition(privacyNote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByPlaceholderText('粘贴密钥')).toBe(input);
  const secret = 'test-secret-' + 'k'.repeat(240);
  fireEvent.change(input, { target: { value: secret } });
  fireEvent.click(screen.getByRole('button', { name: '保存连接' }));
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
  expect(JSON.stringify(reply.mock.calls)).not.toContain(secret);
  expect(JSON.stringify(reply.mock.calls)).not.toContain('添加推理服务');
  const [path,init] = fetchMock.mock.calls[1];
  expect(path).toContain(id + '/submit');
  expect(init.body).not.toContain(secret);
  expect(openEnvelope(init.body)).toBe(secret);
  expect(screen.queryByLabelText('API Key')).toBeNull();
});

it('shows the registered MCP target and preserves a Basic Auth password exactly', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const mcp = {
    ...info, provider: 'mcp', model: undefined, credentialType: 'basic',
    endpoint: 'https://docs.example.test/mcp', display: { label: '密码' },
  };
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(mcp))
    .mockResolvedValueOnce(Response.json({ ...mcp, status: 'conflict', publicKey: undefined }));
  vi.stubGlobal('fetch', fetchMock);
  const reply = mount();
  const password = ' 测试 密码 ';
  const input = await screen.findByLabelText('密码');
  expect(screen.getByText(mcp.endpoint)).toBeTruthy();
  fireEvent.change(input, { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: '确认提交' }));
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
  expect(openEnvelope(fetchMock.mock.calls[1][1].body)).toBe(password);
  expect(screen.getByText('连接已变化，请重新发起。')).toBeTruthy();
  expect(reply.mock.calls[0][0]).toContain('凭证未保存');
  expect(reply.mock.calls[0][0]).not.toContain(password);
});

it('does not accept a card for another account', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...info, recipient: '@other:test' })));
  mount();
  await screen.findByText(/无权/);
  expect(screen.queryByLabelText('API Key')).toBeNull();
});

it('cancels a GitHub request without sending the typed token', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const github = { ...info, provider: 'github', display: { label: 'GitHub Token' }, endpoint: 'https://api.githubcopilot.com/mcp/', model: undefined };
  const requests = vi.fn().mockResolvedValueOnce(Response.json(github))
    .mockResolvedValueOnce(Response.json({ ...github, status: 'cancelled', publicKey: undefined }));
  vi.stubGlobal('fetch', requests);
  const reply = mount();
  const input = await screen.findByLabelText('GitHub Token');
  expect(screen.getByText('用于授权 GitHub 连接。')).toBeTruthy();
  fireEvent.change(input, { target: { value: 'discard-test-value' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await screen.findByText('已取消');
  expect(requests.mock.calls[1][0]).toContain(id + '/cancel');
  expect(requests.mock.calls[1][1].body).toBe('{}');
  expect(JSON.stringify(reply.mock.calls)).not.toContain('discard-test-value');
});

it.each([
  [true, false],
  [false, true],
  [false, false],
])('allows cancellation with crypto=%s and publicKey=%s without permitting submission', async (hasCrypto, hasPublicKey) => {
  vi.stubGlobal('crypto', hasCrypto ? webcrypto : { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  vi.stubGlobal('isSecureContext', true);
  const card = { ...info, publicKey: hasPublicKey ? info.publicKey : undefined };
  const requests = vi.fn().mockResolvedValueOnce(Response.json(card))
    .mockResolvedValueOnce(Response.json({ ...card, status: 'cancelled' }));
  vi.stubGlobal('fetch', requests);
  const reply = mount();
  await screen.findByText(info.display.description);
  expect(screen.queryByLabelText('API Key')).toBeNull();
  expect(screen.getByRole('button', { name: '保存连接' })).toBeDisabled();
  if (!hasPublicKey) expect(screen.getByText('申请缺少加密公钥，请让平台助手重新发起。')).toBeTruthy();
  if (!hasCrypto) expect(screen.getByText('当前浏览器不支持凭证加密，请使用支持 Web Crypto 的浏览器。')).toBeTruthy();
  expect(screen.queryByText(/请使用 HTTPS/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(reply).toHaveBeenCalledOnce());
  expect(requests).toHaveBeenCalledTimes(2);
  expect(requests.mock.calls[1][0]).toContain(id + '/cancel');
  expect(requests.mock.calls[1][1].body).toBe('{}');
  expect(screen.getByText('已取消')).toBeTruthy();
});

it('identifies an insecure context separately from a missing server public key', async () => {
  vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
  vi.stubGlobal('isSecureContext', false);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(info)));
  mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('当前连接不是安全上下文，请使用 HTTPS 或本机地址打开。');
  expect(screen.queryByText(/缺少加密公钥/)).toBeNull();
  expect(screen.getByRole('button', { name: '保存连接' })).toBeDisabled();
});

it('does not send a credential when encryption fails', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const requests = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ ...info, publicKey: 'invalid-key' })));
  vi.stubGlobal('fetch', requests);
  const reply = mount();
  fireEvent.change(await screen.findByLabelText('API Key'), { target: { value: 'synthetic-secret' } });
  fireEvent.click(screen.getByRole('button', { name: '保存连接' }));
  await screen.findByText(/未确认提交结果/);
  expect(requests.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true);
  expect(JSON.stringify(requests.mock.calls)).not.toContain('synthetic-secret');
  expect(reply).not.toHaveBeenCalled();
});

it('makes expired cards read only', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 410 })));
  mount();
  await screen.findByText(/申请已过期/);
  expect(screen.queryByRole('button', { name: '保存连接' })).toBeNull();
});

it('renders a new purpose without a provider-specific UI or executable markup', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const display = { title: '授权文档同步', label: '访问令牌', description: '<b>仅用于文档</b>', submitLabel: '授权同步' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...info, provider: 'other', display })));
  mount();
  expect((await screen.findByLabelText('访问令牌')).getAttribute('type')).toBe('password');
  expect(screen.getByText('授权文档同步')).toBeTruthy();
  expect(screen.getByText('<b>仅用于文档</b>')).toBeTruthy();
  expect(screen.getByText(info.endpoint)).toBeTruthy();
  expect(screen.getByRole('button', {name: '授权同步'})).toBeTruthy();
});

it('uses generic defaults when the Manager omits display metadata', async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...info, display: undefined })));
  mount();
  expect(await screen.findByLabelText('凭证')).toBeTruthy();
  expect(screen.getByText('安全输入')).toBeTruthy();
  expect(screen.getByText('用于配置模型连接。')).toBeTruthy();
  expect(screen.getByRole('button', { name: '确认提交' })).toBeTruthy();
});

it.each([
  ['agent-env', 'ART_KEY', 'agent-env://demo/ART_KEY'],
  ['model-key', 'apiKey', 'model://demo/qwen'],
  ['mcp-header', 'X-Key', 'https://example.test/mcp'],
])('shows a resolved %s target with just one private field', async (provider, field, endpoint) => {
  vi.stubGlobal('crypto', webcrypto);
  const target = 'demo · ' + field;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...info, model: undefined, provider, field, target, endpoint })));
  mount();
  expect(await screen.findByText(target)).toBeTruthy();
  expect(document.querySelectorAll('input[type=password]')).toHaveLength(1);
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('folds only linked receipts for the correct sender and loaded request', () => {
  const card = { event_id:'$card', type:'m.room.message', sender:'@manager:s',origin_server_ts:1,
    content:{ msgtype:'m.text', body:'[secure_input:' + id + ']' } };
  const user = '@admin:s';
  const manual = { ...card, sender:user, event_id:'$manual', content:{ msgtype:'m.text',
    body:'安全输入 · demo · API_KEY · 已保存，请验证连接。', 'm.mentions':{user_ids:[card.sender]} } };
  const native = { ...manual, event_id:'$native', unsigned:{transaction_id:'secure-input-' + id + '-receipt'} };
  const web = { ...manual, event_id:'$web', content:{...manual.content,body:'@manager ' + manual.content.body,
    'm.relates_to':{rel_type:'m.reference',event_id:card.event_id}} };
  expect(secureReceipts([manual,native,web],card.sender,user).hidden.size).toBe(0);
  const result = secureReceipts([card,manual,native,web,{...web,event_id:'$other',sender:'@other:s'}],card.sender,user);
  expect([...result.hidden]).toEqual(['$native','$web']);
  expect(result.receipts.get(id)?.target).toBe('demo · API_KEY');
});

it.each(['chatgpt-manager', 'chatgpt-worker'])('displays the device challenge privately for %s', async provider => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const onReply = vi.fn();
  const card = { ...info, name: 'dev', target: 'dev', provider, endpoint: 'native://' + provider + '/dev' };
  const url = 'https://auth.openai.com/codex/device';
  vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(path.endsWith('/start/')
    ? { url, deviceCode: 'ABCD-12345' } : path.endsWith('/status/') ? { authenticated: true } : card)));
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={onReply} /></QueryClientProvider>);
  fireEvent.click(await screen.findByText('获取设备码'));
  expect(await screen.findByRole('link')).toHaveAttribute('href', url);
  expect(screen.getByText('ABCD-12345')).toBeVisible();
  expect(document.querySelector('input[name=credential]')).toBeNull();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('复制设备码'));
  await screen.findByText(/已复制/);
  expect(writeText).toHaveBeenCalledWith('ABCD-12345');
  fireEvent(document, new Event('visibilitychange'));
  await screen.findByText('已登录');
  expect(screen.queryByText('ABCD-12345')).toBeNull();
  expect(onReply).not.toHaveBeenCalled();
});

it.each(['https://accounts.google.com/o/oauth2/auth?state=unique', 'https://accounts.google.com.evil.test/o/oauth2/auth'])('restricts native login links to Google %s', async url => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const onReply = vi.fn();
  const card = { ...info, name: 'dev', target: 'dev', provider: 'antigravity-worker', endpoint: 'native://antigravity-worker/dev' };
  vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(path.endsWith('/start/') ? { url } : card)));
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={onReply} /></QueryClientProvider>);
  fireEvent.click(await screen.findByText('获取登录链接'));
  if (new URL(url).hostname === 'accounts.google.com') {
    expect(await screen.findByRole('link')).toHaveAttribute('href', url);
  } else {
    await screen.findByText(/无法连接授权服务/);
    expect(screen.queryByRole('link')).toBeNull();
  }
  expect(onReply).not.toHaveBeenCalled();
});

it.each(['accounts.google.com', 'accounts.google.com.invalid'])('keeps the Google verification challenge out of receipts for %s', async host => {
  vi.stubGlobal('crypto', webcrypto);
  const card = { ...info, name: 'dev', target: 'dev', provider: 'antigravity-worker', endpoint: 'native://antigravity-worker/dev' };
  const verificationURL = 'https://' + host + '/v3/signin/example?request=private';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(card))
    .mockResolvedValueOnce(Response.json({ ...card, status: 'verification_required', verificationURL })));
  const reply = mount();
  fireEvent.change(await screen.findByLabelText('API Key'), { target: { value: 'test-code' } });
  fireEvent.click(screen.getByText('保存连接'));
  await screen.findByText(/Google 要求验证账号/);
  expect(reply).toHaveBeenCalledWith('安全输入 · dev · 需要本人完成 Google 验证。');
  if (host === 'accounts.google.com') expect(screen.getByRole('link')).toHaveAttribute('href', verificationURL);
  else expect(screen.queryByRole('link')).toBeNull();
});

it('distinguishes a paused account from confirmed sign-out', async () => {
  const card = { ...info, name: 'dev', target: 'dev', provider: 'antigravity-worker', endpoint: 'native://antigravity-worker/dev' };
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(card))
    .mockResolvedValueOnce(Response.json({ authenticated: false }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ authenticated: false })));
  try {
    const reply = mount();
    fireEvent.click(await screen.findByText('检查状态'));
    await screen.findByText(/未登录或已暂停/);
    fireEvent.click(screen.getByText('退出账号'));
    await screen.findByText(/未能确认退出/);
    fireEvent.click(screen.getByText('退出账号'));
    await screen.findByText(/已退出，成员已暂停/);
    expect(reply).not.toHaveBeenCalled();
  } finally {
    confirm.mockRestore();
  }
});

it('collapses code entry after login and preserves the login link during a status check', async () => {
  const card = { ...info, name: 'dev', target: 'dev', provider: 'antigravity-worker', endpoint: 'native://antigravity-worker/dev' };
  const url = 'https://accounts.google.com/o/oauth2/auth?state=unique';
  vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(
    path.endsWith('/start/') ? { url } : path.endsWith('/status/') ? { authenticated: true } : card,
  )));
  const reply = mount();
  fireEvent.click(await screen.findByText('检查状态'));
  await screen.findByText('已登录');
  expect(screen.queryByLabelText('API Key')).toBeNull();
  fireEvent.click(screen.getByText('获取登录链接'));
  expect(await screen.findByRole('link')).toHaveAttribute('href', url);
  fireEvent.click(screen.getByText('检查状态'));
  await screen.findByText('已登录');
  expect(screen.getByRole('link')).toHaveAttribute('href', url);
  expect(screen.getByLabelText('API Key')).toBeInTheDocument();
  expect(reply).not.toHaveBeenCalled();
});

it.each(['antigravity-manager', 'unknown-worker'])('rejects a mismatched subscription ticket for %s', async provider => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const card = { ...info, name: 'dev', target: 'dev', provider, endpoint: 'native://' + provider + '/dev' };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(card)));
  render(<QueryClientProvider client={new QueryClient()}>
    <SecureInputCard id={id} expected={{ provider: 'antigravity-worker', name: 'dev' }} onReply={vi.fn()} />
  </QueryClientProvider>);
  await screen.findByText(/当前账号无权填写/);
  expect(screen.queryByText('获取登录链接')).toBeNull();
  expect(screen.queryByLabelText('API Key')).toBeNull();
});

it('waits for device login to start and never reports a rejected cancellation as successful', async () => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const onReply = vi.fn();
  const card = { ...info, name: 'dev', target: 'dev', provider: 'chatgpt-worker', endpoint: 'native://chatgpt-worker/dev' };
  let ready!: (_response: Response) => void;
  const start = new Promise<Response>(resolve => { ready = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/start/')) return start;
    if (path.endsWith('/cancel/')) return new Response(null, { status: 409 });
    return Response.json(card);
  }));
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={onReply} /></QueryClientProvider>);
  fireEvent.click(await screen.findByText('获取设备码'));
  expect(screen.getByText('取消')).toBeDisabled();
  ready(Response.json({ url: 'https://auth.openai.com/codex/device', deviceCode: 'ABCD-12345' }));
  await screen.findByText('ABCD-12345');
  fireEvent.click(screen.getByText('取消'));
  await screen.findByText(/未确认取消/);
  expect(screen.queryByText('已取消')).toBeNull();
  expect(onReply).not.toHaveBeenCalled();
});

it.each(['qwenpaw-chatgpt-worker', 'deepseek-harness-chatgpt-worker'])('seals the browser callback for %s without sending it to chat', async provider => {
  vi.stubGlobal('crypto', webcrypto);
  const origin = 'http://127.0.0.1:52176';
  vi.stubGlobal('location', new URL(origin));
  let receive: (_e: {origin: string; data: string}) => void;
  vi.stubGlobal('BroadcastChannel', class {
    set onmessage(fn: typeof receive) { receive = fn; }
    close() {}
  });
  const state = 'a'.repeat(43);
  const query = 'code=private&state=' + state;
  const url = 'https://auth.openai.com/api/accounts/authorize?state=' + state +
    '&code_challenge_method=S256&redirect_uri=' + encodeURIComponent(origin + '/subscription-callback.html');
  const mock = vi.fn().mockResolvedValueOnce(Response.json({ ...info, provider, target: info.name, endpoint: 'native://' + provider + '/' + info.name }))
    .mockResolvedValueOnce(Response.json({ url })).mockResolvedValueOnce(Response.json({ authenticated: true }));
  vi.stubGlobal('fetch', mock);
  const reply = mount();
  fireEvent.click(await screen.findByText('获取登录链接'));
  await screen.findByRole('link', { name: /前往 ChatGPT/ });
  await waitFor(() => expect(receive).toBeTypeOf('function'));
  receive!({origin: 'https://bad.example', data: query});
  receive!({origin, data: 'state=wrong'});
  expect(mock).toHaveBeenCalledTimes(2);
  receive!({origin, data: query});
  await screen.findByText('已登录');
  expect(openEnvelope(mock.mock.calls[2][1].body)).toBe(query);
  expect(reply).not.toHaveBeenCalled();
});

it('keeps Qoder sign-in inside the card and checks the returning phone session', async () => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const onReply = vi.fn();
  const provider = 'qoder-subscription-worker';
  const card = { ...info, name: 'dev', target: 'dev', provider, endpoint: 'native://' + provider + '/dev' };
  const url = 'https://qoder.com/device/selectAccounts?challenge=a&challenge_method=S256&nonce=c&machine_id=d&client_id=e';
  vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(path.endsWith('/start/')
    ? { url } : path.endsWith('/status/') ? { authenticated: true } : card)));
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={onReply} /></QueryClientProvider>);
  fireEvent.click(await screen.findByText('获取登录链接'));
  expect(await screen.findByRole('link', { name: /前往 Qoder/ })).toHaveAttribute('href', url);
  expect(document.querySelector('input[name=credential]')).toBeNull();
  expect(screen.queryByText('复制设备码')).toBeNull();
  fireEvent(document, new Event('visibilitychange'));
  await screen.findByText('已登录');
  expect(screen.queryByRole('link')).toBeNull();
  expect(onReply).not.toHaveBeenCalled();
});

it('replaces the Qoder link and clears it after expiry without a chat reply', async () => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const onReply = vi.fn();
  const provider = 'qoder-subscription-worker';
  const card = { ...info, name: 'dev', target: 'dev', provider, endpoint: 'native://' + provider + '/dev' };
  let attempt = 0;
  const login = (n: number) => 'https://qoder.com/device/selectAccounts?challenge=a&challenge_method=S256&nonce=' + n + '&machine_id=d&client_id=e';
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.endsWith('/start/')) return Response.json({ url: login(++attempt) });
    if (path.endsWith('/status/')) return Response.json({ authenticated: false });
    return Response.json(card);
  }));
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={onReply} /></QueryClientProvider>);
  fireEvent.click(await screen.findByText('获取登录链接'));
  expect(await screen.findByRole('link')).toHaveAttribute('href', login(1));
  fireEvent.click(screen.getByText('重新获取登录链接'));
  await waitFor(() => expect(screen.getByRole('link')).toHaveAttribute('href', login(2)));
  fireEvent.click(screen.getByText('检查状态'));
  await waitFor(() => expect(screen.queryByRole('link')).toBeNull());
  expect(screen.getByText('获取登录链接')).toBeEnabled();
  expect(onReply).not.toHaveBeenCalled();
});

it('refreshes the same ChatGPT card on return and stops checking after confirmation', async () => {
  useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
  const card = { ...info, name: 'dev', target: 'dev', provider: 'chatgpt-worker', endpoint: 'native://chatgpt-worker/dev' };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(card)).mockResolvedValueOnce(Response.json({ ...card, status: 'saved' }));
  vi.stubGlobal('fetch', fetcher);
  render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={vi.fn()} /></QueryClientProvider>);
  await screen.findByText('获取设备码');
  fireEvent(window, new Event('focus'));
  await screen.findByText(/已完成授权/);
  expect(screen.queryByText('获取设备码')).toBeNull();
  fireEvent(window, new Event('focus'));
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('polls a pending device card through a temporary outage and stops after success', async () => {
  vi.useFakeTimers();
  try {
    useMatrixStore.setState({ accessToken: 'local', userId: info.recipient });
    const card = { ...info, provider: 'chatgpt-manager', endpoint: 'native://chatgpt-manager/demo', target: 'demo' };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(card))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ...card, status: 'saved' }));
    vi.stubGlobal('fetch', fetcher);
    render(<QueryClientProvider client={new QueryClient()}><SecureInputCard id={id} onReply={vi.fn()} /></QueryClientProvider>);
    const tick = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    await tick(50);
    expect(screen.getByText('获取设备码')).toBeVisible();
    await tick(5050);
    expect(screen.getByText(/稍后自动重试/)).toBeVisible();
    await tick(5050);
    expect(screen.getByText(/已完成授权/)).toBeVisible();
    await tick(15000);
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
