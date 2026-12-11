import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { AgentCoreEntry } from './agentcore-entry';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function pointerOver(element: Element, pointerType: string) {
  const event = new MouseEvent('pointerover', { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(element, event);
}

it('opens the comparison explicitly and keeps both product links as native links', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<AgentCoreEntry />);
  const link = screen.getByRole('link', { name: /AgentCore 商业版/ });
  expect(screen.queryByRole('table')).toBeNull();
  pointerOver(link, 'touch');
  expect(screen.queryByRole('table')).toBeNull();

  pointerOver(link, 'mouse');
  const trigger = screen.getByRole('button', { name: '查看开源版与商业版能力对比' });
  pointerOver(trigger, 'mouse');
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(trigger);
  const panel = screen.getByRole('region', { name: '开源版与商业版能力对比' });
  expect(within(panel).getAllByRole('row')).toHaveLength(14);
  expect(within(panel).getByRole('link', { name: '了解 AgentCore' })).toHaveAttribute('href', link.getAttribute('href'));
  expect(link).toHaveAttribute('href', 'https://www.aliyun.com/product/agentcore');
  expect(link).toHaveAttribute('target', '_blank');
  expect(fireEvent.click(link)).toBe(true);

  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('table')).toBeNull();
});

it('returns focus to the comparison trigger on Escape', () => {
  render(<AgentCoreEntry />);
  const trigger = screen.getByRole('button', { name: '查看开源版与商业版能力对比' });
  act(() => trigger.focus());
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(trigger);
  const learnMore = screen.getByRole('link', { name: '了解 AgentCore' });
  act(() => learnMore.focus());
  fireEvent.keyDown(learnMore, { key: 'Escape' });
  expect(screen.queryByRole('table')).toBeNull();
  expect(trigger).toHaveFocus();
});
