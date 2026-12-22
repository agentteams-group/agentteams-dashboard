'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { IndexedTask } from '@/hooks/use-projects';
import { apiUrl, requestJson } from '@/lib/api-base';
import { hashForSection, taskDetailHash } from '@/lib/nav-hash';
import { VoiceFeedback } from './VoiceFeedback';
import { quickNavigation } from './quick-navigation';
import { ContinuousVoice, type CommandHandler, type Destination } from './ContinuousVoice';
import { VoiceInput } from '../voice-input';
import { RoomContextTabs } from './RoomContextTabs';
import type { RoomContextTab } from './RoomContextPanel';

const storageKey = 'agentteams.assistant.rail.collapsed';
const sections = new Map([['home', 'overview'], ['workbench', 'my-workbench'], ['teams', 'my-teams'], ['assistants', 'chat']]);
const ignoreVoiceState = () => {};

interface VoiceRoom {
  id: string;
  run?: string;
  command: CommandHandler;
  open: (_destination: Destination, _words: string) => void;
}

const VoiceContext = createContext<{
  active: boolean;
  prepare: (_state: { busy: boolean }) => void;
  mount: (_node: HTMLDivElement | null) => void;
  toggle: (_enabled: boolean) => void;
  jump: (_text: string) => void;
  findTask: (_target: string, _text: string) => void;
  choose?: (_text: string) => void;
  register: (_room: VoiceRoom | null) => void;
} | null>(null);

function openTaskDetail(task: IndexedTask) {
  window.location.hash = taskDetailHash(task.task_id, task.team_id);
}

function openSection({action, target}: Destination) {
  const section = action === 'open_task_board' ? 'tasks' : action === 'open_artifacts' ? 'artifacts'
    : action === 'open_page' ? sections.get(target ?? '') : undefined;
  if (!section) return false;
  window.location.hash = hashForSection(section);
  return true;
}

export function DashboardVoice({ token, section, children, prepare = ignoreVoiceState }: {
  prepare?: (_state: { busy: boolean }) => void;
  token: string | null; section: string; children: ReactNode;
}) {
  const [anchor, mount] = useState<HTMLDivElement | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [room, register] = useState<VoiceRoom | null>(null);
  const [options, setOptions] = useState<IndexedTask[]>([]);
  const [notice, setNotice] = useState('');
  const [jumping, setJumping] = useState<{ words: string } | null>(null);
  const [query, setQuery] = useState('');
  function jump(words: string) { setJumping({ words }); }
  useEffect(() => {
    if (!jumping) return;
    const timer = setTimeout(() => setJumping(null), 650);
    return () => clearTimeout(timer);
  }, [jumping]);
  useLayoutEffect(() => { setJumping(null); }, [token]);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  const dismiss = useCallback(() => {
    invalidate();
    setOptions([]);
    setQuery('');
    setNotice('');
  }, [invalidate]);
  useLayoutEffect(() => {
    dismiss();
    return invalidate;
  }, [section, room?.id, token, dismiss, invalidate]);
  function openTask(task: IndexedTask, text = query) {
    jump(text);
    dismiss();
    openTaskDetail(task);
  }
  async function findTask(target: string, text: string) {
    dismiss();
    setQuery(text);
    const current = generation.current;
    setNotice('正在查找任务…');
    try {
      const [{ taskMatches }, data] = await Promise.all([
        import('./voice-tasks'),
        requestJson<{ tasks: IndexedTask[] }>(apiUrl('/api/agentteams/tasks')),
      ]);
      if (current !== generation.current) return;
      const found = taskMatches(target, data.tasks);
      if (found.length === 1) return openTask(found[0], text);
      setOptions(found);
      setNotice(found.length ? '请说序号或标题关键词，或点选任务' : '没找到任务，请换个标题关键词');
    } catch {
      if (current === generation.current) setNotice('读取任务失败，请重试');
    }
  }
  async function select(text: string) {
    if (/^(取消|算了|返回)[。！! ]*$/.test(text)) return dismiss();
    const current = generation.current;
    const { taskChoice } = await import('./voice-tasks');
    if (current !== generation.current) return;
    const chosen = taskChoice(text, options);
    if (chosen) openTask(chosen, text);
    else setNotice('请说序号或更具体的关键词');
  }
  const choose = options.length ? select : notice === '正在查找任务…' ? () => {} : undefined;
  const active = !!session && token === session;
  useLayoutEffect(() => { if (!active && session) setSession(null); }, [active, session]);
  useEffect(() => { if (active) prepare({ busy: true }); }, [active, prepare]);
  return <VoiceContext.Provider value={{ active, prepare, mount, toggle: enabled => { if (!enabled) dismiss(); setSession(enabled ? token : null); }, register, findTask, choose, jump }}>
    {children}
    {token && !room && <VoiceRail key={section} token={token} page={section} />}
    {notice ? <VoiceFeedback status={notice} words={query} close={dismiss} spinning={notice === '正在查找任务…'}>
      {options.map((task, i) => <button type="button" key={JSON.stringify([task.team_id, task.task_id])}
        className="block w-full rounded-lg p-2 text-left hover:bg-white/10" onClick={() => openTask(task)}>
        {i + 1}. {task.title}
      </button>)}
    </VoiceFeedback> : jumping && <VoiceFeedback status="正在跳转…" words={jumping.words} spinning />}
    {active && token && <ContinuousVoice anchor={anchor} choose={choose} token={token} run={room?.run}
      route={JSON.stringify([section,room?.id])} navigationOnly={!room}
      command={(text, action) => room?.command(text, action) ?? false}
      close={() => { dismiss(); setSession(null); }}
      navigate={(destination, words) => {
        if (destination.action === 'open_task' && destination.target) void findTask(destination.target, words);
        else if (openSection(destination)) jump(words);
        else room?.open(destination, words);
      }} />}
  </VoiceContext.Provider>;
}

interface AssistantRailProps {
  run?: string;
  command: CommandHandler;
  roomId: string;
  token?: string | null;
  showWeb: boolean;
  taskCount?: number;
  active: RoomContextTab | null;
  onPanel: (_tab: RoomContextTab) => void;
  onSearch: (_term: string) => void;
}

export function AssistantRail(props: AssistantRailProps) {
  return <VoiceRail room={props} token={props.token} page="chat" />;
}

function VoiceRail({room,token,page}: {room?: AssistantRailProps; token?: string | null; page:string}) {
  const {roomId,run,command,onPanel,onSearch} = room ?? {};
  const [position,setPosition] = useState(() => {
    try {
      const value = Number(localStorage.getItem('agentteams.voice.railPosition') ?? 0.5);
      return Number.isFinite(value) ? Math.min(1,Math.max(0,value)) : 0.5;
    } catch { return 0.5; }
  });
  const drag = useRef<{start:number; position:number; moved:boolean} | null>(null);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(storageKey) === '1'; } catch { return false; }
  });
  const [words, setWords] = useState('');
  const [status, setStatus] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [token]);

  const voice = useContext(VoiceContext);
  const register = voice?.register;
  const callbacks = useRef({ command, open });
  useLayoutEffect(() => { callbacks.current = { command, open }; });
  useLayoutEffect(() => {
    if (!roomId) return;
    register?.({ id: roomId, run,
      command: (text, action) => callbacks.current.command?.(text, action) ?? false,
      open: (destination, words) => callbacks.current.open(destination, words) });
    return () => register?.(null);
  }, [register, roomId, run]);

  function open({ action, target, scope }: Destination, text: string) {
      setWords(text);
      if (action === 'open_task' && target) return voice?.findTask(target, text);
      if (openSection({ action, target })) return voice?.jump(text);
      if (!room) return setStatus('请试试“打开任务看板”或“打开我的团队”');
      if (action === 'open_page') {
        if (target === 'chat_tasks' || target === 'chat_context') return panel('tasks', text);
        if (target === 'chat_files') return panel('files', text);
      }
      if (action === 'open_room' && !target && scope === 'files') return panel('files', text);
      if (action === 'search' && scope === 'current_chat' && typeof target === 'string') {
        voice?.jump(text);
        return onSearch?.(target);
      }
      setStatus('请试试“打开会话任务”或“打开会话文件”');
  }

  function panel(tab: RoomContextTab, text: string) {
    if (!room) return setStatus('请先打开会话');
    voice?.jump(text);
    onPanel?.(tab);
  }

  function toggle() {
    voice?.toggle(false);
    request.current?.abort();
    request.current = null;
    setStatus('');
    setCollapsed(!collapsed);
    try { localStorage.setItem(storageKey, collapsed ? '0' : '1'); } catch { /* Session only. */ }
  }

  async function navigate(text: string) {
    if (voice?.choose) return voice.choose(text);
    const local = quickNavigation(text);
    if (local) return open(local, text);
    const command = text.trim().replace(/[。.!！]+$/, '');
    if (/^(打开|查看)?(当前|本)?(会话)?任务(列表)?$/.test(command)) return panel('tasks', text);
    if (/^(打开|查看)?(当前|本)?(会话)?文件(列表)?$/.test(command)) return panel('files', text);
    if (/^(打开|查看)?(会话)?话题$/.test(command)) return panel('thread', text);
    if (!token) return;
    const controller = new AbortController();
    request.current = controller;
    setWords(text);
    setStatus('正在理解…');
    try {
      const response = await fetch(apiUrl('/api/agentteams/navigation/resolve'), {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ text, page: page === 'overview' ? 'home' : page, hasCurrentTask: false }),
      });
      if (!response.ok) throw new Error();
      const { action, target, scope } = await response.json();
      if (controller.signal.aborted) return;
      setStatus('');
      open({ action, target, scope }, text);
    } catch {
      if (!controller.signal.aborted) setStatus('语音导航暂不可用，请重试');
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  const label = collapsed ? '展开右侧工具栏' : '收起右侧工具栏';
  return <div className={room ? 'absolute right-0 top-1/2 z-20 flex -translate-y-1/2 flex-col items-end'
    : 'fixed right-0 z-20 flex -translate-y-1/2 flex-col items-end'}
    style={room ? undefined : {top:'calc(52px + (100dvh - 104px) * ' + position + ')'}}>
    <div className={collapsed ? 'rounded-l-full border bg-background/95 shadow-sm' : 'mr-1 flex flex-col items-center rounded-full border bg-background/95 py-1 shadow-sm'}>
      {!collapsed && <>
        {voice?.active ? <div className="relative size-9" ref={voice.mount} /> :
          <VoiceInput navigation onContinuous={() => voice?.toggle(true)} disabled={!token || !!status} onStateChange={voice?.prepare ?? ignoreVoiceState} onTranscript={navigate} />}
        {status && <VoiceFeedback status={status} words={words} spinning={status === '正在理解…'}
          close={() => { request.current?.abort(); setStatus(''); }} />}
        {room && <RoomContextTabs vertical activeTab={room.active} showMembers={false} showWeb={room.showWeb} taskCount={room.taskCount}
          onTabChange={tab => { if (tab) room.onPanel(tab); }} />}
      </>}
      <button type="button" aria-label={label} aria-expanded={!collapsed} title={room ? label : label + ' · 可上下拖动'}
        onPointerDown={event => {
          if (room || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {start:event.clientY,position,moved:false};
        }}
        onPointerMove={event => {
          const current = drag.current;
          if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const distance = event.clientY - current.start;
          if (!current.moved && Math.abs(distance) < 5) return;
          current.moved = true;
          setPosition(Math.min(1,Math.max(0,current.position + distance / Math.max(1,window.innerHeight - 104))));
        }}
        onPointerUp={() => {
          if (drag.current?.moved) {
            try { localStorage.setItem('agentteams.voice.railPosition',String(position)); } catch { /* Session only. */ }
          }
        }}
        onPointerCancel={() => { drag.current = null; }}
        onClick={event => { if (!event.detail || !drag.current?.moved) toggle(); drag.current = null; }}
        style={room ? undefined : {touchAction:'none'}}
        className="grid h-9 w-6 place-items-center rounded-full text-muted-foreground hover:text-foreground">
        {collapsed ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
      </button>
    </div>
  </div>;
}
