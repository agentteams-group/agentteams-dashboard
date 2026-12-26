import { Activity, GitBranch, FolderGit2, FileCode2, ArrowDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AccountAvatar } from '../account-avatar';
import type { TaskCall } from './task-activity';
import css from './task-development.module.css';

type Edit = TaskCall & { file: NonNullable<TaskCall['file']> };
const nameOf = (edit: Edit) => edit.sender.split(':')[0].replace(/^@/, '');
const laneOf = ({ sender, file }: Edit) => JSON.stringify([sender, file.workspace, file.branch]);
const live = (edit: TaskCall, now: number) => edit.status === 'running' && now - edit.start < 120000 && now >= edit.start - 15000;
const action = (edit: Edit, now: number) => live(edit, now) ? '正在编辑' :
  edit.status === 'failed' ? '编辑失败' : edit.status === 'succeeded' ? '已编辑' : '状态未知';

export function DevelopmentFeed({ calls, now }: { calls: TaskCall[]; now: number }) {
  const edits = calls.filter((call): call is Edit => !!call.file);
  const lanes = new Map<string, Edit[]>();
  for (const edit of edits) {
    const key = laneOf(edit);
    const history = lanes.get(key);
    if (history) history.push(edit);
    else lanes.set(key, [edit]);
  }
  const [selected, select] = useState('');
  const [following, follow] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  const rows = lanes.get(selected) ?? edits;
  const last = rows.at(-1);
  useEffect(() => {
    if (following && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [following, selected, last?.id, last?.status, rows.length]);

  return <section className={css.feed}>
    <header><GitBranch size={17} />工作区与分支
      <small>{edits.filter(edit => live(edit, now)).length} 个文件操作进行中</small>
    </header>
    <div className={css.graph}>
      {!lanes.size && <div className={css.empty}><FolderGit2 size={32} />
        <strong>等待文件编辑事件</strong>
        <small>工具上报写入后，这里会显示对应的 Agent、工作区和分支</small>
        {calls.filter(call => live(call, now)).map(call => <span key={call.id}>{call.sender.split(':')[0]} · {call.tool} 执行中</span>)}
      </div>}
      {[...lanes].map(([key, history], index) => {
        const active = history.filter(item => live(item, now));
        const edit = active.at(-1) ?? history[history.length - 1];
        const name = nameOf(edit);
        return <button type="button" key={key} className={css.lane} data-live={!!active.length}
          data-tone={index % 4} aria-pressed={selected === key} onClick={() => { select(selected === key ? '' : key); follow(true); }}>
          <span className={css.repo}>
            <strong><FolderGit2 size={15} />{edit.file.workspace || '工作区未上报'}</strong>
            <span><GitBranch size={14} />{edit.file.branch || '分支未上报'}</span>
          </span>
          <span className={css.track} aria-hidden>
            {history.slice(-5).map(item => <i key={item.id} />)}
          </span>
          <AccountAvatar kind="agent" name={name} activity={active.length ? 'working' : undefined} className="size-9 shrink-0 rounded-full" />
          <span className={css.owner}>
            <strong>{name} <em>{action(edit, now)}</em></strong>
            {(active.length ? active : [edit]).map(item => <code key={item.id}>{item.file.path}</code>)}
          </span>
        </button>;
      })}
    </div>
    <header><Activity size={16} />编辑动态
      {lanes.has(selected) && <button type="button" onClick={() => { select(''); follow(true); }}>显示全部</button>}
      {!following ? <button type="button" onClick={() => follow(true)}><ArrowDown size={14} />回到最新</button> : <small>跟随最新</small>}
    </header>
    <div className={css.log} ref={log} onScroll={event => {
      const el = event.currentTarget;
      follow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
    }}>
      {!rows.length && <small>暂无编辑记录</small>}
      {rows.map(edit => {
        const date = new Date(edit.finish ?? edit.start);
        return <div key={edit.id} className={css.entry} data-live={live(edit, now)}>
          <time title={date.toLocaleString()}>{date.toLocaleTimeString('zh-CN', { hour12: false })}</time>
          <strong>{nameOf(edit)}</strong><em>{action(edit, now)}</em>
          <span><FileCode2 size={14} /><code>{edit.file.path}</code></span>
          <small>{[edit.file.workspace, edit.file.branch].filter(Boolean).join(' / ')}</small>
        </div>;
      })}
    </div>
  </section>;
}
