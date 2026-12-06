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
import { useState } from 'react';
import type { UpdateManagerRequest } from '@/lib/agentteams-api';
import {
  buildModelCandidateCatalog,
  type ModelSelectionOption,
} from '@/lib/model-catalog';
import { ModelPicker } from '@/components/dashboard/sections/shared/model-picker';
import { CREATABLE_MANAGER_RUNTIMES, isLegacyCopaw } from '@/lib/runtime-options';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export type ManagerEditForm = UpdateManagerRequest & { name?: string };

export function ManagerEditDialog({
  open,
  managerName,
  value,
  onChange,
  isPending,
  onOpenChange,
  onSubmit,
  modelOptions,
  modelProvider,
  sessionIssue,

}: {
  open: boolean;
  managerName: string | null;
  value: ManagerEditForm;
  onChange: (_next: ManagerEditForm) => void;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onSubmit: () => void;
  modelOptions: ModelSelectionOption[];
  /** Controller current value (not written back if unchanged; only real changes appear in the form). */
  modelProvider?: string;
  sessionIssue?: string | null;

}) {
  const initialProvider = (modelProvider ?? '').trim();
  const [provider, setProvider] = useState(initialProvider);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setProvider(initialProvider);
  }
  const modelCatalog = buildModelCandidateCatalog(modelOptions ?? []);
  const handleModelChange = (nextProvider: string, nextModel: string) => {
    const trimmed = nextProvider.trim();
    setProvider(nextProvider);
    const next: ManagerEditForm = { ...value, model: nextModel };
    // Include provider only if actually changed and non-empty; unchanged (or reverted) = not sent, keep controller value.
    if (trimmed && trimmed !== initialProvider) next.modelProvider = trimmed;
    else delete next.modelProvider;
    onChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.1')}{managerName}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label>{$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.2')}</Label>
              <InfoTip label={$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.3')}>
                {$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.4')}
              </InfoTip>
            </div>
            <ModelPicker
              providers={modelCatalog.providers}
              provider={provider}
              model={value.model ?? ''}
              modelsByProvider={modelCatalog.modelsByProvider}
              allModels={modelCatalog.models}
              modelPlaceholder={$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.5')}
              providerPlaceholder={$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.6')}
              onChange={handleModelChange}
            />
            {sessionIssue ? (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
                {$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.7', sessionIssue)}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.8')}</Label>
            <Select
              value={value.runtime || ''}
              disabled
            >
              <SelectTrigger className="w-full min-w-0">
                <SelectValue placeholder={$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.9')} />
              </SelectTrigger>
              <SelectContent>
                {isLegacyCopaw(value.runtime) && (
                  <SelectItem value="copaw" disabled>
                    {$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.10')}
                  </SelectItem>
                )}
                {CREATABLE_MANAGER_RUNTIMES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.11')}
            </p>
            {isLegacyCopaw(value.runtime) && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.12')}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.13')}</Label>
            <Input
              value={value.image || ''}
              onChange={(e) => onChange({ ...value, image: e.target.value })}
              placeholder={$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.14')}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.15')}
          </Button>
          <Button
            onClick={onSubmit}
            disabled={isPending}
          >
            {isPending ? $t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.16') : $t('components.dashboard.sections.managers.manager-edit-dialog.ManagerEditDialog.17')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
