'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useEffect, useId, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';

interface ReminderView {
  owner: string;
  revision: string;
  roomId: string;
  context: { enabled: boolean; everySeconds: number };
}

export function AssistantReminderSettings({ team, manager, roomId }: { team?: string; manager?: string; roomId: string }) {
  const { t: translate } = useDashboardLocale();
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
        if (!response.ok) throw new Error(response.status === 403 ? tr('只有该会话的管理员可以调整提醒。') : tr('暂时无法读取提醒设置，请稍后重试。'));
        const current = await response.json() as ReminderView;
        if (current.roomId !== roomId) throw new Error(tr('会话已更新，请刷新后重新打开。'));
        if (!controller.signal.aborted) {
          setView(current);
          setEnabled(current.context.enabled);
          setMinutes(String(current.context.everySeconds / 60));
        }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : tr('读取提醒设置失败。'));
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
      if (!response.ok) throw new Error(response.status === 409 ? tr('配置或助手已更新，请关闭后重新打开再修改。') : tr('提醒设置保存失败，请稍后重试。'));
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : tr('提醒设置保存失败。'));
    } finally { setSaving(false); }
  }

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button size="sm" variant="ghost" aria-label={translate('提醒设置')} title={translate('提醒设置')}><BellRing className="size-4" /><span className="hidden lg:inline">{translate('提醒')}</span></Button></PopoverTrigger>
    <PopoverContent align="end" className="w-80 space-y-4">
      <div><h3 className="font-medium">{translate('助手提醒')}</h3><p className="mt-1 text-sm text-muted-foreground">{team ? translate('Leader 会结合团队职责、近期任务和对话，在有值得跟进的变化时主动提醒你。') : translate('定时检查你关注的内容，有新信息才在这个会话提醒你。')}</p></div>
      {error && <p role="alert" className="text-sm text-destructive">{translate(error)}</p>}
      {view ? <>
        <div className="flex items-center justify-between"><label htmlFor={`${id}-enabled`} className="text-sm">{translate('定时提醒')}</label><Switch id={`${id}-enabled`} checked={enabled} onCheckedChange={setEnabled} disabled={saving} /></div>
        <div className="space-y-2"><label htmlFor={`${id}-minutes`} className="text-sm">{translate('提醒间隔（分钟）')}</label><Input id={`${id}-minutes`} type="number" min={0.5} max={525600} step="any" value={minutes} onChange={event => setMinutes(event.target.value)} disabled={saving || !enabled} /></div>
        <Button className="w-full" disabled={saving || !Number.isFinite(everySeconds) || everySeconds < 30 || everySeconds > 31536000} onClick={() => { void save(); }}>{saving ? translate('保存中…') : translate('保存')}</Button>
      </> : !error && <p role="status" className="text-sm text-muted-foreground">{translate('正在读取提醒设置…')}</p>}
    </PopoverContent>
  </Popover>;
}
