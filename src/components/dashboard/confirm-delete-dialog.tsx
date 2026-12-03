'use client';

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
import { $t } from '@/lib/i18n';

interface ConfirmDeleteDialogProps {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  resourceType: string;
  itemName: string;
  onConfirm: () => void;
  isLoading?: boolean;
}

export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  resourceType,
  itemName,
  onConfirm,
  isLoading = false,
}: ConfirmDeleteDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{$t('components.dashboard.confirm-delete-dialog.ConfirmDeleteDialog.1')}</AlertDialogTitle>
          <AlertDialogDescription>
            {$t('components.dashboard.confirm-delete-dialog.ConfirmDeleteDialog.2', resourceType, itemName)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLoading}>{$t('components.dashboard.confirm-delete-dialog.ConfirmDeleteDialog.3')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            disabled={isLoading}
            className="bg-destructive text-destructive-foreground"
          >
            {isLoading ? $t('components.dashboard.confirm-delete-dialog.ConfirmDeleteDialog.4') : $t('components.dashboard.confirm-delete-dialog.ConfirmDeleteDialog.5')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
