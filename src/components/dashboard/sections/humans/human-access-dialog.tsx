'use client';

import { useState } from 'react';
import { Shield } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MemberPicker } from '@/components/dashboard/sections/shared/member-picker';
import { useUpdateHuman } from '@/hooks/use-agentteams-mutations';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import type { HumanConfigRecord, HumanResponse } from '@/lib/agentteams-api';
import {
  PERMISSION_BADGE_CLASSES,
  PERMISSION_LABELS,
  PERMISSION_LEVELS,
} from './human-types';
import { TeamAccessField, uniqueTeamNames } from './team-access-field';
import { $t } from '@/lib/i18n';

function recordList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function HumanAccessDialog({
  open,
  human,
  record,
  teamNames,
  workerNames,
  teamsLoading,
  teamsError,
  teamsErrorMessage,
  onRetryTeams,
  canManage,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  human: HumanResponse;
  record: HumanConfigRecord | null;
  teamNames: string[];
  workerNames: string[];
  teamsLoading?: boolean;
  teamsError?: boolean;
  teamsErrorMessage?: string;
  onRetryTeams?: () => void;
  canManage: boolean;
  onOpenChange: (_open: boolean) => void;
  onSaved: () => void;
}) {
  const updateHuman = useUpdateHuman();
  const currentLevel = record?.permissionLevel ?? human.permissionLevel ?? 2;
  const currentTeams = uniqueTeamNames(recordList(record?.accessibleTeams ?? human.accessibleTeams));
  const currentWorkers = recordList(record?.accessibleWorkers ?? human.accessibleWorkers);

  const [level, setLevel] = useState<number>(currentLevel);
  const [teams, setTeams] = useState<string[]>(currentTeams);
  const [workers, setWorkers] = useState<string[]>(currentWorkers);
  const [error, setError] = useState('');

  const changed =
    level !== currentLevel ||
    teams.join('|') !== currentTeams.join('|') ||
    workers.join('|') !== currentWorkers.join('|');
  const pending = updateHuman.isPending;
  // When the list can't be read, don't judge dangling (keep the existing value; no unfounded blocking).
  const unavailableTeams =
    teamsLoading || teamsError ? [] : teams.filter((name) => !teamNames.includes(name));

  const save = async () => {
    if (!canManage || pending || unavailableTeams.length > 0) return;
    setError('');
    try {
      await updateHuman.mutateAsync({
        name: human.name,
        data: {
          permissionLevel: level as 1 | 2 | 3,
          accessibleTeams: teams,
          accessibleWorkers: workers,
        },
      });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      const prefix = err instanceof ApiError && err.status === 403 ? $t('components.dashboard.sections.humans.human-access-dialog.save.1') : $t('components.dashboard.sections.humans.human-access-dialog.save.2');
      setError(`${prefix}${formatErrorMessage(err)}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="max-w-[95vw] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.1', human.name)}
          </DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto py-1">
          {!canManage && (
            <p role="status" className="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting">
              {$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.3')}
            </p>
          )}
          {error && (
            <p role="alert" className="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="human-access-level">{$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.4')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={String(level)}
                onValueChange={(value) => setLevel(Number(value))}
                disabled={!canManage || pending}
              >
                <SelectTrigger id="human-access-level" className="w-[200px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERMISSION_LEVELS.map((item) => (
                    <SelectItem key={item} value={String(item)}>
                      {item} - {PERMISSION_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Badge variant="outline" className={`text-xs ${PERMISSION_BADGE_CLASSES[level] || ''}`}>
                L{level}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.5')}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="human-access-teams">{$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.6')}</Label>
            <TeamAccessField
              triggerId="human-access-teams"
              selected={teams}
              source={{
                names: teamNames,
                isLoading: teamsLoading,
                isError: teamsError,
                errorMessage: teamsErrorMessage,
                onRetry: onRetryTeams,
              }}
              onChange={setTeams}
              disabled={!canManage || pending}
            />
          </div>

          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.7')}</Label>
            <MemberPicker
              options={workerNames.map((name) => ({ value: name, label: name }))}
              selected={workers}
              onAdd={(name) => setWorkers((prev) => [...prev, name])}
              onRemove={(name) => setWorkers((prev) => prev.filter((item) => item !== name))}
              placeholder={$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.8')}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {$t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.9')}
          </Button>
          <Button
            className="min-h-11"
            onClick={() => void save()}
            disabled={!canManage || pending || !changed || unavailableTeams.length > 0}
          >
            {pending ? $t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.10') : $t('components.dashboard.sections.humans.human-access-dialog.HumanAccessDialog.11')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
