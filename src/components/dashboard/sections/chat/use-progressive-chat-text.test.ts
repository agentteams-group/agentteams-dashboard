import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProgressiveChatText } from './use-progressive-chat-text';

describe('progressive chat text', () => {
  afterEach(() => vi.useRealTimers());

  it('paces each received batch without replaying the text already visible', () => {
    vi.useFakeTimers();
    const first = '甲'.repeat(110);
    const second = '乙'.repeat(110);
    const { result, rerender } = renderHook(({ text }) => useProgressiveChatText(text, true, true), {
      initialProps: { text: first },
    });
    act(() => vi.advanceTimersByTime(32));
    expect(result.current.length).toBeGreaterThan(0);
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.length).toBeLessThan(first.length);
    act(() => vi.advanceTimersByTime(68));
    expect(result.current).toBe(first);
    rerender({ text: first + second });
    expect(result.current).toBe(first);
    act(() => vi.advanceTimersByTime(750));
    expect(result.current.length).toBeGreaterThan(first.length + 45);
    expect(result.current.length).toBeLessThan(first.length + 65);
    act(() => vi.advanceTimersByTime(750));
    expect(result.current).toBe(first + second);
  });

  it('continues from the visible prefix if another batch arrives early', () => {
    vi.useFakeTimers();
    const first = '甲'.repeat(150);
    const { result, rerender } = renderHook(({ text }) => useProgressiveChatText(text, true, true), {
      initialProps: { text: first },
    });
    act(() => vi.advanceTimersByTime(240));
    const shown = result.current;
    const next = first + '乙'.repeat(500);
    rerender({ text: next });
    expect(result.current).toBe(shown);
    act(() => vi.advanceTimersByTime(32));
    expect(result.current.length).toBeGreaterThan(shown.length);
    act(() => vi.advanceTimersByTime(1468));
    expect(result.current).toBe(next);
  });

  it('shows loaded history immediately', () => {
    const text = '已经完成的回复。';
    const { result } = renderHook(() => useProgressiveChatText(text, false, true));
    expect(result.current).toBe(text);
  });
});
