import type { NodeFile } from '../../task-node-artifacts';
import type { ReviewSource } from '../shared/review-context';
import { reference } from '../shared/media';

type Source = ReviewSource & {
  decks: NodeFile[];
  go: (_entry: NodeFile, _page: number) => void;
};

export function pptMark(review: ReviewSource & {
  mark?: { page: number };
}) {
  const { active, mark, label } = review;
  return mark && {
    position: mark,
    file: label(active),
    caption: '第 ' + mark.page + ' 页',
    request: '【审稿 第' + mark.page + '页 · ' + reference(active) + '】 请安排返工：',
  };
}

export function pptLinks(text: string, review: Source) {
  const match = text.match(/【审稿 第([1-9]\d{0,3})页 · ([^】\n]+)】/);
  const matches = match && review.decks.filter(file => reference(file) === match[2]);
  if (!match || matches?.length !== 1) return null;
  return <button type="button" className="rounded-md bg-muted px-2 py-1.5 text-xs"
    onClick={() => review.go(matches[0], Number(match[1]))}>回看第 {match[1]} 页 · {review.label(matches[0])}</button>;
}
