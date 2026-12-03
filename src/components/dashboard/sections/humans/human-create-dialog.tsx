'use client';

import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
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
import type { CreateHumanRequest } from '@/lib/agentteams-api';
import { PERMISSION_LABELS, PERMISSION_LEVELS } from './human-types';
import { TeamAccessField, type TeamCandidateSource } from './team-access-field';
import { $t } from '@/lib/i18n';

export function HumanCreateDialog({
  open,
  value,
  onChange,
  isPending,
  teamSource,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  value: CreateHumanRequest;
  onChange: (_next: CreateHumanRequest) => void;
  isPending: boolean;
  teamSource: TeamCandidateSource;
  onOpenChange: (_open: boolean) => void;
  onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.1')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="human-create-name">{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.2')}</Label>
            <Input
              id="human-create-name"
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="human-name"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="human-create-display-name">{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.3')}</Label>
            <Input
              id="human-create-display-name"
              value={value.displayName}
              onChange={(e) => onChange({ ...value, displayName: e.target.value })}
              placeholder={$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.4')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="human-create-email">{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.5')}</Label>
            <Input
              id="human-create-email"
              value={value.email || ''}
              onChange={(e) => onChange({ ...value, email: e.target.value || undefined })}
              placeholder="user@example.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="human-create-permission">{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.6')}</Label>
            <Select
              // CR scale (1=administrator 2=team member 3=Worker): default 2, never default to administrator
              value={String(value.permissionLevel ?? 2)}
              onValueChange={(v) =>
                onChange({ ...value, permissionLevel: Number(v) as 1 | 2 | 3 })
              }
            >
              <SelectTrigger id="human-create-permission" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERMISSION_LEVELS.map((lvl) => (
                  <SelectItem key={lvl} value={String(lvl)}>
                    {lvl} - {PERMISSION_LABELS[lvl]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="human-create-teams">{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.7')}</Label>
            <TeamAccessField
              triggerId="human-create-teams"
              selected={value.accessibleTeams ?? []}
              source={teamSource}
              onChange={(next) =>
                onChange({
                  ...value,
                  accessibleTeams: next.length > 0 ? next : undefined,
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.8')}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="human-create-workers">{$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.9')}</Label>
            <Input
              id="human-create-workers"
              value={value.accessibleWorkers?.join(', ') || ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  accessibleWorkers: e.target.value
                    ? e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                    : undefined,
                })
              }
              placeholder="worker1, worker2, worker3"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.10')}
          </Button>
          <Button
            className="min-h-11"
            onClick={onSubmit}
            disabled={!value.name || !value.displayName || isPending}
          >
            {isPending ? $t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.11') : $t('components.dashboard.sections.humans.human-create-dialog.HumanCreateDialog.12')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
