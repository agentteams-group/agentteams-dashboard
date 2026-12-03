'use client';

import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { UpdateTeamRequest, WorkerResponse } from '@/lib/agentteams-api';
import { workerPickerLabel } from '@/components/dashboard/sections/shared/member-picker';
import { $t } from '@/lib/i18n';

export type TeamEditForm = UpdateTeamRequest & { name?: string };

/**
 * Edit team (matches plugin team config: members are replaced/removed/added from existing Workers;
 * editing has no auto-creation semantics, a name that cannot be picked in the UI = no dangling reference).
 */
export function TeamEditDialog({
  open,
  teamName,
  value,
  onChange,
  isPending,
  onOpenChange,
  onSubmit,
  workers,
}: {
  open: boolean;
  teamName: string | null;
  value: TeamEditForm;
  onChange: (_next: TeamEditForm) => void;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onSubmit: () => void;
  workers: WorkerResponse[];
}) {
  const workerNames = value.workerNames ?? [];
  // Fallback guard: existing members loaded from the server may be stale (deleted Workers):
  // ghost names not selectable in the UI are still flagged red + block submit (avoids a raw server 400).
  const missingWorkerNames = workerNames.filter(
    (name) => !workers.some((worker) => worker.name === name),
  );
  const workerOptions = workers
    .filter((worker) => !workerNames.includes(worker.name))
    .map((worker) => ({
      value: worker.name,
      label: workerPickerLabel(worker.name, worker.model),
    }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.1')}{teamName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.2')}</Label>
            <Input
              value={value.teamName || ''}
              onChange={(e) => onChange({ ...value, teamName: e.target.value })}
              placeholder={$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.3')}
            />
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.4')}</Label>
            <Textarea
              value={value.description || ''}
              onChange={(e) => onChange({ ...value, description: e.target.value })}
              placeholder={$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.5')}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.6')}</Label>
            {workerNames.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {workerNames.map((name) => (
                  <span
                    key={name}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${
                      missingWorkerNames.includes(name)
                        ? 'border-red-400 bg-red-500/10 text-red-600 dark:text-red-400'
                        : 'border-border bg-muted/50'
                    }`}
                  >
                    {name}
                    <button
                      type="button"
                      aria-label={$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.7', name)}
                      onClick={() =>
                        onChange({
                          ...value,
                          workerNames: workerNames.filter((w) => w !== name),
                        })
                      }
                      className="text-muted-foreground hover:text-foreground"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            {workerOptions.length > 0 ? (
              <Select
                onValueChange={(name) =>
                  onChange({ ...value, workerNames: [...workerNames, name] })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.8')} />
                </SelectTrigger>
                <SelectContent>
                  {workerOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              workerNames.length > 0 && (
                <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.9')}</p>
              )
            )}
            {missingWorkerNames.length > 0 && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.11', missingWorkerNames.join($t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.10')))}
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.12')}
          </Button>
          <Button
            onClick={onSubmit}
            disabled={missingWorkerNames.length > 0 || isPending}
          >
            {isPending ? $t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.13') : $t('components.dashboard.sections.teams.team-edit-dialog.TeamEditDialog.14')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
