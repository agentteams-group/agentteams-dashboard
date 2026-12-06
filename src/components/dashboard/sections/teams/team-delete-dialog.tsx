'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { $t } from '@/lib/i18n';

export function TeamDeleteDialog({ teamName, deleting, onCancel, onConfirm }: {
  teamName: string;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const confirmId = useId();
  const [confirmName, setConfirmName] = useState('');
  const canDelete = confirmName.trim() === teamName && !deleting;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !deleting) onCancel(); }}>
      <DialogContent className="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.teams.team-delete-dialog.TeamDeleteDialog.1', teamName)}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.teams.team-delete-dialog.TeamDeleteDialog.2')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 py-2">
          <Label htmlFor={confirmId} className="text-xs">{$t('components.dashboard.sections.teams.team-delete-dialog.TeamDeleteDialog.3')}</Label>
          <Input
            id={confirmId}
            className="min-h-11 text-xs sm:min-h-9"
            value={confirmName}
            placeholder={teamName}
            disabled={deleting}
            onChange={(event) => setConfirmName(event.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={deleting} onClick={onCancel}>{$t('components.dashboard.sections.teams.team-delete-dialog.TeamDeleteDialog.4')}</Button>
          <Button
            variant="destructive"
            className="min-h-11 sm:min-h-9"
            data-testid="danger-delete-confirm"
            disabled={!canDelete}
            onClick={onConfirm}
          >
            {deleting ? $t('components.dashboard.sections.teams.team-delete-dialog.TeamDeleteDialog.5') : $t('components.dashboard.sections.teams.team-delete-dialog.TeamDeleteDialog.6')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
