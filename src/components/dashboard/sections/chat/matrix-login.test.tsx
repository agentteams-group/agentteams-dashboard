import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { matrixApi, MatrixRequestError } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { MatrixStatusBanner } from './matrix-status-banner';

afterEach(() => {
  cleanup();
  useMatrixStore.setState(useMatrixStore.getInitialState());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('blocks retries from the banner and store until the server deadline', async () => {
  vi.useFakeTimers();
  const request = vi.spyOn(matrixApi, 'login').mockRejectedValue(new MatrixRequestError('limited', 'M_LIMIT_EXCEEDED', 429, 2100));
  const { login } = useMatrixStore.getState();
  await login('https://chat.test', 'user', 'example');
  render(<MatrixStatusBanner isLoggedIn={false} onLoginClick={vi.fn()} />);
  const button = screen.getByRole('button', { name: '重新连接' }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(screen.getByText(/3 秒后/)).toBeTruthy();
  await login('https://chat.test', 'user', 'example');
  expect(request).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(2100));
  expect(button.disabled).toBe(false);
  await login('https://chat.test', 'user', 'example');
  expect(request).toHaveBeenCalledTimes(2);
});
