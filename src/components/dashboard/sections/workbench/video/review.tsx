import type { NodeFile } from '../../task-node-artifacts';
import type { ReviewSource } from '../shared/review-context';
import { clock } from '../shared/media';
import { annotation, parseAnnotation, type Position, type Shot } from './video-review-model';

type Source = ReviewSource & {
  videos: NodeFile[];
  shots: Shot[];
  frames: string[];
  jump: (_entry: NodeFile, _position: Position) => void;
};

export function videoMark(review: ReviewSource & {
  shots: Shot[];
  mark?: Position;
}) {
  const { active, mark, label } = review;
  const shot = mark && review.shots.find(s => mark.seconds >= s.start && mark.seconds < s.end);
  return mark && {
    position: mark,
    file: label(active),
    caption: clock(mark.seconds) + (shot ? ' · ' + shot.id : ''),
    request: annotation(active, mark) + ' 请安排返工' + (shot ? '（' + shot.id + ' ' + shot.title + '）' : '') + '：',
  };
}

export function videoLinks(text: string, review: Source) {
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
