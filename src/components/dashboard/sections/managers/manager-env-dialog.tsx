'use client';

// Manager Env dialog: reuses the Worker's kv row editor (same validation: variable name format / duplicates /
// NUL). Save replaces the whole table.
//
// The entry follows envEditable returned by the Controller; after saving, the detail panel reads back to confirm.

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { WorkerEnvEditor } from '@/components/dashboard/sections/workers/worker-env-editor';
import { $t } from '@/lib/i18n';

export function ManagerEnvDialog({
  open,
  managerName,
  value,
  saving,
  onCancel,
  onSubmit,
  error,
}: {
  open: boolean;
  managerName: string;
  value: Record<string, string>;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (_env: Record<string, string>) => void;
  error?: string | null;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(value);
  const [valid, setValid] = useState(true);
  const [initMarker, setInitMarker] = useState(managerName);
  const [wasOpen, setWasOpen] = useState(open);
  if (initMarker !== managerName) {
    setInitMarker(managerName);
    setDraft(value);
  }
  // Re-draft from the current spec on each open (unsaved changes don't persist after cancel and reopen).
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDraft(value);
      setValid(true);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-env-dialog.ManagerEnvDialog.1', managerName)}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.managers.manager-env-dialog.ManagerEnvDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto py-2">
          <WorkerEnvEditor value={value} onChange={setDraft} onValidityChange={setValid} resource="Manager" />
        </div>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {$t('components.dashboard.sections.managers.manager-env-dialog.ManagerEnvDialog.3')}
          </Button>
          <Button disabled={saving || !valid} onClick={() => onSubmit(draft)}>
            {saving ? $t('components.dashboard.sections.managers.manager-env-dialog.ManagerEnvDialog.4') : $t('components.dashboard.sections.managers.manager-env-dialog.ManagerEnvDialog.5')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
