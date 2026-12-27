'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { IndexedTask } from '@/hooks/use-projects';
import { apiUrl, requestJson } from '@/lib/api-base';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { hashForSection, taskDetailHash } from '@/lib/nav-hash';
import { VoiceFeedback } from './VoiceFeedback';
import { quickNavigation, draftContent } from './quick-navigation';
import { locateTasks, taskScopes, localRoomAction } from './voice-locations';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import { openChatRoom } from '@/lib/open-chat-room';
import { useSectionStore } from '@/lib/section-store';
import { ContinuousVoice, type CommandHandler, type Destination } from './ContinuousVoice';
import { VoiceInput } from '../voice-input';
import { RoomContextTabs } from './RoomContextTabs';
import type { RoomContextTab } from './RoomContextPanel';

const storageKey = 'agentteams.assistant.rail.collapsed';
const sections = new Map([['home', 'overview'], ['workbench', 'my-workbench'], ['teams', 'my-teams'], ['assistants', 'chat']]);
for (const key of ['inbox','questions','approvals','mentions','expiring']) sections.set(key,'my-workbench');
for (const key of ['reminders','unread']) sections.set(key,'overview');
sections.set('files','files');
sections.set('account','settings');
sections.set('reminder_settings','platform-assistant-settings');
sections.set('recent_chat','chat');
sections.set('archived_tasks','tasks');
const ignoreVoiceState = () => {};

interface VoiceRoom {
  fill: (_content:string) => boolean;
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
  shortcut: (_destination:Destination,_words:string) => boolean;
  choose?: (_text: string) => void;
  register: (_room: VoiceRoom | null) => void;
} | null>(null);

function voiceHash(path: string) {
  if (window.location.hash === '#' + path) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else window.location.hash = path;
}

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
  async function findTask(target: string, text: string, destination?: Destination) {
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
      const found = destination && destination.action !== 'open_task_artifacts' ? locateTasks(data.tasks, destination, new URLSearchParams(window.location.hash.split('?')[1])) : taskMatches(target, data.tasks);
      if (found.length === 1 && destination?.action === 'open_task_artifacts' && found[0].project_id) {
        const task = found[0];
        dismiss();
        voiceHash(hashForSection('artifacts') + '?' + new URLSearchParams({voiceTask:task.task_id,voiceProject:task.project_id!}));
        return;
      }
      if (found.length === 1) return openTask(found[0], text);
      setOptions(found);
      setNotice(found.length ? '请说序号或标题关键词，或点选任务' : '没找到任务，请换个标题关键词');
    } catch {
      if (current === generation.current) setNotice('读取任务失败，请重试');
    }
  }
  async function reportOffline(words: string) {
    dismiss();
    setQuery(words);
    setNotice('正在查看助手状态…');
    const current = generation.current;
    const level = useAgentTeamsStore.getState().userLevel;
    try {
      const [workers, managers] = await Promise.all([
        agentteamsApi.listWorkerSummaries(),
        level >= 3 ? agentteamsApi.listManagers() : [],
      ]);
      if (current !== generation.current) return;
      const offline: string[] = [];
      const sleeping: string[] = [];
      for (const agent of [...workers, ...(useAgentTeamsStore.getState().userLevel >= 3 ? managers : [])]) {
        if (agent.phase === 'Sleeping' || agent.state === 'Sleeping') sleeping.push(agent.name);
        else if (agent.phase !== 'Running' || agent.state === 'Stopped') offline.push(agent.name);
      }
      const names = (items: string[]) => items.length > 5
        ? items.slice(0, 5).join('、') + '等 ' + items.length + ' 位' : items.join('、');
      const summary = offline.length ? '离线助手：' + names(offline) : '暂无离线助手';
      setNotice(sleeping.length ? summary + '。休眠中：' + names(sleeping) : summary);
    } catch {
      if (current === generation.current) setNotice('读取助手状态失败，请重试');
    }
  }
  const recentRooms = useRef<string[]>([]);
  const trail = useRef<string[]>([]);
  const lastEvent = useRef<Record<string,string>>({});
  useLayoutEffect(() => { recentRooms.current = []; trail.current = []; lastEvent.current = {}; }, [token]);
  useLayoutEffect(() => {
    if (room?.id && recentRooms.current.at(-1) !== room.id) {
      recentRooms.current = [...recentRooms.current.slice(-1), room.id];
    }
  }, [token, room?.id]);
  useEffect(() => {
    const remember = () => {
      const hash = window.location.hash;
      if (hash && trail.current.at(-1) !== hash) trail.current = [...trail.current.slice(-30),hash];
    };
    remember();
    window.addEventListener('hashchange',remember);
    return () => window.removeEventListener('hashchange',remember);
  },[token]);
  function shortcut(destination: Destination, words: string) {
    const {action,scope = '',target = ''} = destination;
    if ((action === 'locate' || action === 'filter_tasks') && taskScopes.has(scope)) {
      void findTask(target,words,destination);
      return true;
    }
    if ((action === 'open_page' && target === 'recent_chat') || (action === 'locate' && scope === 'previous_chat')) {
      const id = recentRooms.current.at(scope === 'previous_chat' && room ? -2 : -1);
      if (id) openChatRoom(id);
      else window.location.hash = hashForSection('chat');
      return true;
    }
    if (action === 'open_task_artifacts' && target) {
      void findTask(target, words, destination);
      return true;
    }
    if (action === 'preview_file' && target && !scope) {
      voiceHash(hashForSection('files') + '?' + new URLSearchParams({voice:'folder', name:target}));
      return true;
    }
    if (action === 'search' && target && (scope === 'tasks' || scope === 'files')) {
      if (scope === 'tasks') void findTask(target,words);
      else window.location.hash = hashForSection('files') + '?' + new URLSearchParams({voice:'folder', name:target});
      return true;
    }
    if (action === 'open_page' && ['chat_topics','archived_chats'].includes(target)) {
      if (!room || !localRoomAction(room.id,destination)) window.location.hash = hashForSection('chat');
      return true;
    }
    if (action !== 'locate') return false;
    if (scope === 'back') {
      const previous = trail.current.at(-2);
      if (previous) trail.current.pop();
      window.location.hash = previous ?? hashForSection('overview');
    } else if (scope === 'next_reminder' || scope === 'next_approval' || scope === 'next_question') {
      const list = selectConfirmationList(useHitlInboxStore.getState().confirmations).filter(item =>
        scope === 'next_reminder' ? true : scope === 'next_question' ? !!item.question : !item.question);
      if (!list.length) { setNotice('暂无符合条件的待处理项'); return true; }
      const item = list[(list.findIndex(i => i.id === lastEvent.current[scope]) + 1) % list.length];
      lastEvent.current[scope] = item.id;
      useSectionStore.setState({ reminderTarget:{ roomId:item.roomId,eventId:item.eventId } });
      openChatRoom(item.roomId);
    } else if (['by_status','by_project','reset_board'].includes(scope)) {
      voiceHash(hashForSection('tasks') + '?view=' + (scope === 'by_project' ? 'projects' : 'kanban'));
    } else if (['latest_artifact','artifact_type','node_outputs'].includes(scope)) {
      voiceHash(hashForSection('artifacts') + '?' + new URLSearchParams({voice:scope,format:target}));
    } else if (['folder','root_folder','up_folder','recent_file'].includes(scope)) {
      voiceHash(hashForSection('files') + '?' + new URLSearchParams({ voice:scope, name:target }));
    } else if (scope === 'offline') {
      void reportOffline(words);
      return true;
    } else if (scope === 'team_members') window.location.hash = hashForSection('my-teams');
    else if (scope === 'all_messages' && !room) window.location.hash = hashForSection('chat');
    else if (room && localRoomAction(room.id, destination)) return true;
    else return false;
    jump(words);
    return true;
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
  return <VoiceContext.Provider value={{ active, prepare, mount, toggle: enabled => { if (!enabled) dismiss(); setSession(enabled ? token : null); }, register, shortcut, findTask, choose, jump }}>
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
      fill={room?.fill}
      command={(text, action) => room?.command(text, action) ?? false}
      close={() => { dismiss(); setSession(null); }}
      navigate={(destination, words) => {
        if (shortcut(destination, words)) return;
        if (destination.action === 'open_task' && destination.target) void findTask(destination.target, words);
        else if (openSection(destination)) jump(words);
        else room?.open(destination, words);
      }} />}
  </VoiceContext.Provider>;
}

interface AssistantRailProps {
  fill?: (_content:string) => boolean;
  locate?: (_scope:string,_target:string) => boolean;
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
  const callbacks = useRef({ command, open, fill:room?.fill });
  useLayoutEffect(() => { callbacks.current = { command, open, fill:room?.fill }; });
  useLayoutEffect(() => {
    if (!roomId) return;
    register?.({ id: roomId, run,
      fill: content => callbacks.current.fill?.(content) ?? false,
      command: (text, action) => callbacks.current.command?.(text, action) ?? false,
      open: (destination, words) => callbacks.current.open(destination, words) });
    return () => register?.(null);
  }, [register, roomId, run]);

  function open({ action, target, scope }: Destination, text: string) {
      setWords(text);
      if (voice?.shortcut({action,target,scope},text)) return;
      if (action === 'locate' && scope && room?.locate?.(scope,target ?? '')) return voice?.jump(text);
      if (action === 'locate' && scope === 'members') return panel('members',text);
      if (action === 'locate' && scope === 'gallery') return panel('files',text);
      if (action === 'locate' && scope === 'thread') return panel('thread',text);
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
    const content = draftContent(text);
    if (content !== undefined) {
      if (!content || !room?.fill?.(content)) setStatus('请在可用的助手输入框中填入内容，未发送。');
      return;
    }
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
        body: JSON.stringify({ text, page: page === 'overview' ? 'home' : page === 'my-teams' ? 'teams' :
          page === 'chat' ? (room ? 'chat' : 'assistants') : page === 'artifacts' ? 'artifacts' : 'workbench', hasCurrentTask: false }),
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
