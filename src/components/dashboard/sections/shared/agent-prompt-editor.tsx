'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { agentteamsApi, type AgentPrompt } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage, isUnsupportedEndpointError } from '@/lib/api-error';

export function AgentPromptEditor({ kind, name, legacy }: {
  kind: 'workers' | 'managers';
  name: string;
  legacy?: ReactNode;
}) {
  const id = useId();
  const [saved, setSaved] = useState<AgentPrompt>();
  const [draft, setDraft] = useState('');
  const [latest, setLatest] = useState<AgentPrompt>();
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [needsRevision, setNeedsRevision] = useState(false);

  useEffect(() => {
    let active = true;
    agentteamsApi.getAgentPrompt(kind, name).then((prompt) => {
      if (!active) return;
      setSaved(prompt);
      setDraft(prompt.content);
    }).catch((err: unknown) => {
      if (!active) return;
      if (isUnsupportedEndpointError(err)) setUnavailable(true);
      else setError(formatErrorMessage(err, '读取提示词失败'));
    });
    return () => { active = false; };
  }, [kind, name, loadAttempt]);

  async function readLatest() {
    setBusy(true);
    setError('');
    try {
      setLatest(await agentteamsApi.getAgentPrompt(kind, name));
    } catch (err) {
      setError(formatErrorMessage(err, '读取最新版本失败'));
    } finally {
      setBusy(false);
    }
  }

  async function savePrompt() {
    if (!saved) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await agentteamsApi.saveAgentPrompt(kind, name, draft, saved.etag);
      setNeedsRevision(true);
      setMessage('提示词已保存，将在下一轮会话生效。');
      const version = await agentteamsApi.getAgentPrompt(kind, name);
      if (version.content !== draft) {
        setLatest(version);
        setMessage('保存后又出现了更新的版本，你的草稿已保留。');
      } else {
        setSaved(version);
        setNeedsRevision(false);
      }
    } catch (err) {
      if (err instanceof ApiError && [409, 412].includes(err.status)) {
        setNeedsRevision(true);
        await readLatest();
      } else {
        setError(formatErrorMessage(err, '保存提示词失败'));
      }
    } finally {
      setBusy(false);
    }
  }

  if (unavailable) return legacy ?? <p className="text-sm text-muted-foreground">此 Agent 尚未启用工作区提示词。</p>;
  if (!saved) return error ? <div className="space-y-2"><p role="alert">{error}</p><Button variant="outline" onClick={() => {
    setError('');
    setLoadAttempt((attempt) => attempt + 1);
  }}>重试</Button></div> : <p role="status" className="text-sm text-muted-foreground">正在读取提示词…</p>;

  return <section className="space-y-4" aria-label="Agent 提示词">
    <div className="space-y-2">
      <label htmlFor={`${id}-prompt`} className="block text-sm font-medium">AGENTS.md</label>
      <p className="text-sm text-muted-foreground">保存后的提示词会在下一轮会话生效。</p>
      <Textarea id={`${id}-prompt`} className="min-h-64 font-mono" value={draft} readOnly={busy || !saved.canEdit} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
    </div>
    {needsRevision && <div className="space-y-2 rounded-md border p-3">
      <p role="status" className="text-sm">重新保存前，请确认最新版本。当前草稿已保留。</p>
      {latest ? <>
        <label htmlFor={`${id}-latest`} className="block text-sm font-medium">最新保存的版本</label>
        <Textarea id={`${id}-latest`} className="font-mono" value={latest.content} readOnly />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => {
            setDraft(latest.content); setSaved(latest); setLatest(undefined); setNeedsRevision(false); setMessage('');
          }}>改用最新内容</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => {
            setSaved(latest); setLatest(undefined); setNeedsRevision(false); setMessage('');
          }}>保留草稿并基于最新版本编辑</Button>
        </div>
      </> : <Button size="sm" variant="outline" disabled={busy} onClick={() => void readLatest()}>读取最新版本</Button>}
    </div>}
    {saved.canEdit && <Button size="sm" disabled={busy || needsRevision || draft === saved.content} onClick={() => void savePrompt()}>保存提示词</Button>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
