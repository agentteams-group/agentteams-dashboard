'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function WorkerConfigDialog({
  open,
  value,
  onChange,
  onOpenChange,
  onApply,
  isPending,
  error,
}: {
  open: boolean;
  value: string;
  onChange: (_next: string) => void;
  onOpenChange: (_open: boolean) => void;
  onApply: () => void;
  isPending: boolean;
  error: string | null;
}) {
  const { t: translate } = useDashboardLocale();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>{translate('JSON 应用')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-4">
          <Label>{translate('粘贴 Worker JSON 配置')}</Label>
          <Textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder='{"name": "worker-x", "runtime": "qwenpaw", "model": "gpt-4"}'
            rows={12}
            className="font-mono text-xs"
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              onChange('');
            }}
          >
            {translate('取消')}
          </Button>
          <Button
            onClick={onApply}
            disabled={isPending || !value.trim()}
          >
            {isPending ? translate('创建中...') : translate('应用')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
