'use client';

import { useCallback, useState } from 'react';
import { AlertCircle, Check, Loader2, Upload } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUploadWorkerSkill } from '@/hooks/use-agentteams-worker-skills';
import { $t } from '@/lib/i18n';

/** Skill package distribution dialog (extracted from the old detail dialog; now opened only in the drawer's "skills" card). */
export function WorkerSkillUploadDialog({
  open,
  workerName,
  existingSkills,
  onOpenChange,
  onUploaded,
}: {
  open: boolean;
  workerName: string;
  existingSkills: string[];
  onOpenChange: (_open: boolean) => void;
  onUploaded?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const uploadMutation = useUploadWorkerSkill();

  const handleFileChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0];
    if (next) setFile(next);
  }, []);

  const handleDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const next = event.dataTransfer.files?.[0];
    if (next) setFile(next);
  }, []);

  const result = uploadMutation.data;
  const status = !result
    ? null
    : !result.specUpdated
      ? 'spec-failed'
      : result.reloadError
        ? 'reload-failed'
        : 'success';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setFile(null);
          uploadMutation.reset();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.1', workerName)}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <label className="text-sm font-medium">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.2')}</label>
            <div
              className={`relative rounded-md border-2 border-dashed p-6 text-center transition-colors ${
                dragging
                  ? 'border-primary bg-primary/5'
                  : 'border-dashed border-border hover:border-primary/50'
              }`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <input
                type="file"
                accept=".zip"
                aria-label={$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.3')}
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
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Upload className="h-6 w-6 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.4')}</p>
                  <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.5')}</p>
                </div>
              )}
            </div>
          </div>

          {uploadMutation.isError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{uploadMutation.error?.message ?? $t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.6')}</p>
            </div>
          )}

          {result && status === 'success' && (
            <div className="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
              <Check className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">{result.skillName}</p>
                <p className="text-xs opacity-80">{result.description}</p>
                <p className="text-xs opacity-75 mt-1">{result.note}</p>
              </div>
            </div>
          )}

          {result && status === 'reload-failed' && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.7')}</p>
                <p className="text-xs opacity-80">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.8', result.skillName)}</p>
                <p className="text-xs opacity-75 mt-1">
                  {result.reloadError ?? $t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.9')}
                </p>
              </div>
            </div>
          )}

          {result && status === 'spec-failed' && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.10')}</p>
                <p className="text-xs opacity-80">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.11', result.skillName, result.filesCount)}</p>
                <p className="text-xs opacity-75 mt-1">
                  {result.specError ?? $t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.12')}
                </p>
              </div>
            </div>
          )}

          {existingSkills.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">{$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.13')}</p>
              <div className="flex flex-wrap gap-1">
                {existingSkills.map((skill) => (
                  <Badge key={skill} variant="secondary" className="text-xs">
                    {skill}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.14')}
          </Button>
          <Button
            disabled={!file || uploadMutation.isPending}
            onClick={async () => {
              if (!file) return;
              try {
                await uploadMutation.mutateAsync({ workerName, file });
                setFile(null);
                onUploaded?.();
              } catch {
                // The error banner is rendered by uploadMutation.isError
              }
            }}
          >
            {uploadMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {$t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.15')}
              </>
            ) : (
              $t('components.dashboard.sections.workers.worker-skill-upload-dialog.WorkerSkillUploadDialog.16')
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
