'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Mic, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { apiUrl } from '@/lib/api-base';
import { decodeSpeechRecording, encodeSpeechWav, MAX_SPEECH_SECONDS } from '@/lib/speech-audio';
import { normalizeSpeechTranscript } from '@/lib/speech-transcript';
import { ChatInputSettings } from '@/components/dashboard/settings/chat-input-settings';
import { $t } from '@/lib/i18n';

type Phase = 'idle' | 'requesting' | 'recording' | 'transcribing';

interface VoiceInputProps {
  disabled: boolean;
  onTranscript: (_text: string) => void;
  onBusyChange: (_busy: boolean) => void;
}

export function VoiceInput({ disabled, onTranscript, onBusyChange }: VoiceInputProps) {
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
    setProgress($t('components.dashboard.sections.chat.voice-input.finishRecording.1'));
    recorder.current?.stop();
    releaseMicrophone();
  };

  const start = async () => {
    if (phase !== 'idle' || disabled) return;
    setSettingsOpen(false);
    setError(null);
    if (!globalThis.isSecureContext) {
      setError($t('components.dashboard.sections.chat.voice-input.start.1'));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError($t('components.dashboard.sections.chat.voice-input.start.2'));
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
      if (!text.trim()) { fail($t('components.dashboard.sections.chat.voice-input.accept.1')); return; }
      try {
        const normalized = await normalizeSpeechTranscript(text, language);
        if (current !== generation.current) return;
        onTranscript(normalized);
        setPhase('idle');
        onBusyChange(false);
      } catch {
        fail($t('components.dashboard.sections.chat.voice-input.accept.2'));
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
      capture.onerror = () => fail($t('components.dashboard.sections.chat.voice-input.start.3'));
      capture.onstop = async () => {
        releaseMicrophone();
        if (current !== generation.current) return;
        setPhase('transcribing');
        try {
          const audio = await decodeSpeechRecording(new Blob(chunks, { type: capture.mimeType }));
          if (current !== generation.current) return;
          if (provider === 'dashscope') {
            setProgress($t('components.dashboard.sections.chat.voice-input.start.4'));
            const controller = new AbortController();
            request.current = controller;
            const timeout = setTimeout(() => controller.abort(), 65000);
            try {
              const response = await fetch(apiUrl(`/api/agentteams/speech?language=${language}`), {
                method: 'POST', headers: { 'Content-Type': 'audio/wav' },
                body: encodeSpeechWav(audio), signal: controller.signal,
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || $t('components.dashboard.sections.chat.voice-input.start.5'));
              await accept(result.text);
            } finally {
              clearTimeout(timeout);
            }
          } else {
            setProgress($t('components.dashboard.sections.chat.voice-input.start.6'));
            worker.current ??= new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
            worker.current.onmessage = event => {
              if (current !== generation.current) return;
              const result = event.data;
              if (result.type === 'progress') setProgress($t('components.dashboard.sections.chat.voice-input.start.7', result.progress));
              if (result.type === 'recognizing') setProgress($t('components.dashboard.sections.chat.voice-input.start.8'));
              if (result.type === 'result') void accept(result.text);
              if (result.type === 'error') fail(result.error);
            };
            worker.current.onerror = () => fail($t('components.dashboard.sections.chat.voice-input.start.9'));
            const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
            worker.current.postMessage({ audio, language, assetBase: new URL(`${basePath}/speech/ff41770`, window.location.origin).href }, [audio.buffer]);
          }
        } catch (cause) {
          fail(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : $t('components.dashboard.sections.chat.voice-input.start.10'));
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
        ? $t('components.dashboard.sections.chat.voice-input.start.11')
        : $t('components.dashboard.sections.chat.voice-input.start.12'));
    }
  };

  const recording = phase === 'recording';
  const processing = phase === 'requesting' || phase === 'transcribing';
  const actionLabel = recording ? $t('components.dashboard.sections.chat.voice-input.VoiceInput.1') : processing ? $t('components.dashboard.sections.chat.voice-input.VoiceInput.2') : $t('components.dashboard.sections.chat.voice-input.VoiceInput.3');

  return (
    <div className="flex min-w-0 items-center justify-end gap-1">
      {phase === 'idle' ? (
        <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 w-7 shrink-0 p-0 text-muted-foreground"
              aria-label={$t('components.dashboard.sections.chat.voice-input.VoiceInput.4')} title={$t('components.dashboard.sections.chat.voice-input.VoiceInput.5')}>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" sideOffset={8} collisionPadding={16} aria-label={$t('components.dashboard.sections.chat.voice-input.VoiceInput.6')}
            onInteractOutside={event => { if (event.target instanceof Node && voiceTrigger.current?.contains(event.target)) event.preventDefault(); }}
            className="max-h-[min(32rem,75dvh)] w-[min(22rem,calc(100vw-2rem))] space-y-3 overflow-y-auto rounded-xl p-4 text-xs">
            <p className="text-sm font-medium">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.7')}</p>
            <ChatInputSettings className="space-y-3" />
            <p className="border-t border-border/60 pt-3 text-sm font-medium">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.8')}</p>
            <label className="flex items-center justify-between gap-3">
              <span>{$t('components.dashboard.sections.chat.voice-input.VoiceInput.9')}</span>
              <NativeSelect aria-label={$t('components.dashboard.sections.chat.voice-input.VoiceInput.10')} value={provider} onChange={event => setProvider(event.target.value as 'local' | 'dashscope')}
                className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
                <option value="local">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.11')}</option>
                <option value="dashscope" disabled={!dashscopeAvailable}>{$t('components.dashboard.sections.chat.voice-input.VoiceInput.12')}</option>
              </NativeSelect>
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>{$t('components.dashboard.sections.chat.voice-input.VoiceInput.13')}</span>
              <NativeSelect aria-label={$t('components.dashboard.sections.chat.voice-input.VoiceInput.14')} value={language} onChange={event => setLanguage(event.target.value as 'zh' | 'en' | 'auto')}
                className="min-w-0 w-52 rounded-md border bg-background p-2 text-sm">
                <option value="zh">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.15')}</option>
                <option value="en">English</option>
                <option value="auto">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.16')}</option>
              </NativeSelect>
            </label>
            <p className="text-muted-foreground">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.17')}</p>
            {!dashscopeAvailable && <p className="text-muted-foreground">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.18')}</p>}
            {provider === 'dashscope' && <p className="text-muted-foreground">{$t('components.dashboard.sections.chat.voice-input.VoiceInput.19')}</p>}
          </PopoverContent>
        </Popover>
      ) : (
        <>
          <span role="status" className="min-w-0 max-w-36 truncate text-xs text-muted-foreground" title={phase === 'transcribing' ? progress : undefined}>
            {recording ? <>{$t('components.dashboard.sections.chat.voice-input.VoiceInput.20')}<span aria-hidden="true"> · {seconds}s</span> · {provider === 'local' ? $t('components.dashboard.sections.chat.voice-input.VoiceInput.21') : $t('components.dashboard.sections.chat.voice-input.VoiceInput.22')}</>
              : phase === 'requesting' ? $t('components.dashboard.sections.chat.voice-input.VoiceInput.23') : progress}
          </span>
          <Button variant="ghost" size="sm" className="h-7 w-7 shrink-0 p-0" onClick={cancel} aria-label={$t('components.dashboard.sections.chat.voice-input.VoiceInput.24')} title={$t('components.dashboard.sections.chat.voice-input.VoiceInput.25')}>
            <X className="h-4 w-4" />
          </Button>
        </>
      )}
      {error && <span role="alert" className="min-w-0 max-w-60 text-xs text-destructive">{error}</span>}
      <Button ref={voiceTrigger} type="button" variant="ghost" size="sm"
        className={`h-8 w-8 shrink-0 p-0 ${recording ? 'rounded-full bg-neutral-200 text-black hover:bg-neutral-300 hover:text-black dark:hover:bg-neutral-300' : 'text-muted-foreground'}`}
        disabled={phase === 'idle' && disabled} aria-disabled={processing || undefined} aria-busy={processing || undefined}
        aria-label={actionLabel} title={phase === 'idle' ? $t('components.dashboard.sections.chat.voice-input.VoiceInput.28', provider === 'local' ? $t('components.dashboard.sections.chat.voice-input.VoiceInput.26') : $t('components.dashboard.sections.chat.voice-input.VoiceInput.27')) : actionLabel}
        onClick={recording ? finishRecording : start}>
        {recording ? <Square className="size-3 fill-current" aria-hidden="true" />
          : processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          : <Mic className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </div>
  );
}
