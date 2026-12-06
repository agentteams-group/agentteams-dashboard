'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import { $t } from '@/lib/i18n';

interface PublicSpeechConfig {
  baseUrl: string;
  model: string;
  apiKeyConfigured: boolean;
}

export function SpeechSettings({ canManage }: { canManage: boolean }) {
  const [config, setConfig] = useState<PublicSpeechConfig | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyConfig = (value: PublicSpeechConfig) => {
    setConfig(value);
    setBaseUrl(value.baseUrl);
    setModel(value.model);
    setApiKey('');
  };

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(apiUrl('/api/agentteams/speech/config'), { cache: 'no-store', signal });
      if (!response.ok) throw new Error(await extractErrorDetail(response, $t('components.dashboard.settings.speech-settings.SpeechSettings.1')));
      const value = await response.json();
      if (!signal?.aborted) applyConfig(value);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : $t('components.dashboard.settings.speech-settings.SpeechSettings.2'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [canManage, load]);

  const save = async (clearApiKey = false) => {
    if (!config) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const body = clearApiKey
        ? { baseUrl: config.baseUrl, model: config.model, clearApiKey: true }
        : { baseUrl, model, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) };
      const response = await fetch(apiUrl('/api/agentteams/speech/config'), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await extractErrorDetail(response, $t('components.dashboard.settings.speech-settings.save.1')));
      applyConfig(await response.json());
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : $t('components.dashboard.settings.speech-settings.save.2'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={$t('components.dashboard.settings.speech-settings.SpeechSettings.3')}>
      <h3 className="text-sm font-medium">{$t('components.dashboard.settings.speech-settings.SpeechSettings.4')}</h3>
      <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings.speech-settings.SpeechSettings.5')}</p>
      {!canManage ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings.speech-settings.SpeechSettings.6')}</p> : loading ? (
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings.speech-settings.SpeechSettings.7')}</p>
      ) : config ? (
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save(); }}>
          <p className="text-xs text-muted-foreground">{config.apiKeyConfigured ? $t('components.dashboard.settings.speech-settings.SpeechSettings.8') : $t('components.dashboard.settings.speech-settings.SpeechSettings.9')}</p>
          <div className="space-y-1">
            <Label htmlFor="speech-api-key">{$t('components.dashboard.settings.speech-settings.SpeechSettings.10')}</Label>
            <Input id="speech-api-key" type="password" autoComplete="off" value={apiKey} disabled={saving}
              placeholder={config.apiKeyConfigured ? $t('components.dashboard.settings.speech-settings.SpeechSettings.11') : $t('components.dashboard.settings.speech-settings.SpeechSettings.12')}
              onChange={event => { setApiKey(event.target.value); setSaved(false); }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="speech-base-url">{$t('components.dashboard.settings.speech-settings.SpeechSettings.13')}</Label>
            <Input id="speech-base-url" value={baseUrl} disabled={saving}
              onChange={event => { setBaseUrl(event.target.value); setSaved(false); }} />
            <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings.speech-settings.SpeechSettings.14')}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="speech-model">{$t('components.dashboard.settings.speech-settings.SpeechSettings.15')}</Label>
            <Input id="speech-model" value={model} disabled={saving}
              onChange={event => { setModel(event.target.value); setSaved(false); }} />
          </div>
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.settings.speech-settings.SpeechSettings.16')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={saving || !baseUrl.trim() || !model.trim()}>{saving ? $t('components.dashboard.settings.speech-settings.SpeechSettings.17') : $t('components.dashboard.settings.speech-settings.SpeechSettings.18')}</Button>
            <Button type="button" variant="outline" size="sm" disabled={saving || !config.apiKeyConfigured} onClick={() => void save(true)}>{$t('components.dashboard.settings.speech-settings.SpeechSettings.19')}</Button>
            {saved && <span role="status" className="text-xs text-emerald-600">{$t('components.dashboard.settings.speech-settings.SpeechSettings.20')}</span>}
          </div>
        </form>
      ) : <Button type="button" variant="outline" size="sm" onClick={() => void load()}>{$t('components.dashboard.settings.speech-settings.SpeechSettings.21')}</Button>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </section>
  );
}
