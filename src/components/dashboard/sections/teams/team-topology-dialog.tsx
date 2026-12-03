'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import { TeamTopologyDiagram } from './team-topology';
import { $t } from '@/lib/i18n';

export function TeamTopologyDialog({
  team,
  workers,
  onOpenChange,
}: {
  team: TeamResponse | null;
  workers: WorkerResponse[];
  onOpenChange: (_open: boolean) => void;
}) {
  return (
    <Dialog open={!!team} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-w-[95vw] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.teams.team-topology-dialog.TeamTopologyDialog.1')}{team?.name}</DialogTitle>
        </DialogHeader>
        {team && <TeamTopologyDiagram team={team} workers={workers} />}
      </DialogContent>
    </Dialog>
  );
}
