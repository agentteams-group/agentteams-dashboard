import { it, vi, expect, afterEach } from 'vitest';
import { LiveDictation } from './dictation';

afterEach(() => { vi.useRealTimers(); });

it('keeps a confirmed prefix on timeout even for an unresponsive service', async () => {
  vi.useFakeTimers();
  const live = new LiveDictation(async text => text === '皮啊' ? 'PR' : new Promise<string>(() => {}));
  expect(await live.tick('皮啊')).toBe('PR');
  const tail = '测试'.repeat(26);
  const result = live.finish('皮啊' + tail);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await result).toBe('PR' + tail);
});

it('reuses the in-flight request and ignores stale segments on revision', async () => {
  const correct = vi.fn(async (text: string) => text.replace('皮啊', 'PR'));
  const live = new LiveDictation(correct);
  void live.tick('提交皮啊');
  expect(await live.finish('提交皮啊并测试')).toBe('提交PR并测试');
  expect(correct.mock.calls.map(([text]) => text)).toEqual(['提交皮啊', '并测试']);
  expect(live.preview('打开文档')).toBe('打开文档');
});

it('preserves separators and the original tail on error', async () => {
  const live = new LiveDictation(async text => {
    if (text.includes('失败')) throw new Error();
    return text.replace('皮啊', 'PR');
  });
  const text = '皮啊' + '文'.repeat(238) + ' 失败';
  expect(await live.finish(text)).toBe(text.replace('皮啊', 'PR'));
});

it('keeps incomplete spoken terms for the next update', async () => {
  const live = new LiveDictation(async text => text.replace('皮啊', 'PR'));
  expect(await live.tick('提交皮')).toBe('提交皮');
  expect(await live.finish('提交皮啊')).toBe('提交PR');
});
