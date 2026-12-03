'use client';

// Manager document (SOUL.md / AGENTS.md) view + edit dialog: monospace textarea, second confirmation before
// saving. The Controller writes only when content is non-empty (UpdateManager: `if req.Soul != ""`),
// so an empty draft can't clear existing content — block locally and explain, rather than produce "saved but unchanged".

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { $t } from '@/lib/i18n';

export type ManagerDocKind = 'soul' | 'agents';

export const MANAGER_DOC_META: Record<ManagerDocKind, { file: string; hint: string }> = {
  soul: { file: 'SOUL.md', get hint() { return $t('components.dashboard.sections.managers.manager-doc-dialog.MANAGER_DOC_META.1'); } },
  agents: { file: 'AGENTS.md', get hint() { return $t('components.dashboard.sections.managers.manager-doc-dialog.MANAGER_DOC_META.2'); } },
};

export function ManagerDocDialog({
  open,
  kind,
  initial,
  saving,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  kind: ManagerDocKind;
  initial: string;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (_draft: string) => void;
}) {
  const meta = MANAGER_DOC_META[kind];
  const [draft, setDraft] = useState(initial);
  const [initMarker, setInitMarker] = useState(initial);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (initMarker !== initial) {
    setInitMarker(initial);
    setDraft(initial);
  }
  // Re-draft from the current spec on each open (unsaved changes don't persist after cancel and reopen).
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDraft(initial);
      setLocalError(null);
      setConfirmOpen(false);
    }
  }

  const changed = draft !== initial;

  const requestSave = () => {
    if (draft.trim() === '' && initial.trim() !== '') {
      setLocalError($t('components.dashboard.sections.managers.manager-doc-dialog.requestSave.1'));
      return;
    }
    setLocalError(null);
    setConfirmOpen(true);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
        <DialogContent className="flex h-[86vh] max-w-none flex-col gap-0 overflow-hidden p-0 w-[min(96vw,960px)] max-sm:h-[100dvh] max-sm:w-full max-sm:rounded-none">
          <DialogHeader className="shrink-0 border-b px-5 py-3 text-left">
            <DialogTitle>{$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.1', meta.file)}</DialogTitle>
            <DialogDescription>{meta.hint}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 p-4">
            <textarea
              aria-label={$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.2', meta.file)}
              className="h-full min-h-[300px] w-full resize-none rounded-md border bg-background p-3 font-mono text-xs leading-relaxed"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={
                kind === 'soul'
                  ? $t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.3')
                  : $t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.4')
              }
            />
          </div>

          <DialogFooter className="shrink-0 border-t px-5 py-3">
            {localError ? (
              <p role="alert" className="mr-auto text-xs text-destructive">
                {localError}
              </p>
            ) : (
              <p className="mr-auto text-xs text-muted-foreground">
                {$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.6', draft.length, changed ? $t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.5') : '')}
              </p>
            )}
            <Button variant="outline" onClick={onCancel}>
              {$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.7')}
            </Button>
            <Button disabled={!changed || saving} onClick={requestSave}>
              {saving ? (
                <>
                  <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                  {$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.8')}
                </>
              ) : (
                $t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.9')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.10', meta.file)}</AlertDialogTitle>
            <AlertDialogDescription>
              {$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.11', meta.file)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.12')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={() => {
                setConfirmOpen(false);
                onSubmit(draft);
              }}
            >
              {$t('components.dashboard.sections.managers.manager-doc-dialog.ManagerDocDialog.13')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
