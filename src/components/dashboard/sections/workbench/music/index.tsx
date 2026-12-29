'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AudioLines, Download, Pause, Play, Repeat2, SkipBack, X, PencilLine } from 'lucide-react';
import type { BoardTask } from '@/hooks/use-task-board';
import { fileUrl, type NodeFile } from '../../task-node-artifacts';
import { ReviewRoom } from '../shared/review-room';
import { musicTakes, playbackKey, takeTitle } from './music-takes';
import { clock } from '../shared/media';
import { musicLinks, musicMark } from './review';
import styles from '../shared/studio.module.css';
import css from './index.module.css';

import { MixControls } from './mix-controls';
import type { Span } from './mix-audio';
const label = (entry: NodeFile) => entry.file.name.split('/').pop() || entry.file.name;
const time = (s: number) => clock(s).slice(0, -2);
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));

function Brief({ draftRef }: { draftRef: React.RefObject<null | ((_text: string) => void)> }) {
  const [seconds, duration] = useState(60);
  const [song, vocals] = useState(false);
  const [idea, describe] = useState('');
  const [lyrics, write] = useState('');
  const [hint, notify] = useState('');
  const brief = '请用 HappyShrimp 2.0 制作约 ' + seconds + ' 秒的原创' + (song ? '歌曲' : '纯音乐，不要人声')
    + '。' + idea + (song && lyrics ? '\n歌词：\n' + lyrics : '') + '\n请把 MP3 和 WAV 存到任务产物。';
  return <div className={css.brief}>
    <h2>创作第一版</h2>
    <p>先把想法发给团队，首版音频交付后会出现在这里。</p>
    <div className={css.row}>
      <button aria-pressed={!song} onClick={() => vocals(false)}>纯音乐</button>
      <button aria-pressed={song} onClick={() => vocals(true)}>歌曲</button>
      <label>目标时长（秒） <input type="number" min="10" max="600" value={seconds || ''} onChange={e => duration(Number(e.target.value))} /></label>
    </div>
    <textarea aria-label="创作要求" placeholder="给清晨的城市短片配乐，开头只有钢琴，十秒后鼓点进入…" value={idea} onChange={e => describe(e.target.value)} />
    {song && <textarea aria-label="自定义歌词" value={lyrics} onChange={e => write(e.target.value)} placeholder="可选，粘贴歌词或由模型作词" />}
    <small>可填 10 至 600 秒，实际时长可能略有差异。</small>
    <div><button className={css.primary} disabled={!idea.trim() || !(seconds >= 10 && seconds <= 600)} onClick={async () => {
      if (draftRef.current) {
        draftRef.current(brief);
        notify('已填入任务群聊，请确认后发送。');
        document.querySelector('[data-review] textarea')?.scrollIntoView?.({ block: 'nearest' });
        return;
      }
      try { await navigator.clipboard.writeText(brief); notify('已复制，请粘贴到任务群聊确认发送。'); }
      catch { notify(brief); }
    }}>填入群聊草稿</button></div>
    <p role="status">{hint}</p>
  </div>;
}

export default function Music({ task, tracks: files, reviewers, roomId, onClose }: {
  task: BoardTask; tracks: NodeFile[]; reviewers: string[]; roomId?: string; onClose: () => void;
}) {
  const takes = musicTakes(files);
  const tracks = takes.map(take => take.preview);
  const [key, choose] = useState(() => tracks[0] && playbackKey(tracks[0]));
  const take = takes.find(item => playbackKey(item.preview) === key) ?? takes[0];
  const active = take?.preview;
  const url = active && fileUrl(active.task, active.file);
  const [loaded, load] = useState<{ url: string; src: string; peaks: number[]; buffer: AudioBuffer; duration: number }>();
  const [error, fail] = useState('');
  const [playing, play] = useState(false);
  const [loop, repeat] = useState(false);
  const [at, move] = useState(0);
  const [range, select] = useState<Span>();
  const [mark, annotate] = useState<Span & { key: string }>();
  const audio = useRef<HTMLAudioElement>(null);
  const drag = useRef<number | null>(null);
  const resume = useRef(false);
  const draftRef = useRef<null | ((_text: string) => void)>(null);
  const registerDraft = useCallback((fill: null | ((_text: string) => void)) => { draftRef.current = fill; }, []);
  const ready = loaded?.url === url ? loaded : undefined;
  const length = ready?.duration ?? 0;

  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    let src = '';
    async function read() {
      const response = await fetch(url, { signal: abort.signal, cache: 'no-store' });
      if (!response.ok) throw Error();
      const blob = await response.blob();
      const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
      if (abort.signal.aborted) return;
      const samples = buffer.getChannelData(0);
      const peaks = Array.from({ length: 240 }, (_, i) => {
        let peak = 0;
        for (let j = Math.floor(i * samples.length / 240); j < (i + 1) * samples.length / 240; j += 4)
          peak = Math.max(peak, Math.abs(samples[j]));
        return peak;
      });
      const maximum = Math.max(.001, ...peaks);
      const format = active?.file.name.split('.').pop()?.toLowerCase();
      const mime = format === 'mp3' ? 'audio/mpeg' : format === 'm4a' ? 'audio/mp4' : 'audio/' + format;
      src = URL.createObjectURL(blob.type.startsWith('audio/') ? blob : blob.slice(0, blob.size, mime));
      load({ url, src, buffer, peaks: peaks.map(n => n / maximum), duration: buffer.duration });
    }
    read().catch(() => { if (!abort.signal.aborted) fail(url); });
    return () => { abort.abort(); if (src) URL.revokeObjectURL(src); };
  }, [url, active?.file.name]);

  useEffect(() => {
    const player = audio.current;
    if (!player || !playing || !loop || !range) return;
    let frame: number;
    function tick() {
      if (player && range && !player.seeking && player.currentTime >= range.end)
        player.currentTime = range.seconds;
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, loop, range, ready]);

  function seek(value: number) {
    if (audio.current) audio.current.currentTime = clamp(value, length);
    move(clamp(value, length));
  }
  function change(item: NodeFile, span?: Span) {
    annotate(undefined);
    if (span) { select(span); repeat(true); }
    if (item.key === active.key) { if (span) seek(span.seconds); return; }
    resume.current = !!audio.current && !audio.current.paused;
    audio.current?.pause();
    if (span) move(span.seconds);
    fail('');
    load(undefined);
    choose(playbackKey(item));
  }
  function point(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return clamp((e.clientX - rect.left) / rect.width * length, length);
  }
  function update(span?: Span) {
    annotate(undefined);
    select(span);
    if (!span) repeat(false);
  }
  function start() {
    if (range && loop && (at < range.seconds || at >= range.end)) seek(range.seconds);
    void audio.current?.play().catch(() => fail(url));
  }
  const clear = () => annotate(undefined);
  const review = active ? {
    reviewers, clear, activityHost: null,
    recipient: task.kind === 'main' ? task.assignedTo : undefined,
    mark: musicMark({ active, label, mark: mark?.key === active.key ? mark : undefined }),
    renderLinks: (text: string) => musicLinks(text, {
      tracks, active, label,
      listen: (entry, seconds, end) => change(entry, { seconds, end }),
    }),
  } : { registerDraft, reviewers, activityHost: null, clear };
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal><Dialog.Content aria-describedby={undefined} className={styles.studio}>
      <header className={styles.bar}>
        <AudioLines size={23} color="var(--action-primary)" />
        <button onClick={onClose}>任务详情</button> / <strong>音乐制作</strong> /
        <Dialog.Title className={css.title}>{task.title}</Dialog.Title>
        <Dialog.Close aria-label="关闭音乐制作"><X size={18} /></Dialog.Close>
      </header>
      <div className={styles.workspace}>
        <div className={css.editor}>
          {!active ? <Brief draftRef={draftRef} /> : <>
            <div className={css.heading}><div><small>正在试听 · {active.file.kind === 'intermediate' ? '阶段预览' : '任务产物'}</small><h2>{takeTitle(active)}</h2></div>
              <div className={css.row}>{take.downloads.map(entry =>
                <a key={entry.key} href={fileUrl(entry.task, entry.file)} download={label(entry)}
                  aria-label={'下载 ' + label(entry)}><Download size={16} />{entry.file.name.split('.').pop()?.toUpperCase()}</a>)}</div></div>
            {error === url ? <p role="alert">无法试听此音频，请下载原文件或切换版本。</p> :
              !ready ? <p role="status">正在读取波形…</p> : <>
              <audio ref={audio} key={ready.src} src={ready.src} onLoadedMetadata={e => {
                const max = Math.min(length, e.currentTarget.duration);
                if (range && range.end > max) update(undefined);
                seek(at >= max ? 0 : at);
                if (resume.current) { resume.current = false; void e.currentTarget.play().catch(() => play(false)); }
              }} onPlay={() => play(true)} onPause={() => play(false)} onTimeUpdate={e => {
                const t = e.currentTarget.currentTime;
                if (loop && range && t >= range.end) {
                  seek(range.seconds);
                  if (e.currentTarget.ended) void e.currentTarget.play().catch(() => play(false));
                } else move(t);
              }} />
              <div className={css.ruler}>{Array.from({length: 6}, (_, i) => <span key={i}>{clock(i * length / 5, false)}</span>)}</div>
              <div className={css.wave} role="slider" tabIndex={0} aria-label="播放位置" aria-valuemin={0} aria-valuemax={length} aria-valuenow={at}
                onKeyDown={e => { if (['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); seek(at + (e.key === 'ArrowLeft' ? -1 : 1)); } }}
                onPointerDown={e => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const t = point(e);
                  const near = length * 12 / e.currentTarget.clientWidth;
                  drag.current = range && Math.abs(t - range.seconds) < near ? range.end :
                    range && Math.abs(t - range.end) < near ? range.seconds : t;
                }}
                onPointerMove={e => {
                  if (drag.current === null) return;
                  const t = point(e);
                  if (Math.abs(t - drag.current) > .05) update({ seconds: Math.min(t, drag.current), end: Math.max(t, drag.current) });
                }}
                onPointerCancel={() => { drag.current = null; }}
                onPointerUp={e => {
                  const t = point(e);
                  if (drag.current !== null && Math.abs(t - drag.current) > .05) {
                    const seconds = Math.min(t, drag.current);
                    update({ seconds, end: Math.max(t, drag.current) });
                    seek(seconds);
                  } else { seek(t); if (range && (t < range.seconds || t >= range.end)) repeat(false); }
                  drag.current = null;
                }}>
                {ready.peaks.map((peak, i) => <i key={i} style={{ height: (3 + peak * 79) + '%',
                  opacity: range && (i / 240 * length < range.seconds || i / 240 * length > range.end) ? .35 : 1 }} />)}
                {range && <div className={css.selection} style={{ left: range.seconds / length * 100 + '%', width: (range.end - range.seconds) / length * 100 + '%' }} />}
                <div className={css.cursor} style={{ left: at / length * 100 + '%' }} />
              </div>
              <div className={css.row}>
                <button aria-label="回到开头" onClick={() => seek(range?.seconds ?? 0)}><SkipBack size={17} /></button>
                <button className={css.play} aria-label={playing ? '暂停' : '播放'} onClick={() => playing ? audio.current?.pause() : start()}>
                  {playing ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}</button>
                <b>{time(at)} <small>/ {time(length)}</small></b>
                <button disabled={!range} aria-pressed={loop} onClick={() => { repeat(!loop); if (!loop && range) seek(range.seconds); }}><Repeat2 size={17} />循环选段</button>
              </div>
              <div className={css.tools}>
                {range ? <>
                  <b>{time(range.seconds)} – {time(range.end)}</b>
                  <small>共 {(range.end - range.seconds).toFixed(1)} 秒</small>
                  <button onClick={() => update(undefined)}>取消选段</button>
                </> : <small>点击定位，拖动波形选段，或从当前位置开始。</small>}
                <button className={css.primary} onClick={() => {
                  if (!range) { const seconds = at >= length - .1 ? 0 : at; update({ seconds, end: Math.min(length, seconds + 10) }); }
                  else {
                    annotate({ ...range, key: active.key });
                    document.querySelector<HTMLTextAreaElement>('[data-review] textarea')?.focus();
                  }
                }}><PencilLine size={15} />{range ? '修改这段' : '选取 10 秒'}</button>
              </div>
              <MixControls key={ready.src} audio={audio} buffer={ready.buffer} name={label(active)} span={range}
                listen={() => {
                  if (!range) return;
                  const player = audio.current;
                  if (!player) return;
                  repeat(true);
                  if (player.paused || player.currentTime < range.seconds || player.currentTime >= range.end) seek(range.seconds);
                  void player.play().catch(() => play(false));
                }} />
              {mark?.key === active.key && <p role="status">已附上版本和选段。在群聊中说明要改什么、保留什么，确认后发送。</p>}
            </>}
            <h3 aria-live="polite">试听版本 · {tracks.length} <small>切换时保留播放位置</small></h3>
            {tracks.map((entry, i) => <button key={entry.key} className={css.take} aria-pressed={active.key === entry.key}
              onClick={() => change(entry)}>
              <span>{String(i + 1).padStart(2, '0')}</span><div><strong>{takeTitle(entry)} · {entry.file.kind === 'intermediate' ? '试听稿' : '任务产物'}</strong>
                <small>{entry.task.title} · {label(entry)}</small></div>
              {active.key === entry.key ? <AudioLines size={20} /> : <span>切换试听</span>}
            </button>)}
          </>}
        </div>
        <ReviewRoom task={task} roomId={roomId} review={review} focus="音乐工作台" />
      </div>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
