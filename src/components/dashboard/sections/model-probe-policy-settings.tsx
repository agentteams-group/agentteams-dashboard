"use client";

import { useCallback, useEffect, useState } from 'react';
import { apiUrl } from '@/lib/api-base';
import { MODEL_PROBE_POLICY_PATH, parseModelProbePolicy, type ModelProbePolicy } from '@/lib/model-probe-policy';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { $t } from '@/lib/i18n';

interface PolicyForm { policy: ModelProbePolicy; hosts: string; allowPrivateNetwork: boolean; dirty: boolean; needsReload: boolean }
const policyForm = (policy: ModelProbePolicy): PolicyForm => ({ policy, hosts: policy.allowedHosts.join('\n'), allowPrivateNetwork: policy.allowPrivateNetwork, dirty: false, needsReload: false });

export function ModelProbePolicySettings({ active = true }: { active?: boolean }) {
  const [form, setForm] = useState<PolicyForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const load = useCallback(async (signal?: AbortSignal, preserveDraft = false) => {
    setLoading(true); setError(null); setSaved(false);
    try {
      const next = await parseModelProbePolicy(await fetch(apiUrl(MODEL_PROBE_POLICY_PATH), { cache: 'no-store', signal }));
      if (!signal?.aborted) setForm(current => preserveDraft && current?.dirty ? { ...current, needsReload: current.policy.revision !== next.revision } : policyForm(next));
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : $t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.1'));
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void load(controller.signal, true);
    return () => controller.abort();
  }, [active, load]);
  const save = async () => {
    if (!form || form.needsReload) return;
    setSaving(true); setError(null); setSaved(false);
    try {
      const response = await fetch(apiUrl(MODEL_PROBE_POLICY_PATH), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowedHosts: form.hosts.split(/[\n,]/).map(host => host.trim()).filter(Boolean), allowPrivateNetwork: form.allowPrivateNetwork, revision: form.policy.revision }),
      });
      if (response.status === 409) setForm(current => current ? { ...current, needsReload: true } : current);
      setForm(policyForm(await parseModelProbePolicy(response)));
      setSaved(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : $t('components.dashboard.sections.model-probe-policy-settings.save.1')); }
    finally { setSaving(false); }
  };
  const policy = form?.policy;
  const hosts = form?.hosts ?? '';
  const allowPrivateNetwork = form?.allowPrivateNetwork ?? false;
  const needsReload = form?.needsReload ?? false;
  return <Card role="region" aria-label={$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.2')} className="max-w-3xl gap-0 py-0 shadow-none">
    <CardHeader className="border-b px-4 py-3"><CardTitle className="text-base">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.3')}</CardTitle><CardDescription>{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.4')}</CardDescription></CardHeader>
    <CardContent className="space-y-4 p-4">
      {loading ? <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.5')}</p> : null}
      {policy ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.8', policy.source === 'persistent' ? $t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.6') : $t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.7'))}</p> : null}
      <div className="space-y-2">
        <Label htmlFor="probe-allowed-hosts">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.9')}</Label>
        <Textarea id="probe-allowed-hosts" rows={5} className="max-h-56 field-sizing-fixed font-mono" value={hosts} disabled={!policy || loading || saving} placeholder={'172.16.50.89\ngpu.example.local'} onChange={event => { setForm(current => current ? { ...current, hosts: event.target.value, dirty: true } : current); setSaved(false); }} />
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.10')}</p>
      </div>
      <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.11')}</summary>
        <div className="mt-3 flex items-center justify-between gap-3">
          <Label htmlFor="probe-private-network">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.12')}</Label>
          <Switch id="probe-private-network" checked={allowPrivateNetwork} disabled={!policy || loading || saving} onCheckedChange={checked => { setForm(current => current ? { ...current, allowPrivateNetwork: checked, dirty: true } : current); setSaved(false); }} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.13')}</p>
      </details>
      {needsReload && !error ? <p role="alert" className="text-sm text-destructive">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.14')}</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive break-words">{error}</p> : null}
      {saved ? <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.15')}</p> : null}
    </CardContent>
    <CardFooter className="justify-end gap-2 border-t px-4 py-3">
      <Button variant="outline" disabled={loading || saving} onClick={() => void load()}>{$t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.16')}</Button>
      <Button disabled={!policy || loading || saving || needsReload} onClick={() => void save()}>{saving ? $t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.17') : $t('components.dashboard.sections.model-probe-policy-settings.ModelProbePolicySettings.18')}</Button>
    </CardFooter>
  </Card>;
}
