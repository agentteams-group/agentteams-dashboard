'use client';

import { useState } from 'react';
import { Mic } from 'lucide-react';
import { apiUrl } from '@/lib/api-base';
import { buildModelCandidateCatalog, type ModelSelectionOption } from '@/lib/model-catalog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ModelPicker } from './shared/model-picker';

type Binding = { provider: string; model: string; revision: string; effectiveModel: string };

async function settings(input?: Binding) {
  const response = await fetch(apiUrl('/api/agentteams/models/voice-navigation'), {
    cache: 'no-store',
    ...(input && { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: input.provider, model: input.model, revision: input.revision }) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || '无法访问语音导航设置');
  return data as Binding;
}

export function VoiceModelSettings({ options }: { options: ModelSelectionOption[] }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<Binding>();
  const [draft, setDraft] = useState<Binding>();
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const catalog = buildModelCandidateCatalog(options);

  async function sync(input?: Binding) {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const result = await settings(input);
      setCurrent(result);
      setDraft(result);
      setCustom(Boolean(result.provider));
      setSaved(Boolean(input));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '请稍后重试');
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Button variant="outline" size="sm" onClick={() => {
      setOpen(true); setCurrent(undefined); setDraft(undefined); void sync();
    }}><Mic className="size-4" />语音导航</Button>
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>语音导航模型</DialogTitle>
          <DialogDescription>语音导航和输入框持续语音共用此模型，用于理解转写后的文字。设置对当前工作区生效，不影响语音转写或助手和成员的对话模型。</DialogDescription>
        </DialogHeader>
        {current && draft ? <>
          <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm break-all">
            当前使用　{current.provider || (current.model ? '部署默认' : '跟随平台助手')} · {current.effectiveModel}
          </div>
          <div className="flex gap-5 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={!custom} disabled={busy}
              onChange={() => { setCustom(false); setError(''); setSaved(false); }} />跟随平台助手</label>
            <label className="flex items-center gap-2"><input type="radio" checked={custom} disabled={busy}
              onChange={() => { setCustom(true); setError(''); setSaved(false); }} />指定模型</label>
          </div>
          {custom && <ModelPicker requireProvider providers={catalog.providers} provider={draft.provider}
            model={draft.model} modelsByProvider={catalog.modelsByProvider} allModels={[]}
            disabled={busy} providerLabel="模型连接" modelLabel="导航模型"
            onChange={(provider, model) => {
              setDraft({ ...draft, provider, model }); setError(''); setSaved(false);
            }} />}
          {custom && <p className="text-xs text-muted-foreground">保存时会发送一条测试指令，验证通过后立即生效。</p>}
        </> : busy && <p role="status">正在加载…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {saved && <p role="status" className="text-sm text-muted-foreground">已保存，下一条导航指令生效。</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>关闭</Button>
          {draft ? <Button disabled={busy || (custom && (!draft.provider || !draft.model.trim()))}
            onClick={() => void sync(custom ? draft : { ...draft, provider: '', model: '' })}>
            {busy ? '正在保存…' : custom ? '验证并保存' : '保存'}</Button>
          : error && <Button onClick={() => void sync()}>重试</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
