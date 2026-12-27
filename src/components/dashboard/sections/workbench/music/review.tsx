import type { NodeFile } from '../../task-node-artifacts';
import type { ReviewSource } from '../shared/review-context';
import { clock, reference } from '../shared/media';

type Source = ReviewSource & {
  tracks: NodeFile[];
  listen: (_entry: NodeFile, _start: number, _end: number) => void;
};

export function musicMark(review: ReviewSource & {
  mark?: { seconds: number; end: number };
}) {
  const { active, mark, label } = review;
  return mark && {
    position: mark,
    file: label(active),
    caption: clock(mark.seconds) + '–' + clock(mark.end),
    request: '【改歌 ' + clock(mark.seconds) + '–' + clock(mark.end) + ' · ' + reference(active) + '】 请用 HappyShrimp 2.0 只修改该段，尽量保留其余部分，另存新版本：',
  };
}

export function musicLinks(text: string, review: Source) {
  const match = text.match(/【改歌 (\d+):([0-5]\d\.\d{3})–(\d+):([0-5]\d\.\d{3}) · ([^】\n]+)】/);
  if (!match) return null;
  const found = review.tracks.filter(item => reference(item) === match[5]);
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = Number(match[3]) * 60 + Number(match[4]);
  if (found.length !== 1 || !(end > start && Number.isFinite(end))) return null;
  return <button type="button" className="rounded-md bg-muted px-2 py-1.5 text-xs"
    onClick={() => review.listen(found[0], start, end)}>回听 {clock(start, false)}–{clock(end, false)} · {review.label(found[0])}</button>;
}
