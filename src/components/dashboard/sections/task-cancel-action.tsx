'use client';

import { useState } from 'react';
import { Ban, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useCancelTask, type TaskCancellationTarget } from '@/hooks/use-projects';
import { $t } from '@/lib/i18n';

export function TaskCancelAction({ title, target, compact = false, projectSummary = false }: {
  title: string;
  target: TaskCancellationTarget;
  compact?: boolean;
  projectSummary?: boolean;
}) {
  const change = useCancelTask(target);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const action = projectSummary ? $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.1') : $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.2');

  return <span className="inline-flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <Dialog open={open} onOpenChange={next => { if (!change.isPending) setOpen(next); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size={compact ? 'icon' : 'sm'} className={compact ? 'size-8 text-muted-foreground' : 'text-xs'}
          aria-label={$t('components.dashboard.sections.task-cancel-action.TaskCancelAction.3', title)} title={action} disabled={change.isPending}>
          <Ban className="size-3.5" aria-hidden="true" />{!compact && action}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{action}</DialogTitle>
          <DialogDescription>{projectSummary
            ? $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.4')
            : $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.5')}</DialogDescription>
        </DialogHeader>
        <Textarea aria-label={$t('components.dashboard.sections.task-cancel-action.TaskCancelAction.6')} placeholder={$t('components.dashboard.sections.task-cancel-action.TaskCancelAction.7')} rows={3} value={reason}
          onChange={event => setReason(event.target.value)} disabled={change.isPending} />
        {change.error && <p role="alert" className="text-xs text-destructive">{change.error.message}</p>}
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={change.isPending} onClick={() => setOpen(false)}>{$t('components.dashboard.sections.task-cancel-action.TaskCancelAction.8')}</Button>
          <Button size="sm" disabled={change.isPending || !reason.trim()} onClick={() => change.mutate(reason.trim(), {
            onSuccess: ({ projection }) => {
              setOpen(false);
              setReason('');
              toast.success(projection === 'pending' ? $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.9') : projectSummary ? $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.10') : $t('components.dashboard.sections.task-cancel-action.TaskCancelAction.11'));
            },
          })}>
            {change.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}{$t('components.dashboard.sections.task-cancel-action.TaskCancelAction.12')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </span>;
}
