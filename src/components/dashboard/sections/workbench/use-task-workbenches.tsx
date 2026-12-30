'use client';
import { audioName, awaitingDelivery, discoverWorkbenches, workbenchRules } from './discovery';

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
    ...metaFiles.filter(file => !file.sensitive).map(file => file.name),
    ...(meta?.deliverables ?? []).map(item => typeof item === 'string' ? item : item.name || item.path)];
  // Only untagged plans need discovery. An explicit [] opts out of all workbenches.
  const selection = meta?.workbenches;
  const tagged = Array.isArray(selection);
  const automatic = !tagged && !(hasTaskMeta(task) && isPending);
  const discover = automatic && hints.some(value => typeof value === 'string' && /ppt|演示稿|演示文稿|幻灯片|slides?|powerpoint|视频|短剧|分镜|成片|短片|剪辑|审片|video|storyboard|\.(mp4|webm|mov|m4v)\b/i.test(value));
  // A reference in the brief can trigger discovery, but only a requested
  // deliverable or production title opens a workspace before any file exists.
  const titles = [task.title, ...graphNodes.map(node => node.title)];
  const pendingReview = task.kind !== 'project-summary' && awaitingDelivery(meta?.status ?? task.status);
  const suggested = discoverWorkbenches(meta, titles, [], pendingReview);
  const probe = discover || (automatic && ['music', 'slides', 'review'].some(key => suggested.has(key)));
  const live = ['slides', 'review', 'music'].includes(view) && (automatic || suggested.has(view));
  const { files } = useNodeFiles(filesNodes.filter(hasTaskMeta), live ? 'live' : probe ? 'discover' : 'cache');
  // PPT and video keep their explicit confirmation gate for protected drafts.
  const locators = files.filter(entry => entry.file.name === 'preview/current.json');
  const reviewers = [task, ...graphNodes].map(node => node.assignedTo).filter(Boolean);
  const decks = reviewDecks(files, meta?.task_completion?.artifacts);
  const videos = files.filter(({ file }) => isVideoFile(file.name))
    .sort((a, b) => Number(a.file.name.includes('/')) - Number(b.file.name.includes('/')));
  const storyboard = files.find(({ file }) => !file.sensitive && /(?:storyboard|分镜).*\.md$/i.test(file.name) && !/prompt|提示词/i.test(file.name));
  const tracks = files.filter(({ file }) => !file.sensitive && audioName(file.name));
  const detected = discoverWorkbenches(meta, titles, files.filter(entry => !entry.file.sensitive).map(entry => entry.file.name), pendingReview, task.spec);
  const visible = (key: string) => tagged ? detected.has(key) : automatic && (detected.has(key) || view === key);
  const showSlides = visible('slides') || (automatic && decks.length > 0);
  const showVideo = visible('review') || (automatic && (videos.length > 0 || (pendingReview && !!storyboard)));
  const showMusic = visible('music') && (tagged || task.kind !== 'project-summary');
  const showDevelopment = task.kind !== 'project-summary' && visible('development');
  const plan = graphNodes.filter(node => node.runId !== task.runId);
  const roomId = task.executionRoomId || meta?.room_id || plan.find(child => child.executionRoomId)?.executionRoomId;
  const common = { task, reviewers, roomId, onClose };

  const entries = [
    { visible: showSlides, view: workbenchRules.ppt.view, label: workbenchRules.ppt.label, loading: '正在打开 PPT 工作台…',
      content: <SlideReview {...common} locators={locators} decks={decks} /> },
    { visible: showVideo, view: workbenchRules.video.view, label: workbenchRules.video.label, loading: '正在打开审片工作台…',
      content: <VideoReview {...common} locators={locators} videos={videos} storyboard={storyboard} /> },
    { visible: showMusic, view: workbenchRules.music.view, label: workbenchRules.music.label, loading: '正在打开音乐制作工作台…',
      content: <Music {...common} tracks={tracks} /> },
    { visible: showDevelopment, view: workbenchRules.development.view, label: workbenchRules.development.label, loading: '正在打开研发工作台…',
      content: <Development {...common} topology={topology} plan={plan} description={meta?.description || meta?.spec || task.spec} /> },
  ];
  return {
    workbenches: entries.filter(item => item.visible),
    otherViews: automatic && task.kind === 'main' ? entries.filter(item => !item.visible) : [],
  };
}
