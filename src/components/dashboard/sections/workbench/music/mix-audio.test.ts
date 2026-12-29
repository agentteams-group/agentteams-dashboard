import { expect, it, vi } from 'vitest';
import { mixWav, schedule } from './mix-audio';

const span = { seconds: .1, end: .3 };
it('exports the full stereo mix with smooth boundaries and unchanged surroundings', () => {
  const buffer = { length: 400, sampleRate: 1000, numberOfChannels: 2,
    getChannelData: (i: number) => new Float32Array(400).fill(i ? -1 : 1) } as AudioBuffer;
  const wav = new DataView(mixWav(buffer, span, 25));
  expect(wav.getUint32(40, true)).toBe(1600);
  expect(wav.getUint16(22, true)).toBe(2);
  const read = (i: number) => wav.getInt16(44 + 4 * i, true);
  expect([0, 100, 106, 200, 294, 300, 399].map(read)).toEqual([32767, 32767, 20479, 8192, 20479, 32767, 32767]);
  expect(wav.getInt16(46 + 800, true)).toBe(-8192);
});

it('reschedules from the playhead on seek and restores original level after the range', () => {
  const gain = { cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() } as unknown as AudioParam;
  schedule(gain, 5, .2, span, 40);
  expect(gain.setValueAtTime).toHaveBeenCalledWith(.4, 5);
  expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 5.1);
  schedule(gain, 6, .4, span, 40);
  expect(gain.setValueAtTime).toHaveBeenLastCalledWith(1, 6);
});
