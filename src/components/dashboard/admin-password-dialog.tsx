'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useState } from 'react';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface AdminPasswordStatus {
  available: boolean;
  username?: string;
  pending?: boolean;
  managerRestartRequired?: boolean;
}

export function AdminPasswordDialog({ resume, managerRestartRequired, onClose, onChanged }: {
  resume?: boolean;
  managerRestartRequired: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t: translate } = useDashboardLocale();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mismatch = Boolean(confirmation && confirmation !== next);
  const length = [...next].length;
  const valid = current && next !== current && next.trim() && length >= 8 && length <= 128 && next === confirmation;

  async function changePassword() {
    if (busy || !valid) return;
    setError('');
    setBusy(true);
    try {
      const response = await fetch(apiUrl('/api/agentteams/admin/password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (!response.ok) {
        setError(await extractErrorDetail(response, tr('改密未完成，请用相同的旧密码和新密码重试。')));
        return;
      }
      const result = await response.json() as { changed?: boolean };
      if (result.changed !== true) {
        setError(tr('Controller 未确认改密结果，请用相同的旧密码和新密码重试。'));
        return;
      }
      onChanged();
    } catch {
      setError(tr('改密结果暂未确认，请用相同的旧密码和新密码重试。'));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{translate('修改管理员密码')}</DialogTitle>
        <DialogDescription>{translate('修改成功后，请使用新密码重新登录。')}{managerRestartRequired ? translate('Docker／Podman 部署中的 Manager 可能短暂重启。') : null}</DialogDescription>
      </DialogHeader>
      {resume && <p role="status" className="text-sm text-muted-foreground">{translate('有一笔改密尚未完成，请输入上次使用的旧密码和新密码继续。')}</p>}
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void changePassword(); }}>
        <div className="space-y-2">
          <Label htmlFor="admin-current-password">{translate('当前密码')}</Label>
          <Input id="admin-current-password" type="password" autoComplete="current-password" value={current}
            onChange={event => setCurrent(event.target.value)} disabled={busy} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-new-password">{translate('新密码')}</Label>
          <Input id="admin-new-password" type="password" autoComplete="new-password" value={next}
            onChange={event => setNext(event.target.value)} disabled={busy} required aria-describedby="admin-new-password-hint" />
          <p id="admin-new-password-hint" className="text-xs text-muted-foreground">{translate('使用 8–128 个字符，与当前密码不同。')}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-confirm-password">{translate('确认新密码')}</Label>
          <Input id="admin-confirm-password" type="password" autoComplete="new-password" value={confirmation}
            onChange={event => setConfirmation(event.target.value)} disabled={busy} required aria-invalid={mismatch} />
          {mismatch && <p className="text-xs text-destructive">{translate('两次输入的密码不一致。')}</p>}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{translate('取消')}</Button>
          <Button type="submit" disabled={busy || !valid}>{busy ? translate('修改中…') : translate('修改密码')}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
