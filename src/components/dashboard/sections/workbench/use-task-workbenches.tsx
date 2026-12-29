'use client';

import { lazy, type ReactNode } from 'react';
import type { BoardTask } from '@/hooks/use-task-board';
import type { TaskMetaDetail } from '../task-detail-sheet';
import { hasTaskMeta } from '../task-detail-nodes';
import { reviewDecks } from './ppt/decks';
import { isVideoFile, useNodeFiles } from '../task-node-artifacts';

const SlideReview = lazy(() => import('./ppt'));
const Development = lazy(() => import('./development'));
const Music = lazy(() => import('./music'));
const VideoReview = lazy(() => import('./video'));

type Props = {
  topology?: ReactNode;
  task: BoardTask;
  graphNodes: BoardTask[];
  filesNodes: BoardTask[];
  meta?: TaskMetaDetail;
  isPending: boolean;
  view: string;
  onClose: () => void;
};

export function useTaskWorkbenches({ topology, task, graphNodes, filesNodes, meta, isPending, view, onClose }: Props) {
  // Probe node catalogs only for likely media work. Other tasks can still expose
  // media through the shared file cache when the user browses node outputs.
  const metaFiles = Object.values(meta?.task_files?.artifacts ?? {});
  const hints = [meta?.summary, meta?.description, meta?.spec,
    ...filesNodes.flatMap(node => [node.title, node.spec]),
    ...metaFiles.map(file => file.name),
    ...(meta?.deliverables ?? []).map(item => typeof item === 'string' ? item : item.name || item.path)];
  // Only untagged plans need discovery. An explicit [] opts out of all workbenches.
  const selection = meta?.workbenches;
  const tagged = Array.isArray(selection);
  const automatic = !tagged && !(hasTaskMeta(task) && isPending);
  const discover = automatic && hints.some(value => typeof value === 'string' && /ppt|演示稿|演示文稿|幻灯片|slides?|powerpoint|视频|短剧|分镜|成片|短片|剪辑|审片|video|storyboard|\.(mp4|webm|mov|m4v)\b/i.test(value));
  // A reference in the brief can trigger discovery, but only a requested
  // deliverable or production title opens a workspace before any file exists.
  const titles = [task.title, ...graphNodes.map(node => node.title)];
  const expected = (meta?.deliverables ?? []).map(item => typeof item === 'string' ? item : item.name || item.path || '');
  const pendingReview = task.kind !== 'project-summary' && ['pending', 'planned', 'assigned', 'in_progress', 'submitted', 'revision', 'blocked'].includes(meta?.status ?? task.status);
  const wantsSlides = expected.some(name => /\.pptx?$/i.test(name)) || titles.some(title => /(?:pptx?|幻灯片|演示文稿|演示稿|powerpoint|\bslides?\b)/i.test(title));
  const wantsVideo = expected.some(isVideoFile) || titles.some(title => /短剧|分镜|审片|视频(?:生成|剪辑|制作|创作|审阅|合成|任务|返工|工作台|$)|(?:制作|创作|生成|剪辑|合成|交付).{0,14}视频|\b(?:storyboard|video (?:editing|production|generation))\b/i.test(title));
  const { files } = useNodeFiles(filesNodes.filter(hasTaskMeta), view === 'slides' || view === 'review' || view === 'music' ? 'live' : discover ? 'discover' : 'cache');
  const locators = files.filter(entry => entry.file.name === 'preview/current.json');
  const reviewers = [task, ...graphNodes].map(node => node.assignedTo).filter(Boolean);
  const decks = reviewDecks(files, meta?.task_completion?.artifacts);
  const videos = files.filter(({ file }) => isVideoFile(file.name))
    .sort((a, b) => Number(a.file.name.includes('/')) - Number(b.file.name.includes('/')));
  const storyboard = files.find(({ file }) => !file.sensitive && /(?:storyboard|分镜).*\.md$/i.test(file.name) && !/prompt|提示词/i.test(file.name));
  const isAudio = (name: string) => /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(name);
  const tracks = files.filter(({ file }) => !file.sensitive && isAudio(file.name));
  const showMusic = tagged ? selection.includes('music') : automatic && task.kind !== 'project-summary' &&
    (view === 'music' || tracks.length > 0 || expected.some(isAudio) || titles.some(title => /音乐制作|(?:创作|生成|制作|改编)[^。！？\n]*纯音乐|写歌|改歌|配乐|编曲|作曲|(?:创作|生成|制作|改编|写).{0,10}(?:歌曲|音乐|首歌)|\b(?:music production|(?:write|compose|produce|make) (?:a |an )?(?:song|soundtrack|score|music))\b/i.test(title)));
  const showSlides = tagged ? selection.includes('ppt') : automatic && (decks.length > 0 || (pendingReview && wantsSlides) || view === 'slides');
  const showVideo = tagged ? selection.includes('video') : automatic && (videos.length > 0 || (pendingReview && (wantsVideo || !!storyboard)) || view === 'review');
  const showDevelopment = task.kind !== 'project-summary' && (tagged ? selection.includes('development') :
    automatic && (view === 'development' ||
    [...titles, ...expected, task.spec, meta?.description].some(text =>
      text && /研发|开发|编程|代码|重构|单元测试|前端|后端|修复.{0,10}(问题|缺陷|故障|报错|崩溃)|\b(bugfix|bug|coding|refactor|implement|github|git|repository|pull request|fix (?:a |the )?(?:crash|regression))\b|\.(tsx?|jsx?|go|py|rs|java|vue)\b/i.test(text))));

  const plan = graphNodes.filter(node => node.runId !== task.runId);
  const roomId = task.executionRoomId || meta?.room_id || plan.find(child => child.executionRoomId)?.executionRoomId;
  const common = { task, reviewers, roomId, onClose };

  const entries = [
    { visible: showSlides, view: 'slides', label: 'PPT 审稿', loading: '正在打开 PPT 工作台…',
      content: <SlideReview {...common} locators={locators} decks={decks} /> },
    { visible: showVideo, view: 'review', label: '视频审片', loading: '正在打开审片工作台…',
      content: <VideoReview {...common} locators={locators} videos={videos} storyboard={storyboard} /> },
    { visible: showMusic, view: 'music', label: '音乐制作', loading: '正在打开音乐制作工作台…',
      content: <Music {...common} tracks={tracks} /> },
    { visible: showDevelopment, view: 'development', label: '研发工作台', loading: '正在打开研发工作台…',
      content: <Development {...common} topology={topology} plan={plan} description={meta?.description || meta?.spec || task.spec} /> },
  ];
  return {
    workbenches: entries.filter(item => item.visible),
    otherViews: automatic && task.kind === 'main' ? entries.filter(item => !item.visible) : [],
  };
}
