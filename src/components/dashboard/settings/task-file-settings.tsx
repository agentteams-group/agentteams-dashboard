'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiUrl } from '@/lib/api-base';
import { currentMatrixAuth } from '@/lib/matrix-write';
import { formatLimit, mediaLimit } from '@/lib/chat-media-limit';

const MiB = 1048576;
type Policy = { maxBytes: number; defaultBytes: number; revision: string; overridden: boolean };

export function TaskFileSettings() {
  const [policy, setPolicy] = useState<Policy>();
  const [draft, setDraft] = useState('');
  const [matrix, setMatrix] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const valid = /^\d+$/.test(draft) && Number(draft) >= 1 && Number(draft) <= 5120;

  async function sync(change?: { revision: string; reset?: boolean; maxBytes?: number }, signal?: AbortSignal) {
    setBusy(true);
    setError('');
    setSaved(false);
    if (!change) void mediaLimit(currentMatrixAuth()).then(value => { if (!signal?.aborted) setMatrix(value); });
    try {
      const response = await fetch(apiUrl('/api/agentteams/files/policy'), {
        method: change ? 'PUT' : 'GET', signal, cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: change ? JSON.stringify(change) : undefined,
      });
      if (response.status === 409) throw new Error('上限已被其他管理员修改，请刷新后重试。');
      if (!response.ok) throw new Error('任务文件设置不可用，请检查管理员权限和 Controller 版本。');
      const next: Policy = await response.json();
      if (!next.revision || !next.maxBytes || !next.defaultBytes) throw new Error('当前 Controller 不支持在线修改，请先更新 Controller。');
      if (signal?.aborted) return;
      setPolicy(next);
      setDraft(String(next.maxBytes / MiB));
      setSaved(Boolean(change));
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : '无法读取任务文件设置');
    } finally { if (!signal?.aborted) setBusy(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    void sync(undefined, controller.signal);
    return () => controller.abort();
  }, []);

  return <section aria-label="文件大小限制" className="max-w-3xl rounded-xl border bg-card">
    <div className="space-y-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">任务文件</h2>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void sync()}>刷新上限</Button>
      </div>
      <p className="text-sm text-muted-foreground">适用于会话文件区和所有团队的任务输入、中间产物、最终交付。保存后对新传输生效，已发布的文件仍可下载。</p>
      {policy && <>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="task-max-file" className="text-sm font-medium">单文件上限</label>
          <Input id="task-max-file" className="w-32" type="number" min={1} max={5120} step={1} value={draft} disabled={busy}
            onChange={event => { setDraft(event.target.value); setSaved(false); }} aria-invalid={!valid} />
          <span className="text-sm">MiB</span>
          <span className="text-xs text-muted-foreground">当前生效 {formatLimit(policy.maxBytes)}</span>
        </div>
        <p className="text-xs text-muted-foreground">可填 1 到 5120 的整数。10 分钟的 48 kHz、24 位双声道 WAV 约占 165 MiB。</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={busy || !valid || Number(draft) * MiB === policy.maxBytes}
            onClick={() => void sync({ revision: policy.revision, maxBytes: Number(draft) * MiB })}>保存上限</Button>
          <Button variant="outline" disabled={busy || !policy.overridden}
            onClick={() => void sync({ revision: policy.revision, reset: true })}>恢复默认（{formatLimit(policy.defaultBytes)}）</Button>
          {saved && <span role="status" className="text-sm text-emerald-700 dark:text-emerald-400">已生效，无需重启</span>}
        </div>
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
    <div className="space-y-2 border-t p-5">
      <h3 className="text-sm font-medium">聊天附件 · Matrix</h3>
      <p className="text-sm">{matrix ? '单文件上限 ' + formatLimit(matrix) : '暂未获取到服务器上限'}</p>
      <p className="text-xs text-muted-foreground">超过 Matrix 直传上限的附件和从个人文件区发送的文件会保存到当前会话，沿用上方的单文件上限。仅会话成员可下载。</p>
    </div>
  </section>;
}
