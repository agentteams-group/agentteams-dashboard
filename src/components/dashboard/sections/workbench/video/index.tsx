'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { isDraft, liveDraft, useLivePosition } from '../shared/live-preview';
import { ReviewRoom, WaitingPreview } from '../shared/review-room';
import { AlertTriangle, Play, Pause } from 'lucide-react';
import type { BoardTask } from '@/hooks/use-task-board';
import { Button } from '@/components/ui/button';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { requestJson } from '@/lib/api-base';
import { clock } from '../shared/media';
import { clipShotId, readShots, storyboardShots, segments, type Position, type Shot } from './video-review-model';
import { videoLinks, videoMark } from './review';
import styles from '../shared/studio.module.css';
import css from './index.module.css';
import { fileUrl, type NodeFile } from '../../task-node-artifacts';

// The task file proxy returns a full response without byte ranges. A local
// object URL lets browsers seek reliably even after switching versions.
function useVideoSource(url: string | undefined, webm: boolean) {
  const [result, setResult] = useState<{ url: string; src?: string }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let src: string | undefined;
    fetch(url, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Video unavailable');
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      src = URL.createObjectURL(blob.type === 'application/octet-stream'
        ? blob.slice(0, blob.size, webm ? 'video/webm' : 'video/mp4') : blob);
      setResult({ url, src });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ url });
    });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [url, webm]);
  return result?.url === url ? result : undefined;
}

function useFrames(src: string | undefined, shots: Shot[]) {
  const [result, setResult] = useState<{ src: string; frames: string[] }>();
  useEffect(() => {
    if (!src || !shots.length) return;
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 135;
    video.muted = true;
    const frames: string[] = [];
    const capture = () => {
      const shot = shots[frames.length];
      video.currentTime = (shot.start + shot.end) / 2;
    };
    video.onloadedmetadata = capture;
    video.onseeked = () => {
      const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const width = video.videoWidth * scale;
      const height = video.videoHeight * scale;
      canvas.getContext('2d')?.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      frames.push(canvas.toDataURL('image/jpeg', 0.8));
      setResult({ src, frames: [...frames] });
      if (frames.length < shots.length) capture();
    };
    video.src = src;
    return () => {
      video.onloadedmetadata = video.onseeked = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [src, shots]);
  return result?.src === src ? result?.frames ?? [] : [];
}

export default function VideoReview({ task, reviewers, locators, videos, roomId, storyboard, onClose }: {
  task: BoardTask;
  reviewers: string[];
  locators: NodeFile[];
  videos: NodeFile[];
  roomId?: string;
  storyboard?: NodeFile;
  onClose: () => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [selection, setSelection] = useState<{ entry?: NodeFile; start: number; mark?: Position }>({ start: 0 });
  const selected = selection.entry ?? videos.at(0);
  const [follow, setFollow] = useState(true);
  const [activityHost, setActivityHost] = useState<HTMLDivElement | null>(null);
  const [confirmed, setConfirmed] = useState<string>();
  const [layout, setLayout] = useState('list');
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [failed, setFailed] = useState(false);
  const draft = liveDraft(videos, selected);
  const target = follow && !selection.mark ? draft : undefined;
  const position = useLivePosition(target, locators);
  const active = target ?? videos.find(entry => entry.key === selected?.key) ?? selected;
  const mark = selected?.key === active?.key ? selection.mark : undefined;
  // When the execution finishes, keep the last draft instead of reopening the first.
  if (target && selection.entry?.key !== target.key) setSelection({ entry: target, start: elapsed });
  const seconds = position?.seconds;
  const end = position?.endSeconds;
  const range = seconds !== undefined && end !== undefined && end <= duration
    ? { start: seconds, end } : undefined;
  useEffect(() => {
    const video = player.current;
    if (video && seconds !== undefined && seconds < video.duration) video.currentTime = seconds;
  }, [seconds, active?.key]);
  const allowed = active && (!active.file.sensitive || confirmed === active.key);
  const source = useVideoSource(allowed ? fileUrl(active.task, active.file) : undefined, /\.webm$/i.test(active?.file.name ?? ''));
  const url = storyboard && fileUrl(storyboard.task, storyboard.file, true);
  const { data } = useQuery({
    queryKey: ['task-file-text', url],
    queryFn: ({ signal }) => requestJson<{ text: string; sensitive?: boolean }>(url!, signal),
    enabled: !!url,
    retry: false,
  });
  const script = data?.sensitive ? '' : data?.text || '';
  const plan = useMemo(() => storyboardShots(script), [script]);
  const clip = active && plan.find(shot => shot.id === clipShotId(active.file.name));
  const showPlan = !active || !!clip;
  const scenes = useMemo(() => readShots(script, duration), [script, duration]);
  const shots = useMemo(() => scenes.length ? scenes : segments(duration), [scenes, duration]);
  const frames = useFrames(source?.src, shots);
  const current = shots.find(s => elapsed < s.end) ?? shots.at(-1);
  const versions = videos.filter(entry => entry.file.name === active?.file.name);
  const other = active && versions.length > 1 ? versions[(versions.indexOf(active) + 1) % versions.length] : undefined;
  const label = (entry: NodeFile) => {
    if (isDraft(entry)) return '草稿 · ' + entry.file.name.slice(8) + ' · ' + entry.file.version.slice(0, 7);
    const number = videos.filter(item => item.file.name === entry.file.name).indexOf(entry);
    const name = number === 0 ? '初剪' : '修订版 ' + number;
    return (videos.some(item => item !== entry && item.file.name === entry.file.name) ? name : entry.file.name.split('/').pop())
      + ' · ' + entry.file.version?.slice(0, 7);
  };

  function select(entry: NodeFile, start: number, point?: Position) {
    const video = player.current;
    video?.pause();
    if (active?.key === entry.key && video && video.readyState) {
      video.currentTime = Math.min(start, video.duration);
    } else {
      setDuration(0);
      setPlaying(false);
      setFailed(false);
    }
    setElapsed(start);
    setFollow(false);
    setSelection({ entry, start, mark: point });
  }

  function annotate(x?: number, y?: number) {
    const seconds = player.current?.currentTime;
    if (active && seconds !== undefined && duration) select(active, seconds, { seconds, x, y });
  }

  const clear = () => setSelection(previous => ({ ...previous, mark: undefined }));
  const review = active ? {
    reviewers, activityHost,
    recipient: task.kind === 'main' ? task.assignedTo : undefined,
    clear,
    mark: videoMark({ active, mark, label, shots }),
    renderLinks: (text: string) => videoLinks(text, {
      videos, active, frames, shots, label,
      jump(entry, point) {
        select(entry, point.seconds, point);
        player.current?.scrollIntoView?.({ block: 'nearest' });
      },
    }),
  } : { reviewers, activityHost, clear };
  const planned = showPlan && plan.map(shot => {
    const entry = shot === clip ? active : videos.find(item => clipShotId(item.file.name) === shot.id);
    return <button type="button" key={shot.id} className={css.planned} disabled={!entry}
      aria-pressed={shot === clip} onClick={() => entry && select(entry, 0)}>
      <b>{shot.id}　{shot.title}</b>
      <small>{clock(shot.start, false)} – {clock(shot.end, false)} · {entry ? '已发布' : '待发布'}</small>
    </button>;
  });
  const thumbs = active && shots.map((shot, i) => <button type="button" key={shot.id} aria-pressed={current === shot}
    onClick={() => select(active, shot.start)} className={css.shot} title={shot.title}>
    <span className={css.thumb} style={{ backgroundImage: frames[i] ? 'url(' + frames[i] + ')' : undefined }} />
    <span><b>{shot.title}</b><small>{scenes.length ? shot.id + '　' : ''}{clock(shot.start, false)}</small></span>
  </button>);

  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Content aria-describedby={undefined} className={styles.studio}>
        <header className={styles.bar}>
          <div>
            <span className={styles.logo} style={{ backgroundImage: 'url(' + (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/agentteams-logo.svg)' }} />
            <button type="button" onClick={onClose}>任务详情</button><small>/　 短剧审片　 /</small>
            <Dialog.Title title={task.title}>{task.title}</Dialog.Title>
          </div>
          <nav aria-label="审片布局">
            {!active ? <button type="button" aria-pressed>分镜审片</button> : Object.entries({ list: '分镜审片', timeline: '时间线', focus: '画面批注' }).map(([key, name]) =>
              <button key={key} type="button" aria-pressed={layout === key} onClick={() => setLayout(key)}>{name}</button>)}
          </nav>
          <small>任务协作 · 消息发送至原房间</small>
        </header>
        <div className={styles.workspace + ' ' + css.workspace} data-layout={layout}>
          {layout === 'list' && <aside className={styles.scenes}>
            <div className={styles.row}><b>{showPlan || scenes.length ? '分镜列表' : '时间片段'}</b>
              {showPlan ? !!plan.length && <small>{plan.length} 镜 · 计划 {plan[plan.length - 1].end} 秒</small>
                : !!shots.length && <small>{shots.length} {scenes.length ? '镜' : '段'} · {+duration.toFixed(1)} 秒</small>}
            </div>
            {!active && !plan.length ? <small className={styles.pendingList}>暂无分镜</small>
              : <div className={css.collection}>{showPlan ? planned : thumbs}</div>}
          </aside>}
          <section className={styles.preview}>
            {!active ? <WaitingPreview host={setActivityHost} /> : <>
            <div className={styles.row}>
              <b>{clip ? clip.id + '　' + clip.title : (scenes.length ? current?.id + '　' : '') + (current?.title || '视频预览')}</b>
              {draft && <button type="button" className={styles.compare} disabled={!!mark}
                onClick={() => {
                  select(follow ? active : draft, elapsed);
                  setFollow(!follow);
                }}>{follow ? '跟随更新中' : '跟随最新稿'}</button>}
              {other && <button type="button" className={styles.compare} onClick={() => select(other, player.current?.currentTime ?? 0)}>{other === versions[0] ? '对照初剪' : '对照修订版'}</button>}
              <select aria-label="视频产物及版本" value={active.key} title={label(active)}
                onChange={event => select(videos[event.target.selectedIndex], player.current?.currentTime ?? 0)}>
                {videos.map(entry => <option key={entry.key} value={entry.key}>{label(entry)} · {entry.task.title}</option>)}
                {!videos.some(entry => entry.key === active.key) && <option value={active.key} disabled>{label(active)}</option>}
              </select>
            </div>
            {!allowed ? <div className="space-y-3 p-5 text-sm">
              <AlertTriangle className="size-4" />可能含有敏感信息，请确认后查看。
              <Button size="sm" onClick={() => setConfirmed(active.key)}>确认查看</Button>
            </div> : <>
              <div className={styles.stage}>
                <div ref={setActivityHost} className={styles.activityHost} />
                <div className={css.screen}>
                  <video ref={player} key={active.key} src={source?.src} muted playsInline preload="metadata"
                    aria-label={active.file.name}
                    onLoadedMetadata={event => {
                      const video = event.currentTarget;
                      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
                      setPlaying(false);
                      setFailed(false);
                      if (Number.isFinite(video.duration)) {
                        const at = seconds !== undefined && seconds < video.duration ? seconds : target ? elapsed : selection.start;
                        video.currentTime = Math.min(at, video.duration);
                      }
                    }}
                    onError={() => setFailed(true)}
                    onTimeUpdate={event => setElapsed(event.currentTarget.currentTime)}
                    onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                    onClick={event => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      annotate(Math.round(100 * (event.clientX - rect.left) / rect.width),
                        Math.round(100 * (event.clientY - rect.top) / rect.height));
                    }} />
                  {mark?.x !== undefined && Math.abs(elapsed - mark.seconds) < 0.1 &&
                    <span className={css.pin} style={{ left: mark.x + '%', top: mark.y + '%' }} />}
                </div>
                {!source && <p role="status">正在加载视频…</p>}
                {(failed || (source && !source.src)) && <p role="alert">此视频无法播放，请检查文件或选择其他版本。</p>}
              </div>
              <div className={css.controls}>
                <button type="button" aria-label={playing ? '暂停' : '播放'} disabled={!duration || failed}
                  onClick={() => playing ? player.current?.pause() : void player.current?.play().catch(() => setFailed(true))}>
                  {playing ? <Pause size={13} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}
                </button>
                {clock(elapsed)}
                <div className={css.seek}>
                {range && <span aria-hidden className={css.interval}
                  style={{ left: range.start / duration * 100 + '%', width: (range.end - range.start) / duration * 100 + '%' }} />}
                <input type="range" aria-label="视频时间线" min={0} max={duration} step="0.001" value={elapsed}
                  onChange={event => select(active, event.target.valueAsNumber)}
                  style={{ background: `linear-gradient(to right,var(--action-primary) ${duration ? elapsed / duration * 100 : 0}%,var(--border) 0) center / 100% 2px no-repeat` }} />
                </div>
                {clock(duration, false)}
                <button type="button" disabled={!duration || failed} onClick={() => annotate()}>＋ 批注</button>
              </div>
              {layout === 'timeline' && <div className={css.strip}>{thumbs}</div>}
              <small className={css.tip}>
                {range && <strong>本次更新　{clock(range.start)} – {clock(range.end)}　</strong>}
                静音预览　点击画面标记位置
              </small>
            </>}
            </>}
          </section>
          <ReviewRoom task={task} roomId={roomId} review={review} focus={'视频 ' + clock(elapsed, false)} />
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
