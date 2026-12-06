'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useChatStore } from './ChatStore';
import { MessageList, type MessageListHandle } from './structures/MessageList';
import { usePersistedDraft } from './hooks/usePersistedDraft';
import { useFileUpload } from './hooks/useFileUpload';
import { useFileDropZone } from './hooks/useFileDropZone';
import { buildOutboundRequest, useOutboundMessages } from './hooks/useOutboundMessages';
import type { CollaborationFileScope } from '@/lib/collaboration-files';
import { ChatRoomHeader } from './components/ChatRoomHeader';
import { RoomContextPanel, type RoomContextTab } from './components/RoomContextPanel';
import { RoomContextTabs } from './components/RoomContextTabs';
import { RoomTaskActivity } from './components/RoomTaskActivity';
import type { RoomTaskData } from './components/RoomTasksPanel';
import { getReplyRecipient, indexRoomReplies } from './room-replies';
import { RoomAttachments } from './components/RoomAttachments';
import { AttachmentPreviewContext, AttachmentPreviewPanel, type PreviewAttachment } from './attachment-preview';
import { TaskTopologyPopover } from './components/TaskTopologyPopover';
import { DragDropOverlay } from './components/DragDropOverlay';
import { useMatrixStore } from '@/lib/matrix-store';
import { useSectionStore } from '@/lib/section-store';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  useMatrixRoomMessages,
  useMatrixRoomMembers,
  useMatrixRoomState,
  useMatrixSendMessage,
  useMatrixReadMarker,
  useMatrixSetReadMarker,
  useMatrixSendReadReceipt,
  useMatrixEditMessage,
  useMatrixRedactMessage,
  formatMatrixEvents,
  formatMatrixEvent,
  type DisplayMessage,
  type RoomMember,
} from '@/hooks/use-matrix';
import { matrixApi, MatrixRequestError, type MatrixEvent } from '@/lib/matrix-api';
import { assembleChatTimeline } from '@/lib/chat-ir/assemble';
import { useMatrixReadReceipts, useRoomMetaStore } from '@/hooks/use-matrix';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { WorkerChatsPanel } from '@/components/dashboard/sections/workers/worker-chats-panel';
import { PanelRightClose, PanelRightOpen, ArrowDown } from 'lucide-react';
import { isDesktopHover } from '@/lib/desktop-interactions';
import { Button } from '@/components/ui/button';
import { ChatComposer, type MentionEntry } from './chat-composer';
import { getDirectExecution, executionControl, EXECUTION_KEY, markStoppedMessages } from '@/lib/direct-execution';
import { getGroupExecutions, groupControl, groupSteerTargets, groupMessageTarget, GROUP_CONTROL_EVENT } from '@/lib/group-execution';
import { withFileReferences, type FileRef } from '@/lib/file-refs';
import { parseOutboundCommand } from './composer-commands';
import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';
import { buildConfirmationReply, type ConfirmationAnswerField } from './confirmation-reply';
import { TypingIndicator } from './typing-indicator';
import { AgentActivityTrack } from './agent-activity-track';
import { RoomSearchBar } from './room-search-bar';
import { currentHashParams, hashForSection } from '@/lib/nav-hash';
import { useMatrixTypingUsers, useTypingNotification, useMatrixUploadMedia } from '@/hooks/use-matrix';
import {
  useChatRoomSessionState,
  useWorkerAgentStatusMap,
  useSessionTick,
} from '@/hooks/use-worker-session-state';
import {
  deriveWorkerSessionState,
  type WorkerSessionState,
} from '@/lib/worker-session-state';
import { useRuntimeMap } from './runtime-map-context';
import type { TeamResponse } from '@/lib/agentteams-api';
import type { RoomInfo } from './room-info';
import { MessageReadRoomContext } from './message-read-status';
import { ingestHitlTimelineEvents } from '@/lib/hitl-inbox';
import { chatQueueKey, sendQueuedMessage, useChatMessageQueue } from '@/lib/chat-message-queue';
import { $t } from '@/lib/i18n';

/** Window within which ArrowUp recovers the latest own message for editing. */
const EDIT_WINDOW_MS = 30 * 60 * 1000;

export type ChatContextPanel = RoomContextTab | 'attachment-preview' | null;

/**
 * When a command palette hit jumps to a room message it writes `#workbench/space/<roomId>?q=<term>` (extension of plan v3 B-1);
 * the two variables below record the one-off consumption of that `q`.
 */

/** Deep-link hash already consumed. */
let consumedRoomSearchHash: string | null = null;

/**
 * Take the room search deep-link term from the current hash; each hash is handed out only once, null if none.
 *
 * Why "consumed" is recorded at module level rather than component state: ChatRoom remounts per room key (see
 * ChatSection), so state would restart on every room switch and the `?q=` left in the address would open the search bar
 * again in another room; and the shell's hash sync erases the query params after the path on section switch
 * (leaving only the canonical hash), so "this deep link was already used" must outlive the component.
 */
export function takeRoomSearchDeepLink(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (hash === consumedRoomSearchHash) return null;
  // Only claim this term on chat page paths: other deep links (?project= / ?loop=) may also carry q.
  // Message hits from the palette carry roomId (#workbench/space/!room?q=…); searching the same room again
  // has the path converged to #workbench/space, so both forms must be accepted.
  const path = hash.replace(/^#/, '').split('?')[0];
  const chatPath = hashForSection('chat');
  if (path !== chatPath && !path.startsWith(`${chatPath}/`)) return null;
  const term = currentHashParams()?.get('q');
  if (!term) return null;
  consumedRoomSearchHash = hash;
  return term;
}

/** Test hook: clear the "consumed" record so every case starts clean. */
export function resetRoomSearchDeepLinkForTests(): void {
  consumedRoomSearchHash = null;
}

interface ChatRoomProps {
  taskRoom?: boolean;
  taskId?: string;
  agentRole?: RoomInfo['agentRole'];
  roomId: string;
  roomName: string;
  /** Full AgentTeams team resource for team rooms (drives the header detail). */
  team?: TeamResponse;
  /** Worker phase shown in the conversation header. */
  roomPhase?: string;
  /** Worker runtime shown in the conversation header. */
  roomRuntime?: string;
  /** Worker MXIDs of this room — drives the session dot (A17):
   *  one MXID = 1:1 room (three states), several = team room (running
   *  only). Omitted for manager/human rooms (no dot). */
  workerMatrixUserIds?: string[];
  topic?: string;
  avatar?: string;
  roomWorkerName?: string;
  /** Retained for callers passing workspace rooms. */
  rooms?: RoomInfo[];
  members?: RoomMember[];
  canSend?: boolean;
  onSendMessage?: (_content: string, _options?: { html?: boolean }, _mentions?: MentionEntry[]) => void;
  contextPanel?: ChatContextPanel;
  integratedSidebar?: boolean;
  roomTaskData?: RoomTaskData;
  managedTeam?: string;
  managedTeamLabel?: string;
  headerActions?: ReactNode;
  headerLeading?: ReactNode;
  headerTitle?: ReactNode;
  onContextPanelChange?: (_panel: ChatContextPanel) => void;
  className?: string;
}

export function ChatRoom({
  taskRoom = false,
  taskId,
  agentRole,
  roomId,
  roomName,
  team,
  roomPhase,
  roomRuntime,
  workerMatrixUserIds,
  topic,
  avatar,
  roomWorkerName,
  members: initialMembers = [],
  canSend = true,
  onSendMessage,
  contextPanel: controlledContextPanel,
  integratedSidebar = false,
  roomTaskData,
  managedTeam,
  managedTeamLabel,
  headerActions,
  headerLeading,
  headerTitle,
  onContextPanelChange,
  className = '',
}: ChatRoomProps) {
  const { setAutoScroll } = useChatStore();
  const [autoScroll, setAutoScrollLocal] = useState(true);
  const pendingReminder = useSectionStore(state => state.reminderTarget?.roomId === roomId ? state.reminderTarget : null);
  const pendingMention = useSectionStore(state => state.mentionRoomId === roomId);
  const pendingFocus = pendingMention || Boolean(pendingReminder);
  const [newMessagesCount, setNewMessagesCount] = useState(0);
  const [tasksInFlight, setTasksInFlight] = useState(0);
  const [internalContextPanel, setInternalContextPanel] = useState<ChatContextPanel>(null);
  const contextPanel = controlledContextPanel === undefined ? internalContextPanel : controlledContextPanel;
  const setContextPanel = useCallback((panel: ChatContextPanel) => {
    setInternalContextPanel(panel);
    onContextPanelChange?.(panel);
  }, [onContextPanelChange]);
  const lastContextTab = useRef<RoomContextTab>('tasks');
  const hoverOpenedFromToggle = useRef(false);
  const contextCloseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(contextCloseTimer.current), []);

  const enterContextRegion = (event: PointerEvent<HTMLDivElement>) => {
    if (!isDesktopHover(event) || !(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
    clearTimeout(contextCloseTimer.current);
    if (contextPanel !== null) return;
    const tab = event.target.closest<HTMLElement>('[data-context-tab]')?.dataset.contextTab as RoomContextTab | undefined;
    hoverOpenedFromToggle.current = !!event.target.closest('[data-context-toggle]');
    setContextPanel(tab ?? lastContextTab.current);
  };

  const leaveContextRegion = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || contextPanel === 'attachment-preview') return;
    hoverOpenedFromToggle.current = false;
    if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
    clearTimeout(contextCloseTimer.current);
    contextCloseTimer.current = setTimeout(() => {
      if (!document.querySelector('[data-slot="dialog-content"][data-state="open"], [data-slot="sheet-content"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]')) setContextPanel(null);
    }, 120);
  };
  useEffect(() => {
    if (contextPanel && contextPanel !== 'attachment-preview') lastContextTab.current = contextPanel;
  }, [contextPanel]);
  const toggleContextPanel = () => setContextPanel(contextPanel ? null : lastContextTab.current);
  const [previewAttachment, setPreviewAttachment] = useState<{ file: PreviewAttachment; returnTo: 'files' | null } | null>(null);
  const openAttachmentPreview = useCallback((file: PreviewAttachment) => {
    setPreviewAttachment({ file, returnTo: contextPanel === 'files' ? 'files' : null });
    setContextPanel('attachment-preview');
  }, [contextPanel, setContextPanel]);
  const [replyTo, setReplyTo] = useState<DisplayMessage | null>(null);
  const [activeThread, setActiveThread] = useState<DisplayMessage | null>(null);
  const [threadMention, setThreadMention] = useState<DisplayMessage | null>(null);
  const [focusedMentionId, setFocusedMentionId] = useState<string | null>(null);
  const [mentions, setMentions] = useState<MentionEntry[]>([]);
  const { value: inputValue, setValue: setInputValue, setValueLocal: setInputValueLocal, clear: clearDraft } = usePersistedDraft(roomId);
  // Composer edit session (ArrowUp on empty input → edit my latest message)
  const [editSession, setEditSession] = useState<{ eventId: string; initialText: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // C (#1295): worker avatar click → read-only QwenPaw sessions dialog.
  const [chatsWorkerName, setChatsWorkerName] = useState<string | null>(null);
  const handleOpenWorkerChats = useCallback((name: string) => setChatsWorkerName(name), []);
  const chatLayoutRef = useRef<HTMLDivElement>(null);

  const { userId, isLoggedIn, homeserver, accessToken } = useMatrixStore();
  const queueKey = chatQueueKey({ homeserver, userId, roomId });
  const queue = useChatMessageQueue(state => state.queues[queueKey]);
  const sendMutation = useMatrixSendMessage();
  const uploadMutation = useMatrixUploadMedia();
  const editMutation = useMatrixEditMessage();
  const redactMutation = useMatrixRedactMessage();
  const setReadMarkerMutation = useMatrixSetReadMarker();
  const sendReceiptMutation = useMatrixSendReadReceipt();
  const readMarkerQuery = useMatrixReadMarker(roomId);
  const { notifyTyping, stopTyping } = useTypingNotification(roomId);
  const typingUsers = useMatrixTypingUsers(roomId);
  // Session dot (A17): 1:1 rooms three states, team rooms running-only.
  const sessionDot = useChatRoomSessionState(roomId, workerMatrixUserIds);
  // Live typing indicators, read receipts and room meta are fed by the global
  // useGlobalMatrixSync loop mounted at dashboard level — no per-room loop here.
  // f5-1: MessageList's imperative handle (timeline index space, including the +1 offset
  // correction for the spliced unread divider).
  const scrollRef = useRef<MessageListHandle>(null);
  const prevMsgCountRef = useRef(0);
  const prevMsgLastIdRef = useRef<string | null>(null);
  const atBottomRef = useRef(true);
  const didInitialScrollRef = useRef(false);

  const messagesQuery = useMatrixRoomMessages(roomId);
  const membersQuery = useMatrixRoomMembers(roomId);
  const stateQuery = useMatrixRoomState(roomId);
  const ownMembership = stateQuery.data?.find((event) => event.type === 'm.room.member' && event.state_key === userId)?.content?.membership;
  const membershipDenied = (ownMembership !== undefined && ownMembership !== 'join')
    || (stateQuery.error instanceof MatrixRequestError && stateQuery.error.status === 403);

  // Element-style realtime: messages arrive through the global /sync loop,
  // so a failed initial fetch (or refetch) is the main way the list can go
  // stale — surface it explicitly with the exact cause instead of a silent
  // "no messages" state.
  const messagesLoadError = useMemo(() => {
    const e = messagesQuery.error as
      | { status?: number; errcode?: string; message?: string }
      | null;
    if (!e) return null;
    if (e.status === 401 || e.errcode === 'M_UNKNOWN_TOKEN') return $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.1');
    if (e.status === 403) return $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.2');
    if (e.status === 404) return $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.3');
    if (e.status === 429) return $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.4');
    return $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.6', e.message || $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.5'));
  }, [messagesQuery.error]);
  // Dismissal tracks the *error instance*, not a boolean: a fresh failure
  // (new Error object from a retry/focus refetch) is a different instance
  // than the dismissed one, so the banner re-raises itself without any
  // effect.
  const [dismissedLoadError, setDismissedLoadError] = useState<unknown>(null);
  const showLoadErrorBanner =
    messagesLoadError !== null && dismissedLoadError !== messagesQuery.error;

  const currentUserId = userId;
  // Latest m.read receipts of every member, used for the ✓✓ read indicator.
  const readReceipts = useMatrixReadReceipts(roomId);
  // MXID → owning worker runtime (empty outside ChatSection's provider).
  const runtimeMap = useRuntimeMap();

  const allEvents = useMemo<MatrixEvent[]>(() => {
    if (!messagesQuery.data) return [];
    const events: MatrixEvent[] = [];
    for (const page of messagesQuery.data.pages) {
      if (page.chunk) events.push(...page.chunk);
    }
    return events;
  }, [messagesQuery.data]);

  useEffect(() => {
    if (currentUserId) ingestHitlTimelineEvents(roomId, allEvents, currentUserId);
  }, [roomId, allEvents, currentUserId]);

  // A17 task status dots on worker avatars in the group chat.
  // Data sources, in priority order: worker heartbeat agentStatus (15s
  // poll, unbounded "running"), live Matrix typing, then message age with
  // a 10-min done→idle decay. Humans get no dot (no map entry).
  const agentStatusMap = useWorkerAgentStatusMap();
  const sessionTick = useSessionTick();
  const senderStatusMap = useMemo<Record<string, WorkerSessionState>>(() => {
    const map: Record<string, WorkerSessionState> = {};
    const typingSet = new Set(typingUsers.map((u) => u.userId));
    // Per-sender latest message ts in this room (for the done decay when
    // the controller predates the heartbeat status fields).
    const lastTsBySender: Record<string, number> = {};
    for (const e of allEvents) {
      if (!e.sender) continue;
      if ((e.origin_server_ts ?? 0) > (lastTsBySender[e.sender] ?? 0)) {
        lastTsBySender[e.sender] = e.origin_server_ts;
      }
    }
    for (const [mxId, info] of Object.entries(agentStatusMap)) {
      map[mxId] = deriveWorkerSessionState({
        agentStatus: info,
        isTyping: typingSet.has(mxId),
        lastMessageTs: lastTsBySender[mxId],
        now: sessionTick,
        phase: info.phase,
      });
    }
    return map;
  }, [agentStatusMap, typingUsers, allEvents, sessionTick]);

  // ChatIR: format raw Matrix events once, then assemble runtime turns. The
  // assembly adds turn ids, canonical/latest event ids (receipts), runtime
  // states and attachment placement on top of the formatted timeline.
  const matrixMessages = useMemo(
    // Execution notices drive the composer, independently of the timeline.
    () => formatMatrixEvents(allEvents.filter(event => !(
      workerMatrixUserIds?.includes(event.sender) && event.content[EXECUTION_KEY]
    )), currentUserId),
    [allEvents, currentUserId, workerMatrixUserIds],
  );
  const chatIr = useMemo(
    () => assembleChatTimeline(matrixMessages, allEvents, { currentUserId, runtimeMap, now: sessionTick }),
    [matrixMessages, allEvents, currentUserId, runtimeMap, sessionTick],
  );
  const formattedMessages = useMemo(() => markStoppedMessages(
    chatIr.messages, allEvents, workerMatrixUserIds,
  ), [chatIr.messages, allEvents, workerMatrixUserIds]);

  const roomReplies = useMemo(
    () => indexRoomReplies(formattedMessages, allEvents), [formattedMessages, allEvents],
  );
  const messagesWithReplyCounts = useMemo(() => formattedMessages.map(message => {
    const count = roomReplies.repliesByRoot.get(message.id)?.length;
    return count ? { ...message, replyCount: (message.replyCount ?? 0) + count } : message;
  }), [formattedMessages, roomReplies]);
  const threadRoots = useMemo(
    () => messagesWithReplyCounts.filter((message) => {
      if (message.detached || roomReplies.repliesByRoot.has(message.id)) return true;
      if ((message.replyCount ?? 0) === 0) return false;
      const participants = chatIr.threadParticipants[message.id] ?? [];
      return participants.length === 0 || participants.some((sender) => !runtimeMap[sender]);
    }),
    [messagesWithReplyCounts, roomReplies, chatIr.threadParticipants, runtimeMap],
  );

  const loadMore = useCallback(async () => {
    if (!messagesQuery.hasNextPage || messagesQuery.isFetchingNextPage) return;
    await messagesQuery.fetchNextPage();
  }, [messagesQuery]);

  const roomMembers = useMemo<RoomMember[]>(() => {
    // m.room.member events carry the affected user id in `state_key` (the
    // sender is whoever updated the membership, which is not necessarily the
    // member themselves). Only joined members are shown / mentionable.
    if (membersQuery.data?.chunk) {
      return membersQuery.data.chunk
        .filter((e) => e.type === 'm.room.member' && e.content?.membership === 'join')
        .map((e) => ({
          userId: e.state_key || '',
          displayName: String(e.content?.displayname || e.state_key?.split(':')[0]?.slice(1) || ''),
          membership: 'join',
        }));
    }
    if (stateQuery.data) {
      return stateQuery.data
        .filter((e) => e.type === 'm.room.member' && e.content?.membership === 'join')
        .map((e) => ({
          userId: e.state_key || e.sender || '',
          displayName: String(e.content?.displayname || e.state_key?.split(':')[0]?.slice(1) || e.sender || ''),
          membership: 'join',
        }));
    }
    return initialMembers;
  }, [membersQuery.data, stateQuery.data, initialMembers]);

  const directExecution = useMemo(() => getDirectExecution(
    allEvents, userId, roomMembers.map(member => member.userId), workerMatrixUserIds,
  ), [allEvents, userId, roomMembers, workerMatrixUserIds]);
  const canRedirect = directExecution?.status === 'running' || directExecution?.status === 'stopping';
  const groupExecutions = useMemo(() => getGroupExecutions(
    canRedirect ? [] : allEvents, userId ?? '',
    (workerMatrixUserIds ?? []).filter(id => roomMembers.some(member => member.userId === id)),
  ), [allEvents, canRedirect, roomMembers, userId, workerMatrixUserIds]);
  const replyEnterAction = useAgentTeamsStore(state => state.replyEnterAction);
  const peerRuntime = roomRuntime ?? (directExecution ? runtimeMap[directExecution.agentId]?.runtime : undefined);

  // m.fully_read account-data marker → anchor for the "unread" divider line.
  const readEventId = readMarkerQuery.data?.event_id ?? null;
  const unreadAnchor = taskRoom ? null : readEventId;

  // Persist the read marker and send an m.read receipt whenever the user is
  // pinned to the bottom (on arrival of new messages or on scroll-back-down).
  // Dual-write: m.read makes the homeserver clear the unread counter and tells
  // other members where we read up to; m.fully_read records our private read
  // position. Both are best-effort — the sidebar badge is cleared optimistically
  // and UNREAD_GRACE_MS suppresses stale counters until the server confirms.
  const markAllRead = useCallback((targetOverride?: string) => {
    if (pendingFocus) return;
    // m.fully_read follows the latest raw event (including edit revisions);
    // m.read must stay on a top-level event so the homeserver clears the
    // room's unread counter. Folded turns no longer collapse these targets.
    const latest = targetOverride || chatIr.latestEventId;
    if (!latest) return;
    const receiptTarget = targetOverride || chatIr.latestTopLevelEventId || latest;
    if (latest === readEventId || setReadMarkerMutation.isPending) return;
    // Optimistically clear the sidebar badge so the UI feels snappy;
    // the next /sync cycle will confirm the server-side reset.
    useRoomMetaStore.getState().clearUnread(roomId);
    sendReceiptMutation.mutate({ roomId, eventId: receiptTarget });
    setReadMarkerMutation.mutate({ roomId, eventId: latest }, {
      onError: (err) => {
        // m.fully_read may not be supported by all homeservers; silently ignore
        const code = (err as { errcode?: string })?.errcode;
        if (code !== 'M_BAD_JSON') console.warn('Failed to set read marker:', err);
      },
    });
  }, [chatIr.latestEventId, chatIr.latestTopLevelEventId, readEventId, setReadMarkerMutation, sendReceiptMutation, roomId, pendingFocus]);

  // Single watcher for newly appended messages: scroll down when pinned to
  // the bottom, otherwise accumulate a "new messages" counter for the badge.
  useEffect(() => {
    const lastId = formattedMessages.length > 0 ? formattedMessages[formattedMessages.length - 1].id : null;
    const lastChanged = lastId !== prevMsgLastIdRef.current;
    const countChanged = formattedMessages.length !== prevMsgCountRef.current;

    if (lastChanged) {
      const added = Math.max(0, formattedMessages.length - prevMsgCountRef.current);
      if (autoScroll && atBottomRef.current && !pendingFocus) {
        // followOutput already pins the list; this nudge covers media/resize.
        // scrollToBottom reports "at bottom", which is the read-advance trigger.
        scrollRef.current?.scrollToBottom({ smooth: false });
      } else if (added > 0) {
        setNewMessagesCount(c => c + added);
      }
    } else if (countChanged && !autoScroll) {
      // Only older pages were prepended; keep the badge untouched.
    }

    prevMsgCountRef.current = formattedMessages.length;
    prevMsgLastIdRef.current = lastId;
  }, [formattedMessages, autoScroll, pendingFocus]);

  // Landing position for a freshly opened room: if the read marker is behind
  // the latest message, land on the unread divider without advancing the read
  // position; otherwise land on the latest message. ScrollPanel's own initial
  // mount effect already does this, this effect is a fallback for when the
  // read marker query resolves after the message list.
  useEffect(() => {
    if (pendingFocus) return;
    if (!messagesQuery.isSuccess || formattedMessages.length === 0) return;
    if (!readMarkerQuery.isSuccess && !readMarkerQuery.isError) return;
    if (didInitialScrollRef.current) return;
    didInitialScrollRef.current = true;
    const lastId = chatIr.latestEventId;
    const hasUnreadDivider = Boolean(unreadAnchor && lastId && unreadAnchor !== lastId);
    if (hasUnreadDivider) {
      scrollRef.current?.scrollToItem(`read-marker-${unreadAnchor}`);
    } else {
      scrollRef.current?.scrollToBottom({ smooth: false });
    }
  }, [messagesQuery.isSuccess, formattedMessages, unreadAnchor, chatIr.latestEventId, readMarkerQuery.isSuccess, readMarkerQuery.isError, pendingFocus]);

  // Outbound message cluster (optimistic bubbles + system notices + send),
  // extracted verbatim; markAllRead is injected because sending a message
  // advances the read position to the sent event.
  const {
    localMessages,
    systemNotices,
    pushLocal,
    patchLocal,
    removeLocal,
    pushSystemNotice,
    removeSystemNotice,
    sendOutbound,
    handleRetryNotice,
    buildSystemNotice: buildSystemNoticeFromError,
  } = useOutboundMessages({ roomId, isLoggedIn, userId, sendMutation, markAllRead });

  // Upload a file to the Matrix homeserver, then send it as an m.image /
  // m.file message so it appears in the room timeline like any other message.
  const { isUploading, upload: handleFileUpload } = useFileUpload({
    roomId,
    isLoggedIn,
    userId,
    upload: (input) => uploadMutation.mutateAsync(input),
    send: (args, callbacks) => sendMutation.mutate(args, callbacks),
    pushLocal,
    patchLocal,
    removeLocal,
    pushSystemNotice,
    buildSystemNotice: buildSystemNoticeFromError,
  });

  const handleSend = useCallback((content: string, _options?: { html?: boolean }, mentions?: MentionEntry[], fileRefs?: FileRef[], enqueue = false) => {
    if (!canSend || membershipDenied) return;
    const typed = content.trim();
    // A message may carry only file references (#87); it then falls back to a
    // short body so the send route's non-empty body contract still holds.
    if (!typed && !fileRefs?.length) return;
    let trimmed = withFileReferences(typed || `引用 ${fileRefs?.length ?? 0} 个工作空间文件`, fileRefs);
    // element-style outbound commands: /me (m.emote) and /shrug
    const parsed = parseOutboundCommand(trimmed);
    if (parsed) trimmed = parsed.body;
    const msgtype = parsed?.msgtype;
    // Matrix runtimes may classify a two-party Leader room as a group until
    // m.direct account data converges. Address the assistant explicitly so
    // a normal chat message also works with requireMention enabled.
    const addressed = agentRole === 'leader' && !mentions?.length && !getReplyRecipient(replyTo)
      ? buildConfirmationReply(trimmed, workerMatrixUserIds?.[0], workerMatrixUserIds)
      : { content: trimmed, mentions };

    if (enqueue && directExecution && isLoggedIn && !onSendMessage) {
      useChatMessageQueue.getState().enqueue({ homeserver, userId, roomId, agentId: directExecution.agentId },
        buildOutboundRequest(roomId, { content: addressed.content, options: _options, mentions: addressed.mentions, replyTo, msgtype, fileRefs }));
    } else if (onSendMessage) {
      onSendMessage(addressed.content, _options, addressed.mentions);
      clearDraft();
      return;
    } else {
      if (!roomId || !isLoggedIn) return;
      const mentionedAgents = (addressed.mentions ?? [])
        .filter(mention => addressed.content.includes(mention.placeholder))
        .map(mention => mention.userId);
      const replyTarget = replyTo && groupMessageTarget(groupExecutions, replyTo, 'steer');
      const requestedTargets = mentionedAgents.length
        ? groupSteerTargets(groupExecutions, mentionedAgents)
        : replyTarget ? [replyTarget] : undefined;
      const targets = !parsed && !fileRefs?.length && !trimmed.startsWith('/') ? requestedTargets : undefined;
      sendOutbound({ content: addressed.content, options: _options, mentions: addressed.mentions, replyTo, msgtype, fileRefs,
        control: canRedirect && directExecution && !trimmed.startsWith('/') ? executionControl(directExecution, 'steer')
          : targets ? groupControl('steer', targets) : undefined });
    }
    // Sending a message immediately ends the typing state, otherwise other
    // members keep seeing "typing" for up to the full timeout window.
    stopTyping();
    clearDraft();
    setMentions([]);
    setReplyTo(null);
  }, [onSendMessage, roomId, isLoggedIn, homeserver, userId, sendOutbound, stopTyping, replyTo, clearDraft, membershipDenied, agentRole, workerMatrixUserIds, canRedirect, directExecution, canSend, groupExecutions]);

  const handleStopExecution = useCallback(() => {
    if (!directExecution || !canRedirect || !canSend || membershipDenied) return;
    void sendOutbound({ content: $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.7'), control: executionControl(directExecution, 'stop') });
  }, [directExecution, canRedirect, canSend, membershipDenied, sendOutbound]);

  const groupStopAction = useCallback((message: DisplayMessage) => {
    if (!canSend || !isLoggedIn || membershipDenied || onSendMessage) return undefined;
    const target = groupMessageTarget(groupExecutions, message, 'stop');
    if (!target) return undefined;
    return () => sendMutation.mutate({ roomId, body: $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.8'),
      extra: { [GROUP_CONTROL_EVENT]: groupControl('stop', [target]) } }, {
      onError: error => {
        const now = Date.now();
        pushSystemNotice({ id: now, kind: 'error', message: $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.9', error.message), createdAt: now, autoRetry: false });
      },
    });
  }, [canSend, groupExecutions, isLoggedIn, membershipDenied, onSendMessage, roomId, sendMutation, pushSystemNotice]);

  const handleInputChange = useCallback((content: string) => {
    if (!canSend) return;
    setInputValue(content);
    if (content.trim()) {
      notifyTyping();
    } else {
      stopTyping();
    }
  }, [notifyTyping, stopTyping, setInputValue, canSend]);

  // ---- Composer edit session (ArrowUp flow) ----
  const handleRequestEditLast = useCallback(() => {
    for (let i = formattedMessages.length - 1; i >= 0; i--) {
      const m = formattedMessages[i];
      if (
        m.isMe &&
        !m.status &&
        m.eventId &&
        m.content?.trim() &&
        Date.now() - m.timestamp < EDIT_WINDOW_MS
      ) {
        setEditSession({ eventId: m.eventId, initialText: m.content });
        setInputValueLocal(m.content);
        return;
      }
    }
    // setInputValueLocal is a stable setter returned by the hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formattedMessages]);

  const handleComposerEditSubmit = useCallback(async (text: string) => {
    if (!editSession) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    setActionError(null);
    try {
      await editMutation.mutateAsync({
        roomId,
        eventId: editSession.eventId,
        body: trimmed,
      });
      setEditSession(null);
      clearDraft();
    } catch (err) {
      // Keep the edit session open so the user can retry.
      setActionError(err instanceof Error ? err.message : $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.10'));
    }
  }, [editSession, editMutation, roomId, clearDraft]);

  const handleCancelEdit = useCallback(() => {
    setEditSession(null);
    setInputValueLocal('');
    // setInputValueLocal is stable (from the hook).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Drag-and-drop file upload (overlay on the whole room area) ----
  const { dragActive, dropZoneProps } = useFileDropZone({
    onFiles: (files) => {
      if (!canSend || membershipDenied) return;
      for (const file of files) handleFileUpload(file);
    },
  });

  const handleAutoScrollChange = useCallback((auto: boolean) => {
    setAutoScrollLocal(auto);
    setAutoScroll(auto);
  }, [setAutoScroll]);

  const handleJumpToNew = useCallback(() => {
    setNewMessagesCount(0);
    handleAutoScrollChange(true);
    scrollRef.current?.scrollToBottom({ smooth: true });
  }, [handleAutoScrollChange]);

  const handleAtBottomChange = useCallback((atBottom: boolean) => {
    atBottomRef.current = atBottom;
    if (atBottom) {
      // Reaching the bottom marks everything as read.
      setNewMessagesCount(0);
      markAllRead();
      if (!autoScroll) handleAutoScrollChange(true);
    } else if (autoScroll) {
      handleAutoScrollChange(false);
    }
  }, [autoScroll, handleAutoScrollChange, markAllRead]);

  const { isSuccess: messagesReady, hasNextPage: hasOlderMessages, isFetchingNextPage: fetchingOlderMessages, fetchNextPage: fetchOlderMessages } = messagesQuery;
  useEffect(() => {
    if (!pendingFocus || !messagesReady || !userId) return;
    didInitialScrollRef.current = true;
    const finish = () => useSectionStore.setState(state => {
      if (pendingReminder) return state.reminderTarget === pendingReminder ? { reminderTarget: null } : state;
      return state.mentionRoomId === roomId ? { mentionRoomId: null } : state;
    });
    const mentioned = allEvents.filter(event => {
      if (pendingReminder) return event.event_id === pendingReminder.eventId;
      if (event.type !== 'm.room.message' || event.sender === userId) return false;
      const content = (event.content['m.new_content'] ?? event.content) as Record<string, unknown>;
      const mention = content['m.mentions'] as { user_ids?: string[]; room?: boolean } | undefined;
      return mention?.user_ids?.includes(userId) || mention?.room === true;
    }).sort((a, b) => b.origin_server_ts - a.origin_server_ts)[0];
    if (mentioned) {
      const relation = mentioned.content['m.relates_to'] as { rel_type?: string; event_id?: string } | undefined;
      const target = mentioned.event_id;
      if (relation?.rel_type === 'm.thread' && relation.event_id) {
        let cancelled = false;
        const rootId = relation.event_id;
        void (async () => {
          try {
            const rootEvent = allEvents.find(event => event.event_id === rootId)
              ?? await matrixApi.getRoomEvent(homeserver, accessToken, roomId, rootId);
            if (cancelled) return;
            const root = formatMatrixEvent(rootEvent, userId);
            const reply = formatMatrixEvent(mentioned, userId);
            if (!root || !reply) throw new Error($t('components.dashboard.sections.chat.ChatRoom.ChatRoom.33'));
            handleAutoScrollChange(false);
            atBottomRef.current = false;
            setActiveThread(root);
            setThreadMention(reply);
            setContextPanel('thread');
            finish();
          } catch {
            if (cancelled) return;
            setActionError($t('components.dashboard.sections.chat.ChatRoom.ChatRoom.11'));
            finish();
          }
        })();
        return () => { cancelled = true; };
      }
      const frame = requestAnimationFrame(() => {
        handleAutoScrollChange(false);
        atBottomRef.current = false;
        setFocusedMentionId(target);
        if (scrollRef.current?.scrollToEvent(target, { smooth: false })) finish();
      });
      return () => cancelAnimationFrame(frame);
    }
    if (hasOlderMessages) {
      if (!fetchingOlderMessages) void fetchOlderMessages().catch(() => {
        setActionError(pendingReminder ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.12') : $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.13'));
        finish();
      });
    } else {
      setActionError(pendingReminder ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.14') : $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.15'));
      finish();
    }
  }, [pendingFocus, pendingReminder, messagesReady, hasOlderMessages, fetchingOlderMessages, fetchOlderMessages, allEvents, userId, roomId, homeserver, accessToken, handleAutoScrollChange, setContextPanel]);

  const handleReply = useCallback((message: DisplayMessage) => {
    if (message.status || !message.eventId?.startsWith('$')) return;
    setReplyTo(message);
  }, []);

  const { copy: copyToClipboard } = useCopyToClipboard({ resetMs: 1600 });

  // Writes go through @/lib/use-copy-to-clipboard: intranet http deployments have no navigator.clipboard,
  // so it keeps an execCommand fallback and truthfully reports success back to the button on the bubble (plan v3 B-4).
  const handleCopy = useCallback(
    (message: DisplayMessage) => copyToClipboard(message.content),
    [copyToClipboard],
  );

  // ── Room content search (plan v3 B-1) ─────────────────────────────────────────
  const [searchOpen, setSearchOpen] = useState(false);
  // Search term brought in by a deep link (only present when jumping from a command palette message hit).
  const [deepLinkTerm, setDeepLinkTerm] = useState<string | null>(null);

  // Deep-link consumption: besides reading once on mount, also listen for hashchange: clicking a palette hit again
  // while already in the same room does not remount, only changes the address. Read the same way as tasks-section's `?project=`.
  useEffect(() => {
    const apply = () => {
      const term = takeRoomSearchDeepLink();
      if (!term) return;
      setDeepLinkTerm(term);
      setSearchOpen(true);
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  // Ctrl/⌘+F opens room search and blocks the browser's own "find in page": without blocking, the habitual
  // key press gets something else, which can only see the rendered virtual list.
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  // The search bar awaits loading an older page before locating again; at that moment its index table must be fresh,
  // so use a ref instead of the closure's formattedMessages (reading across await would see the old array).
  const messageIndexRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    const map = new Map<string, number>();
    formattedMessages.forEach((m, i) => {
      const key = m.eventId || m.id;
      if (!map.has(key)) map.set(key, i);
    });
    messageIndexRef.current = map;
  }, [formattedMessages]);

  const handleRevealEvent = useCallback((eventId: string) => {
    // messageIndexRef is still used for existence check/return value; positioning itself uses the timeline index space
    // (f5-1: the unread divider's +1 offset is corrected by MessageList.scrollToEvent).
    if (messageIndexRef.current.get(eventId) === undefined) return false;
    return scrollRef.current?.scrollToEvent(eventId) ?? false;
  }, []);

  const handleEditSubmit = useCallback(async (message: DisplayMessage, newContent: string) => {
    if (!message.isMe) return;
    setActionError(null);
    await editMutation.mutateAsync({
      roomId,
      eventId: message.eventId || message.id,
      body: newContent,
    });
  }, [roomId, editMutation]);

  const handleDelete = useCallback((message: DisplayMessage) => {
    // Locally tracked (failed) messages are dropped without a server call.
    if (message.status === 'error' || message.id.startsWith('local-')) {
      removeLocal(message.id);
      return;
    }
    if (!message.isMe) return;
    if (!window.confirm($t('components.dashboard.sections.chat.ChatRoom.ChatRoom.16'))) return;
    setActionError(null);
    redactMutation.mutate(
      { roomId, eventId: message.eventId || message.id },
      { onError: (err) => setActionError(err.message) }
    );
  }, [roomId, redactMutation, removeLocal]);

  const handleResendLocal = useCallback((message: DisplayMessage) => {
    const local = localMessages.find(m => m.clientId === message.id);
    if (!local) return;
    setActionError(null);
    patchLocal(local.clientId, { status: 'sending', error: undefined });
    sendOutbound({
      content: local.content,
      options: local.formattedContent ? { html: true } : undefined,
      mentions: local.mentions,
      replyTo: local.replyTo,
      clientId: local.clientId,
      control: local.control,
      answer: local.answer,
      referenceEventId: local.referenceEventId,
    });
  }, [localMessages, patchLocal, sendOutbound]);

  const handleSendConfirmation = useCallback((content: string, sender?: string, eventId?: string, answer?: ConfirmationAnswerField): Promise<boolean> => {
    if (membershipDenied) return Promise.resolve(false);
    const reply = buildConfirmationReply(content, sender, workerMatrixUserIds, Boolean(answer));
    const original = !answer && eventId && allEvents.find(event => event.event_id === eventId && event.sender === sender);
    const reminder = original ? original.content['org.agentteams.assistant_reminder'] as { recipient?: string } | undefined : undefined;
    if (original && currentUserId && reminder?.recipient === currentUserId) {
      // Reminder choices continue the conversation via a native Matrix reply.
      const replyTo = formatMatrixEvent(original, currentUserId);
      if (replyTo) return sendOutbound({ ...reply, replyTo });
    }
    // With empty answer send natural language only (v1 tool confirmation / heuristic card); otherwise also attach
    // com.agentteams.answer so the runtime can match this choice by confirmation_id.
    return sendOutbound({ ...reply, referenceEventId: eventId, answer: answer ? { ...answer, agent_id: sender } : undefined });
  }, [sendOutbound, workerMatrixUserIds, membershipDenied, allEvents, currentUserId]);

  const handleCancelLocal = useCallback((message: DisplayMessage) => {
    removeLocal(message.id);
  }, [removeLocal]);

  const memberMap = useMemo(
    () => Object.fromEntries(roomMembers.map(m => [m.userId, m.displayName])),
    [roomMembers]
  );

  const fileScope: CollaborationFileScope | undefined = taskRoom
    ? { room: roomId, taskId: taskId ?? roomName.match(/^TASK[：:]\s*(.+)$/i)?.[1] }
    : team?.name ? { team: team.name } : undefined;
  const fileRefTarget = team?.name ? { kind: 'team' as const, ownerName: team.name } : undefined;
  const handleOpenRoomFiles = useCallback(() => {
    setActiveThread(null);
    setContextPanel('files');
  }, [setContextPanel]);

  const handleOpenThread = useCallback((message: DisplayMessage) => {
    const root = roomReplies.rootByReply.get(message.id)
      ?? (message.threadId ? messagesWithReplyCounts.find(item => item.id === message.threadId) : undefined)
      ?? message;
    setThreadMention(root.id === message.id ? null : message);
    setActiveThread(root);
    setContextPanel('thread');
  }, [roomReplies, messagesWithReplyCounts, setContextPanel]);

  const handleTogglePanel = useCallback((panel: RoomContextTab) => {
    setContextPanel(contextPanel === panel ? null : panel);
  }, [contextPanel, setContextPanel]);

  return (
    <MessageReadRoomContext.Provider value={roomId}>
    <AttachmentPreviewContext.Provider value={openAttachmentPreview}>
    <div
      ref={chatLayoutRef}
      data-chat-layout
      data-mention-event={focusedMentionId ?? threadMention?.id ?? undefined}
      data-mention-pending={pendingMention || undefined}
      className={`flex h-full relative ${className}`}
      onDragEnter={dropZoneProps.onDragEnter}
      onDragOver={dropZoneProps.onDragOver}
      onDragLeave={dropZoneProps.onDragLeave}
      onDrop={dropZoneProps.onDrop}
    >
      {/* Drag-and-drop upload overlay */}
      <DragDropOverlay
        active={canSend && !membershipDenied && dragActive}
        label={$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.17')}
        description={$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.18', roomName)}
      />
      {/* Main chat area */}
      <div data-chat-main className={`flex-1 flex flex-col min-w-0 min-h-0 ${integratedSidebar ? 'pr-10' : ''}`}>
        <ChatRoomHeader
          workerName={roomWorkerName}
          taskAction={taskRoom ? <TaskTopologyPopover key={roomId} roomId={roomId} taskId={taskId} roomTaskData={roomTaskData} /> : undefined}
          compact={integratedSidebar}
          headerActions={headerActions}
          headerLeading={headerLeading}
          headerTitle={headerTitle}
          agentRole={agentRole}
          roomName={roomName}
          team={team}
          topic={topic}
          avatar={avatar}
          roomPhase={roomPhase}
          roomRuntime={roomRuntime}
          workerMatrixUserIds={workerMatrixUserIds}
          sessionDot={sessionDot}
          memberCount={roomMembers.length}
          threadCount={threadRoots.length}
          activePanel={contextPanel === 'attachment-preview' ? null : contextPanel}
          onTogglePanel={handleTogglePanel}
        />
        <div className="flex-1 overflow-hidden flex flex-col min-h-0">
          {showLoadErrorBanner && (
            <div className="flex items-center gap-2 px-4 py-1.5 bg-red-500/10 border-b border-red-500/20 text-xs text-red-600 dark:text-red-400 shrink-0">
              <span className="truncate flex-1">{messagesLoadError}</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-5 px-2 shrink-0 hover:text-red-700"
                onClick={() => {
                  void messagesQuery.refetch();
                }}
              >
                {$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.19')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-5 w-5 p-0 shrink-0 hover:text-red-700"
                onClick={() => setDismissedLoadError(messagesQuery.error)}
              >
                <PanelRightClose className="w-3 h-3" />
              </Button>
            </div>
          )}
          {actionError && (
            <div className="flex items-center gap-2 px-4 py-1.5 bg-red-500/10 border-b border-red-500/20 text-xs text-red-600 dark:text-red-400 shrink-0">
              <span className="truncate flex-1">{actionError}</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-5 w-5 p-0 shrink-0 hover:text-red-700"
                onClick={() => setActionError(null)}
              >
                <PanelRightClose className="w-3 h-3" />
              </Button>
            </div>
          )}
          {searchOpen && (
            <RoomSearchBar
              // Remount the search bar when the deep link changes: the prefill is its initial value, external changes are not chased;
              // clear the deep-link term when the bar is closed, so reopening with Ctrl/⌘+F gives an empty one.
              key={deepLinkTerm ?? 'manual'}
              initialTerm={deepLinkTerm ?? undefined}
              roomId={roomId}
              loadedEvents={allEvents}
              memberMap={memberMap}
              onReveal={handleRevealEvent}
              onLoadEarlier={loadMore}
              onClose={() => {
                setSearchOpen(false);
                setDeepLinkTerm(null);
              }}
            />
          )}
          <MessageList
            ref={scrollRef}
            roomId={roomId}
            onRevealReply={handleRevealEvent}
            messages={messagesWithReplyCounts}
            localMessages={localMessages}
            readEventId={unreadAnchor}
            focusedMentionId={focusedMentionId}
            hasNextPage={messagesQuery.hasNextPage || false}
            isFetchingNextPage={messagesQuery.isFetchingNextPage}
            onLoadMore={loadMore}
            loading={messagesQuery.isLoading}
            _canSend={canSend && isLoggedIn && !membershipDenied}
            _onSend={handleSend}
            onReply={canSend && isLoggedIn && !membershipDenied ? handleReply : undefined}
            stopAction={groupStopAction}
            onCopy={handleCopy}
            onOpenThread={handleOpenThread}
            onEdit={canSend ? handleEditSubmit : undefined}
            onDelete={canSend ? handleDelete : undefined}
            onResend={canSend ? handleResendLocal : undefined}
            onCancel={handleCancelLocal}
            onSendConfirmation={canSend ? handleSendConfirmation : undefined}
            onOpenRoomFiles={fileScope ? handleOpenRoomFiles : undefined}
            memberMap={memberMap}
            onAtBottomChange={handleAtBottomChange}
            notices={systemNotices}
            onRetryNotice={handleRetryNotice}
            onDismissNotice={removeSystemNotice}
            readReceipts={readReceipts}
            currentUserId={currentUserId}
            senderStatusMap={senderStatusMap}
            onOpenWorkerChats={handleOpenWorkerChats}
            className="flex-1 min-h-0"
          />
          {/* C (#1295): worker session read-only panel, opened by clicking the avatar (the "backfilled header" entry;
              content = session list -> agent context details; 404 version-gate placeholder) */}
          <Dialog
            open={chatsWorkerName !== null}
            onOpenChange={(o) => {
              if (!o) setChatsWorkerName(null);
            }}
          >
            <DialogContent className="w-full max-w-[min(100%-2rem,72rem)]">
              <DialogHeader>
                <DialogTitle>{$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.20')}{chatsWorkerName}</DialogTitle>
                <DialogDescription>
                  {$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.21')}
                </DialogDescription>
              </DialogHeader>
              {chatsWorkerName && <WorkerChatsPanel workerName={chatsWorkerName} />}
            </DialogContent>
          </Dialog>
          {/* Floating "new messages" badge, element-web style jump-to-latest */}
          {newMessagesCount > 0 && (
            <div className="relative shrink-0">
              <button
                onClick={handleJumpToNew}
                className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3 py-1.5 text-xs shadow-lg hover:bg-primary/90 transition-colors"
              >
                <ArrowDown className="w-3 h-3" />
                {$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.22', newMessagesCount)}
              </button>
            </div>
          )}
          <AgentActivityTrack roomId={roomId} />
          <TypingIndicator users={typingUsers} />
          {membershipDenied && <p role="status" className="px-5 py-2 text-sm text-muted-foreground">{$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.23')}</p>}
          <ChatComposer
            execution={directExecution}
            replyEnterAction={replyEnterAction}
            interruptsOnSend={peerRuntime === 'qwenpaw' || peerRuntime === 'copaw'}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onStop={handleStopExecution}
            roomId={roomId}
            value={inputValue}
            onChange={handleInputChange}
            onSend={(refs) => handleSend(inputValue, undefined, mentions, refs)}
            onQueue={directExecution && !onSendMessage ? (refs) => handleSend(inputValue, undefined, mentions, refs, true) : undefined}
            queue={queue}
            onSendQueued={id => {
              if (directExecution && canSend && isLoggedIn && !membershipDenied) void sendQueuedMessage(queueKey, id, directExecution, sendMutation.mutateAsync);
            }}
            onRemoveQueued={id => useChatMessageQueue.getState().remove(queueKey, id)}
            isSending={sendMutation.isPending}
            sendError={sendMutation.error?.message ?? null}
            placeholder={replyTo ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.24') : agentRole === 'operations' ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.25') : agentRole === 'leader' ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.26') : $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.27', roomName)}
            disabled={!canSend || !isLoggedIn || membershipDenied}
            members={roomMembers.map(m => ({ userId: m.userId, displayName: m.displayName }))}
            fileRefTarget={fileRefTarget}
            onFileUpload={handleFileUpload}
            isUploading={isUploading}
            onSlashCommand={(cmd) => {
              if (cmd === 'members') handleTogglePanel('members');
            }}
            onMentionsChange={setMentions}
            editSession={editSession}
            onSubmitEdit={handleComposerEditSubmit}
            onCancelEdit={handleCancelEdit}
            onRequestEditLast={handleRequestEditLast}
          />
          </div>
        </div>

      {contextPanel !== null && (
        <button
          type="button"
          aria-label={$t('components.dashboard.sections.chat.ChatRoom.ChatRoom.28')}
          className="fixed inset-0 z-30 bg-background/70 lg:hidden"
          onClick={() => setContextPanel(null)}
        />
      )}

      {contextPanel === 'attachment-preview' && previewAttachment && (
        <AttachmentPreviewPanel file={previewAttachment.file} onClose={() => setContextPanel(previewAttachment.returnTo)} />
      )}
      <div
        className="pointer-events-none absolute inset-0 z-40"
        onPointerEnter={integratedSidebar ? enterContextRegion : undefined}
        onPointerLeave={integratedSidebar ? leaveContextRegion : undefined}
      >
        {integratedSidebar && contextPanel !== 'attachment-preview' && <Button
          variant="ghost" size="sm"
          className="pointer-events-auto absolute right-2 top-1.5 z-50 h-6 w-6 p-0"
          data-context-toggle
          aria-label={contextPanel ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.29') : $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.30')}
          title={contextPanel ? $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.31') : $t('components.dashboard.sections.chat.ChatRoom.ChatRoom.32')}
          aria-expanded={contextPanel !== null}
          onClick={event => {
            if (event.detail === 0 || !hoverOpenedFromToggle.current) toggleContextPanel();
            hoverOpenedFromToggle.current = false;
          }}
        >{contextPanel ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />}</Button>}
        {integratedSidebar && contextPanel === null && (
          <div className="pointer-events-auto absolute inset-y-0 right-0 w-10 border-l border-border bg-card pt-9">
            <RoomContextTabs activeTab={null} vertical showMembers={!agentRole} taskCount={roomTaskData && Math.max(0, roomTaskData.count - tasksInFlight)} onTabChange={setContextPanel} />
          </div>
        )}
        {contextPanel !== null && contextPanel !== 'attachment-preview' && (
          <RoomContextPanel
            showCloseButton={!integratedSidebar}
            showTasks
            canSend={canSend}
            showMembers={!agentRole}
            roomId={roomId}
            roomTaskData={roomTaskData}
            fileScope={fileScope}
            roomAttachments={<RoomAttachments
              events={allEvents}
              homeserver={homeserver}
              isLoading={messagesQuery.isLoading}
              hasError={messagesQuery.isError}
              hasOlder={!!hasOlderMessages}
              isLoadingOlder={fetchingOlderMessages}
              onLoadOlder={() => void loadMore()}
            />}
            activeTab={contextPanel}
            onTabChange={setContextPanel}
            onClose={() => setContextPanel(null)}
            roomMembers={roomMembers}
            senderStatusMap={senderStatusMap}
            activeThread={activeThread && (messagesWithReplyCounts.find(message => message.id === activeThread.id && !message.detached) ?? activeThread)}
            threadMention={threadMention}
            threadRoots={threadRoots}
            quotedReplies={activeThread ? roomReplies.repliesByRoot.get(activeThread.id) : undefined}
            onOpenThread={handleOpenThread}
            onBackToThreads={() => {
              setActiveThread(null);
              setThreadMention(null);
            }}
            memberMap={memberMap}
            workerMatrixUserIds={workerMatrixUserIds}
          />
        )}
      </div>
      {agentRole && roomTaskData && (
        <RoomTaskActivity
          key={roomId}
          roomId={roomId}
          managedTeam={managedTeam}
          managedTeamLabel={managedTeamLabel}
          platformAssistant={agentRole === 'operations'}
          data={roomTaskData}
          panelOpen={contextPanel !== null}
          onFlightCountChange={setTasksInFlight}
        />
      )}
    </div>
    </AttachmentPreviewContext.Provider>
    </MessageReadRoomContext.Provider>
  );
}
