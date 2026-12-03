'use client';

import { useState, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUpdateSkill } from '@/hooks/use-skill-center';
import type { SkillEntry } from '@/lib/skill-center-types';
import { $t } from '@/lib/i18n';

interface SkillEditDialogProps {
  skill: SkillEntry | null;
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onSuccess?: () => void;
}

export function SkillEditDialog({ skill, open, onOpenChange, onSuccess }: SkillEditDialogProps) {
  const [description, setDescription] = useState(skill?.description || '');
  const [version, setVersion] = useState(skill?.version || '');
  const [error, setError] = useState('');

  const updateMutation = useUpdateSkill();

  const handleSave = useCallback(async () => {
    if (!skill) return;
    setError('');
    // Only include fields the user actually touched so the server can
    // distinguish "explicitly cleared" (empty string) from "untouched"
    // (omitted). Sending the raw value when the input is non-empty lets
    // intentional edits through; sending undefined when empty avoids
    // clobbering the server-side value with an empty string.
    const data: { description?: string; version?: string } = {};
    if (description !== (skill.description ?? '')) data.description = description;
    if (version !== (skill.version ?? '')) data.version = version || undefined;
    if (Object.keys(data).length === 0) {
      onOpenChange(false);
      onSuccess?.();
      return;
    }
    try {
      await updateMutation.mutateAsync({ name: skill.name, data });
      onOpenChange(false);
      onSuccess?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : $t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.1');
      setError(message);
    }
  }, [skill, description, version, updateMutation, onOpenChange, onSuccess]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent key={skill?.name ?? 'new'} className="w-full min-w-0 max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.2')}</DialogTitle>
        </DialogHeader>

        <div className="min-w-0 space-y-4 overflow-x-hidden py-3">
          <div className="space-y-2">
            <label className="text-sm font-medium">{$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.3')}</label>
            <Input
              value={skill?.name || ''}
              disabled
              className="bg-muted cursor-not-allowed"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">{$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.4')}</label>
            <Input
              placeholder={$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.5')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">{$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.6')}</label>
            <Input
              placeholder={$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.7')}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </div>

          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.8')}
          </Button>
          <Button onClick={handleSave} disabled={updateMutation.isPending}>
            {updateMutation.isPending ? (
              <Loader2 className="h-4 w-4 mr-1 animate-spin" />
            ) : null}
            {$t('components.dashboard.sections.skills.skill-edit-dialog.SkillEditDialog.9')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
