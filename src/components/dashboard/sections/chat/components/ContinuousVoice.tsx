import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Pause, Play, Square, X } from 'lucide-react';
import { apiUrl } from '@/lib/api-base';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { VoiceFeedback } from './VoiceFeedback';
import { quickNavigation, draftContent } from './quick-navigation';
import { SPEECH_SAMPLE_RATE, decodeSpeechRecording } from '@/lib/speech-audio';
import { normalizeSpeechTranscript } from '@/lib/speech-transcript';
import { transcribeCloud } from '../cloud-speech';

export type CommandHandler = (_text: string, _action: string) => boolean;
export type Destination = { action: string; target?: string; scope?: string; correctedText?: string };
interface Props {
  initiallyPaused?: boolean;
  onPause?: (_paused: boolean) => void;
  composer?: 'assistant' | 'task';
  context?: () => { task: string; focus: string; recent: string[] };
  anchor?: HTMLDivElement | null;
  choose?: (_words: string) => void;
  route?: string;
  navigationOnly?: boolean;
  token: string;
  run?: string;
  command: CommandHandler;
  fill?: (_text: string) => boolean;
  close: () => void;
  navigate: (_destination: Destination, _words: string) => void;
}

export function ContinuousVoice(props: Props) {
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const language = useAgentTeamsStore(state => state.speechRecognitionLanguage);
  const [status, setStatus] = useState('等待麦克风…');
  const [expanded, expand] = useState(false);
  const provider = useAgentTeamsStore(state => state.speechRecognitionProvider);
  const cloud = Boolean(props.composer) && provider === 'dashscope';
  const [paused, setPaused] = useState(!!props.initiallyPaused);
  const [hidden, setHidden] = useState(false);
  const release = useRef<() => void>(() => {});
  function pause(value: boolean) {
    setPaused(value);
    latest.current.onPause?.(value);
  }
  const [review, setReview] = useState<{ run?: string; action: 'stop' | 'queue' | 'send' } | null>(null);
  const pending = useRef('');
  const token = props.token;
  const route = props.route;
  const pageChanged = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    pending.current = '';
    setReview(null);
    expand(false);
    if (pageChanged.current) pageChanged.current();
    else setStatus(previous => previous === '等待麦克风…' ? previous : '已暂停');
  }, [route]);
  useLayoutEffect(() => {
    const leave = () => {
      release.current();
      pending.current = '';
      setReview(null);
      expand(false);
      setStatus('已暂停');
      if (latest.current.composer) setHidden(true);
      else latest.current.close();
    };
    const hide = () => { if (document.hidden) leave(); else setHidden(false); };
    hide();
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (review && review.run !== props.run) {
      pending.current = '';
      setReview(null);
      setStatus('执行已变化，请重新说出指令');
    }
  }, [review, props.run]);

  useLayoutEffect(() => {
    if (paused || hidden || document.hidden) return;
    let ended = false;
    let ctx: AudioContext | undefined;
    let worker: Worker | undefined;
    const assetBase = new URL((process.env.NEXT_PUBLIC_BASE_PATH || '') + '/speech/ff41770', location.origin).href;
    function recognizer() {
      worker ??= new Worker(new URL('../speech.worker.ts', import.meta.url), { type: 'module' });
      return worker;
    }
    let media: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let timer: ReturnType<typeof setInterval>;
    let request: AbortController | undefined;
    let transcription: AbortController | undefined;
    let revision = 0;
    let chain = Promise.resolve();
    let page = 0;
    const listening = () => latest.current.navigationOnly ? '持续语音 · 可继续说导航指令'
      : cloud ? '持续语音 · 百炼分段识别，明确指令自动发送' : '持续语音 · 正在听，明确指令自动发送';
    function stop() {
      if (ended) return;
      ended = true;
      pageChanged.current = null;
      clearInterval(timer);
      transcription?.abort();
      request?.abort();
      if (recorder?.state === 'recording') recorder.stop();
      media?.getTracks().forEach(track => track.stop());
      worker?.terminate();
      void ctx?.close();
    }
    function suspend(reason: string) {
      if (ended) return;
      stop();
      pause(true);
      setStatus(reason);
    }
    async function processClip(blob: Blob, version: number, origin: number, lastSpeech: number, skipMs: number, run?: string) {
      if (ended || page !== origin) return;
      setStatus(cloud ? '正在百炼识别…' : '正在本地识别…');
      const decoded = await decodeSpeechRecording(blob);
      if (ended || page !== origin) return;
      const skip = Math.floor(skipMs * SPEECH_SAMPLE_RATE / 1000);
      const audio = skip > 0 && skip < decoded.length ? decoded.slice(skip) : decoded;
      if (cloud) transcription = new AbortController();
      const text = transcription ? await transcribeCloud(audio, language, transcription) : await new Promise<string>((resolve, reject) => {
        const engine = recognizer();
        engine.onerror = reject;
        engine.onmessage = ({ data }) => {
          if (data.type === 'result') resolve(data.text);
          if (data.type === 'error') reject(new Error(data.error));
        };
        engine.postMessage({ audio, language, assetBase }, [audio.buffer]);
      });
      const phrase = (await normalizeSpeechTranscript(text, language)).trim();
      if (ended || origin !== page) return;
      if (!phrase) {
        if (version === revision) setStatus(pending.current ? '请继续说 · ' + pending.current : listening());
        return;
      }
      const local = phrase.replace(/[。！.!，,\s]/g, '');
      if (/^(退出持续语音|结束语音|停止监听)$/.test(local)) { latest.current.close(); return; }
      if (local === '暂停监听') return suspend('已暂停');
      const words = [pending.current, phrase].filter(Boolean).join(' ');
      pending.current = words;
      if (version !== revision) { setStatus('正在听… · ' + words); return; }
      const content = draftContent(words);
      if (content !== undefined) {
        pending.current = '';
        if (content && !latest.current.navigationOnly && latest.current.fill?.(content)) {
          if (latest.current.composer) setStatus('已填入草稿，未发送');
          else latest.current.close();
        }
        else suspend('请在可用的助手输入框中填入内容，未发送。');
        return;
      }
      if (latest.current.choose) {
        pending.current = '';
        setStatus(listening());
        latest.current.choose(words);
        return;
      }
      const quick = latest.current.composer ? undefined : quickNavigation(words);
      if (quick) {
        pending.current = '';
        setStatus(listening());
        latest.current.navigate(quick, words);
        return;
      }
      // Recognition overlaps the silence window. Ordinary assistant messages
      // still require a full second without speech before classification.
      setStatus('正在理解 · ' + words);
      const remaining = lastSpeech + 1000 - performance.now();
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      if (ended || version !== revision || origin !== page || document.hidden) return;

      let result: Destination;
      const context = latest.current.composer && language === 'zh' && latest.current.context
        ? { language, ...latest.current.context() } : undefined;
      if (local === '停止当前执行') {
        if (!run || run !== latest.current.run || latest.current.navigationOnly) {
          pending.current = '';
          return suspend('当前没有可停止的执行');
        }
        result = { action: 'stop' };
      }
      else {
        request = new AbortController();
        try {
          const response = await fetch(apiUrl('/api/agentteams/navigation/resolve'), {
            method: 'POST', signal: request.signal,
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: JSON.stringify({ text: words, page: 'chat', mode: latest.current.composer ? 'composer' : 'continuous', conversation: latest.current.composer, running: !!run, context }),
          });
          if (!response.ok) throw new Error();
          result = await response.json();
        } catch {
          if (!ended && revision === version) suspend('解析失败，未发送 · ' + words);
          return;
        }
      }
      if (ended || revision !== version || document.hidden || origin !== page) return;
      const action = result.action;
      if (action === 'hold') { setStatus('请继续说 · ' + words); return; }
      if (action.startsWith('open_') || ['search','locate','filter_tasks','preview_file'].includes(action)) {
        pending.current = '';
        setStatus(listening());
        latest.current.navigate(result, words);
        return;
      }
      if (!latest.current.navigationOnly && action !== 'ignore') {
        if (run !== latest.current.run) {
          pending.current = '';
          return suspend('执行已变化，请重新说出指令');
        }
        if (action === 'stop' && run) {
          setReview({ run, action });
          return suspend('确认停止当前执行？');
        }
        if (!['send','supplement','queue'].includes(action)) {
          setReview({ run, action: run ? 'queue' : 'send' });
          suspend('请核对 · ' + words);
          return;
        }
        const message = context && result.correctedText ? result.correctedText : words;
        if (!latest.current.command(message, action)) return suspend((latest.current.composer
          ? '请检查草稿和发送状态，未发送 · ' : '会话状态变化，未发送 · ') + words);
      }
      pending.current = '';
      setStatus(listening());
    }
    async function start() {
      if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) return suspend('请通过 HTTPS 或 localhost 开启语音');
      ctx = new AudioContext();
      await ctx.resume();
      if (ended) return;
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (ended) { media.getTracks().forEach(t => t.stop()); return; }
      if (!cloud) recognizer().postMessage({ language, assetBase });
      const meter = ctx.createAnalyser();
      meter.fftSize = 2048;
      ctx.createMediaStreamSource(media).connect(meter);
      const samples = new Float32Array(meter.fftSize);
      let last = 0;
      let leading = 0;
      let spokenRun: string | undefined;
      let started = 0;
      const clips = new WeakMap<MediaRecorder, Blob[]>();
      function record() {
        const capture = new MediaRecorder(media!);
        recorder = capture;
        const chunks: Blob[] = [];
        clips.set(capture, chunks);
        capture.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        capture.onerror = () => suspend('录音中断，请重试');
        capture.start();
        started = performance.now();
      }
      pageChanged.current = () => {
        page++;
        revision++;
        transcription?.abort();
        request?.abort();
        last = 0;
        if (recorder?.state === 'recording') recorder.stop();
        record();
        setStatus(listening());
      };
      record();
      setStatus(listening());
      timer = setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        const now = performance.now();
        if (Math.sqrt(samples.reduce((sum, x) => sum + x*x, 0) / samples.length) > 0.016) {
          if (!last) { spokenRun = latest.current.run; leading = Math.max(0, now - started - 500); revision++; request?.abort(); setStatus('正在听…'); }
          last = now;
        }
        const expired = now - started > 55000;
        // Start local recognition early. revision invalidates partial commands on resumed speech.
        if ((!last || now - last < (cloud ? 650 : 350)) && !expired) return;
        const lastSpeech = last;
        const skipMs = leading;
        const run = spokenRun;
        const capture = recorder!;
        const version = revision;
        const origin = page;
        if (expired && last && now - last < 1000) { revision++; }
        if (last) {
          capture.onstop = () => {
            chain = chain.then(() => processClip(new Blob(clips.get(capture)!, { type: capture.mimeType }), version, origin, lastSpeech, skipMs, run))
              .catch(() => { if (page === origin) suspend('语音识别失败，请重试'); });
          };
        }
        last = 0;
        capture.stop();
        record();
      }, 50);
    }
    release.current = stop;
    void start().catch(() => suspend('无法录音，请检查麦克风权限'));
    return stop;
  }, [paused, hidden, language, token, cloud]);
  const visible = expanded || paused;
  const feedback = !paused && !props.choose && ['正在听…','正在百炼识别…','正在本地识别…','正在理解','请继续说'].includes(status.split(' · ')[0]);
  const controls = <div className={props.composer ? 'relative flex items-center' : props.anchor ? 'relative' : 'fixed right-2 top-1/3 z-50 rounded-full border bg-background shadow-sm'}>
    {props.composer && <button type="button" aria-label="停止持续语音" title="停止持续语音" onClick={props.close}
      className="grid size-8 place-items-center rounded-full bg-destructive/10 text-destructive"><Square size={14} fill="currentColor" /></button>}
    <button type="button" aria-label={paused ? '持续语音已暂停' : '持续语音'} aria-expanded={visible}
      title={status} onClick={() => expand(!expanded)}
      className="relative grid size-9 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden="true" className={paused
        ? 'absolute inset-1 rounded-full border-2 border-muted-foreground/30'
        : 'absolute inset-1 rounded-full border-2 border-emerald-500 border-l-emerald-500/20 motion-safe:animate-spin motion-safe:[animation-duration:1.5s]'} />
      {paused ? <Pause size={14} className="text-muted-foreground"/> : <Mic size={16} className="text-emerald-600"/>}
    </button>
    {visible && <div className={`absolute z-50 w-60 max-w-[70vw] rounded-2xl border bg-background p-3 text-xs shadow-lg ${props.composer
      ? 'bottom-full right-0 mb-2' : 'right-11 top-1/2 -translate-y-1/2'}`}>
      <div role="status" className="max-h-28 overflow-auto break-words text-muted-foreground">{status}</div>
      <div className="mt-2 flex items-center justify-between gap-2">
        {review ? <button type="button" className="py-2 font-medium" onClick={() => {
          if (review.run === props.run && props.command(pending.current, review.action)) {
            pending.current = ''; setReview(null); pause(false); expand(false);
          } else setStatus('当前无法发送 · ' + pending.current);
        }}>{review.action === 'stop' ? '确认停止' : '确认发送'}</button> : <button type="button" className="flex items-center gap-1 py-2" onClick={() => {
          setStatus(paused ? '正在开启…' : '已暂停'); pause(!paused); expand(false);
        }}>{paused ? <Play size={14}/> : <Pause size={14}/>}{paused ? '继续监听' : '暂停监听'}</button>}
        <button type="button" className="flex items-center gap-1 py-2" aria-label="结束持续语音" onClick={props.close}><X size={14}/>结束</button>
      </div>
    </div>}
  </div>;
  return <>
    {feedback && <VoiceFeedback status={status.split(' · ')[0]} words={status.split(' · ').slice(1).join(' · ')}
      spinning={status.startsWith('正在理解') || status.endsWith('识别…')} />}
    {props.anchor ? createPortal(controls, props.anchor) : controls}
  </>;
}
