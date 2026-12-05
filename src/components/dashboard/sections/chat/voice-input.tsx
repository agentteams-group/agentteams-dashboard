'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { NativeSelect } from '@/components/ui/native-select';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Mic, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { apiUrl } from '@/lib/api-base';
import { decodeSpeechRecording, encodeSpeechWav, MAX_SPEECH_SECONDS } from '@/lib/speech-audio';
import { normalizeSpeechTranscript } from '@/lib/speech-transcript';
import { ChatInputSettings } from '@/components/dashboard/settings/chat-input-settings';

type Phase = 'idle' | 'requesting' | 'recording' | 'transcribing';

interface VoiceInputProps {
  disabled: boolean;
  onTranscript: (_text: string) => void;
  onBusyChange: (_busy: boolean) => void;
}

export function VoiceInput({ disabled, onTranscript, onBusyChange }: VoiceInputProps) {
  const { t: translate } = useDashboardLocale();
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [provider, setProvider] = useState<'local' | 'dashscope'>('local');
  const [language, setLanguage] = useState<'zh' | 'en' | 'auto'>('zh');
  const [dashscopeAvailable, setDashscopeAvailable] = useState(false);
  const voiceTrigger = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const worker = useRef<Worker | null>(null);
  const request = useRef<AbortController | null>(null);

  const releaseMicrophone = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }, []);

  const dispose = useCallback(() => {
    generation.current++;
    if (recorder.current) {
      recorder.current.onstop = null;
      if (recorder.current.state !== 'inactive') recorder.current.stop();
      recorder.current = null;
    }
    releaseMicrophone();
    worker.current?.terminate();
    worker.current = null;
    request.current?.abort();
    request.current = null;
  }, [releaseMicrophone]);

  useEffect(() => () => {
    dispose();
    onBusyChange(false);
  }, [dispose, onBusyChange]);

  useEffect(() => {
    if (!settingsOpen) return;
    const controller = new AbortController();
    fetch(apiUrl('/api/agentteams/speech'), { signal: controller.signal, cache: 'no-store' })
      .then(async response => response.ok ? response.json() : null)
      .then(config => { if (!controller.signal.aborted) setDashscopeAvailable(config?.dashscopeAvailable === true); })
      .catch(() => { if (!controller.signal.aborted) setDashscopeAvailable(false); });
    return () => controller.abort();
  }, [settingsOpen]);

  const cancel = () => {
    dispose();
    setPhase('idle');
    setError(null);
    onBusyChange(false);
  };

  const finishRecording = () => {
    setPhase('transcribing');
    setProgress(tr('正在处理录音…'));
    recorder.current?.stop();
    releaseMicrophone();
  };

  const start = async () => {
    if (phase !== 'idle' || disabled) return;
    setSettingsOpen(false);
    setError(null);
    if (!globalThis.isSecureContext) {
      setError(tr('语音输入需要 HTTPS 或 localhost，请使用安全地址打开 Dashboard'));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(tr('当前浏览器不支持录音，请使用新版 Chrome、Edge 或 Safari'));
      return;
    }
    const current = ++generation.current;
    setPhase('requesting');
    onBusyChange(true);

    const fail = (message: string) => {
      if (current !== generation.current) return;
      dispose();
      setPhase('idle');
      setError(message);
      onBusyChange(false);
    };
    const accept = async (text: string) => {
      if (current !== generation.current) return;
      if (!text.trim()) { fail(tr('未识别到语音，请重试')); return; }
      try {
        const normalized = await normalizeSpeechTranscript(text, language);
        if (current !== generation.current) return;
        onTranscript(normalized);
        setPhase('idle');
        onBusyChange(false);
      } catch {
        fail(tr('语音文字转换失败，请重试'));
      }
    };

    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current !== generation.current) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(type => MediaRecorder.isTypeSupported(type));
      const capture = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      recorder.current = capture;
      const chunks: Blob[] = [];
      capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      capture.onerror = () => fail(tr('麦克风录音中断，请重试'));
      capture.onstop = async () => {
        releaseMicrophone();
        if (current !== generation.current) return;
        setPhase('transcribing');
        try {
          const audio = await decodeSpeechRecording(new Blob(chunks, { type: capture.mimeType }));
          if (current !== generation.current) return;
          if (provider === 'dashscope') {
            setProgress(tr('百炼正在识别…'));
            const controller = new AbortController();
            request.current = controller;
            const timeout = setTimeout(() => controller.abort(), 65000);
            try {
              const response = await fetch(apiUrl(`/api/agentteams/speech?language=${language}`), {
                method: 'POST', headers: { 'Content-Type': 'audio/wav' },
                body: encodeSpeechWav(audio), signal: controller.signal,
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || tr('语音识别失败，请重试'));
              await accept(result.text);
            } finally {
              clearTimeout(timeout);
            }
          } else {
            setProgress(tr('正在加载本地语音模型，首次使用需要稍等…'));
            worker.current ??= new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
            worker.current.onmessage = event => {
              if (current !== generation.current) return;
              const result = event.data;
              if (result.type === 'progress') setProgress(tr('正在加载本地语音模型 {1}%', { 1: String(result.progress) }));
              if (result.type === 'recognizing') setProgress(tr('正在本地识别…'));
              if (result.type === 'result') void accept(result.text);
              if (result.type === 'error') fail(result.error);
            };
            worker.current.onerror = () => fail(tr('本地语音识别无法启动，请重试'));
            const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
            worker.current.postMessage({ audio, language, assetBase: new URL(`${basePath}/speech/ff41770`, window.location.origin).href }, [audio.buffer]);
          }
        } catch (cause) {
          fail(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : tr('语音识别超时，请重试'));
        }
      };
      capture.start();
      setSeconds(0);
      setPhase('recording');
      const started = Date.now();
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(Math.min(elapsed, MAX_SPEECH_SECONDS));
        if (elapsed >= MAX_SPEECH_SECONDS && capture.state === 'recording') finishRecording();
      }, 250);
    } catch (cause) {
      fail(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? tr('麦克风权限未开启，请允许录音后重试')
        : tr('无法打开麦克风，请检查设备后重试'));
    }
  };

  const recording = phase === 'recording';
  const processing = phase === 'requesting' || phase === 'transcribing';
  const actionLabel = recording ? tr('完成录音') : processing ? tr('语音处理中') : tr('开始录音');

  return (
    <div className="flex min-w-0 items-center justify-end gap-1">
      {phase === 'idle' ? (
        <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 w-7 shrink-0 p-0 text-muted-foreground"
              aria-label={translate('聊天输入设置')} title={translate('聊天输入设置')}>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" sideOffset={8} collisionPadding={16} aria-label={translate('聊天输入设置面板')}
            onInteractOutside={event => { if (event.target instanceof Node && voiceTrigger.current?.contains(event.target)) event.preventDefault(); }}
            className="max-h-[min(32rem,75dvh)] w-[min(22rem,calc(100vw-2rem))] space-y-3 overflow-y-auto rounded-xl p-4 text-xs">
            <p className="text-sm font-medium">{translate('聊天输入')}</p>
            <ChatInputSettings className="space-y-3" />
            <p className="border-t border-border/60 pt-3 text-sm font-medium">{translate('语音输入')}</p>
            <label className="flex items-center justify-between gap-3">
              <span>{translate('语音识别方式')}</span>
              <NativeSelect aria-label={translate('语音识别方式')} value={provider} onChange={event => setProvider(event.target.value as 'local' | 'dashscope')}
                className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
                <option value="local">{translate('本地免费（音频不上传）')}</option>
                <option value="dashscope" disabled={!dashscopeAvailable}>{translate('百炼（按量付费）')}</option>
              </NativeSelect>
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>{translate('识别语言')}</span>
              <NativeSelect aria-label={translate('识别语言')} value={language} onChange={event => setLanguage(event.target.value as 'zh' | 'en' | 'auto')}
                className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
                <option value="zh">{translate('中文（简体）')}</option>
                <option value="en">English</option>
                <option value="auto">{translate('自动识别')}</option>
              </NativeSelect>
            </label>
            <p className="text-muted-foreground">{translate('本地模型首次使用需要加载，之后会缓存。每次最多录制 60 秒，转写后可编辑再发送。')}</p>
            {!dashscopeAvailable && <p className="text-muted-foreground">{translate('请管理员在「设置 → 后端 → 语音识别」配置百炼 API Key 后启用。')}</p>}
            {provider === 'dashscope' && <p className="text-muted-foreground">{translate('录音将发送至百炼，按管理员配置的服务计费。')}</p>}
          </PopoverContent>
        </Popover>
      ) : (
        <>
          <span role="status" className="min-w-0 max-w-36 truncate text-xs text-muted-foreground" title={phase === 'transcribing' ? progress : undefined}>
            {recording ? <>{translate('录音中')}<span aria-hidden="true"> · {seconds}s</span> · {provider === 'local' ? translate('本地免费') : translate('百炼付费')}</>
              : phase === 'requesting' ? translate('等待麦克风权限…') : progress}
          </span>
          <Button variant="ghost" size="sm" className="h-7 w-7 shrink-0 p-0" onClick={cancel} aria-label={translate('取消语音输入')} title={translate('取消语音输入')}>
            <X className="h-4 w-4" />
          </Button>
        </>
      )}
      {error && <span role="alert" className="min-w-0 max-w-60 text-xs text-destructive">{error}</span>}
      <Button ref={voiceTrigger} type="button" variant="ghost" size="sm"
        className={`h-8 w-8 shrink-0 p-0 ${recording ? 'rounded-full bg-neutral-200 text-black hover:bg-neutral-300 hover:text-black dark:hover:bg-neutral-300' : 'text-muted-foreground'}`}
        disabled={phase === 'idle' && disabled} aria-disabled={processing || undefined} aria-busy={processing || undefined}
        aria-label={actionLabel} title={phase === 'idle' ? translate('开始录音（{1}）', { 1: String(provider === 'local' ? '本地免费' : '百炼付费') }) : actionLabel}
        onClick={recording ? finishRecording : start}>
        {recording ? <Square className="size-3 fill-current" aria-hidden="true" />
          : processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          : <Mic className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </div>
  );
}
