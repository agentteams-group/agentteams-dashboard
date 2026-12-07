'use client';

import { tr } from '@/lib/tr';
import { useEffect, useState } from 'react';
import { NativeSelect } from '@/components/ui/native-select';
import { apiUrl } from '@/lib/api-base';
import { useAgentTeamsStore, type SpeechRecognitionLanguage, type SpeechRecognitionProvider } from '@/lib/agentteams-store';

export function SpeechInputPreferences({ className = 'space-y-3 rounded-lg border p-4' }: { className?: string }) {
  const provider = useAgentTeamsStore(state => state.speechRecognitionProvider);
  const setProvider = useAgentTeamsStore(state => state.setSpeechRecognitionProvider);
  const language = useAgentTeamsStore(state => state.speechRecognitionLanguage);
  const setLanguage = useAgentTeamsStore(state => state.setSpeechRecognitionLanguage);
  const [dashscopeAvailable, setDashscopeAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl('/api/agentteams/speech'), { signal: controller.signal, cache: 'no-store' })
      .then(async response => response.ok ? response.json() : null)
      .then(config => { if (!controller.signal.aborted) setDashscopeAvailable(config?.dashscopeAvailable === true); })
      .catch(() => { if (!controller.signal.aborted) setDashscopeAvailable(false); });
    return () => controller.abort();
  }, []);

  return (
    <section className={className} aria-label={tr('语音输入偏好')}>
      <h3 className="text-sm font-medium">{tr('语音输入')}</h3>
      <label className="flex items-center justify-between gap-3">
        <span>{tr('语音识别方式')}</span>
        <NativeSelect aria-label={tr('语音识别方式')} value={provider} onChange={event => setProvider(event.target.value as SpeechRecognitionProvider)}
          className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
          <option value="local">{tr('本地免费（音频不上传）')}</option>
          <option value="dashscope" disabled={dashscopeAvailable !== true}>{tr('百炼（按量付费）')}</option>
        </NativeSelect>
      </label>
      <label className="flex items-center justify-between gap-3">
        <span>{tr('识别语言')}</span>
        <NativeSelect aria-label={tr('识别语言')} value={language} onChange={event => setLanguage(event.target.value as SpeechRecognitionLanguage)}
          className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
          <option value="zh">{tr('中文（简体）')}</option>
          <option value="en">English</option>
          <option value="auto">{tr('自动识别')}</option>
        </NativeSelect>
      </label>
      <p className="text-xs text-muted-foreground">{tr('当前浏览器内的所有会话共用此设置。每次最多录制 60 秒，转写后可编辑再发送。')}</p>
      {dashscopeAvailable === false && <p className="text-xs text-muted-foreground">{tr('请管理员在「设置 → 后端 → 语音识别」配置百炼 API Key 后启用。')}</p>}
      {provider === 'dashscope' && <p className="text-xs text-muted-foreground">{tr('录音将发送至百炼，按管理员配置的服务计费。')}</p>}
    </section>
  );
}
