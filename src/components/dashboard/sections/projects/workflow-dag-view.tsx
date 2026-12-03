'use client';

import { useMemo } from 'react';
import { GitBranch, Loader2 } from 'lucide-react';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { useProjectWorkflow } from '@/hooks/use-projects';
import { ProjectDagSvg } from '@/components/dashboard/project-dag-svg';
import { buildWorkflowDag } from '@/lib/project-dag';
import { WORKFLOW_NODE_FILL } from './workflow-config';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { openChatRoom } from '@/lib/open-chat-room';
import { $t } from '@/lib/i18n';

// ----- Workflow DAG view (topo) -----

export function WorkflowDagView({
  projectId,
  teamId,
}: {
  projectId: string;
  teamId?: string;
}) {
  const { data: wf, isLoading, isError } = useProjectWorkflow(projectId, teamId);
  // Stuck node location (F5.1): responsible Agent name → roomID, click to go straight to its conversation.
  const { data: workers } = useWorkers();
  const dag = useMemo(
    () =>
      wf
        ? buildWorkflowDag(
            wf.nodes.map((n) => ({
              id: n.id,
              name: n.name,
              status: n.status,
              ...(n.assignee ? { assignee: n.assignee } : {}),
            })),
            wf.edges.map((e) => ({
              source: e.source,
              target: e.target,
              ...(e.conditional === true ? { conditional: true } : {}),
            })),
            wf.next,
          )
        : { nodes: [], edges: [], externalDeps: [] as string[] },
    [wf],
  );

  const stuckNodeOwnerRoom = (nodeId: string): string | undefined => {
    const node = dag.nodes.find((n) => n.id === nodeId);
    if (!node?.assignee) return undefined;
    return workers?.find((w) => w.name === node.assignee)?.roomID;
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-10 text-muted-foreground text-sm gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />{$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.1')}
      </div>
    );
  }
  if (isError || !wf) {
    return (
      <p className="text-center py-10 text-muted-foreground text-sm">
        {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.2')}
      </p>
    );
  }
  if (dag.nodes.length === 0) {
    return <SectionEmptyState icon={GitBranch} title={$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.3')} />;
  }
  if (dag.edges.length === 0 && dag.nodes.length <= 1) {
    return (
      <p className="text-center py-10 text-muted-foreground text-sm italic">
        {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.4')}
      </p>
    );
  }

  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
        <GitBranch className="h-3 w-3" />
        {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.5')}
        <span className="text-xs text-muted-foreground/70 font-normal">
          {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.6', dag.nodes.length, dag.edges.length)}
          {dag.externalDeps.length > 0 && $t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.7', dag.externalDeps.length)}
        </span>
      </p>
      <div className="rounded-lg border bg-background/40 overflow-x-auto p-2">
        <ProjectDagSvg
          dag={dag}
          nodeColors={WORKFLOW_NODE_FILL}
          title={$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.8', wf.title)}
          onStuckNodeClick={(nodeId) => openChatRoom(stuckNodeOwnerRoom(nodeId))}
        />
        <p className="mt-1.5 text-xs text-muted-foreground/70">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-500 mr-1 align-middle" aria-hidden="true" />
          {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.9')}
          <span className="inline-block w-4 border-t border-dashed border-muted-foreground ml-3 mr-1 align-middle" aria-hidden="true" />
          {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.10')}
          <span className="inline-block w-2 h-2 rounded-full bg-red-500 ml-3 mr-1 align-middle" aria-hidden="true" />
          {$t('components.dashboard.sections.projects.workflow-dag-view.WorkflowDagView.11')}
        </p>
      </div>
    </div>
  );
}
