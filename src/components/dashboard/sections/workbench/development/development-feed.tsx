import { Activity, GitBranch, Folder, FileCode2, ArrowDown, Check, PencilLine, Radio } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { requestJson } from '@/lib/api-base';
import { AccountAvatar } from '../../../account-avatar';
import type { TaskCall, WritePreview } from '../shared/task-activity';
import css from './index.module.css';

type Edit = TaskCall & { file: NonNullable<TaskCall['file']> };
const nameOf = (edit: TaskCall) => edit.sender.split(':')[0].replace(/^@/, '');
const checkout = ({ sender, file }: Edit) =>
  JSON.stringify([file.workspace, file.branch, file.workspace && file.branch ? null : sender]);
const live = (edit: TaskCall, now: number) => edit.status === 'running' && now - edit.start < 120000 && now >= edit.start - 15000;
const action = (edit: Edit, now: number) => live(edit, now) ? '正在编辑' :
  edit.submission ? '已交付' : edit.status === 'failed' ? '编辑失败' : edit.status === 'succeeded' ? '已保存' : '状态未知';

function DeliveredEditor(props: React.ComponentProps<typeof Editor> & { url: string }) {
  const { url } = props;
  const output = useQuery({
    queryKey: ['task-file-text', url], retry: false, staleTime: Infinity,
    queryFn: ({ signal }) => requestJson<{ text: string; sensitive?: boolean }>(url, signal),
  });
  return <Editor {...props} preview={{ url, text: output.data?.sensitive ? undefined : output.data?.text }} />;
}

function Pane(props: React.ComponentProps<typeof Editor>) {
  return props.preview?.url ? <DeliveredEditor {...props} url={props.preview.url} /> : <Editor {...props} />;
}

function Editor({ edit, now, preview, showBranch }: { edit: Edit; now: number; preview?: WritePreview; showBranch: boolean }) {
  const active = live(edit, now);
  // A single sync can contain both start and finish. Highlight the saved
  // fragment without delaying the receipt or replaying a running state.
  const recentSave = !edit.submission && edit.status === 'succeeded' && edit.finish !== undefined &&
    now - edit.finish < 10000 && edit.finish - now < 15000;
  const name = nameOf(edit);
  const url = preview?.url;
  const text = preview?.text;
  const lines = text?.replace(/\r?\n$/, '').split(/\r?\n/) ?? preview?.widths;
  const pane = useRef<HTMLDivElement>(null);
  // One command may touch several files. Scroll within the public command,
  // using the confirmed target only for navigation, never for attribution.
  const targetLine = preview?.command ? lines?.findIndex(line =>
    typeof line === 'string' && line.includes(edit.file.path)) : undefined;
  useLayoutEffect(() => {
    if (!pane.current) return;
    if (targetLine !== undefined && targetLine >= 0) {
      const row = pane.current.children[targetLine] as HTMLElement;
      pane.current.scrollTop = row.offsetTop - (pane.current.firstElementChild as HTMLElement).offsetTop;
    } else if (!preview?.command && (active || recentSave)) {
      pane.current.scrollTop = pane.current.scrollHeight;
    }
  }, [active, recentSave, lines?.length, targetLine, preview?.command]);
  return <section className={css.editor} data-live={active} data-recent-save={recentSave}>
    <div className={css.tab}><FileCode2 size={16} />{showBranch && <small title={edit.file.workspace}>{edit.file.branch || edit.file.workspace || '分支未上报'}</small>}<code title={edit.file.path}>{edit.file.path}</code>
      {active ? <PencilLine size={15} /> : edit.status === 'succeeded' && <Check size={16} />}</div>
    <div className={css.author}>
      <AccountAvatar kind="agent" name={name} activity={active ? 'working' : undefined} className="size-8 shrink-0 rounded-full" />
      <strong>{name}</strong><em role="status">{action(edit, now)}</em>
      <small>{preview?.widths ? '写入轮廓 · ' + preview.count + ' 行' : lines && (url ? '交付片段' : preview?.command ? '写入命令' : '写入片段')}</small>
    </div>
    {lines ? <div ref={pane} className={css.lines} data-command={preview?.command} dir="ltr">
      {lines.map((line, index) => <div key={index} style={active ? { animationDelay: Math.max(0, index + 5 - lines.length) * 0.32 + 's' } : undefined}>
        <span aria-current={index === targetLine ? 'location' : undefined}>{index + 1}</span>
        {typeof line === 'number' ? <i style={{ width: line + 'ch' }} /> : <code>{line}</code>}
      </div>)}
    </div> : <div className={css.empty}><FileCode2 size={32} /><code>{edit.file.path}</code>
      <small>未上报写入片段</small></div>}
  </section>;
}

export function DevelopmentFeed({ calls, now, branchHost, previews }: {
  calls: TaskCall[]; now: number; branchHost?: HTMLElement | null; previews?: Map<string, WritePreview>;
}) {
  const { edits, groups } = useMemo(() => {
    const edits = calls.filter((call): call is Edit => !!call.file).flatMap(call => [
      call, ...(call.additionalFiles ?? []).map((file, index) => ({ ...call, id: call.id + '/' + index, file })),
    ]);
    const groups = new Map<string, Edit[]>();
    for (const edit of edits) {
      const key = checkout(edit);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(edit);
    }
    return { edits, groups };
  }, [calls]);
  const [selected, select] = useState('');
  const [pinned, pin] = useState('');
  const [following, follow] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLElement>(null);
  const rows = groups.get(selected) ?? edits;
  const last = rows.at(-1);
  const current = rows.find(edit => edit.id === pinned) ?? rows.findLast(edit => live(edit, now))
    ?? rows.findLast(edit => !!edit.file.branch) ?? last;
  useEffect(() => {
    const container = tree.current;
    const file = container?.querySelector<HTMLElement>('button[aria-pressed=true]');
    if (!container || !file) return;
    const frame = container.getBoundingClientRect();
    const item = file.getBoundingClientRect();
    if (item.top < frame.top || item.bottom > frame.bottom) {
      container.scrollTop += item.top - frame.top - frame.height / 2;
    }
  }, [current?.id]);
  const group = current ? groups.get(checkout(current))! : [];
  // Preserve a stable pane per sender across rapid start/save revisions.
  const bySender = new Map<string, Edit>();
  const active = new Set<string>();
  for (const edit of rows) {
    if (current && checkout(edit) !== checkout(current) && !live(edit, now) && edit.status !== 'succeeded') continue;
    const previous = bySender.get(edit.sender);
    if (live(edit, now)) active.add(edit.sender);
    if (!previous || live(edit, now) || !live(previous, now)) bySender.set(edit.sender, edit);
  }
  const panes = pinned && current ? [current] : [...bySender.values()];
  if (panes.length > 3) panes.sort((a, b) => Number(live(b, now)) - Number(live(a, now)) || b.start - a.start);
  else panes.sort((a, b) => a.sender.localeCompare(b.sender));
  const mixed = new Set(panes.map(checkout)).size > 1;
  const files = new Map<string, Edit>();
  const saved = new Set<string>();
  for (const edit of group) {
    const path = edit.file.path;
    if (edit.status === 'succeeded') saved.add(path);
    const prev = files.get(path);
    if (!prev || !live(prev, now) || live(edit, now)) files.set(path, edit);
  }
  const folders = new Map<string, Edit[]>();
  for (const [path, edit] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    if (!folders.has(dir)) folders.set(dir, []);
    folders.get(dir)!.push(edit);
  }
  useEffect(() => {
    if (following && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [following, selected, last?.id, last?.status, rows.length]);

  const picker = <div className={css.picker}>
    <small>开发分支</small>
    <strong><GitBranch size={15} />{current?.file.branch || '分支未上报'}</strong>
    <small>{current?.file.workspace || '工作区未上报'}</small>
    {groups.size > 1 && <select aria-label="选择开发分支" value={selected} onChange={event => {
      select(event.target.value); pin(''); follow(true);
    }}>
      <option value="">自动跟随全部分支</option>
      {[...groups].map(([key, [edit]]) => <option key={key} value={key}>
        {edit.file.workspace || nameOf(edit)} / {edit.file.branch || '分支未上报'}
      </option>)}
    </select>}
  </div>;

  return <section className={css.feed}>
    {branchHost && createPortal(picker, branchHost)}
    <header><GitBranch size={16} />
      <span className={css.origin} title={current?.file.base_branch}>
        {current?.file.base_branch ? '基于 ' + current.file.base_branch : '来源未确认'}
      </span>→
      <span className={css.branch} title={current?.file.branch}>当前 {current?.file.branch || '分支未上报'}</span>
      {pinned && <button type="button" onClick={() => pin('')}><Radio size={15} />恢复跟随</button>}
      <small>{active.size > 1 ? active.size + ' 位 Agent 并行编辑' : active.size ? '1 位编辑中' : '暂无编辑'}</small>
    </header>
    {current ? <div className={css.stage}>
      <aside className={css.tree} ref={tree}>
        <strong>文件变更 · {files.size}</strong>
        <small>{saved.size} 个已保存 · {new Set(group.map(edit => edit.sender)).size} 位 Agent</small>
        {[...folders].map(([dir, items]) => <div key={dir}>
          {dir && <div className={css.folder}><Folder size={15} />{dir.slice(0, -1)}</div>}
          {items.map(edit => <button key={edit.file.path} type="button" title={edit.file.path}
            data-live={live(edit, now)} aria-pressed={panes.some(pane => pane.file.path === edit.file.path && checkout(pane) === checkout(edit))}
            onClick={() => pin(pinned === edit.id ? '' : edit.id)}>
            <FileCode2 size={14} /><code>{edit.file.path.slice(dir.length)}</code>
            {live(edit, now) ? <PencilLine size={13} /> : edit.status === 'succeeded' ? <Check size={13} /> : '!' }
          </button>)}
        </div>)}
      </aside>
      <div className={css.panes} data-multiple={panes.length > 1}>
        {panes.map(edit => <Pane key={edit.id} edit={edit} showBranch={mixed} preview={previews?.get(edit.id)} now={now} />)}
      </div>
    </div> : <div className={css.empty}><Folder size={32} />等待文件编辑事件
    </div>}
    <div className={css.activity}>
      <header><Activity size={15} />编辑动态
        {!following ? <button type="button" onClick={() => follow(true)}><ArrowDown size={14} />回到最新</button> : <small>跟随最新</small>}
      </header>
      <div className={css.log} ref={log} onScroll={event => {
        const el = event.currentTarget;
        follow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
      }}>
        {!rows.length && <small>暂无编辑记录</small>}
        {rows.slice(-100).map(edit => <button type="button" key={edit.id} className={css.entry} data-live={live(edit, now)}
          onClick={() => pin(edit.id)} title={[edit.file.workspace, edit.file.branch, edit.file.path].filter(Boolean).join(' / ')}>
          <time>{new Date(edit.finish ?? edit.start).toLocaleTimeString('zh-CN', { hour12: false })}</time>
          <strong>{nameOf(edit)}</strong><em>{action(edit, now)}</em><code>{edit.file.path}</code>
        </button>)}
      </div>
    </div>
  </section>;
}
