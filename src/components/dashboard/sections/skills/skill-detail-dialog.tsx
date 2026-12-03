'use client';

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { SkillEntry } from '@/lib/skill-center-types';
import { $t, getLocale } from '@/lib/i18n';

interface SkillDetailDialogProps {
  skill: SkillEntry | null;
  open: boolean;
  onOpenChange: (_open: boolean) => void;
}

export function SkillDetailDialog({ skill, open, onOpenChange }: SkillDetailDialogProps) {
  if (!skill) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle className="font-mono">{skill.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-4">
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.1')}</span>
            <p className="text-sm">{skill.description || $t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.2')}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.3')}</span>
              <p>{skill.source === 'nacos' ? $t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.10', skill.sourceAlias || '—') : skill.source === 'builtin' ? $t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.4') : $t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.5')}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.6')}</span>
              <p>{skill.version || '—'}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.7')}</span>
              <p>{skill.fileCount}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.8')}</span>
              <p>{new Date(skill.createdAt).toLocaleString(getLocale())}</p>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.skills.skill-detail-dialog.SkillDetailDialog.9')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
