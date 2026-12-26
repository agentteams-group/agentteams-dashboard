'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { GitBranch, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BoardTask } from '@/hooks/use-task-board';
import type { MatrixEvent } from '@/lib/matrix-api';
import { ReviewRoom } from './review-room';
import { StatusBadge } from './task-detail-sheet';
import { taskCalls, type WritePreview } from './task-activity';
import { DevelopmentFeed } from './development-feed';
import styles from './task-video-review.module.css';
import css from './task-development.module.css';

function RoomFeed({ events, workers, now, branchHost }: {
  events: MatrixEvent[]; workers: string[]; now: number; branchHost: HTMLElement | null;
}) {
  const data = useMemo(() => {
    const previews = new Map<string, WritePreview>();
    return { calls: taskCalls(events, workers, previews), previews };
  }, [events, workers]);
  return <DevelopmentFeed {...data} now={now} branchHost={branchHost} />;
}

export default function Development({ task, description, plan, reviewers, roomId, onClose }: {
  task: BoardTask; description?: string; plan: BoardTask[]; reviewers: string[];
  roomId?: string; onClose: () => void;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [branchHost, setBranchHost] = useState<HTMLDivElement | null>(null);
  const review = useMemo(() => ({
    kind: 'waiting' as const, reviewers, activityHost: null, clear: () => {},
    renderActivity: (events: MatrixEvent[], workers: string[], now: number) =>
      host && createPortal(<RoomFeed key={roomId} events={events} workers={workers} now={now} branchHost={branchHost} />, host),
  }), [host, reviewers, roomId, branchHost]);
  const done = plan.filter(item => item.status === 'completed').length;
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Content aria-describedby={undefined} className={styles.studio}>
        <header className={styles.bar}>
          <span className={styles.logo} style={{ backgroundImage: 'url(' + (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/agentteams-logo.svg)' }} />
          <button type="button" onClick={onClose}>任务详情</button> / <strong className="text-foreground">研发工作台</strong> /
          <Dialog.Title className="min-w-0 flex-1">{task.title}</Dialog.Title>
          <Dialog.Close aria-label="关闭研发工作台"><X size={18} /></Dialog.Close>
        </header>
        <div className={styles.workspace} data-layout="list">
          <aside className={styles.scenes + ' ' + css.plan}>
            <h3>开发任务</h3>
            <strong>{task.title}</strong>
            <div className="my-3 flex flex-wrap items-center gap-2"><StatusBadge status={task.status} />{task.assignedTo}</div>
            {description && description !== task.title && <p className="whitespace-pre-wrap text-muted-foreground">{description}</p>}
            <div ref={setBranchHost} className={css.branchHost} />
            <h3>开发计划 {!!plan.length && <small>{done} / {plan.length}</small>}</h3>
            {plan.length ? <progress value={done} max={plan.length} aria-label="开发计划进度" /> : <small>尚未拆分子任务</small>}
            {plan.map((item, i) => <details key={item.runId}>
              <summary>{i + 1}. {item.title}
                <div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge status={item.status} /><small>{item.assignedTo}</small></div>
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{item.spec && item.spec !== item.title ? item.spec : '暂无补充说明'}</p>
            </details>)}
          </aside>
          <div ref={setHost} className={css.host}>
            <div className={css.placeholder}><GitBranch />等待任务房间连接</div>
          </div>
          <ReviewRoom task={task} roomId={roomId} review={review} />
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
