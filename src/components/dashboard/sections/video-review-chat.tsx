'use client';

import { createContext, useContext } from 'react';
import type { NodeFile } from './task-node-artifacts';
import { clock, parseAnnotation, reference, type Position, type Shot } from './video-review-model';

type Review = {
  reviewers: string[];
  activityHost: HTMLElement | null;
  active: NodeFile;
  recipient?: string;
  label: (_entry: NodeFile) => string;
  clear: () => void;
} & ({
  kind: 'slides';
  decks: NodeFile[];
  mark?: { page: number };
  go: (_entry: NodeFile, _page: number) => void;
} | {
  kind: 'music';
  mark?: { seconds: number; end: number };
  tracks: NodeFile[];
  listen: (_entry: NodeFile, _start: number, _end: number) => void;
} | {
  kind: 'video';
  videos: NodeFile[];
  mark?: Position;
  shots: Shot[];
  frames: string[];
  jump: (_entry: NodeFile, _position: Position) => void;
});

type WaitingReview = Pick<Review, 'reviewers' | 'activityHost' | 'clear'> & {
  kind: 'waiting';
  registerDraft?: (_fill: null | ((_text: string) => void)) => void;
  mark?: undefined;
  recipient?: undefined;
};

export const VideoReviewContext = createContext<Review | WaitingReview | null>(null);

export function ReviewLinks({ text }: { text: string }) {
  const review = useContext(VideoReviewContext);
  if (!review || review.kind === 'waiting' || !text) return null;
  if (review.kind === 'music') {
    const match = text.match(/【改歌 (\d+):([0-5]\d\.\d{3})–(\d+):([0-5]\d\.\d{3}) · ([^】\n]+)】/);
    if (!match) return null;
    const found = review.tracks.filter(item => reference(item) === match[5]);
    const start = Number(match[1]) * 60 + Number(match[2]);
    const end = Number(match[3]) * 60 + Number(match[4]);
    if (found.length !== 1 || !(end > start && Number.isFinite(end))) return null;
    return <button type="button" className="rounded-md bg-muted px-2 py-1.5 text-xs"
      onClick={() => review.listen(found[0], start, end)}>回听 {clock(start, false)}–{clock(end, false)} · {review.label(found[0])}</button>;
  }
  if (review.kind === 'slides') {
    const match = text.match(/【审稿 第([1-9]\d{0,3})页 · ([^】\n]+)】/);
    const matches = match && review.decks.filter(file => reference(file) === match[2]);
    if (!match || matches?.length !== 1) return null;
    return <button type="button" className="rounded-md bg-muted px-2 py-1.5 text-xs"
      onClick={() => review.go(matches[0], Number(match[1]))}>回看第 {match[1]} 页 · {review.label(matches[0])}</button>;
  }
  const { videos, active, jump, shots, frames, label } = review;
  const link = parseAnnotation(text, videos);
  const indices = link ? [shots.findIndex(s => link.position.seconds >= s.start && link.position.seconds < s.end)]
    : shots.flatMap((s, i) => /^S\d+$/.test(s.id) && new RegExp('\\b' + s.id + '\\b', 'i').test(text) ? [i] : []);
  if (!indices.length || indices.length > 2) return null;
  return <div className="flex w-full flex-wrap gap-1.5">
    {indices.map(i => {
      const s = shots[i];
      const spot = link?.position ?? { seconds: (s.start + s.end) / 2 };
      return <button key={i} type="button" className="flex items-center gap-1.5 rounded-md bg-muted px-2 py-1.5 text-xs"
        title={link ? '回看批注' : '按镜号定位当前视频的镜头中点'}
        onClick={() => jump(link?.entry ?? active, spot)}>
        {frames[i] && (!link || link.entry.key === active.key) &&
          <span className="h-5 w-9 rounded bg-cover bg-center" style={{ backgroundImage: 'url(' + frames[i] + ')' }} />}
        {link ? label(link.entry) : s.id} · {clock(spot.seconds)}
      </button>;
    })}
  </div>;
}
