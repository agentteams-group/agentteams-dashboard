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

it('previews the comparison on desktop hover and keeps both product links as native links', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<AgentCoreEntry />);
  const link = screen.getByRole('link', { name: /AgentCore 商业版/ });
  expect(screen.queryByRole('table')).toBeNull();
  pointerOver(link, 'touch');
  expect(screen.queryByRole('table')).toBeNull();

  pointerOver(link, 'mouse');
  const panel = screen.getByRole('region', { name: '开源版与商业版能力对比' });
  expect(within(panel).getAllByRole('row')).toHaveLength(14);
  expect(within(panel).getByRole('link', { name: '了解 AgentCore' })).toHaveAttribute('href', link.getAttribute('href'));
  expect(link).toHaveAttribute('href', 'https://www.aliyun.com/product/agentcore');
  expect(link).toHaveAttribute('target', '_blank');
  expect(fireEvent.click(link)).toBe(true);

  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('table')).toBeNull();
});

it('shows the preview on keyboard focus and returns focus to the link on Escape', () => {
  render(<AgentCoreEntry />);
  const link = screen.getByRole('link', { name: /AgentCore 商业版/ });
  vi.spyOn(link, 'matches').mockReturnValue(true);
  act(() => link.focus());
  const learnMore = screen.getByRole('link', { name: '了解 AgentCore' });
  act(() => learnMore.focus());
  fireEvent.keyDown(learnMore, { key: 'Escape' });
  expect(screen.queryByRole('table')).toBeNull();
  expect(link).toHaveFocus();
});
