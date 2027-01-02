'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, Loader2, Mic, Square, X } from 'lucide-react';
import { VoiceFeedback } from './components/VoiceFeedback';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { transcribeCloud } from './cloud-speech';
import { decodeSpeechRecording, MAX_SPEECH_SECONDS } from '@/lib/speech-audio';
import { normalizeSpeechTranscript } from '@/lib/speech-transcript';
import { ChatInputSettings } from '@/components/dashboard/settings/chat-input-settings';
import { SpeechInputPreferences } from '@/components/dashboard/settings/speech-input-preferences';
import { useAgentTeamsStore } from '@/lib/agentteams-store';

import { corrector, LiveDictation, type DictationOptions } from './dictation';

type Phase = 'idle' | 'requesting' | 'recording' | 'transcribing';

function RecordingWaveform({ stream }: { stream: RefObject<MediaStream | null> }) {
  const [bars, setBars] = useState(() => Array<number>(40).fill(2));

  useEffect(() => {
    if (!stream.current || !globalThis.AudioContext) return;
    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream.current).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const rms = Math.sqrt(energy / samples.length);
        const height = 2 + 20 * Math.sqrt(Math.min(1, Math.max(0, rms - 0.004) * 8));
        setBars(previous => [...previous.slice(1), height]);
      }, 50);
      return () => {
        clearInterval(timer);
        void context?.close();
      };
    } catch {
      // Recording can continue even if the browser cannot analyse the stream.
      void context?.close();
    }
  }, [stream]);

  return (
    <svg role="img" aria-label="录音波形" viewBox="0 0 200 24" preserveAspectRatio="none"
      className="mx-1 h-6 w-28 min-w-0 fill-current text-muted-foreground/50 sm:w-52">
      {bars.map((height, i) => (
        <rect key={i} x={i * 5 + 1.5} y={(24 - height) / 2} width="2" height={height} rx="1" />
      ))}
    </svg>
  );
}

export interface VoiceState {
  busy: boolean;
  preview?: string;
  finishAndSend?: () => void;
}

interface VoiceInputProps {
  dictation?: DictationOptions;
  shortcutHint?: string;
  navigation?: boolean;
  onContinuous?: () => void;
  disabled: boolean;
  onTranscript: (_text: string, _send: boolean) => void;
  onStateChange: (_state: VoiceState) => void;
}

export function VoiceInput({ dictation, shortcutHint, navigation, onContinuous, disabled, onTranscript, onStateChange }: VoiceInputProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const sendAfterRecording = useRef(false);
  const transcriptHandler = useRef(onTranscript);
  useLayoutEffect(() => { transcriptHandler.current = onTranscript; }, [onTranscript]);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const automatic = useAgentTeamsStore(state => state.speechAutoCorrect);
  const provider = useAgentTeamsStore(state => state.speechRecognitionProvider);
  const language = useAgentTeamsStore(state => state.speechRecognitionLanguage);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  useEffect(() => () => clearTimeout(hold.current), []);
  const voiceTrigger = useRef<HTMLButtonElement>(null);
  const live = useRef<LiveDictation | null>(null);
  const generation = useRef(0);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const worker = useRef<Worker | null>(null);
  const request = useRef<AbortController | null>(null);

  const releaseMicrophone = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }, []);

  const dispose = useCallback(() => {
    generation.current++;
    live.current?.cancel();
    live.current = null;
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
    onStateChange({ busy: false });
  }, [dispose, onStateChange]);

  useLayoutEffect(() => {
    if (recorder.current || live.current) {
      dispose();
      setPhase('idle');
      onStateChange({ busy: false });
    }
  }, [automatic, dictation?.token, dispose, onStateChange]);

  const cancel = () => {
    dispose();
    setPhase('idle');
    setError(null);
    onStateChange({ busy: false });
  };

  const finishRecording = (send = false) => {
    if (recorder.current?.state !== 'recording') return;
    sendAfterRecording.current = send;
    onStateChange({ busy: true });
    setPhase('transcribing');
    setProgress('正在处理录音…');
    recorder.current?.stop();
    releaseMicrophone();
  };

  const start = async () => {
    if (phase !== 'idle' || disabled) return;
    setSettingsOpen(false);
    setError(null);
    if (!globalThis.isSecureContext) {
      setError('语音输入需要 HTTPS 或 localhost，请使用安全地址打开 Dashboard');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('当前浏览器不支持录音，请使用新版 Chrome、Edge 或 Safari');
      return;
    }
    const current = ++generation.current;
    const correction = automatic && !navigation && dictation && language !== 'en'
      ? new LiveDictation(corrector(dictation)) : null;
    live.current = correction;
    sendAfterRecording.current = false;
    setPhase('requesting');
    onStateChange({ busy: true });

    const fail = (message: string) => {
      if (current !== generation.current) return;
      dispose();
      setPhase('idle');
      setError(message);
      onStateChange({ busy: false });
    };
    const accept = async (text: string) => {
      if (current !== generation.current) return;
      if (!text.trim()) { fail('未识别到语音，请重试'); return; }
      try {
        const normalized = await normalizeSpeechTranscript(text, language);
        if (current !== generation.current) return;
        const draft = correction ? await correction.finish(normalized) : normalized;
        if (current !== generation.current) return;
        live.current = null;
        recorder.current = null;
        transcriptHandler.current(draft, sendAfterRecording.current);
        generation.current++;
        setPhase('idle');
        onStateChange({ busy: false });
      } catch {
        fail('语音文字转换失败，请重试');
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

      capture.onerror = () => fail('麦克风录音中断，请重试');
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
      const assetBase = new URL(`${basePath}/speech/ff41770`, window.location.origin).href;
      // Keep the continuous recording authoritative. Browsers that cannot decode
      // an incomplete container simply skip that preview. Never stream cloud audio.
      const preview = correction && provider !== 'dashscope';
      let predicting = false;
      const listening = () => current === generation.current && capture.state === 'recording';
      const show = (text: string) => {
        if (listening()) onStateChange({ busy: true, preview: text, finishAndSend: () => finishRecording(true) });
      };
      capture.ondataavailable = async event => {
        if (!event.data.size || current !== generation.current) return;
        chunks.push(event.data);
        if (!preview || predicting || !listening()) return;
        predicting = true;
        try {
          const audio = await decodeSpeechRecording(new Blob(chunks, { type: capture.mimeType }));
          if (!listening()) return;
          worker.current ??= new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
          worker.current.onmessage = async ({ data }) => {
            if (!data.interim || !listening()) return;
            try {
              if (data.type !== 'result') return;
              const raw = await normalizeSpeechTranscript(data.text, language);
              if (!listening()) return;
              show(correction.preview(raw));
              show(await correction.tick(raw));
            } catch { /* The full recording remains available. */ }
            finally { predicting = false; }
          };
          worker.current.onerror = () => { worker.current?.terminate(); worker.current = null; predicting = false; };
          worker.current.postMessage({ audio, language, assetBase, interim: true }, [audio.buffer]);
        } catch { predicting = false; }
      };
      if (navigation && provider !== 'dashscope' && !worker.current) {
        worker.current = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
        worker.current.onerror = () => fail('本地语音识别无法启动，请重试');
        worker.current.postMessage({ language, assetBase });
      }
      capture.onstop = async () => {
        releaseMicrophone();
        if (current !== generation.current) return;
        setPhase('transcribing');
        try {
          const audio = await decodeSpeechRecording(new Blob(chunks, { type: capture.mimeType }));
          if (current !== generation.current) return;
          if (provider === 'dashscope') {
            setProgress('正在识别语音…');
            const controller = new AbortController();
            request.current = controller;
            await accept(await transcribeCloud(audio, language, controller));
          } else {
            setProgress('正在加载本地语音模型，首次使用需要稍等…');
            worker.current ??= new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
            worker.current.onmessage = event => {
              if (current !== generation.current) return;
              const result = event.data;
              if (result.interim) return;
              if (result.type === 'progress') setProgress(`正在加载本地语音模型 ${result.progress}%`);
              if (result.type === 'recognizing') setProgress('正在本地识别…');
              if (result.type === 'result') void accept(result.text);
              if (result.type === 'error') fail(result.error);
            };
            worker.current.onerror = () => fail('本地语音识别无法启动，请重试');
            worker.current.postMessage({ audio, language, assetBase }, [audio.buffer]);
          }
        } catch (cause) {
          fail(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : '语音识别超时，请重试');
        }
      };
      if (preview) capture.start(3000);
      else capture.start();
      setPhase('recording');
      onStateChange({ busy: true, finishAndSend: () => finishRecording(true) });
      timer.current = setTimeout(() => finishRecording(), MAX_SPEECH_SECONDS * 1000);
    } catch (cause) {
      fail(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? '麦克风权限未开启，请允许录音后重试'
        : '无法打开麦克风，请检查设备后重试');
    }
  };

  const recording = phase === 'recording';
  const processing = phase === 'requesting' || phase === 'transcribing';
  const actionLabel = recording ? '完成录音' : processing ? '语音处理中' : '开始录音';
  const cancelHold = () => clearTimeout(hold.current);
  const gesture = {
    onPointerDown: (e: React.PointerEvent) => {
      cancelHold();
      held.current = false;
      if (e.button !== 0 || phase !== 'idle' || disabled || !onContinuous) return;
      hold.current = setTimeout(() => { held.current = true; onContinuous(); }, 550);
    },
    onPointerUp: cancelHold,
    onPointerLeave: cancelHold,
    onPointerCancel: cancelHold,
    onContextMenu: (e: React.MouseEvent) => { if (onContinuous) e.preventDefault(); },
    onClick: (e: React.MouseEvent) => {
      if (held.current && e.detail) return;
      if (recording) finishRecording();
      else if (processing) { if (navigation) cancel(); }
      else if (e.shiftKey && onContinuous) onContinuous();
      else void start();
    },
  };

  if (navigation) {
    const label = phase === 'idle' ? '语音导航' : recording ? '完成语音导航' : '取消语音导航';
    return (
      <div className="relative">
        <button type="button" className="grid size-9 place-items-center rounded-full hover:bg-muted disabled:opacity-40"
          disabled={phase === 'idle' && disabled} aria-label={label} title={onContinuous && phase === 'idle' ? '语音导航 · 长按或 Shift 点击开启持续语音，自动发送指令' : label}
          {...gesture}>
          {recording ? <Square className="size-3 fill-current text-emerald-600" />
            : processing ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Mic className="size-4" />}
        </button>
        {(phase !== 'idle' || error) && <VoiceFeedback close={cancel} spinning={processing && !error}
          status={error || (recording ? '正在听，点停止后导航' : phase === 'requesting' ? '等待麦克风权限…' : progress)} />}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center justify-end gap-1">
      {phase === 'idle' ? (
        <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 w-7 shrink-0 p-0 text-muted-foreground"
              aria-label="聊天输入设置" title="聊天输入设置">
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" sideOffset={8} collisionPadding={16} aria-label="聊天输入设置面板"
            onInteractOutside={event => { if (event.target instanceof Node && voiceTrigger.current?.contains(event.target)) event.preventDefault(); }}
            className="max-h-[min(32rem,75dvh)] w-[min(22rem,calc(100vw-2rem))] space-y-3 overflow-y-auto rounded-xl p-4 text-xs">
            <p className="text-sm font-medium">聊天输入</p>
            {shortcutHint && <p className="text-muted-foreground">{shortcutHint}</p>}
            <ChatInputSettings className="space-y-3" />
            <SpeechInputPreferences className="space-y-3 border-t border-border/60 pt-3" />
          </PopoverContent>
        </Popover>
      ) : (
        <>
          {!recording && (
            <span role="status" className="min-w-0 max-w-36 truncate text-xs text-muted-foreground" title={phase === 'transcribing' ? progress : undefined}>
              {phase === 'requesting' ? '等待麦克风权限…' : progress}
            </span>
          )}
          <Button variant="ghost" size="sm" className="h-7 w-7 shrink-0 p-0" onClick={cancel} aria-label="取消语音输入" title="取消语音输入">
            <X className="h-4 w-4" />
          </Button>
          {recording && <RecordingWaveform stream={stream} />}
        </>
      )}
      {error && <span role="alert" className="min-w-0 max-w-60 text-xs text-destructive">{error}</span>}
      <Button ref={voiceTrigger} type="button" variant="ghost" size="sm"
        className={`h-8 w-8 shrink-0 p-0 ${recording ? 'rounded-full bg-neutral-200 text-black hover:bg-neutral-300 hover:text-black dark:hover:bg-neutral-300' : 'text-muted-foreground'}`}
        disabled={phase === 'idle' && disabled} aria-disabled={processing || undefined} aria-busy={processing || undefined}
        aria-label={actionLabel} title={onContinuous && phase === 'idle' ? '点击转写 · 长按开启持续语音，明确指令自动发送' : actionLabel}
        {...gesture}>
        {recording ? <Square className="size-3 fill-current" aria-hidden="true" />
          : processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          : <Mic className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </div>
  );
}
