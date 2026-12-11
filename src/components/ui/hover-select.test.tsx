import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { Tabs, TabsList, TabsTrigger } from './tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens a select on pointer activation and leaves it closed on hover', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const change = vi.fn();
  render(<Select defaultValue="one" onValueChange={change}><SelectTrigger aria-label="团队"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="one">团队一</SelectItem><SelectItem value="two">团队二</SelectItem></SelectContent></Select>);
  const trigger = screen.getByRole('combobox');
  fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(change).not.toHaveBeenCalled();
  Object.defineProperty(trigger, 'hasPointerCapture', { value: () => false });
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.pointerUp(trigger, { pointerType: 'mouse' });
  fireEvent.pointerMove(screen.getByRole('option', { name: '团队二' }), { pointerType: 'mouse' });
  expect(change).not.toHaveBeenCalled();
  fireEvent.pointerUp(screen.getByRole('option', { name: '团队二' }), { pointerType: 'mouse' });
  expect(change).toHaveBeenCalledExactlyOnceWith('two');
});

it('opens the select and changes its value with the keyboard', () => {
  const change = vi.fn();
  render(<Select defaultValue="one" onValueChange={change}><SelectTrigger aria-label="团队"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="one">团队一</SelectItem><SelectItem value="two">团队二</SelectItem></SelectContent></Select>);
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('option', { name: '团队二' }), { key: 'Enter' });
  expect(change).toHaveBeenCalledExactlyOnceWith('two');
});

it('keeps an action menu closed on hover and opens it on explicit activation', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const save = vi.fn();
  render(<><textarea aria-label="草稿" /><DropdownMenu><DropdownMenuTrigger>操作</DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={save}>提交</DropdownMenuItem></DropdownMenuContent></DropdownMenu></>);
  const draft = screen.getByRole('textbox');
  draft.focus();
  fireEvent.pointerEnter(screen.getByRole('button', { name: '操作' }), { pointerType: 'mouse' });
  expect(screen.queryByRole('menuitem', { name: '提交' })).not.toBeInTheDocument();
  expect(draft).toHaveFocus();
  expect(save).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('button', { name: '操作' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: '提交' }));
  expect(save).toHaveBeenCalledOnce();
});

it('changes tabs by activation without changing them on hover', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const change = vi.fn();
  render(<Tabs defaultValue="a" onValueChange={change}><TabsList><TabsTrigger value="a">概览</TabsTrigger><TabsTrigger value="b">成员</TabsTrigger></TabsList></Tabs>);
  const members = screen.getByRole('tab', { name: '成员' });
  fireEvent.pointerEnter(members, { pointerType: 'mouse' });
  expect(change).not.toHaveBeenCalled();
  expect(members).toHaveAttribute('aria-selected', 'false');
  fireEvent.mouseDown(members, { button: 0, ctrlKey: false });
  expect(change).toHaveBeenCalledExactlyOnceWith('b');
});
