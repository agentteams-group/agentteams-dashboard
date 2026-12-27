'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { GitBranch, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BoardTask } from '@/hooks/use-task-board';
import type { MatrixEvent } from '@/lib/matrix-api';
import { AccountAvatar } from '../../../account-avatar';
import { CollapsibleText } from '../../chat/collapsible-text';
import { ReviewRoom } from '../shared/review-room';
import { StatusBadge } from '../../task-detail-sheet';
import { taskCalls, type WritePreview } from '../shared/task-activity';
import { fileUrl, useNodeFiles } from '../../task-node-artifacts';
import { DevelopmentFeed } from './development-feed';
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

function RoomFeed({ events, workers, now, branchHost, plan }: {
  plan: BoardTask[];
  events: MatrixEvent[]; workers: string[]; now: number; branchHost: HTMLElement | null;
}) {
  const data = useMemo(() => {
    const previews = new Map<string, WritePreview>();
    const calls = taskCalls(events, workers, previews);
    const writes = calls.flatMap(call => call.file ? [call, ...(call.additionalFiles ?? []).map(
      (file, index) => ({ ...call, id: call.id + '/' + index, file }))] : []);
    return { calls, writes, previews };
  }, [events, workers]);
  // Read only the submitted nodes' versioned catalogs. Never infer a write from a shell command.
  const submitted = new Set(data.calls.map(call => call.submission?.taskId).filter(Boolean));
  const { files } = useNodeFiles(plan.filter(node => submitted.has(node.runId) && node.status === 'completed'));
  const previews = new Map(data.previews);
  const calls = data.calls.flatMap(call => {
    if (!call.submission || call.file) return [call];
    const { taskId, paths } = call.submission;
    return files.filter(({ task, file }) => task.runId === taskId &&
      task.assignedTo === call.sender.split(':')[0].replace(/^@/, '') && file.kind === 'output' &&
      !file.sensitive && file.version && paths.includes(file.name)).flatMap(({ task, file }) => {
      const write = data.writes.findLast(other => other.sender === call.sender && other.run === call.run &&
        other.status === 'succeeded' && other.file && (other.file.path === file.name ||
          other.file.workspace + '/' + other.file.path === file.name));
      const id = write?.id ?? JSON.stringify([call.id, file.name]);
      if (!previews.has(id) || previews.get(id)?.command) {
        previews.set(id, { url: fileUrl(task, file, true) + '&limit=4096' });
      }
      return write ? [] : [{ ...call, id, file: { path: file.name } }];
    });
  });
  return <DevelopmentFeed calls={calls} previews={previews} now={now} branchHost={branchHost} />;
}

export default function Development({ task, description, plan, reviewers, roomId, onClose }: {
  task: BoardTask; description?: string; plan: BoardTask[]; reviewers: string[];
  roomId?: string; onClose: () => void;
}) {
  const [showPlan, setShowPlan] = useState(true);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [branchHost, setBranchHost] = useState<HTMLDivElement | null>(null);
  const activity = useMemo(() => ({
    reviewers,
    renderActivity: (events: MatrixEvent[], workers: string[], now: number) =>
      host && createPortal(<RoomFeed plan={plan} key={roomId} events={events} workers={workers} now={now} branchHost={branchHost} />, host),
  }), [host, reviewers, roomId, branchHost, plan]);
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
            <h3>任务概要</h3>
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
          <div ref={setHost} className={css.host}>
            <div className={css.placeholder}><GitBranch />等待任务房间连接</div>
          </div>
          <ReviewRoom task={task} roomId={roomId} review={null} activity={activity} focus="研发工作台" />
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
