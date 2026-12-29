export type Span = { seconds: number; end: number };

// Short ramps keep the cut points quiet, including on very short selections.
export function envelope({ seconds, end }: Span, percent: number) {
  const ramp = Math.min(.012, (end - seconds) / 3);
  return [[seconds, 1], [seconds + ramp, percent / 100], [end - ramp, percent / 100], [end, 1]];
}

export function schedule(param: AudioParam, now: number, offset: number, span: Span, percent: number) {
  param.cancelScheduledValues(now);
  let last = 1;
  let previous = 0;
  for (const [at, value] of envelope(span, percent)) {
    if (at > offset) {
      if (previous <= offset) {
        const current = last + (value - last) * (offset - previous) / (at - previous);
        param.setValueAtTime(current, now);
      }
      param.linearRampToValueAtTime(value, now + at - offset);
    }
    previous = at;
    last = value;
  }
  if (offset >= span.end) param.setValueAtTime(1, now);
}

export function mixWav(buffer: AudioBuffer, span: Span, percent: number) {
  const { length, sampleRate, numberOfChannels: count } = buffer;
  const channels = Array.from({ length: count }, (_, i) => buffer.getChannelData(i));
  const size = length * count * 2;
  const data = new DataView(new ArrayBuffer(44 + size));
  const text = (pos: number, s: string) => [...s].forEach((c, i) => data.setUint8(pos + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  data.setUint32(4, size + 36, true);
  text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, count, true);
  data.setUint32(24, sampleRate, true);
  data.setUint32(28, sampleRate * count * 2, true);
  data.setUint16(32, count * 2, true);
  data.setUint16(34, 16, true);
  text(36, 'data');
  data.setUint32(40, size, true);
  const points = envelope(span, percent);
  let segment = 0;
  let pos = 44;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    while (segment < 3 && t >= points[segment + 1][0]) segment++;
    let gain = 1;
    if (t >= span.seconds && segment < 3) {
      const a = points[segment], b = points[segment + 1];
      gain = a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
    }
    for (let c = 0; c < count; c++) {
      data.setInt16(pos, Math.round(Math.min(1, Math.max(-1, channels[c][i] * gain)) * 32767), true);
      pos += 2;
    }
  }
  return data.buffer;
}
