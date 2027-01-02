'use client';

import { useEffect, useState } from 'react';
import { NativeSelect } from '@/components/ui/native-select';
import { apiUrl } from '@/lib/api-base';
import { useAgentTeamsStore, type SpeechRecognitionLanguage, type SpeechRecognitionProvider } from '@/lib/agentteams-store';

export function SpeechInputPreferences({ className = 'space-y-3 rounded-lg border p-4' }: { className?: string }) {
  const automatic = useAgentTeamsStore(state => state.speechAutoCorrect);
  const setAutomatic = useAgentTeamsStore(state => state.setSpeechAutoCorrect);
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
    <section className={className} aria-label="语音输入偏好">
      <h3 className="text-sm font-medium">语音输入</h3>
      <label className="flex items-center justify-between gap-3">
        <span>语音识别方式</span>
        <NativeSelect aria-label="语音识别方式" value={provider} onChange={event => setProvider(event.target.value as SpeechRecognitionProvider)}
          className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
          <option value="local">本地免费（音频不上传）</option>
          <option value="dashscope" disabled={dashscopeAvailable !== true}>百炼（按量付费）</option>
        </NativeSelect>
      </label>
      <label className="flex items-center justify-between gap-3">
        <span>识别语言</span>
        <NativeSelect aria-label="识别语言" value={language} onChange={event => setLanguage(event.target.value as SpeechRecognitionLanguage)}
          className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
          <option value="zh">中文（简体）</option>
          <option value="en">English</option>
          <option value="auto">自动识别</option>
        </NativeSelect>
      </label>
      <label className="flex items-center justify-between gap-3">
        <span>中文语音输入自动纠偏</span>
        <input type="checkbox" checked={automatic} onChange={event => setAutomatic(event.target.checked)} />
      </label>
      <p className="text-xs text-muted-foreground">开启后，非加密会话的转写文字和少量会话上下文会发送至工作区纠偏。</p>
      <p className="text-xs text-muted-foreground">当前浏览器内的所有会话共用此设置。每次最多录制 60 秒，转写后可编辑再发送。</p>
      {dashscopeAvailable === false && <p className="text-xs text-muted-foreground">请管理员在「设置 → 聊天 → 百炼语音配置」配置 API Key 后启用。</p>}
      {provider === 'dashscope' && <p className="text-xs text-muted-foreground">录音将发送至百炼，按管理员配置的服务计费。长按后会逐段上传并判断是否发送，离开会话时暂停。</p>}
    </section>
  );
}
