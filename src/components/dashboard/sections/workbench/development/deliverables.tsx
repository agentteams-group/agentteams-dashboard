import { isSensitiveObjectKey } from '@/lib/sensitive-files';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BoardTask } from '@/hooks/use-task-board';
import { collaborationFilesUrl, listCollaborationFiles } from '@/lib/collaboration-files';
import { ArtifactPreviewDialog, fileUrl, useNodeFiles, type NodeFile } from '../../task-node-artifacts';
import type { Repository } from './publication';
import css from './index.module.css';

const previewable = /\.(?:md|markdown|txt|rst|json|ya?ml|toml|xml|html?|sql|csv|log|patch|diff|[jt]sx?|py|sh|go|pdf|pptx?|png|jpe?g|gif|webp|bmp|avif|mp4|webm|mov|m4v)$/i;

const categories = [
  ['技术方案设计文档', /技术方案|设计文档|技术设计|架构设计|(?:technical[-_ ]?)?design|tech[-_ ]?proposal/i],
  ['测试计划', /测试计划|测试方案|test[-_ ]?plan/i],
  ['测试报告', /测试报告|测试结果|test[-_ ]?(report|results?)|^qa\.md$/i],
  ['验收报告', /验收报告|本地验收|acceptance[-_ ]?report/i],
] as const;

export function documentCategory(name: string) {
  const basename = name.split('/').pop() ?? '';
  if (!/\.(md|markdown|pdf|docx?|xlsx?|pptx?|txt|html?|rst|odt)$/i.test(basename)) return;
  return categories.find(([, pattern]) => pattern.test(basename))?.[0];
}

export function Deliverables({ team, taskId, plan, repos }: {
  team: string; taskId: string; plan: BoardTask[]; repos: Repository[];
}) {
  const [selectedUrl, select] = useState<string | null>(null);
  const { files, queries } = useNodeFiles(plan.filter(n => n.status === 'completed'));
  const prefix = 'development/' + taskId + '/';
  const catalog = useQuery({
    queryKey: ['development-documents', team, taskId],
    queryFn: () => listCollaborationFiles({ team }, prefix),
    retry: false,
  });
  const documents: { name: string; owner?: string; url: string; node?: NodeFile }[] = files.filter(({ file }) => file.kind === 'output' && file.version && !file.sensitive)
    .map(node => ({ node, name: node.file.name, owner: node.task.assignedTo, url: fileUrl(node.task, node.file) }));
  for (const item of catalog.data?.objects ?? []) {
    if (!item.isPrefix && item.key.startsWith(prefix) && !isSensitiveObjectKey(item.key) && !/[\\/]/.test(item.key.slice(prefix.length))) {
      documents.push({ name: item.key.slice(prefix.length), owner: '团队文件', url: collaborationFilesUrl({ team }, { key: item.key }) });
    }
  }
  const selected = documents.find(item => item.url === selectedUrl);
  const loading = catalog.isPending || queries.some(q => q.isPending);
  const failed = catalog.isError || queries.some(q => q.isError);
  const pulls = new Map(repos.filter(r => r.url && r.status === 'draft').map(r => [r.url!, r.repo]));
  return <div className={css.documents}>
    {failed && <p role="alert">部分产物目录读取失败，请重新打开研发产物重试。</p>}
    {[...categories.map(([title]) => title), '其他节点产物'].map(title => {
      const group = documents.filter(item => (documentCategory(item.name) ?? '其他节点产物') === title);
      return <section key={title}><h3>{title}</h3>
        {group.length ? group.map(item => <div className={css.documentRow} key={item.url}>
          {previewable.test(item.name)
            ? <button type="button" aria-haspopup="dialog" onClick={() => select(item.url)}>{item.name}</button>
            : <span>{item.name}</span>}
          <small>{item.owner}</small>
          <a href={item.url} download={item.name} aria-label={'下载 ' + item.name}>下载</a>
        </div>) : <small>{loading ? '读取中…' : failed ? '暂未读取到' : '暂无交付'}</small>}
      </section>;
    })}
    {selected && <ArtifactPreviewDialog key={selected.url} source={selected.node ?? { name: selected.name, url: selected.url, team }}
      onClose={() => select(null)} />}
    <section><h3>提交的 PR 链接</h3>
      {pulls.size ? [...pulls].map(([url, repo]) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">
        {repo} #{url.split('/').filter(Boolean).at(-1)} ↗
      </a>) : <small>暂无已提交的 PR 记录</small>}
    </section>
  </div>;
}
