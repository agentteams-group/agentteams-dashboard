import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NativeSelect } from './native-select';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps the native select closed on hover and preserves its change event and disabled choices', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const change = vi.fn();
  render(<NativeSelect aria-label="状态" defaultValue="pending" onChange={event => change(event.target.value)}><option value="pending">待办</option><optgroup label="其他"><option value="done">已完成</option><option value="blocked" disabled>阻塞</option></optgroup></NativeSelect>);
  const select = screen.getByRole('combobox');
  fireEvent.pointerEnter(select, { pointerType: 'mouse' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(select).not.toHaveFocus();
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole('option', { name: '阻塞' })).toBeDisabled();
  fireEvent.change(select, { target: { value: 'done' } });
  expect(change).toHaveBeenCalledExactlyOnceWith('done');
  expect(select).toHaveValue('done');
});

it('keeps native keyboard and touch selection', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const change = vi.fn();
  render(<NativeSelect aria-label="状态" defaultValue="pending" onChange={event => change(event.target.value)}><option value="pending">待办</option><option value="done">已完成</option></NativeSelect>);
  const select = screen.getByRole('combobox');
  fireEvent.pointerEnter(select, { pointerType: 'touch' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(select, { target: { value: 'done' } });
  expect(change).toHaveBeenCalledExactlyOnceWith('done');
});
