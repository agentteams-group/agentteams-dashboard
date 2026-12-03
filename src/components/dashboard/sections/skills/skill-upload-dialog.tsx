'use client';

import { useState, useCallback } from 'react';
import { Upload, Check, AlertCircle, Loader2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Badge } from '@/components/ui/badge';
import { useCreateSkill } from '@/hooks/use-skill-center';
import type { SkillEntry } from '@/lib/skill-center-types';
import { $t } from '@/lib/i18n';

interface SkillUploadDialogProps {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  onSuccess?: (_skill: SkillEntry) => void;
  onConflict?: (_skill: SkillEntry) => void;
}

export function SkillUploadDialog({ open, onOpenChange, onSuccess, onConflict }: SkillUploadDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<{ name: string; description: string } | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [conflictSkill, setConflictSkill] = useState<SkillEntry | null>(null);

  const createMutation = useCreateSkill();

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) {
      setFile(f);
      setPreview(null);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer.files?.[0];
      if (f) {
        setFile(f);
        setPreview(null);
      }
    },
    [],
  );

  const handleParse = useCallback(async () => {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { parseSkillPackage } = await import('@/lib/skill-package');
      const parsed = parseSkillPackage(bytes);
      setPreview({ name: parsed.skillName, description: parsed.description });
    } catch (err) {
      const message = err instanceof Error ? err.message : $t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.1');
      setParseError(message);
      setPreview(null);
    } finally {
      setParsing(false);
    }
  }, [file]);

  const handleUpload = useCallback(async (overwrite = false) => {
    if (!file) return;
    try {
      const result = await createMutation.mutateAsync({ file, overwrite });
      if (result.conflict) {
        setConflictSkill(result as SkillEntry);
        onConflict?.(result as SkillEntry);
      } else {
        onSuccess?.(result);
      }
    } catch {
      // Error handled by mutation
    }
  }, [file, createMutation, onSuccess, onConflict]);

  const handleOverwriteConfirm = useCallback(async () => {
    setConflictSkill(null);
    await handleUpload(true);
  }, [handleUpload]);

  const handleClose = useCallback(() => {
    setFile(null);
    setPreview(null);
    setParseError(null);
    setConflictSkill(null);
    onOpenChange(false);
  }, [onOpenChange]);

  const isReady = !!file && !!preview && !createMutation.isPending;

  return (
    <>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="sm:max-w-lg max-w-[95vw]">
          <DialogHeader>
            <DialogTitle>{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.2')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.3')}</label>
              <div
                className={`relative rounded-md border-2 border-dashed p-6 text-center transition-colors ${
                  dragging
                    ? 'border-primary bg-primary/5'
                    : 'border-dashed border-border hover:border-primary/50'
                }`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
              >
                <input
                  type="file"
                  accept=".zip"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  onChange={handleFileChange}
                />
                {file ? (
                  <div className="flex flex-col items-center gap-2">
                    <Check className="h-6 w-6 text-green-500" />
                    <p className="text-sm font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(file.size / 1024).toFixed(1)} KB
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2 relative z-10"
                      onClick={handleParse}
                      disabled={parsing}
                    >
                      {parsing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : $t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.4')}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <Upload className="h-6 w-6 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.5')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.6')}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {parseError && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>{parseError}</p>
              </div>
            )}

            {preview && (
              <div className="space-y-2 p-3 rounded-md bg-muted/50">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.7')}</Badge>
                  <span className="font-mono text-sm">{preview.name}</span>
                </div>
                <div className="flex items-start gap-2">
                  <Badge variant="secondary">{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.8')}</Badge>
                  <span className="text-sm text-muted-foreground">{preview.description}</span>
                </div>
              </div>
            )}

            {createMutation.isError && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>{createMutation.error?.message ?? $t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.9')}</p>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={handleClose}>
              {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.10')}
            </Button>
            <Button onClick={() => handleUpload(false)} disabled={!isReady || createMutation.isPending}>
              {createMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.11')}
                </>
              ) : (
                $t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.12')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!conflictSkill} onOpenChange={(open) => !open && setConflictSkill(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.13')}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <p>
                {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.14')}<span className="font-mono font-medium text-foreground">{conflictSkill?.name}</span>{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.16', conflictSkill?.version ? $t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.15', conflictSkill.version) : '')}
              </p>
              <p>{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.17')}</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConflictSkill(null)}>{$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.18')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleOverwriteConfirm}>
              {$t('components.dashboard.sections.skills.skill-upload-dialog.SkillUploadDialog.19')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
