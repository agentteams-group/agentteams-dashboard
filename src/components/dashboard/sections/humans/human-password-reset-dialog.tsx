'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { agentteamsApi, type HumanResponse } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { $t } from '@/lib/i18n';

export function HumanPasswordResetDialog({ human, onClose }: {
  human: HumanResponse;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const length = [...password].length;
  const passwordIssue = !password
    ? submitted ? $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.1') : ''
    : length < 8 || length > 128
      ? $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.2', length)
      : !password.trim() ? $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.3') : '';
  const confirmationIssue = !confirmation
    ? submitted ? $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.4') : ''
    : password !== confirmation ? $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.5') : '';

  async function reset() {
    if (pending) return;
    setSubmitted(true);
    setError('');
    if (!password || !confirmation || passwordIssue || confirmationIssue) return;
    setPending(true);
    try {
      await agentteamsApi.resetHumanPassword(human.name, password);
      void queryClient.invalidateQueries({ queryKey: ['agentteams-human-detail', human.name] });
      void queryClient.invalidateQueries({ queryKey: ['agentteams-human-config', human.name] });
      toast.success($t('components.dashboard.sections.humans.human-password-reset-dialog.reset.1'));
      onClose();
    } catch (err) {
      setError(formatErrorMessage(err, $t('components.dashboard.sections.humans.human-password-reset-dialog.reset.2')));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.6')}</DialogTitle>
          <DialogDescription>{$t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.7', human.name)}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void reset(); }}>
          <div className="space-y-2">
            <Label htmlFor="reset-human-password">{$t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.8')}</Label>
            <Input id="reset-human-password" type="password" autoComplete="new-password" value={password}
              onChange={(event) => setPassword(event.target.value)} disabled={pending}
              aria-invalid={Boolean(passwordIssue)} aria-describedby="reset-human-password-help" />
            <p id="reset-human-password-help" aria-live="polite" className={`text-xs ${passwordIssue ? 'text-destructive' : 'text-muted-foreground'}`}>
              {passwordIssue || $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.9')}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-human-password">{$t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.10')}</Label>
            <Input id="confirm-human-password" type="password" autoComplete="new-password" value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)} disabled={pending}
              aria-invalid={Boolean(confirmationIssue)} aria-describedby={confirmationIssue ? 'confirm-human-password-help' : undefined} />
            {confirmationIssue && <p id="confirm-human-password-help" className="text-xs text-destructive">{confirmationIssue}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{$t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.11')}</Button>
            <Button type="submit" disabled={pending}>{pending ? $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.12') : $t('components.dashboard.sections.humans.human-password-reset-dialog.HumanPasswordResetDialog.13')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
