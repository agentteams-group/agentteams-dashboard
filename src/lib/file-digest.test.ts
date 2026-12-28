// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { fileDigest } from './file-digest';
import { digest } from './artifact-library';

afterEach(() => vi.unstubAllGlobals());

it.each([true, false])('keeps IDs and conditional checksums identical with Web Crypto available = %s', async available => {
  if (!available) vi.stubGlobal('crypto', {});
  const data = new Uint8Array(1024 * 1024 + 1);
  data[data.length - 1] = 71;
  for (const input of [data, new Uint8Array()]) {
    expect(await fileDigest(new Blob([input]))).toBe(createHash('sha256').update(input).digest('hex'));
  }
  expect(await digest('资料', '文件')).toBe(createHash('sha256').update('资料\0文件').digest('hex'));
});
