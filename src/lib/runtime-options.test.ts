import { describe, expect, it } from 'vitest';
import {
  CREATABLE_MANAGER_RUNTIMES,
  CREATABLE_WORKER_RUNTIMES,
  isLegacyCopaw,
  isLegacyRuntime,
  rejectCopawCreate,
} from './runtime-options';

describe('runtime options', () => {
  it('does not offer copaw when creating a worker', () => {
    expect(CREATABLE_WORKER_RUNTIMES.map((item) => item.value)).toEqual([
      'codex', 'qwenpaw', 'claudecode', 'qwenpaw-chatgpt', 'deepseek-harness-chatgpt', 'qoder-subscription', 'codex-chatgpt', 'antigravity', 'hermes', 'deepseek-harness', 'openhuman', 'openclaw',
    ]);
  });

  it('offers the released DeepSeek Harness under its plain Worker label', () => {
    expect(CREATABLE_WORKER_RUNTIMES.find(({ value }) => value === 'deepseek-harness'))
      .toEqual({ value: 'deepseek-harness', label: 'DeepSeek Harness' });
  });

  it('does not offer copaw when creating a manager', () => {
    expect(CREATABLE_MANAGER_RUNTIMES.map((item) => item.value)).toEqual(['qwenpaw', 'deepseek-harness', 'codex', 'hermes', 'claudecode', 'codex-chatgpt', 'antigravity']);
  });

  it('recognises leftover copaw instances as legacy', () => {
    expect(isLegacyCopaw('copaw')).toBe(true);
    expect(isLegacyCopaw('qwenpaw')).toBe(false);
    expect(isLegacyRuntime('openhuman')).toBe(false);
    expect(isLegacyRuntime('codex')).toBe(false);
    expect(isLegacyRuntime('openclaw')).toBe(false);
  });

  it('rejects copaw on create/apply paths', () => {
    expect(rejectCopawCreate('copaw')).toMatch(/停止新建/);
    expect(rejectCopawCreate('qwenpaw')).toBeNull();
  });
});
