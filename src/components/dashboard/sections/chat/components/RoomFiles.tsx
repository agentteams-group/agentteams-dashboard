import { useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery } from '@tanstack/react-query';
import type { BoardTask } from '@/hooks/use-task-board';
import type { CollaborationFileScope } from '@/lib/collaboration-files';
import { taskMetaQuery } from '../../task-detail-sheet';
import { detailNodes, hasTaskMeta, taskFileNodes } from '../../task-detail-nodes';
import { TaskNodeArtifacts } from '../../task-node-artifacts';
import { FilesBrowserPanel } from '../views/worker-files-panel';
import { roomTaskRoot } from './RoomTaskDetailsLink';
import type { RoomTaskData } from './RoomTasksPanel';

function RoomArtifacts({ root, data }: { root: BoardTask; data: RoomTaskData }) {
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useQuery({
    ...taskMetaQuery(root.runId, root.teamId),
    enabled: hasTaskMeta(root),
    refetchInterval: root.kind === 'main' && root.status === 'in_progress' ? 15000 : false,
    throwOnError: false,
  });
  const nodes = taskFileNodes(root, detailNodes(root, data.board.tasks, detail.data), root.teamId);
  const scope = nodes.some(node => node.runId === selected) ? selected : null;
  return <TaskNodeArtifacts compact task={root} nodes={nodes} scope={scope} onScope={setSelected} />;
}

const tabClass = 'flex-1 rounded-md py-1.5 text-xs text-muted-foreground data-[state=active]:bg-card data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-sm';

export function RoomFiles({ scope, compact, data }: {
  scope: CollaborationFileScope;
  compact: boolean;
  data?: RoomTaskData;
}) {
  const directory = <FilesBrowserPanel key={'team' in scope ? scope.team : scope.room} scope={scope} compact={compact} />;
  if ('team' in scope || !data) return directory;
  const root = roomTaskRoot(scope.room, scope.taskId, data);
  if (!root || !data.roots.includes(root)) return directory;
  return <Tabs.Root key={JSON.stringify([scope.room, root.teamId, root.runId])} defaultValue="artifacts" className="flex h-full min-h-0 flex-col">
    <Tabs.List aria-label="文件来源" className="mx-3 mt-3 flex shrink-0 rounded-lg bg-muted p-1">
      <Tabs.Trigger className={tabClass} value="artifacts">节点产物</Tabs.Trigger>
      <Tabs.Trigger className={tabClass} value="directory">文件目录</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="artifacts" className="min-h-0 flex-1"><RoomArtifacts root={root} data={data} /></Tabs.Content>
    <Tabs.Content value="directory" className="min-h-0 flex-1">{directory}</Tabs.Content>
  </Tabs.Root>;
}
