'use client';

import { useState } from 'react';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { $t } from '@/lib/i18n';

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
        setError(await extractErrorDetail(response, $t('components.dashboard.admin-password-dialog.changePassword.1')));
        return;
      }
      const result = await response.json() as { changed?: boolean };
      if (result.changed !== true) {
        setError($t('components.dashboard.admin-password-dialog.changePassword.2'));
        return;
      }
      onChanged();
    } catch {
      setError($t('components.dashboard.admin-password-dialog.changePassword.3'));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.1')}</DialogTitle>
        <DialogDescription>{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.2')}{managerRestartRequired ? $t('components.dashboard.admin-password-dialog.AdminPasswordDialog.3') : null}</DialogDescription>
      </DialogHeader>
      {resume && <p role="status" className="text-sm text-muted-foreground">{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.4')}</p>}
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void changePassword(); }}>
        <div className="space-y-2">
          <Label htmlFor="admin-current-password">{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.5')}</Label>
          <Input id="admin-current-password" type="password" autoComplete="current-password" value={current}
            onChange={event => setCurrent(event.target.value)} disabled={busy} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-new-password">{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.6')}</Label>
          <Input id="admin-new-password" type="password" autoComplete="new-password" value={next}
            onChange={event => setNext(event.target.value)} disabled={busy} required aria-describedby="admin-new-password-hint" />
          <p id="admin-new-password-hint" className="text-xs text-muted-foreground">{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.7')}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-confirm-password">{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.8')}</Label>
          <Input id="admin-confirm-password" type="password" autoComplete="new-password" value={confirmation}
            onChange={event => setConfirmation(event.target.value)} disabled={busy} required aria-invalid={mismatch} />
          {mismatch && <p className="text-xs text-destructive">{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.9')}</p>}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{$t('components.dashboard.admin-password-dialog.AdminPasswordDialog.10')}</Button>
          <Button type="submit" disabled={busy || !valid}>{busy ? $t('components.dashboard.admin-password-dialog.AdminPasswordDialog.11') : $t('components.dashboard.admin-password-dialog.AdminPasswordDialog.12')}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
