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
import type { CreateManagerRequest } from '@/lib/agentteams-api';
import {
  buildModelCandidateCatalog,
  type ModelSelectionOption,
} from '@/lib/model-catalog';
import { ModelPicker } from '@/components/dashboard/sections/shared/model-picker';
import { CREATABLE_MANAGER_RUNTIMES } from '@/lib/runtime-options';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export function ManagerCreateDialog({
  open,
  value,
  onChange,
  isPending,
  onOpenChange,
  onSubmit,
  modelOptions,
  sessionIssue,

}: {
  open: boolean;
  value: CreateManagerRequest;
  onChange: (_next: CreateManagerRequest) => void;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onSubmit: () => void;
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;

}) {
  const modelCatalog = buildModelCandidateCatalog(modelOptions ?? []);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.1')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.2')}</Label>
            <Input
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="manager-name"
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label>{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.3')}</Label>
              <InfoTip label={$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.4')}>
                <span className="block">{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.5')}</span>
                <span className="mt-1 block">{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.6')}</span>
              </InfoTip>
            </div>
            <ModelPicker
              providers={modelCatalog.providers}
              provider={value.modelProvider ?? ''}
              model={value.model ?? ''}
              modelsByProvider={modelCatalog.modelsByProvider}
              allModels={modelCatalog.models}
              modelPlaceholder={$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.7')}
              providerPlaceholder={$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.8')}
              onChange={(provider, model) =>
                onChange({ ...value, model, modelProvider: provider.trim() || undefined })
              }
            />
            {sessionIssue ? (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
                {$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.9', sessionIssue)}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label>{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.10')}</Label>
              <InfoTip label={$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.11')}>{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.12')}</InfoTip>
            </div>
            <Select
              value={value.runtime || 'qwenpaw'}
              onValueChange={(runtime) => onChange({ ...value, runtime })}
            >
              <SelectTrigger className="w-full min-w-0">
                <SelectValue placeholder={$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.13')} />
              </SelectTrigger>
              <SelectContent>
                {CREATABLE_MANAGER_RUNTIMES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.14')}</Label>
            <Input
              value={value.image || ''}
              onChange={(e) => onChange({ ...value, image: e.target.value })}
              placeholder={$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.15')}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.16')}
          </Button>
          <Button
            onClick={onSubmit}
            disabled={!value.name || isPending}
          >
            {isPending ? $t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.17') : $t('components.dashboard.sections.managers.manager-create-dialog.ManagerCreateDialog.18')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
