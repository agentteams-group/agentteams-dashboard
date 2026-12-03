'use client';

import { useSyncExternalStore, useState, useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { MessageSquare, PanelLeftClose, Search, Inbox as InboxIcon, Check, X, AlertCircle, Clock3, LayoutList, ListFilter, ChevronRight } from 'lucide-react';
import { $t } from '@/lib/i18n';

/** Element-style resizable room list: drag the right edge to change width. */
const SIDEBAR_DEFAULT_W = 264;
const SIDEBAR_MIN_W = 176;
const SIDEBAR_MAX_W = 448;
const SIDEBAR_W_KEY = 'agentteams.chatSidebarWidth';

function loadSidebarWidth(): number {
  if (typeof window === 'undefined') return SIDEBAR_DEFAULT_W;
  try {
    const raw = window.localStorage.getItem(SIDEBAR_W_KEY);
    const n = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(n)) return Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, n));
  } catch {
    /* storage unavailable — fall through to default */
  }
  return SIDEBAR_DEFAULT_W;
}

// Module-level persisted-width store (useSyncExternalStore): the width
// hydrates from localStorage WITHOUT an effect setState (no cascading
// render), and SSR gets the default via the server snapshot.
let sidebarWidthCache: number | null = null;
const sidebarWidthListeners = new Set<() => void>();

function readSidebarWidthStore(): number {
  if (typeof window === 'undefined') return SIDEBAR_DEFAULT_W;
  if (sidebarWidthCache === null) sidebarWidthCache = loadSidebarWidth();
  return sidebarWidthCache;
}

const subscribeSidebarWidth = (cb: () => void): (() => void) => {
  sidebarWidthListeners.add(cb);
  return () => {
    sidebarWidthListeners.delete(cb);
  };
};

/** Live width update (drag) — no persistence until the pointer is up. */
function publishSidebarWidth(w: number): void {
  sidebarWidthCache = w;
  sidebarWidthListeners.forEach((l) => l());
}

function persistSidebarWidth(w: number): void {
  sidebarWidthCache = w;
  try {
    window.localStorage.setItem(SIDEBAR_W_KEY, String(w));
  } catch {
    /* non-persistent environment — width still applied for this session */
  }
}
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMatrixStore } from '@/lib/matrix-store';
import { matrixApi } from '@/lib/matrix-api';
import { useInviteStore, type Invite } from '@/lib/matrix-invite-store';
import { RoomListItem } from './room-list-item';
import { filterRooms, groupRoomsByType, sortRoomsByRecency } from './room-builders';
import type { RoomInfo } from './room-info';
import { conversationSections } from './agent-conversations';
import { TaskAttention, type ConversationAttention } from './conversation-switcher';

const SORT_KEY = 'chat-sidebar-sort';

// Persist the arrangement while keeping the first client render consistent with SSR.
type SortMode = 'workspace' | 'time' | 'type';
type KindFilter = 'all' | 'space' | 'group' | 'dm';
const KIND_LABELS: Record<KindFilter, string> = {
  get all() { return $t('components.dashboard.sections.chat.chat-room-sidebar.KIND_LABELS.1'); },
  get space() { return $t('components.dashboard.sections.chat.chat-room-sidebar.KIND_LABELS.2'); },
  get group() { return $t('components.dashboard.sections.chat.chat-room-sidebar.KIND_LABELS.3'); },
  get dm() { return $t('components.dashboard.sections.chat.chat-room-sidebar.KIND_LABELS.4'); },
};
function readSortStore(): SortMode {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return saved === 'type' || saved === 'time' ? saved : 'workspace';
  } catch {
    return 'workspace';
  }
}
const sortListeners = new Set<() => void>();
function subscribeSort(fn: () => void): () => void {
  sortListeners.add(fn);
  return () => {
    sortListeners.delete(fn);
  };
}
function publishSort(m: SortMode) {
  try {
    localStorage.setItem(SORT_KEY, m);
  } catch {
    /* storage unavailable, ignore */
  }
  sortListeners.forEach((fn) => fn());
}

function shortUserId(userId: string | null | undefined): string | null {
  if (!userId) return null;
  return userId.split(':')[0].slice(1);
}

/** F-4 / requirement 4.4: pending Matrix invites, rendered above the joined room
 *  list. Each row exposes accept/reject buttons that hit the dashboard's
 *  server-side join/leave proxy (matrixApi.joinRoom / leaveRoom). On a 4xx
 *  response we surface `errcode`/`error` inline; on success the sync loop
 *  drops the entry automatically. */
export function InviteInbox() {
  const invites = useInviteStore((s) => s.invites);
  const homeserver = useMatrixStore((s) => s.homeserver);
  const accessToken = useMatrixStore((s) => s.accessToken);
  const list = Object.values(invites).sort((a, b) => (b.originTs ?? 0) - (a.originTs ?? 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Record<string, 'join' | 'leave' | undefined>>({});
  const takeJump = useInviteStore((s) => s.takePendingInbox);

  const callJoin = useCallback(
    async (inv: Invite) => {
      if (!homeserver || !accessToken) return;
      setPending((p) => ({ ...p, [inv.roomId]: 'join' }));
      setErrors((e) => {
        const n = { ...e };
        delete n[inv.roomId];
        return n;
      });
      try {
        await matrixApi.joinRoom(homeserver, accessToken, inv.roomId);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        setErrors((e) => ({ ...e, [inv.roomId]: detail }));
      } finally {
        setPending((p) => {
          const n = { ...p };
          delete n[inv.roomId];
          return n;
        });
      }
    },
    [accessToken, homeserver],
  );

  const callLeave = useCallback(
    async (inv: Invite) => {
      if (!homeserver || !accessToken) return;
      setPending((p) => ({ ...p, [inv.roomId]: 'leave' }));
      setErrors((e) => {
        const n = { ...e };
        delete n[inv.roomId];
        return n;
      });
      try {
        await matrixApi.leaveRoom(homeserver, accessToken, inv.roomId);
        // Reject succeeded: remove from local cache (the sync loop would also clear it, but we cannot wait for the next sync)
        useInviteStore.getState().dropByRoomId(inv.roomId);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        setErrors((e) => ({ ...e, [inv.roomId]: detail }));
      } finally {
        setPending((p) => {
          const n = { ...p };
          delete n[inv.roomId];
          return n;
        });
      }
    },
    [accessToken, homeserver],
  );

  // HITL card may request a jump to the inbox — render the inbox row visible
  // regardless of sortMode. (Atomic consumer pattern.)
  const jumped = takeJump();

  if (list.length === 0 && !jumped) return null;

  return (
    <div className="mx-1.5 mb-1.5 rounded-md border border-sky-500/30 bg-sky-500/5 p-1.5">
      <p className="flex items-center gap-1 px-1 py-1 text-xs font-semibold tracking-wide text-sky-600 dark:text-sky-400">
        <InboxIcon className="w-3 h-3" />
        {$t('components.dashboard.sections.chat.chat-room-sidebar.InviteInbox.1', list.length)}
      </p>
      {list.length === 0 ? (
        <p className="px-2 py-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.chat-room-sidebar.InviteInbox.2')}</p>
      ) : (
        list.map((inv) => {
          const err = errors[inv.roomId];
          const busy = pending[inv.roomId];
          return (
            <div key={inv.roomId} className="px-1.5 py-1 rounded hover:bg-sky-500/10">
              <div className="text-xs font-medium truncate" title={inv.roomId}>
                {inv.roomName || inv.roomId}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {$t('components.dashboard.sections.chat.chat-room-sidebar.InviteInbox.3', shortUserId(inv.sender) || inv.sender)}
              </div>
              {err && (
                <div className="mt-1 flex items-start gap-1 text-xs text-destructive">
                  <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                  <span className="break-all">{err}</span>
                </div>
              )}
              <div className="mt-1 flex items-center gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 px-1.5 text-xs"
                  disabled={!!busy}
                  onClick={() => void callJoin(inv)}
                >
                  <Check className="w-3 h-3" />
                  {$t('components.dashboard.sections.chat.chat-room-sidebar.InviteInbox.4')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-xs"
                  disabled={!!busy}
                  onClick={() => void callLeave(inv)}
                >
                  <X className="w-3 h-3" />
                  {$t('components.dashboard.sections.chat.chat-room-sidebar.InviteInbox.5')}
                </Button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

export function ChatRoomSidebar({
  rooms,
  selectedRoomId,
  onSelectRoom,
  isLoggedIn,
  userId,
  isLoading,
  onCollapse,
  footer,
  attention,
  attentionPending,
  title = $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.1'),
  showInvites = true,
  teamList = false,
  embedded = false,
}: {
  rooms: RoomInfo[];
  selectedRoomId: string | null;
  onSelectRoom: (_id: string) => void;
  isLoggedIn: boolean;
  userId: string | null;
  isLoading: boolean;
  onCollapse: () => void;
  /** Replaces the account line with the caller's session cluster. */
  footer?: ReactNode;
  attention?: Record<string, ConversationAttention>;
  attentionPending?: string;
  title?: string;
  showInvites?: boolean;
  teamList?: boolean;
  embedded?: boolean;
}) {
  const [filter, setFilter] = useState('');
  // 12.15 (install-verification feedback "add categories like the plugin"): spaces/all/groups/DMs: group = more than 2 members
  // (same basis as the plugin); orthogonal to the sort mode. Space (F1.1) = team work-unit room:
  // a first-class collaboration unit bound to task context; M1 first uses the team room basis, and will extend to an explicit binding model once the space state event
  // (com.agentteams.space) lands.
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const filtered = filterRooms(rooms, filter);
  const visible =
    kindFilter === 'all'
      ? filtered
      : filtered.filter((r) =>
          kindFilter === 'space'
            ? r.type === 'team'
            : kindFilter === 'group'
              ? (r.memberCount ?? 0) > 2
              : (r.memberCount ?? 0) <= 2,
        );
  const groups = groupRoomsByType(visible);
  // Existing time/type preferences remain available; new profiles start with teams.
  const sortMode = useSyncExternalStore(subscribeSort, readSortStore, () => 'workspace' as const);
  const changeSort = publishSort;
  const timeOrdered = sortRoomsByRecency(visible);
  const shortId = shortUserId(userId);
  const sections = conversationSections(visible);
  const [collapsedTeams, setCollapsedTeams] = useState<Record<string, boolean>>({});
  const renderRoom = (room: RoomInfo) => <RoomListItem key={room.id} room={room} teamList={teamList} isSelected={selectedRoomId === room.id} onClick={() => onSelectRoom(room.id)} attention={!teamList && sortMode === 'workspace' && room.parentTeam ? undefined : attention?.[room.id]} attentionPending={!teamList && sortMode === 'workspace' && room.parentTeam ? undefined : attentionPending} />;

  // Resizable width (persisted) via the module store above — SSR and the
  // first client paint agree on the default; the persisted width applies
  // from the first client render (store snapshot), no mount-time setState.
  const width = useSyncExternalStore(
    subscribeSidebarWidth,
    readSidebarWidthStore,
    () => SIDEBAR_DEFAULT_W,
  );
  const [isResizing, setIsResizing] = useState(false);

  // Detach fn for an in-flight drag: if the sidebar unmounts mid-drag
  // (operator switches section), the window listeners must go with it
  // instead of leaking until a pointerup that may never arrive.
  const detachResizeRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      detachResizeRef.current?.();
      detachResizeRef.current = null;
    },
    []
  );

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = readSidebarWidthStore();
    setIsResizing(true);
    const onMove = (ev: PointerEvent) => {
      publishSidebarWidth(Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, startW + ev.clientX - startX)));
    };
    const onUp = () => {
      detachResizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setIsResizing(false);
      persistSidebarWidth(readSidebarWidthStore());
    };
    detachResizeRef.current = onUp;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      className={`relative shrink-0 flex flex-col bg-background overflow-hidden ${embedded ? 'h-full w-full' : 'border-r border-border'} ${isResizing ? 'select-none' : ''}`}
      style={embedded ? undefined : { width, maxWidth: '88vw' }}
    >
      {/* Drag handle: right edge, Element-style col-resize */}
      {!embedded && <div
        role="separator"
        aria-orientation="vertical"
        aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.2')}
        aria-valuemin={SIDEBAR_MIN_W}
        aria-valuemax={SIDEBAR_MAX_W}
        aria-valuenow={Math.round(width)}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const step = event.shiftKey ? 32 : 8;
          // Sidebar sits on the left: ArrowRight widens it, ArrowLeft narrows.
          const delta = event.key === 'ArrowRight' ? step : -step;
          const next = Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, Math.round(width) + delta));
          publishSidebarWidth(next);
          persistSidebarWidth(next);
        }}
        className={`absolute top-0 right-[-2px] w-1 h-full cursor-col-resize z-10 transition-colors focus:bg-primary/60 focus:outline-none ${isResizing ? 'bg-primary/60' : 'bg-transparent hover:bg-primary/40'}`}
      />}
      {/* Panel header fixed at 56px: title + three icon controls (category/sort/collapse). Category and
          search move down to the list toolbar to avoid piling text in the header; the divider aligns horizontally with the room header. */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
        <span className="whitespace-nowrap text-xs font-semibold tracking-wide">{title}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!teamList && <><DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.3')}
                title={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.4', KIND_LABELS[kindFilter])}
                className="flex h-8 cursor-pointer items-center gap-1 rounded px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground"
              >
                <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
                {width >= 220 && (
                  <span className="whitespace-nowrap text-xs">{KIND_LABELS[kindFilter]}</span>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-32">
              <DropdownMenuRadioGroup
                value={kindFilter}
                onValueChange={(value) => setKindFilter(value as KindFilter)}
              >
                {(['all', 'space', 'group', 'dm'] as const).map((k) => (
                  <DropdownMenuRadioItem key={k} value={k} className="cursor-pointer text-xs">
                    {KIND_LABELS[k]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8" aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.5')}>
                {sortMode === 'time' ? <Clock3 className="size-4" /> : <LayoutList className="size-4" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={sortMode} onValueChange={value => changeSort(value as SortMode)}>
                <DropdownMenuRadioItem value="workspace">{$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.6')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="time">{$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.7')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="type">{$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.8')}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu></>}
          <button
            type="button"
            className="flex size-8 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={onCollapse}
            title={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.9')}
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="shrink-0 px-2 pt-2 pb-1.5">
        <div className="relative">
          <Search
            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            placeholder={teamList ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.10') : $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.11')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-7 pl-7 text-xs bg-background/70 rounded-md"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
        {showInvites && <InviteInbox />}
        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))
        ) : filtered.length === 0 ? (
          <div className="text-center py-8">
            <MessageSquare className="w-8 h-8 text-muted-foreground mx-auto mb-2" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">{teamList ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.12') : $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.13')}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {teamList ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.14') : isLoggedIn
                ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.15')
                : $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.16')}
            </p>
          </div>
        ) : (
          teamList ? filtered.map(renderRoom) : sortMode === 'workspace' ? (
            <div className="space-y-4">
              {sections.operations.length > 0 && <section aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.17')}>{sections.operations.map(renderRoom)}</section>}
              {sections.teams.length > 0 && <section aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.18')} className="space-y-1">
                <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.19')}</p>
                {sections.teams.map(team => {
                  const selected = team.rooms.some(room => room.id === selectedRoomId);
                  const expanded = Boolean(filter) || !(collapsedTeams[team.id] ?? !selected);
                  const assistant = team.rooms.find(room => room.agentRole === 'leader') ?? team.rooms[0];
                  return <div key={team.id}>
                    <button type="button" aria-expanded={expanded} aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.22', expanded ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.20') : $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.21'), team.name)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setCollapsedTeams(current => ({ ...current, [team.id]: expanded }))}>
                      <ChevronRight className={`size-4 shrink-0 text-muted-foreground transition-transform ${expanded ? 'rotate-90' : ''}`} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{team.name}{assistant.teamRole && <span className="ml-2 text-xs font-normal text-muted-foreground">{assistant.teamRole === 'admin' ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.23') : $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.24')}</span>}</span><TaskAttention counts={attention?.[assistant.id]} pending={attentionPending} /></span>
                    </button>
                    {expanded && <div className="ml-2 border-l border-border pl-1">{team.rooms.map(renderRoom)}</div>}
                  </div>;
                })}
              </section>}
              {sections.projects.length > 0 && <section aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.25')} className="space-y-1">
                <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.26')}</p>
                {sections.projects.map(renderRoom)}
              </section>}
              {sections.other.length > 0 && <section aria-label={$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.27')}><p className="px-2 py-1 text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.28')}</p>{sections.other.map(renderRoom)}</section>}
            </div>
          ) : sortMode === 'time' ? timeOrdered.map(renderRoom) : groups.map(group => (
            <section key={group.type} className="mb-1.5">
              <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{group.label}<span className="ml-1">{group.rooms.length}</span></p>
              {group.rooms.map(renderRoom)}
            </section>
          ))
        )}
      </div>
      <div className="shrink-0 border-t border-border bg-card/30 p-2">
        {footer ?? (
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 shrink-0 rounded-full ${isLoggedIn ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'}`} />
            <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {isLoggedIn
                ? $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.29', shortId)
                : $t('components.dashboard.sections.chat.chat-room-sidebar.ChatRoomSidebar.30')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
