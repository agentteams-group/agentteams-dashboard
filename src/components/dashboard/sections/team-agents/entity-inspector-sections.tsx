'use client';

import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import type { EntityInspectorEntity } from './entity-inspector';
import { ManagerDetailDialog } from './manager-detail-dialog';
import { TeamSectionDialog } from './team-section-dialog';
import { WorkerDetailDialog } from './worker-detail-dialog';

export interface EntitySectionDialogsProps {
  /** Current entity (null = all closed). The dialog routes by kind to the corresponding large detail dialog. */
  entity: EntityInspectorEntity | null;
  /** Section dialog open state. */
  open: boolean;
  /** Section id to jump to directly (Inspector section button / deep link ?panel=); default falls to the panel's default section. */
  initialTab?: string | null;
  /** Dialog form: 'section' shows the section directly / 'full' the whole panel (single column). */
  chrome: 'full' | 'section';
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  /** Member / admin candidates for the team dialog (used only by team entities). */
  allTeams?: TeamResponse[];
  /** Worker list for the team dialog (member health / counting convention). */
  workers: WorkerResponse[];
  onOpenChange: (_open: boolean) => void;
  onChanged?: () => void;
  onDeleted?: () => void;
}

/**
 * Shared wiring for Inspector "section button → large detail dialog" (single implementation):
 * shared by the workbench (triple right column / dual drawer / single drill-down) and the card edit drawer
 * (WorkerDrawer), routing by entity.kind to
 * TeamDetailDialog / WorkerDetailDialog / ManagerDetailDialog——
 * exactly matching the workbench section dialog mapping.
 * The three dialogs are mutually exclusive (only one entity kind at a time); one opens only when both open and kind are satisfied.
 */
export function EntitySectionDialogs({
  entity,
  open,
  initialTab,
  chrome,
  modelOptions,
  sessionIssue,
  userLevel,
  allTeams,
  workers,
  onOpenChange,
  onChanged,
  onDeleted,
}: EntitySectionDialogsProps) {
  const team = entity?.kind === 'team' ? entity.team : null;
  const worker = entity?.kind === 'worker' ? entity.worker : null;
  const manager = entity?.kind === 'manager' ? entity.manager : null;
  return (
    <>
      <TeamSectionDialog
        open={open && entity?.kind === 'team'}
        onOpenChange={onOpenChange}
        team={team}
        allTeams={allTeams}
        workers={workers}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onChanged={onChanged}
        onDeleted={onDeleted}
        initialTab={initialTab ?? undefined}
        chrome={chrome}
      />
      <WorkerDetailDialog
        open={open && entity?.kind === 'worker'}
        onOpenChange={onOpenChange}
        worker={worker}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onChanged={onChanged}
        onDeleted={onDeleted}
        initialTab={initialTab ?? undefined}
        chrome={chrome}
      />
      <ManagerDetailDialog
        open={open && entity?.kind === 'manager'}
        onOpenChange={onOpenChange}
        manager={manager}
        modelOptions={modelOptions}
        sessionIssue={sessionIssue}
        userLevel={userLevel}
        onChanged={onChanged}
        initialTab={initialTab ?? undefined}
        chrome={chrome}
      />
    </>
  );
}
