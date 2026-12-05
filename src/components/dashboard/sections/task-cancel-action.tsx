'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useState } from 'react';
import { Ban, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useCancelTask, type TaskCancellationTarget } from '@/hooks/use-projects';

export function TaskCancelAction({ title, target, compact = false, projectSummary = false }: {
  title: string;
  target: TaskCancellationTarget;
  compact?: boolean;
  projectSummary?: boolean;
}) {
  const { t: translate } = useDashboardLocale();
  const change = useCancelTask(target);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const action = projectSummary ? tr('取消项目任务') : tr('取消任务');

  return <span className="inline-flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <Dialog open={open} onOpenChange={next => { if (!change.isPending) setOpen(next); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size={compact ? 'icon' : 'sm'} className={compact ? 'size-8 text-muted-foreground' : 'text-xs'}
          aria-label={translate('取消任务 {1}', { 1: String(title) })} title={action} disabled={change.isPending}>
          <Ban className="size-3.5" aria-hidden="true" />{!compact && action}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{action}</DialogTitle>
          <DialogDescription>{projectSummary
            ? translate('取消项目中可取消的任务，保留已完成的结果。请填写取消原因。')
            : translate('提交取消后会保留已完成的结果。请填写取消原因。')}</DialogDescription>
        </DialogHeader>
        <Textarea aria-label={translate('取消原因')} placeholder={translate('取消原因（必填）')} rows={3} value={reason}
          onChange={event => setReason(event.target.value)} disabled={change.isPending} />
        {change.error && <p role="alert" className="text-xs text-destructive">{change.error.message}</p>}
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={change.isPending} onClick={() => setOpen(false)}>{translate('关闭')}</Button>
          <Button size="sm" disabled={change.isPending || !reason.trim()} onClick={() => change.mutate(reason.trim(), {
            onSuccess: ({ projection }) => {
              setOpen(false);
              setReason('');
              toast.success(projection === 'pending' ? translate('已提交取消，正在同步子任务') : projectSummary ? translate('项目任务已取消') : translate('任务已取消'));
            },
          })}>
            {change.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}{translate('确认取消')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </span>;
}
