'use client';

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { v4 as uuid } from 'uuid';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiUrl, extractErrorDetail } from '@/lib/api-base';
import { CREATABLE_WORKER_RUNTIMES } from '@/lib/runtime-options';
import { runtimeLabel } from '@/lib/runtime-labels';
import { $t } from '@/lib/i18n';

interface Handoff {
  id: string;
  phase: string;
  source: { runtime: string };
  target_runtime: string;
}

interface Snapshot {
  etag: string | null;
  active_start?: { runtime: string };
  handoff?: Handoff;
  target_failure?: string;
}

const phases: Record<string, string> = {
  get preflight() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.1'); }, get draining() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.2'); }, get checkpointed() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.3'); },
  get stopping() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.4'); }, get stopped() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.5'); }, get creating() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.6'); },
  get recovering() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.7'); }, get completed() { return $t('components.dashboard.sections.workers.worker-runtime-handoff.phases.8'); },
};

async function readSnapshot(response: Response): Promise<Snapshot> {
  if (!response.ok) {
    if (response.status === 404 || response.status === 405) throw new Error($t('components.dashboard.sections.workers.worker-runtime-handoff.readSnapshot.1'));
    if (response.status === 403) throw new Error($t('components.dashboard.sections.workers.worker-runtime-handoff.readSnapshot.2'));
    throw new Error(await extractErrorDetail(response, $t('components.dashboard.sections.workers.worker-runtime-handoff.readSnapshot.3', response.status)));
  }
  const state = await response.json();
  if (state?.kind !== 'WorkerRuntimeState' || state.schema_version !== 1) {
    throw new Error($t('components.dashboard.sections.workers.worker-runtime-handoff.readSnapshot.4'));
  }
  return { active_start: state.active_start, handoff: state.handoff,
    target_failure: state.target_failure, etag: response.headers.get('ETag') };
}

export interface WorkerRuntimeHandoffHandle {
  submit: () => Promise<boolean> | undefined;
}

export function WorkerRuntimeHandoff({ name, runtime, ref }: {
  name: string;
  runtime: string;
  ref?: Ref<WorkerRuntimeHandoffHandle>;
}) {
  const url = apiUrl(`/api/agentteams/workers/${encodeURIComponent(name)}/runtime-handoff`);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [selected, setSelected] = useState('');
  const [readError, setReadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const [posting, setPosting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<{ target: string; id: string } | null>(null);

  useEffect(() => {
    if (posting) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const state = await readSnapshot(await fetch(url, { signal: abort.signal, cache: 'no-store' }));
        if (abort.signal.aborted) return;
        setSnapshot(state);
        setReadError('');
        if (state.handoff?.id === request.current?.id) setWriteError('');
        if (state.handoff && state.handoff.phase !== 'completed') timer = setTimeout(read, 2000);
      } catch (error) {
        if (!abort.signal.aborted) setReadError(error instanceof Error ? error.message : $t('components.dashboard.sections.workers.worker-runtime-handoff.read.1'));
      }
    }
    void read();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [url, posting, refresh]);

  const op = snapshot?.handoff;
  const failedTarget = Boolean(snapshot?.target_failure && op && ['creating', 'recovering'].includes(op.phase));
  const busy = Boolean(op && op.phase !== 'completed' && !failedTarget);
  const current = (failedTarget && op ? op.target_runtime : '') || snapshot?.active_start?.runtime || (op?.phase === 'completed' ? op.target_runtime : runtime);
  const target = busy && op ? op.target_runtime : selected || current;
  const disabled = !snapshot || Boolean(readError) || busy || posting;
  const unknown = current && !CREATABLE_WORKER_RUNTIMES.some((r) => r.value === current);

  async function switchRuntime() {
    if (!snapshot || readError || busy || posting || !target || target === current) return false;
    if (request.current?.target !== target || request.current.id === op?.id) {
      request.current = { target, id: uuid() };
    }
    setPosting(true);
    setWriteError('');
    try {
      const result = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(snapshot.etag ? { 'If-Match': snapshot.etag } : { 'If-None-Match': '*' }) },
        body: JSON.stringify({ request_id: request.current.id, target_runtime: target }),
      });
      const state = await readSnapshot(result);
      setSnapshot(state);
      return true;
    } catch (error) {
      setWriteError(error instanceof Error ? error.message : $t('components.dashboard.sections.workers.worker-runtime-handoff.switchRuntime.1'));
      return false;
    } finally {
      setPosting(false);
      setRefresh((n) => n + 1);
    }
  }

  useImperativeHandle(ref, () => ({
    submit: () => target && target !== current && !busy ? switchRuntime() : undefined,
  }));

  return (
    <div className="space-y-2">
      <Label htmlFor={`handoff-${name}`}>{$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.1')}</Label>
      <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.3', current ? runtimeLabel(current) : $t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.2'))}</p>
      <Select value={target} disabled={disabled} onValueChange={(value) => { if (!disabled) setSelected(value); }}>
        <SelectTrigger id={`handoff-${name}`} className="w-full"><SelectValue placeholder={$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.4')} /></SelectTrigger>
        <SelectContent>
          {unknown && <SelectItem value={current} disabled>{$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.5', runtimeLabel(current))}</SelectItem>}
          {CREATABLE_WORKER_RUNTIMES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
        </SelectContent>
      </Select>
      {op && <p role="status" className="text-xs text-muted-foreground">
        {runtimeLabel(op.source.runtime)} → {runtimeLabel(op.target_runtime)} · {phases[op.phase] || op.phase}
        <span className="block break-all">{$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.6', op.id)}</span>
      </p>}
      {snapshot?.target_failure && <p role="alert" className="text-xs text-destructive">{$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.7', snapshot.target_failure)}</p>}
      {readError && <p role="alert" className="text-xs text-destructive">{readError}</p>}
      {writeError && <p role="alert" className="text-xs text-destructive">{writeError}</p>}
      {readError && <Button type="button" size="sm" variant="outline" onClick={() => setRefresh((n) => n + 1)}>{$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.8')}</Button>}
      {!busy && target && target !== current && <p className="text-xs text-muted-foreground">
        {$t('components.dashboard.sections.workers.worker-runtime-handoff.WorkerRuntimeHandoff.9', runtimeLabel(target))}
      </p>}
    </div>
  );
}
