'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function TeamDeleteDialog({ teamName, deleting, onCancel, onConfirm }: {
  teamName: string;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const confirmId = useId();
  const [confirmName, setConfirmName] = useState('');
  const canDelete = confirmName.trim() === teamName && !deleting;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !deleting) onCancel(); }}>
      <DialogContent className="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>删除团队 {teamName}</DialogTitle>
          <DialogDescription>
            团队配置将删除，系统会尝试归档团队房间。成员 Agent 会保留，并解除与此团队的关联。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 py-2">
          <Label htmlFor={confirmId} className="text-xs">输入团队名以确认</Label>
          <Input
            id={confirmId}
            className="min-h-11 text-xs sm:min-h-9"
            value={confirmName}
            placeholder={teamName}
            disabled={deleting}
            onChange={(event) => setConfirmName(event.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={deleting} onClick={onCancel}>取消</Button>
          <Button
            variant="destructive"
            className="min-h-11 sm:min-h-9"
            data-testid="danger-delete-confirm"
            disabled={!canDelete}
            onClick={onConfirm}
          >
            {deleting ? '删除中…' : '确认删除'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
