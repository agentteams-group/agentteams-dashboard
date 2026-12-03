'use client';

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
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

export function HumanDeleteDialog({
  open,
  humanName,
  isPending,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  humanName: string;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const matched = typed.trim() === humanName;

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            {$t('components.dashboard.sections.humans.human-delete-dialog.HumanDeleteDialog.1', humanName)}
          </DialogTitle>
          <DialogDescription className="break-words">
            {$t('components.dashboard.sections.humans.human-delete-dialog.HumanDeleteDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-1">
          <Label htmlFor="human-delete-confirm">
            {$t('components.dashboard.sections.humans.human-delete-dialog.HumanDeleteDialog.3', humanName)}
          </Label>
          <Input
            id="human-delete-confirm"
            value={typed}
            placeholder={humanName}
            autoComplete="off"
            disabled={isPending}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            {$t('components.dashboard.sections.humans.human-delete-dialog.HumanDeleteDialog.4')}
          </Button>
          <Button
            variant="destructive"
            className="min-h-11"
            onClick={onConfirm}
            disabled={!matched || isPending}
          >
            {isPending ? $t('components.dashboard.sections.humans.human-delete-dialog.HumanDeleteDialog.5') : $t('components.dashboard.sections.humans.human-delete-dialog.HumanDeleteDialog.6')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
