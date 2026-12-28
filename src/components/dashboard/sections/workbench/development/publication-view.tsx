import { ChevronDown } from 'lucide-react';
import type { BoardTask } from '@/hooks/use-task-board';
import { Deliverables } from './deliverables';
import { memo, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { collaborationFilesUrl } from '@/lib/collaboration-files';
import { watchPublication, type Repository } from './publication';
import { diffRows } from './unified-diff';
import css from './index.module.css';

function Counts({ added, removed }: { added: number; removed: number }) {
  return <span className={css.counts} aria-label={`新增 ${added} 行，删除 ${removed} 行`}>
    <span>+{added}</span><span>−{removed}</span>
  </span>;
}

function Changes({ repo, path, select }: {
  repo: Repository; path: string; select: (_path: string) => void;
}) {
  const folders = new Map<string, Repository['files']>();
  let added = 0, removed = 0;
  for (const file of repo.files) {
    const folder = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder)!.push(file);
    added += file.additions;
    removed += file.deletions;
  }
  const current = repo.files.find(file => file.path === path) ?? repo.files[0];
  if (!current) return <div className={css.empty}>分支已登记，暂无文件变更</div>;
  const patch = current.patchName ?? repo.patchName;
  return <div className={css.stage}>
    <aside className={css.tree}>
      <strong>文件变更 · {repo.files.length} <Counts added={added} removed={removed} /></strong>
      {[...folders].map(([dir, files]) => <details open key={dir}>
        <summary>{dir || './'}</summary>
        {files.map(file => <button type="button" key={file.path} title={file.path}
          aria-pressed={current === file} onClick={() => select(file.path)}>
          <code>{file.path.slice(dir.length)}</code>
          <Counts added={file.additions} removed={file.deletions} />
        </button>)}
      </details>)}
    </aside>
    <section className={css.editor}>
      <div className={css.fileTitle}>{current.path}{patch && <small> · 交付补丁 {patch}</small>}</div>
      {current.diff ? <Diff key={current.path} diff={current.diff} /> : <p className={css.empty}>此快照仅提供变更统计</p>}
    </section>
  </div>;
}

const Diff = memo(function Diff({ diff }: { diff: string }) {
  return <div className={css.lines} tabIndex={0} role="region" aria-label="代码差异">
    {diffRows(diff).map(({ text, oldLine, newLine, kind }, index) =>
      <div key={index} data-kind={kind}>
        <span>{oldLine}</span><span>{newLine}</span><code>{text}</code>
      </div>)}
  </div>;
});

type SnapshotProps = {
  plan?: BoardTask[]; taskId: string; children: ReactNode; branchHost?: HTMLElement | null;
};

export function PublicationView({ team, ...props }: SnapshotProps & { team: string }) {
  if (!team || !/^[\w-]+$/.test(props.taskId)) return props.children;
  const url = collaborationFilesUrl({ team }, { key: 'development/' + props.taskId + '.json' });
  return <Snapshot team={team} key={url} url={url} {...props} />;
}

const identity = (repo: Repository) => JSON.stringify(repo.executionId ? [repo.repo, repo.branch, repo.executionId] : [repo.repo, repo.branch]);
const labels = { local: '本地分支', draft: '草稿', candidate: '候选' };

function Snapshot({ url, team, plan, taskId, branchHost, children }: SnapshotProps & { url: string; team: string }) {
  const [repos, setRepos] = useState<Repository[] | null>(null);
  const [selection, select] = useState('');
  const [source, setSource] = useState({ repo: '', path: '' });
  const [view, setView] = useState<'snapshot' | 'activity' | 'docs'>('snapshot');
  const [refresh, reload] = useState(0);
  const hasPlan = Boolean(plan);
  useEffect(() => watchPublication(url, taskId, setRepos, hasPlan), [url, taskId, refresh, hasPlan]);

  if (!repos && !plan) return children;
  const activity = view === 'activity';
  const repo = repos?.find(item => identity(item) === selection) ?? repos?.[0];
  const total = repos?.reduce((sum, item) => sum + item.files.length, 0);
  return <section className={css.publication}>
    <div className={css.controls}>
      {(repos || plan) && <button type="button" aria-pressed={view === 'snapshot'} onClick={() => setView('snapshot')}>文件变更</button>}
      <button type="button" aria-pressed={activity} onClick={() => setView('activity')}>编辑动态</button>
      {plan && <button type="button" aria-pressed={view === 'docs'} onClick={() => setView('docs')}>研发产物</button>}
    </div>
    {branchHost && repos?.length ? createPortal(<div className={css.picker}>
      <small>开发分支</small>
      {repos.map((item) => <button className={css.snapshotBranch} type="button"
        key={identity(item)} aria-pressed={repo === item} onClick={() => select(identity(item))}>
        <small>{item.worker && item.worker + ' · '}{item.repo}</small>
        <strong>{item.branch}</strong>
      </button>)}
    </div>, branchHost) : null}
    {view === 'docs' && plan ? <Deliverables team={team} taskId={taskId} plan={plan} repos={repos ?? []} /> : activity ? children : !repo || !repos ? <div className={css.empty}>
      <strong>等待分支上报</strong>
      <small>上报后将在这里显示 Git 文件变更和代码差异</small>
      <button type="button" className={css.toggle} onClick={() => reload(n => n + 1)}>刷新分支</button>
    </div> : <>
      <div className={css.summary}>
        <strong title={[repo.baseSha, repo.head].filter(Boolean).join(' → ')}>
          来源 {repo.base}{repo.baseSha && ' @' + repo.baseSha.slice(0, 8)} → {repo.branch} @{repo.head.slice(0, 8)}
        </strong>
        <div className={css.controls}>
          <div className={css.repoSelect}>
          <select title={repo.repo + " · " + repo.branch} aria-label="切换仓库" value={identity(repo)} onChange={event => select(event.target.value)}>
            {repos.map((item, index) => <option key={index} value={identity(item)}>
              {item.repo} · {labels[item.status]} · {item.branch}
            </option>)}
          </select>
          <ChevronDown aria-hidden="true" size={16} />
          </div>
          {repo.url && <a href={repo.url} target="_blank" rel="noopener noreferrer">PR #{repo.url.split('/').filter(Boolean).at(-1)} ↗</a>}
          <small>{repos.length} 个仓库 · {total} 个文件</small>
          <small>{repo.worker || '来自团队文件的分支快照'}{repo.dirty && ' · 含未提交变更'}</small>
        </div>
      </div>
      <Changes key={identity(repo)} repo={repo} path={source.repo === identity(repo) ? source.path : ''}
        select={path => setSource({ repo: identity(repo), path })} />
    </>}
  </section>;
}
