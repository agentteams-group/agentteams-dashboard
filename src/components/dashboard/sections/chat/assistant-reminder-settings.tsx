'use client';

import { useEffect, useId, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import { $t } from '@/lib/i18n';

interface ReminderView {
  owner: string;
  revision: string;
  roomId: string;
  context: { enabled: boolean; everySeconds: number };
}

export function AssistantReminderSettings({ team, manager, roomId }: { team?: string; manager?: string; roomId: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ReminderView | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [minutes, setMinutes] = useState('180');
  const everySeconds = Math.round(Number(minutes) * 60);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const chatToken = useMatrixStore(state => state.accessToken);
  const scope = new URLSearchParams(team ? { team } : { manager: manager ?? 'default' }).toString();
  const endpoint = apiUrl(`/api/agentteams/assistant/context?${scope}`);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setView(null);
    setError('');
    void (async () => {
      try {
        const response = await fetch(endpoint, {
          cache: 'no-store', signal: controller.signal,
          headers: chatToken ? { Authorization: `Bearer ${chatToken}` } : undefined,
        });
        if (!response.ok) throw new Error(response.status === 403 ? $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.1') : $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.2'));
        const current = await response.json() as ReminderView;
        if (current.roomId !== roomId) throw new Error($t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.3'));
        if (!controller.signal.aborted) {
          setView(current);
          setEnabled(current.context.enabled);
          setMinutes(String(current.context.everySeconds / 60));
        }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.4'));
      }
    })();
    return () => controller.abort();
  }, [open, endpoint, roomId, chatToken]);

  async function save() {
    if (!view) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'PUT', headers: {
          'Content-Type': 'application/json',
          ...(chatToken ? { Authorization: `Bearer ${chatToken}` } : {}),
        },
        body: JSON.stringify({ owner: view.owner, revision: view.revision, enabled, everySeconds }),
      });
      if (!response.ok) throw new Error(response.status === 409 ? $t('components.dashboard.sections.chat.assistant-reminder-settings.save.1') : $t('components.dashboard.sections.chat.assistant-reminder-settings.save.2'));
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : $t('components.dashboard.sections.chat.assistant-reminder-settings.save.3'));
    } finally { setSaving(false); }
  }

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button size="sm" variant="ghost" aria-label={$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.5')} title={$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.6')}><BellRing className="size-4" /><span className="hidden lg:inline">{$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.7')}</span></Button></PopoverTrigger>
    <PopoverContent align="end" className="w-80 space-y-4">
      <div><h3 className="font-medium">{$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.8')}</h3><p className="mt-1 text-sm text-muted-foreground">{team ? $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.9') : $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.10')}</p></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {view ? <>
        <div className="flex items-center justify-between"><label htmlFor={`${id}-enabled`} className="text-sm">{$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.11')}</label><Switch id={`${id}-enabled`} checked={enabled} onCheckedChange={setEnabled} disabled={saving} /></div>
        <div className="space-y-2"><label htmlFor={`${id}-minutes`} className="text-sm">{$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.12')}</label><Input id={`${id}-minutes`} type="number" min={0.5} max={525600} step="any" value={minutes} onChange={event => setMinutes(event.target.value)} disabled={saving || !enabled} /></div>
        <Button className="w-full" disabled={saving || !Number.isFinite(everySeconds) || everySeconds < 30 || everySeconds > 31536000} onClick={() => { void save(); }}>{saving ? $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.13') : $t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.14')}</Button>
      </> : !error && <p role="status" className="text-sm text-muted-foreground">{$t('components.dashboard.sections.chat.assistant-reminder-settings.AssistantReminderSettings.15')}</p>}
    </PopoverContent>
  </Popover>;
}
