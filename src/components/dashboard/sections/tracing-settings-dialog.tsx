'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings2 } from 'lucide-react';
import { apiUrl } from '@/lib/api-base';
import type { ObservabilityView } from '@/lib/observability-config';
import type { TraceScope } from '@/lib/tracing-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { $t } from '@/lib/i18n';

async function configuration<T>(method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(apiUrl('/api/agentteams/observability'), { method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? $t('components.dashboard.sections.tracing-settings-dialog.configuration.1'));
  return data as T;
}

export function TracingSettingsDialog({ scope, triggerLabel = $t('components.dashboard.sections.tracing-settings-dialog.TracingSettingsDialog.1') }: { scope: TraceScope; triggerLabel?: string }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const saved = useQuery({ queryKey: ['observability-config'], queryFn: () => configuration<ObservabilityView>(), enabled: open, retry: false });
  return <>
    <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Settings2 className="mr-2 h-4 w-4" />{triggerLabel}</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{$t('components.dashboard.sections.tracing-settings-dialog.TracingSettingsDialog.2')}</DialogTitle><DialogDescription>{$t('components.dashboard.sections.tracing-settings-dialog.TracingSettingsDialog.3')}</DialogDescription></DialogHeader>
      {saved.isLoading ? <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.tracing-settings-dialog.TracingSettingsDialog.4')}</p> : null}
      {saved.error ? <p role="alert" className="text-sm text-destructive">{saved.error.message}</p> : null}
      {saved.data ? <ConfigurationForm key={saved.data.revision} value={saved.data} scope={scope} onSave={(value) => {
        client.setQueryData(['observability-config'], value);
        void client.invalidateQueries({ queryKey: ['trace-resources'] });
        void client.invalidateQueries({ queryKey: ['traces'] });
        void client.invalidateQueries({ queryKey: ['trace'] });
      }} /> : null}
    </DialogContent></Dialog>
  </>;
}

function ConfigurationForm({ value, scope, onSave }: { value: ObservabilityView; scope: TraceScope; onSave: (_value: ObservabilityView) => void }) {
  const [draft, setDraft] = useState({ ...value, secretKey: '', collectorHeaders: '' });
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [results, setResults] = useState<{ name: string; success: boolean; message: string }[]>([]);
  function update(patch: Partial<typeof draft>) { setDraft({ ...draft, ...patch }); setDirty(true); setNotice(''); }
  async function perform(action: 'test' | 'save' | 'apply') {
    setBusy(true); setError(''); setNotice(''); setResults([]);
    try {
      if (action === 'test') {
        const result = await configuration<{ projectId: string; projectName: string; message: string }>('POST', { action, settings: draft });
        if (draft.backend === 'langfuse' && !draft.projectId) update({ projectId: result.projectId });
        setNotice($t('components.dashboard.sections.tracing-settings-dialog.perform.1', result.projectName, result.message));
      } else if (action === 'save') {
        const result = await configuration<ObservabilityView>('PUT', draft);
        onSave(result);
      } else {
        const result = await configuration<{ results: typeof results }>('POST', { action, workers: selected, revision: value.revision });
        setResults(result.results);
      }
    } catch (error) { setError(error instanceof Error ? error.message : $t('components.dashboard.sections.tracing-settings-dialog.perform.2')); }
    finally { setBusy(false); }
  }
  return <div className="space-y-5">
    <div className="flex items-center justify-between rounded-lg border p-3"><div><p className="text-sm font-medium">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.1')}</p><p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.2')}</p></div><Switch aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.3')} checked={draft.enabled} onCheckedChange={(enabled) => update({ enabled })} /></div>
    <label className="block space-y-1 text-xs">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.4')}<Select value={draft.backend} onValueChange={(backend: 'langfuse' | 'agentloop') => update({ backend })}><SelectTrigger aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.5')} className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="langfuse">Langfuse</SelectItem><SelectItem value="agentloop">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.6')}</SelectItem></SelectContent></Select></label>
    {draft.backend === 'langfuse' ? <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-xs">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.7')}<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.8')} placeholder="https://langfuse.example.com" value={draft.langfuseUrl} onChange={(e) => update({ langfuseUrl: e.target.value })} /></label>
      <label className="space-y-1 text-xs">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.9')}<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.10')} placeholder={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.11')} value={draft.publicUrl} onChange={(e) => update({ publicUrl: e.target.value })} /></label>
      <label className="space-y-1 text-xs">Public Key<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.35')} autoComplete="off" value={draft.publicKey} onChange={(e) => update({ publicKey: e.target.value })} /></label>
      <label className="space-y-1 text-xs">Secret Key<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.36')} type="password" autoComplete="new-password" placeholder={value.secretKeyConfigured ? $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.12') : 'sk-lf-…'} value={draft.secretKey} onChange={(e) => update({ secretKey: e.target.value })} /></label>
      <label className="space-y-1 text-xs">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.37')}<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.38')} placeholder={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.13')} value={draft.projectId} onChange={(e) => update({ projectId: e.target.value })} /></label>
    </div> : <div className="grid gap-3 sm:grid-cols-2">
      {([['region', $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.14'), 'cn-hangzhou'], ['workspace', $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.39'), $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.15')], ['project', $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.40'), $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.16')], ['logstore', $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.41'), $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.17')]] as const).map(([key, label, placeholder]) => <label key={key} className="space-y-1 text-xs">{label}<Input aria-label={label} placeholder={placeholder} value={draft.agentloop[key]} onChange={(e) => update({ agentloop: { ...draft.agentloop, [key]: e.target.value } })} /></label>)}
      <p className="text-xs text-muted-foreground sm:col-span-2">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.18')}</p>
    </div>}
    <div className="space-y-3">
      <label className="block space-y-1 text-xs">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.19')}<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.20')} placeholder="http://otel-collector:4318" value={draft.collectorEndpoint} onChange={(e) => update({ collectorEndpoint: e.target.value })} /></label>
      <label className="block space-y-1 text-xs">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.42')}<Input aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.43')} type="password" autoComplete="new-password" placeholder={value.collectorHeadersConfigured ? $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.21') : $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.22')} value={draft.collectorHeaders} onChange={(e) => update({ collectorHeaders: e.target.value })} /></label>
      <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.23')}</p>
    </div>
    <label className="flex items-center justify-between gap-3 text-sm">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.24')}<Switch aria-label={$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.25')} checked={draft.captureContent} onCheckedChange={(captureContent) => update({ captureContent })} /></label>
    <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => void perform('test')}>{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.26')}</Button><Button disabled={busy} onClick={() => void perform('save')}>{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.27')}</Button><span className="self-center text-xs text-muted-foreground">{dirty ? $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.28') : value.revision === 'environment' ? $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.29') : $t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.30')}</span></div>
    {notice ? <p role="status" className="text-xs text-muted-foreground">{notice}</p> : null}
    <div className="space-y-3 border-t pt-4"><h3 className="text-sm font-medium">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.31')}</h3><p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.32')}</p>
      <div className="flex flex-wrap gap-3">{scope.workers.map((worker) => <label key={worker.name} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(worker.name)} onChange={(e) => setSelected(e.target.checked ? [...selected, worker.name] : selected.filter((name) => name !== worker.name))} />{worker.name}</label>)}</div>
      <Button variant="outline" disabled={busy || dirty || value.revision === 'environment' || !selected.length} onClick={() => void perform('apply')}>{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.33')}</Button>
      {results.map((result) => <p key={result.name} role={result.success ? 'status' : 'alert'} className={`text-xs ${result.success ? 'text-muted-foreground' : 'text-destructive'}`}>{$t('components.dashboard.sections.tracing-settings-dialog.ConfigurationForm.34', result.name, result.message)}</p>)}
    </div>
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
  </div>;
}
