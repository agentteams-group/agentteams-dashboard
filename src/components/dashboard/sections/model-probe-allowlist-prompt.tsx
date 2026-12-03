'use client';
import { useState } from 'react';
import { apiUrl } from '@/lib/api-base';
import { MODEL_PROBE_POLICY_PATH, parseModelProbePolicy } from '@/lib/model-probe-policy';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { $t } from '@/lib/i18n';

export function ModelProbeAllowlistPrompt({ host, onRetry }: { host: string; onRetry: () => void | Promise<void> }) {
  const [open, setOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approve = async () => {
    setSaving(true); setError(null);
    try {
      const policy = await parseModelProbePolicy(await fetch(apiUrl(MODEL_PROBE_POLICY_PATH), { cache: 'no-store' }));
      if (!policy.allowedHosts.some(value => value.toLowerCase() === host.toLowerCase())) {
        await parseModelProbePolicy(await fetch(apiUrl(MODEL_PROBE_POLICY_PATH), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ allowedHosts: [...policy.allowedHosts, host], allowPrivateNetwork: policy.allowPrivateNetwork, revision: policy.revision }),
        }));
      }
      setOpen(false);
      await onRetry();
    } catch (cause) { setError(cause instanceof Error ? cause.message : $t('components.dashboard.sections.model-probe-allowlist-prompt.approve.1')); }
    finally { setSaving(false); }
  };
  return <AlertDialog open={open} onOpenChange={next => { if (!saving) setOpen(next); }}>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{$t('components.dashboard.sections.model-probe-allowlist-prompt.ModelProbeAllowlistPrompt.1')}</AlertDialogTitle><AlertDialogDescription>
        {$t('components.dashboard.sections.model-probe-allowlist-prompt.ModelProbeAllowlistPrompt.2')}<strong className="break-all text-foreground">{host}</strong>{$t('components.dashboard.sections.model-probe-allowlist-prompt.ModelProbeAllowlistPrompt.3')}
      </AlertDialogDescription></AlertDialogHeader>
      {error ? <p role="alert" className="text-sm text-destructive break-words">{error}</p> : null}
      <AlertDialogFooter><AlertDialogCancel disabled={saving}>{$t('components.dashboard.sections.model-probe-allowlist-prompt.ModelProbeAllowlistPrompt.4')}</AlertDialogCancel><AlertDialogAction disabled={saving} onClick={event => { event.preventDefault(); void approve(); }}>{saving ? $t('components.dashboard.sections.model-probe-allowlist-prompt.ModelProbeAllowlistPrompt.5') : $t('components.dashboard.sections.model-probe-allowlist-prompt.ModelProbeAllowlistPrompt.6')}</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
