import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { isComposing, useCompositionTracking } from './desktop-interactions';

function Harness() {
  useCompositionTracking();
  return <><input aria-label="first" /><textarea aria-label="second" /><input aria-label="readonly" readOnly /></>;
}

function mouseOver(element: HTMLElement) {
  const event = new Event('pointerover', { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  fireEvent(element, event);
}

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('desktop interactions', () => {
  it('keeps focus on the field being edited when the pointer passes over another input', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<Harness />);
    const input = screen.getByLabelText('first');
    input.focus();
    mouseOver(screen.getByLabelText('second'));
    expect(document.activeElement).toBe(input);
    mouseOver(screen.getByLabelText('readonly'));
    expect(document.activeElement).toBe(input);
  });

  it('keeps the composing input focused until composition ends', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<Harness />);
    const input = screen.getByLabelText('first');
    input.focus();
    fireEvent.compositionStart(input);
    expect(isComposing()).toBe(true);
    mouseOver(screen.getByLabelText('second'));
    expect(document.activeElement).toBe(input);
    fireEvent.compositionEnd(input);
    expect(isComposing()).toBe(false);
    mouseOver(screen.getByLabelText('second'));
    expect(document.activeElement).toBe(input);
  });

  it('does not focus inputs when the device has no fine hover pointer', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    render(<Harness />);
    mouseOver(screen.getByLabelText('first'));
    expect(document.activeElement).not.toBe(screen.getByLabelText('first'));
  });

});
