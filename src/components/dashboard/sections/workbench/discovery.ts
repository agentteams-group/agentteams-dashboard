import type { TaskMetaDetail } from '../task-detail-sheet';
import { musicTitle } from './music/discovery';

export const awaitingDelivery = (status: string) => ['pending', 'planned', 'assigned', 'in_progress', 'submitted', 'revision', 'blocked'].includes(status);

export const audioName = (name: string) => /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(name);

// Client extensions own their URL keys, intent recognition and artifact formats.
// Task execution does not need to know about new views.
export const workbenchRules = {
  ppt: { view: 'slides', label: 'PPT 审稿', title: (value: string) => /(?:pptx?|幻灯片|演示文稿|演示稿|powerpoint|\bslides?\b)/i.test(value), file: (name: string) => /\.pptx?$/i.test(name) },
  video: { view: 'review', label: '视频审片', title: (value: string) => /短剧|分镜|审片|视频(?:生成|剪辑|制作|创作|审阅|合成|任务|返工|工作台|$)|(?:制作|创作|生成|剪辑|合成|交付).{0,14}视频|\b(?:storyboard|video (?:editing|production|generation))\b/i.test(value), file: (name: string) => /\.(mp4|webm|mov|m4v)$/i.test(name) },
  music: { view: 'music', label: '音乐制作', title: musicTitle, file: audioName },
  development: { view: 'development', label: '研发工作台', title: (value: string) => /研发|开发|编程|代码|重构|单元测试|前端|后端|(?:提交|创建|发起|提)\s*(?:一?个\s*)?(?:PR|MR)\b|\b(?:open|create|submit)\s+(?:a\s+)?(?:PR|MR)\b|修复.{0,10}(问题|缺陷|故障|报错|崩溃)|\b(bugfix|bug|coding|refactor|implement|github|git|repository|pull request|fix (?:a |the )?(?:crash|regression))\b|\.(tsx?|jsx?|go|py|rs|java|vue|swift|kt|patch|diff)\b/i.test(value),
    file: (name: string) => /\.(diff|patch|swift|kt|go|rs|jsx?|tsx?|java|py|vue|html|css|sh|sql)$/i.test(name) },
} as const;

export function workbenchView(key: string | null) {
  return Object.entries(workbenchRules).find(([id, rule]) => id === key || rule.view === key)?.[1].view;
}

export function discoverWorkbenches(meta: TaskMetaDetail | undefined, titles: string[], files: string[], pending: boolean, taskSpec?: string) {
  const declared = (meta?.deliverables ?? []).map(item => typeof item === 'string' ? item : item.name || item.path || '');
  const names = [
    ...files,
    ...Object.values(meta?.task_files?.artifacts ?? {}).filter(file => !file.sensitive).map(file => file.name || ''),
    ...(meta?.task_completion?.artifacts ?? []).filter(file => !file.sensitive).map(file => file.name),
  ];
  const selected = new Set<string>();
  for (const [key, rule] of Object.entries(workbenchRules)) {
    if (Array.isArray(meta?.workbenches)) {
      if (meta.workbenches.includes(key)) selected.add(rule.view);
      continue;
    }
    const hints = key === 'development' ? [...titles, ...declared, taskSpec || '', meta?.spec || '', meta?.description || ''] : titles;
    if (names.some(rule.file) || ((pending || key === 'music' || key === 'development') &&
        (declared.some(rule.file) || hints.some(rule.title)))) selected.add(rule.view);
  }
  return selected;
}
