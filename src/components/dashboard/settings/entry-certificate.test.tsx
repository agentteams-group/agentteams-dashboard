// @vitest-environment-options {"url":"https://192.168.1.35/"}
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EntryCertificate, NetworkGuide } from './entry-certificate';
it('discards pending changes when the editor is closed without saving', async () => {
  const request = openSettings(true);
  fireEvent.click(await screen.findByRole('button', { name: '修改配置' }));
  const field = screen.getByLabelText('本机局域网 IP');
  fireEvent.change(field, { target: { value: '192.168.1.99' } });
  fireEvent.click(screen.getByLabelText('上传证书'));
  fireEvent.click(screen.getByRole('button', { name: '取消修改' }));
  expect(screen.queryByLabelText('本机局域网 IP')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '修改配置' }));
  expect(screen.getByLabelText('本机局域网 IP')).toHaveValue('192.168.1.35');
  expect(screen.getByLabelText('本地自签')).toBeChecked();
  expect(request).toHaveBeenCalledTimes(1);
});

it('opens the editor for an expired certificate without advertising a QR code', async () => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    port: '443', ip: '192.168.1.35', generated: true, expires: '2001-01-01',
  })));
  render(<EntryCertificate />);
  expect(await screen.findByLabelText('本机局域网 IP')).toBeVisible();
  expect(screen.queryByText('已启用')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});

vi.mock('qrcode.react', () => ({
  QRCodeSVG: (props: { value: string; 'aria-label': string }) =>
    <svg role="img" aria-label={props['aria-label']} data-qr={props.value} />,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openSettings(generated: boolean, ips = ['192.168.1.20'], secure = true) {
  const active = { port: '443', ip: ips[0], generated, ips, expires: '2099-01-01' };
  const request = vi.fn().mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(Response.json({ ...active, ip: '192.168.1.35', ips: ['192.168.1.35'] }));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('isSecureContext', secure);
  vi.stubGlobal('confirm', () => true);
  render(<><EntryCertificate /><NetworkGuide /></>);
  return request;
}

it('compares the current IP and only reissues on confirmation', async () => {
  const request = openSettings(true);
  expect(await screen.findByText(/未覆盖 192.168.1.35/)).toBeVisible();
  expect(screen.getByRole('heading', { name: '局域网连接' })).toBeVisible();
  expect(screen.getByText(/Web 和 App/)).toBeVisible();
  for (const [name, id] of [['局域网', 'lan'], ['公网访问', 'tunnel'], ['Kubernetes', 'kubernetes']]) {
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', 'https://agentteams.cloud/docs/network/#' + id);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  expect(screen.getByRole('img', { name: '扫码填入 https://192.168.1.20' })).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText('本机局域网 IP')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '修改配置' }));
  const button = screen.getByRole('button', { name: '重新自签并启用' });
  vi.stubGlobal('confirm', () => false);
  fireEvent.click(button);
  expect(request).toHaveBeenCalledTimes(1);
  vi.stubGlobal('confirm', () => true);
  fireEvent.click(button);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ ip: '192.168.1.35', generate: true });
  await waitFor(() => expect(screen.queryByLabelText('本机局域网 IP')).toBeNull());
  expect(screen.getByRole('img', { name: '扫码填入 https://192.168.1.35' })).toBeVisible();
});

it('checks all uploaded IP SANs and suggests replacing an uncovered upload', async () => {
  openSettings(false, ['192.168.1.20', '192.168.1.35']);
  fireEvent.click(await screen.findByRole('button', { name: '修改配置' }));
  expect(screen.getByText(/已覆盖 192.168.1.35/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('本机局域网 IP'), { target: { value: '192.168.1.36' } });
  expect(screen.getByText(/未覆盖 192.168.1.36/)).toHaveTextContent('上传');
  expect(screen.queryByRole('button', { name: '重新自签并启用' })).toBeNull();
});

it('keeps the check read-only on a remote HTTP origin', async () => {
  openSettings(true, undefined, false);
  expect(await screen.findByText(/未覆盖 192.168.1.35/)).toBeVisible();
  expect(screen.getByText(/127\.0\.0\.1/)).toHaveTextContent('设置 → 连接');
  expect(screen.getByText(/127\.0\.0\.1/)).toHaveTextContent('重新自签并启用');
  expect(screen.queryByLabelText('本机局域网 IP')).toBeNull();
});

it('keeps guide links available before a listener is enabled', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  render(<><EntryCertificate /><NetworkGuide /></>);
  expect(await screen.findByRole('link', { name: '公网访问' })).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByLabelText('本机局域网 IP')).toBeNull();
});

it('encodes the saved IPv6 entry and custom port, never an unsaved edit', async () => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    port: '8443', ip: 'fd00::20', generated: true, ips: ['fd00::20'], expires: '2099-01-01',
  })));
  render(<><EntryCertificate /><NetworkGuide /></>);
  fireEvent.click(await screen.findByRole('button', { name: '修改配置' }));
  fireEvent.change(await screen.findByLabelText('本机局域网 IP'), { target: { value: '192.168.1.55' } });
  expect(screen.getByRole('img', { name: '扫码填入 https://[fd00::20]:8443' })).toBeVisible();
});

it('offers the local root separately from the IP certificate on a trusted page', async () => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    port: '19443', ip: '192.168.1.35', generated: true, ips: ['192.168.1.35'],
    certificate: 'SERVER', rootCertificate: 'LOCAL ROOT', rootFingerprint: '123ABC',
  })));
  render(<><EntryCertificate /><NetworkGuide /></>);
  const link = await screen.findByRole('link', { name: '下载根证书' });
  expect(link).toHaveAttribute('download', 'AgentTeams-Root-CA.crt');
  expect(decodeURIComponent(link.getAttribute('href')!)).toContain('LOCAL ROOT');
  expect(screen.getByText(/123ABC/)).toBeInTheDocument();
});

it.each([
  [true, true, true], [false, true, false], [true, false, false],
])('only pins a generated root on a trusted page (generated=%s secure=%s)', async (generated, secure, pinned) => {
  vi.stubGlobal('isSecureContext', secure);
  const entry = 'https://192.168.1.2:19443';
  const rootFingerprint = '01AB'.repeat(16);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    port: '19443', ip: '192.168.1.2', generated, expires: '2099-01-01', rootFingerprint,
  })));
  render(<><EntryCertificate /><NetworkGuide /></>);
  const qr = await screen.findByRole('img', { name: '扫码填入 ' + entry });
  expect(qr).toHaveAttribute('data-qr', pinned ? entry + '#at-ca-sha256=' + rootFingerprint : entry);
});
