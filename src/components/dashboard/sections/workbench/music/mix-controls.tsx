import { useEffect, useRef, useState, type RefObject } from 'react';
import { Download } from 'lucide-react';
import { mixWav, schedule, type Span } from './mix-audio';
import css from './index.module.css';

export function MixControls({ audio, buffer, name, span, listen }: {
  audio: RefObject<HTMLAudioElement | null>; buffer: AudioBuffer; name: string;
  span?: Span; listen: () => void;
}) {
  const graph = useRef<GainNode | null>(null);
  const [level, setLevel] = useState(40);
  const [enabled, enable] = useState<Span>();
  const [error, fail] = useState('');
  const applied = !!span && enabled === span;
  useEffect(() => () => {
    if (graph.current) void (graph.current.context as AudioContext).close();
  }, []);

  useEffect(() => {
    const node = graph.current;
    const player = audio.current;
    if (!node || !player) return;
    function sync() {
      if (!node || !player) return;
      const now = node.context.currentTime;
      if (applied && span) schedule(node.gain, now, player.currentTime, span, level);
      else {
        node.gain.cancelScheduledValues(now);
        node.gain.setValueAtTime(1, now);
      }
    }
    sync();
    player.addEventListener('playing', sync);
    player.addEventListener('seeked', sync);
    return () => {
      player.removeEventListener('playing', sync);
      player.removeEventListener('seeked', sync);
    };
  }, [audio, applied, span, level]);

  function preview() {
    if (!audio.current) return;
    try {
      if (!graph.current) {
        const ctx = new AudioContext();
        const gain = ctx.createGain();
        ctx.createMediaElementSource(audio.current).connect(gain).connect(ctx.destination);
        graph.current = gain;
      }
      void (graph.current.context as AudioContext).resume().catch(() => fail('请允许浏览器播放音频。'));
      enable(span);
      listen();
    } catch { fail('当前浏览器无法试调，仍可导出 WAV。'); }
  }

  if (!span) return null;
  return <div className={css.mix}>
    <div className={css.row}>
      <label>选段音量 <input type="range" min="0" max="100" value={level} onChange={e => setLevel(+e.target.value)} />
        <b>{level}%</b></label>
      <button aria-pressed={!applied} onClick={() => { enable(undefined); listen(); }}>A 原声</button>
      <button aria-pressed={applied} onClick={preview}>B 试调</button>
      <button onClick={() => {
        try {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([mixWav(buffer, span, level)], { type: 'audio/wav' }));
          a.download = name.replace(/\.[^.]+$/, '') + '-mix-' + level + '.wav';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        } catch { fail('导出失败，请检查浏览器可用内存。'); }
      }}><Download size={15} />导出 B 版 WAV</button>
    </div>
    <small role="status">{error || '仅在本机试调，导出完整音轨。原文件和群聊不受影响。'}</small>
  </div>;
}
