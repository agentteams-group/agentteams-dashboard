'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';

type Preference = { timezone: string; defaultTimezone: string };

async function preference(token: string | null, timezone?: string, signal?: AbortSignal): Promise<Preference> {
  const response = await fetch(apiUrl('/api/agentteams/chat/timezone'), {
    method: timezone === undefined ? 'GET' : 'PUT',
    signal, cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: timezone === undefined ? undefined : JSON.stringify({ timezone }),
  });
  if (!response.ok) throw new Error('Timezone request failed');
  return response.json();
}

export function TimezonePreference() {
  const user = useMatrixStore(state => state.userId);
  const token = useMatrixStore(state => state.accessToken);
  return <TimezoneForm key={user} token={token} />;
}

function TimezoneForm({ token }: { token: string | null }) {
  const [saved, setSaved] = useState<Preference>();
  const [zone, setZone] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    preference(token, undefined, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      setSaved(value);
      setZone(value.timezone);
      setNotice('');
    }).catch(() => {
      if (!controller.signal.aborted) setNotice('无法读取时区，请检查聊天登录状态及 Controller 版本。');
    });
    return () => controller.abort();
  }, [token, revision]);

  async function save() {
    setBusy(true);
    try {
      setSaved(await preference(token, zone));
      setNotice('已保存，下次 Agent 查询时间时生效。');
    } catch {
      setNotice('保存失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = new Set(['Asia/Shanghai', 'UTC', local, ...(Intl.supportedValuesOf?.('timeZone') ?? []), zone]);
  return (
    <section aria-label="Agent 回复时区" className="space-y-3 rounded-lg border p-4">
      <h3 className="text-sm font-medium">Agent 回复时区</h3>
      <p className="text-sm text-muted-foreground">用于 Agent 向你汇报任务进度和故障时间。原始日志保持不变。</p>
      {saved && <div className="flex flex-wrap items-center gap-2">
        <NativeSelect aria-label="选择时区" value={zone} disabled={busy}
          className="min-w-0 max-w-full rounded-md border bg-background p-2 text-sm"
          onChange={event => { setZone(event.target.value); setNotice(''); }}>
          <option value="">跟随实例默认时区（{saved.defaultTimezone}）</option>
          {[...zones].filter(Boolean).map(id => <option key={id} value={id}>
            {id}{id === local ? '（本机）' : ''}
          </option>)}
        </NativeSelect>
        <Button disabled={busy || zone === saved.timezone} onClick={save}>{busy ? '保存中…' : '保存时区'}</Button>
      </div>}
      <p role="status" className="text-sm text-muted-foreground">{notice || (!saved && '正在读取时区…')}</p>
      {!saved && notice && <Button variant="outline" onClick={() => setRevision(n => n + 1)}>重试</Button>}
    </section>
  );
}
