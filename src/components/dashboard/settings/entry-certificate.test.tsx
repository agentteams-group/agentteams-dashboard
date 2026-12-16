// @vitest-environment-options {"url":"https://192.168.1.35/"}
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EntryCertificate } from './entry-certificate';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openSettings(generated: boolean, ips = ['192.168.1.20'], secure = true) {
  const active = { port: '443', ip: ips[0], generated, ips, expires: '2027-01-01' };
  const request = vi.fn().mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(Response.json({ ...active, ip: '192.168.1.35', ips: ['192.168.1.35'] }));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('isSecureContext', secure);
  vi.stubGlobal('confirm', () => true);
  render(<EntryCertificate />);
  return request;
}

it('compares the current IP and only reissues on confirmation', async () => {
  const request = openSettings(true);
  expect(await screen.findByText(/未覆盖 192.168.1.35/)).toBeVisible();
  expect(screen.getByRole('heading', { name: '局域网连接' })).toBeVisible();
  expect(screen.getByText(/部署 AgentTeams 的主机/)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
  const button = screen.getByRole('button', { name: '重新自签并启用' });
  vi.stubGlobal('confirm', () => false);
  fireEvent.click(button);
  expect(request).toHaveBeenCalledTimes(1);
  vi.stubGlobal('confirm', () => true);
  fireEvent.click(button);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ ip: '192.168.1.35', generate: true });
  expect(await screen.findByText(/已覆盖 192.168.1.35/)).toBeVisible();
});

it('checks all uploaded IP SANs and suggests replacing an uncovered upload', async () => {
  openSettings(false, ['192.168.1.20', '192.168.1.35']);
  expect(await screen.findByText(/已覆盖 192.168.1.35/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('本机局域网 IP'), { target: { value: '192.168.1.36' } });
  expect(screen.getByText(/未覆盖 192.168.1.36/)).toHaveTextContent('上传');
  expect(screen.queryByRole('button', { name: '重新自签并启用' })).toBeNull();
});

it('keeps the check read-only on a remote HTTP origin', async () => {
  openSettings(true, undefined, false);
  expect(await screen.findByText(/未覆盖 192.168.1.35/)).toBeVisible();
  expect(screen.queryByLabelText('本机局域网 IP')).toBeNull();
});
