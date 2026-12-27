'use client';

import { createPortal } from 'react-dom';
import { useEffect, useRef, useCallback, useState, type SetStateAction } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import type { BoardTask } from '@/hooks/use-task-board';
import { DocumentPreview } from '../../../document-preview';
import { fileUrl, type NodeFile } from '../../task-node-artifacts';
import { liveDraft, useLivePosition, type EditRegion } from '../shared/live-preview';
import { ReviewRoom, WaitingPreview } from '../shared/review-room';
import { pptLinks, pptMark } from './review';
import styles from '../shared/studio.module.css';
import css from './index.module.css';

// Attach to the rendered slide so the viewer handles zoom, letterboxing and resize.
function Editing({ region, page, owner }: { region: EditRegion; page: number; owner: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [slide, setSlide] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const deck = anchor.current?.parentElement;
    const remaining = region.startedAt + 60000 - Date.now();
    if (!deck || remaining <= 0 || remaining > 65000) return;
    const locate = () => setSlide(deck.querySelector<HTMLElement>(`.rpv-viewport [data-rpv-slide-index="${page}"]`));
    const observer = new MutationObserver(locate);
    observer.observe(deck, { childList: true, subtree: true });
    locate();
    const timer = setTimeout(() => { observer.disconnect(); setSlide(null); }, remaining);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [page, region.startedAt]);
  const { x, y, width, height } = region;
  return <span hidden ref={anchor}>{slide && createPortal(
    <div className={css.editing} role="status" style={{
      left: x * 100 + '%', top: y * 100 + '%', width: width * 100 + '%', height: height * 100 + '%',
    }}>
      <span style={y <= 0.12 && x + width < 0.62
        ? { left: 'calc(100% + 14px)', top: 0, margin: 0 }
        : { [y > 0.12 ? 'bottom' : 'top']: '100%', [x > 0.5 ? 'right' : 'left']: 0 }}>
        ✎ {(owner || '').replace(/^@/, '').split(':')[0] || 'Agent'} 正在编辑
      </span>
    </div>, slide)}</span>;
}

function label({ file }: NodeFile) {
  return (file.kind === 'intermediate' ? '草稿 · ' : '') + file.name + (file.version ? ' · ' + file.version.slice(0, 7) : '');
}

export default function SlideReview({ task, reviewers, locators, decks, roomId, onClose }: {
  task: BoardTask;
  reviewers: string[];
  locators: NodeFile[];
  decks: NodeFile[];
  roomId?: string;
  onClose: () => void;
}) {
  const [selected, setSelection] = useState<NodeFile>();
  const selection = selected ?? decks.at(0);
  const [navigation, setNavigation] = useState<HTMLElement | null>(null);
  const [activityHost, setActivityHost] = useState<HTMLDivElement | null>(null);
  const [confirmed, setConfirmed] = useState<string>();
  const [page, setPage] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; count: number }>();
  const [mark, setMark] = useState<{ page: number }>();
  const [focus, setFocus] = useState(false);
  const [follow, setFollow] = useState(true);
  const draft = liveDraft(decks, selection);
  const target = follow && !mark ? draft : undefined;
  const position = useLivePosition(target, locators);
  const latest = selection && decks.find(entry => entry.task.runId === selection.task.runId && entry.file.name === selection.file.name);
  // Keep an annotation bound to the exact revision visible when it was made.
  const active = target ?? (mark || !follow ? selection : latest ?? selection);
  const allowed = active && (!active.file.sensitive || confirmed === active.key);
  const count = active && loaded?.key === active.key ? loaded.count : 0;
  const visiblePage = position?.page && position.page <= count ? position.page - 1 : page;
  // Keep the last viewed page while the next revision and its locator arrive separately.
  if (visiblePage !== page) setPage(visiblePage);
  if (target && target.key !== selection?.key) setSelection(target);
  const activeKey = active?.key;
  const onCount = useCallback((n: number) => {
    if (!activeKey) return;
    setLoaded({ key: activeKey, count: n });
    setPage(previous => Math.min(previous, n - 1));
  }, [activeKey]);
  const turn = useCallback((next: SetStateAction<number>) => {
    setSelection(active);
    setFollow(false);
    setPage(typeof next === 'function' ? next(visiblePage) : next);
    setMark(undefined);
  }, [active, visiblePage]);
  function go(entry: NodeFile, number: number) {
    setSelection(entry);
    setFollow(false);
    setPage(number - 1);
    setMark(undefined);
  }
  const review = active ? {
    reviewers, activityHost,
    mark: pptMark({ active, mark, label }),
    renderLinks: (text: string) => pptLinks(text, { active, label, decks, go }),
    recipient: task.kind === 'main' ? task.assignedTo : undefined,
    clear: () => setMark(undefined),
  } : { reviewers, activityHost, clear: () => setMark(undefined) };
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Content aria-describedby={undefined} className={styles.studio}>
        <header className={styles.bar}>
          <div>
            <span className={styles.logo} style={{ backgroundImage: 'url(' + (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/agentteams-logo.svg)' }} />
            <button type="button" onClick={onClose}>任务详情</button><small>/　 PPT 审稿　 /</small>
            <Dialog.Title title={task.title}>{task.title}</Dialog.Title>
          </div>
          <nav aria-label="审稿布局">
            <button type="button" aria-pressed={!focus} onClick={() => setFocus(false)}>逐页审稿</button>
            <button type="button" aria-pressed={focus} onClick={() => setFocus(true)}>专注阅读</button>
          </nav>
          <small>任务协作 · 消息发送至原房间</small>
        </header>
        <div className={styles.workspace + ' ' + css.workspace} data-layout={focus ? 'focus' : 'list'} data-deck="">
          {!focus && <aside className={styles.scenes + ' ' + css.scenes} ref={setNavigation}>
            {!active && <><div className={styles.row + ' ' + css.row}><b>页面列表</b></div>
              <small className={styles.pendingList}>暂无页面</small></>}
          </aside>}
          <section className={styles.preview + ' ' + css.preview}>
            {!active ? <WaitingPreview slides host={setActivityHost} /> : <>
            <div className={styles.row + ' ' + css.row}>
              <b>{count ? '第 ' + (visiblePage + 1) + ' 页 / ' + count : '演示稿'}</b>
              {draft && <button type="button" className={styles.compare} disabled={!!mark}
                onClick={() => { setSelection(active); setPage(visiblePage); setFollow(!follow); }}>
                {follow ? '跟随更新中' : '跟随最新稿'}</button>}
              <select aria-label="演示稿及版本" value={active.key} title={label(active)}
                onChange={event => go(decks[event.target.selectedIndex], 1)}>
                {decks.map(entry => <option key={entry.key} value={entry.key}>{label(entry)}</option>)}
                {!decks.some(entry => entry.key === active.key) && <option value={active.key} disabled>{label(active)}</option>}
              </select>
            </div>
            <div className={css.deck}>
                <div ref={setActivityHost} className={styles.activityHost + ' ' + css.activityHost} />
              {allowed && target && position?.page === visiblePage + 1 && count > visiblePage && position.editing &&
                <Editing key={target.key + ':' + visiblePage + ':' + position.editing.startedAt}
                  region={position.editing} page={visiblePage} owner={target.task.assignedTo} />}
              {allowed ? <DocumentPreview url={fileUrl(active.task, active.file)} filename={active.file.name}
                navigationHost={navigation} controlledPage={visiblePage} onTurn={turn} onCount={onCount} />
                : <div className="space-y-3 p-5 text-sm">可能含有敏感信息，请确认后查看。
                  <Button size="sm" onClick={() => setConfirmed(active.key)}>确认查看</Button></div>}
            </div>
            <div className={styles.row + ' ' + css.row}>
              <button type="button" disabled={!count || !visiblePage} onClick={() => turn(visiblePage - 1)}>上一页</button>
              <button type="button" disabled={visiblePage + 1 >= count} onClick={() => turn(visiblePage + 1)}>下一页</button>
              <button type="button" disabled={!allowed || !count} className={styles.compare}
                onClick={() => { setSelection(active); setPage(visiblePage); setFollow(false); setMark({ page: visiblePage + 1 }); }}>＋ 批注本页</button>
            </div>
            </>}
          </section>
          <ReviewRoom task={task} roomId={roomId} review={review} focus={count ? 'PPT 第' + (visiblePage + 1) + '页' : 'PPT'} />
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
