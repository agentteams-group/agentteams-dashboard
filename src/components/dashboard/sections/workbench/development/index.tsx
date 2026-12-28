'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Network, GitBranch, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BoardTask } from '@/hooks/use-task-board';
import type { MatrixEvent } from '@/lib/matrix-api';
import { AccountAvatar } from '../../../account-avatar';
import { CollapsibleText } from '../../chat/collapsible-text';
import { ReviewRoom } from '../shared/review-room';
import { StatusBadge } from '../../task-detail-sheet';
import { taskCalls, type WritePreview } from '../shared/task-activity';
import { DevelopmentFeed } from './development-feed';
import { PublicationView } from './publication-view';
import styles from '../shared/studio.module.css';
import css from './index.module.css';

function Assignee({ id, team }: { id: string; team?: string }) {
  const name = id?.split(':')[0].replace(/^@/, '');
  if (!name) return null;
  const display = team && name.startsWith(team + '-') ? name.slice(team.length + 1) || name : name;
  return <span className={css.assignee} title={name}>
    <AccountAvatar kind="agent" name={name} className="size-6 shrink-0 rounded-full" />
    <span className="truncate">{display}</span>
  </span>;
}

function RoomFeed({ events, workers, now }: {
  events: MatrixEvent[]; workers: string[]; now: number;
}) {
  const { calls, previews } = useMemo(() => {
    const previews = new Map<string, WritePreview>();
    const calls = taskCalls(events, workers, previews);
    return { calls, previews };
  }, [events, workers]);
  return <DevelopmentFeed calls={calls} previews={previews} now={now} />;
}

type DevelopmentProps = {
  topology?: ReactNode; task: BoardTask; description?: string; plan: BoardTask[]; reviewers: string[];
  roomId?: string; onClose: () => void;
};

export default function Development(props: DevelopmentProps) {
  const { task, roomId } = props;
  return <DevelopmentSession key={JSON.stringify([task.teamId, task.runId, roomId])} {...props} />;
}

function DevelopmentSession({ topology, task, description, plan, reviewers, roomId, onClose }: DevelopmentProps) {
  const [showPlan, setShowPlan] = useState(true);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [branchHost, setBranchHost] = useState<HTMLDivElement | null>(null);
  const activity = useMemo(() => ({
    reviewers,
    renderActivity: (events: MatrixEvent[], workers: string[], now: number) =>
      host && createPortal(<RoomFeed key={roomId} events={events} workers={workers} now={now} />, host),
  }), [host, reviewers, roomId]);
  // Only the portal target changes on view switches. Fresh chat arrays stay
  // inside RoomFeed and never become state in the component owning ReviewRoom.
  const feed = <div ref={setHost} className={css.feedHost}>
    <div className={css.placeholder}><GitBranch />等待任务房间连接</div>
  </div>;
  const done = plan.filter(item => item.status === 'completed').length;
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Content aria-describedby={undefined} className={styles.studio + ' ' + css.studio}>
        <header className={styles.bar}>
          <span className={styles.logo} style={{ backgroundImage: 'url(' + (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/agentteams-logo.svg)' }} />
          <button type="button" onClick={onClose}>任务详情</button> / <strong className="text-foreground">研发工作台</strong> /
          <Dialog.Title className="min-w-0 flex-1">{task.title}</Dialog.Title>
          <button type="button" className={css.toggle} aria-expanded={showPlan}
            aria-label={showPlan ? '收起开发计划' : '展开开发计划'} onClick={() => setShowPlan(value => !value)}>
            {showPlan ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            <span>开发计划</span>{plan.length > 0 && <small>{done}/{plan.length}</small>}
          </button>
          <Dialog.Close aria-label="关闭研发工作台"><X size={18} /></Dialog.Close>
        </header>
        <div className={styles.workspace} data-layout={showPlan ? 'list' : undefined}>
          <aside hidden={!showPlan} className={styles.scenes + ' ' + css.plan}>
            <div className="mb-3 flex items-center"><h3 style={{ marginBottom: 0 }}>任务概要</h3>
              {topology && <Dialog.Root>
                <Dialog.Trigger type="button" className={css.graphButton}><Network size={14} />拓扑图</Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
                  <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-50 max-h-[88dvh] w-[94vw] max-w-[1600px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-border bg-background p-4 text-foreground shadow-xl">
                    <div className="mb-4 flex items-center gap-3">
                      <Dialog.Title className="font-semibold">任务拓扑图</Dialog.Title>
                      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{task.title}</span>
                      <Dialog.Close aria-label="关闭拓扑图" className="rounded-md p-1.5 hover:bg-muted"><X size={18} /></Dialog.Close>
                    </div>
                    {topology}
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>}
            </div>
            <strong>{task.title}</strong>
            <div className={css.owner}><Assignee id={task.assignedTo} team={task.teamId} />
              <StatusBadge status={task.status} progress={{ total: plan.length, completed: done }} />
            </div>
            {description && description !== task.title && <div className={css.description}>
              <CollapsibleText key={task.runId}><p className="whitespace-pre-wrap">{description}</p></CollapsibleText>
            </div>}
            <div ref={setBranchHost} className={css.branchHost} />
            <h3>开发计划 {!!plan.length && <small>{done} / {plan.length}</small>}</h3>
            {plan.length ? <progress value={done} max={plan.length} aria-label="开发计划进度" /> : <small>尚未拆分子任务</small>}
            {plan.map((item, i) => <details key={item.runId}>
              <summary>{i + 1}. {item.title}
                <span className={css.owner}><Assignee id={item.assignedTo} team={item.teamId || task.teamId} /><StatusBadge status={item.status} /></span>
              </summary>
              <div className={css.description}><CollapsibleText>
                <p className="whitespace-pre-wrap">{item.spec && item.spec !== item.title ? item.spec : '暂无补充说明'}</p>
              </CollapsibleText></div>
            </details>)}
          </aside>
          <div className={css.host}>
            {task.teamId ? <PublicationView key={task.status} branchHost={branchHost}
              plan={plan} team={task.teamId} taskId={task.runId}>{feed}</PublicationView> : feed}
          </div>
          <ReviewRoom task={task} roomId={roomId} review={null} activity={activity} focus="研发工作台" />
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
