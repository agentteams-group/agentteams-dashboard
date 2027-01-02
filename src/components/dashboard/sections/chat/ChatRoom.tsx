'use client';

import { activeWorkers } from '../workbench/shared/task-activity';
import { TaskActivityView } from '../workbench/shared/task-activity-view';
import { RoomActivityContext } from '../workbench/shared/room-activity-context';
import { WorkbenchReviewContext } from '../workbench/shared/review-context';
import { RoomUsage } from './RoomUsage';
import { historyPull } from './history-pull';
import { useContext, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ContextUsage } from './context-usage';
import { SecureInputSender, SecureReceipts, secureReceipts } from './secure-input-card';
import { DirectAssistantContext, ImplicitRecipientContext } from './views/MessageBubble';
import { mentionsUser } from '@/lib/room-mention';
import { useMentionLanding } from './use-mention-landing';
import { useChatStore } from './ChatStore';
import { ReminderDraft } from './views/AssistantReminderCard';
import { MessageList, type MessageListHandle } from './structures/MessageList';
import { usePersistedDraft } from './hooks/usePersistedDraft';
import { fileMessage, useFileUpload } from './hooks/useFileUpload';
import type { DraftAttachment } from './draft-attachment';
import { useFileDropZone } from './hooks/useFileDropZone';
import { buildOutboundRequest, useOutboundMessages } from './hooks/useOutboundMessages';
import type { CollaborationFileScope } from '@/lib/collaboration-files';
import { ChatRoomHeader } from './components/ChatRoomHeader';
import { RoomContextPanel, type RoomContextTab } from './components/RoomContextPanel';
import { WebPreview, WebPreviewContext, type WebLink } from './components/WebPreview';
import { AssistantRail } from './components/AssistantRail';
import { draftContent } from './components/quick-navigation';
import { RoomContextTabs } from './components/RoomContextTabs';
import { RoomTaskActivity } from './components/RoomTaskActivity';
import type { RoomTaskData } from './components/RoomTasksPanel';
import { getReplyRecipient, indexRoomReplies } from './room-replies';
import { RoomAttachments } from './components/RoomAttachments';
import { AttachmentPreviewContext, AttachmentPreviewPanel, type PreviewAttachment } from './attachment-preview';
import { RoomTaskDetailsLink } from './components/RoomTaskDetailsLink';
import { DragDropOverlay } from './components/DragDropOverlay';
import { historyKey, splitRunCursor } from '@/lib/matrix-history';
import { useRoomHistory } from '@/hooks/use-room-history';
import { useMatrixStore } from '@/lib/matrix-store';
import { useSectionStore } from '@/lib/section-store';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  useMatrixRoomMessages,
  useEarlierExecutionNotices,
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
import { matrixApi, MatrixRequestError, type MatrixEvent, type MatrixImage } from '@/lib/matrix-api';
import { assembleChatTimeline, assistantTimeline, foldChoiceReceipts } from '@/lib/chat-ir/assemble';
import { useMatrixReadReceipts, useRoomMetaStore } from '@/hooks/use-matrix';
import { AgentInfoDialog } from './agent-info-dialog';
import { PanelRightClose, PanelRightOpen, ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChatComposer, type MentionEntry } from './chat-composer';
import { getDirectExecution, voiceExecutionKey, executionControl, EXECUTION_KEY, markStoppedMessages } from '@/lib/direct-execution';
import { getGroupExecutions, groupControl, groupSteerTargets, groupMessageTarget, GROUP_CONTROL_EVENT, type GroupTarget } from '@/lib/group-execution';
import { withFileReferences, type FileRef } from '@/lib/file-refs';
import { parseOutboundCommand } from './composer-commands';
import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';
import { buildConfirmationReply, type ConfirmationAnswerField } from './confirmation-reply';
import { AgentThinkingIndicator, TypingIndicator } from './typing-indicator';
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
import { GroupReadReceiptsContext, MessageReadRoomContext } from './message-read-status';
import { groupReadReceipts } from '@/lib/message-read-status';
import { ingestHitlTimelineEvents, useHitlInboxStore } from '@/lib/hitl-inbox';
import { useShallow } from 'zustand/react/shallow';
import { chatQueueKey, sendQueuedMessage, useChatMessageQueue } from '@/lib/chat-message-queue';

/** Window within which ArrowUp recovers the latest own message for editing. */
const EDIT_WINDOW_MS = 30 * 60 * 1000;

export type ChatContextPanel = RoomContextTab | 'attachment-preview' | null;

function imageOf(message: DisplayMessage): MatrixImage | undefined {
  const filename = message.rawContent?.filename;
  if (message.type !== 'm.image' || !message.mediaUrl || typeof filename !== 'string' || !filename) return;
  return { url: message.mediaUrl, filename, info: message.mediaInfo };
}

const TASK_SIDEBAR_MEDIA = '(min-width: 64rem)';

function subscribeTaskSidebarWidth(listener: () => void) {
  const media = window.matchMedia?.(TASK_SIDEBAR_MEDIA);
  media?.addEventListener?.('change', listener);
  return () => media?.removeEventListener?.('change', listener);
}

function readTaskSidebarWidth() {
  return window.matchMedia?.(TASK_SIDEBAR_MEDIA)?.matches ?? false;
}

/**
 * 命令面板命中跳房间消息时写的是 `#workbench/space/<roomId>?q=<词>`（方案 v3 B-1 延伸），
 * 下面两个变量就是那个 `q` 的一次性消费记录。
 */

/** 已消费过的深链 hash。 */
let consumedRoomSearchHash: string | null = null;

/**
 * 取当前 hash 上的房间检索深链词；同一个 hash 只交出去一次，拿不到则返回 null。
 *
 * 为什么「消费过」记在模块级而不是组件 state：ChatRoom 按房间 key 重挂载（见
 * ChatSection），state 会跟着每次换房重来一遍，地址里残留的 `?q=` 就会把搜索条
 * 在另一个房间里再开一次；而 shell 的 hash 同步会在切 section 时把路径后面的查询
 * 参数抹掉（只留下规范 hash），所以「这个深链已经用过了」必须活得比组件久。
 */
export function takeRoomSearchDeepLink(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (hash === consumedRoomSearchHash) return null;
  // 只在会话页的路径上认领这个词：别的深链（?project= / ?loop=）也可能带 q。
  // 面板给的消息命中带 roomId（#workbench/space/!room?q=…），同房间再次检索时
  // 路径又是收敛的 #workbench/space，两种写法都得认。
  const path = hash.replace(/^#/, '').split('?')[0];
  const chatPath = hashForSection('chat');
  if (path !== chatPath && !path.startsWith(`${chatPath}/`)) return null;
  const term = currentHashParams()?.get('q');
  if (!term) return null;
  consumedRoomSearchHash = hash;
  return term;
}

/** 测试出口：清掉「已消费」记录，让每个用例从干净状态开始。 */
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
  defaultContextPanel?: 'tasks' | 'files' | null;
  integratedSidebar?: boolean;
  roomTaskData?: RoomTaskData;
  managedTeam?: string;
  managedTeamLabel?: string;
  assistantOnline?: boolean;
  headerActions?: ReactNode;
  avatarActions?: ReactNode;
  accountControlsSlot?: ReactNode;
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
  defaultContextPanel,
  integratedSidebar = false,
  roomTaskData,
  managedTeam,
  managedTeamLabel,
  assistantOnline,
  headerActions,
  avatarActions,
  accountControlsSlot,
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
  const wide = useSyncExternalStore(subscribeTaskSidebarWidth, readTaskSidebarWidth, () => false);
  const taskSidebar = integratedSidebar && !taskRoom && !!roomTaskData && wide;
  const [internalContextPanel, setInternalContextPanel] = useState<ChatContextPanel>();
  const contextPanel = controlledContextPanel !== undefined ? controlledContextPanel
    : internalContextPanel !== undefined ? internalContextPanel
    : defaultContextPanel !== undefined ? defaultContextPanel : taskSidebar ? 'tasks' : null;
  const dockedContext = taskSidebar && contextPanel !== null && contextPanel !== 'attachment-preview';
  const setContextPanel = useCallback((panel: ChatContextPanel) => {
    setInternalContextPanel(panel);
    onContextPanelChange?.(panel);
  }, [onContextPanelChange]);
  const lastContextTab = useRef<RoomContextTab>('tasks');
  useEffect(() => {
    if (contextPanel && contextPanel !== 'attachment-preview') lastContextTab.current = contextPanel;
  }, [contextPanel]);
  const assistantRail = integratedSidebar && !!agentRole && !taskRoom;
  const toggleContextPanel = () => setContextPanel(contextPanel ? null : lastContextTab.current);
  const [webLink, setWebLink] = useState<WebLink | null>(null);
  const beforeWeb = useRef<RoomContextTab | null>(null);
  const openWeb = useCallback((link: WebLink) => {
    if (contextPanel !== 'web') beforeWeb.current = contextPanel === 'attachment-preview' ? null : contextPanel;
    setWebLink(link);
    setContextPanel('web');
  }, [contextPanel, setContextPanel]);
  const closeWeb = () => {
    setWebLink(null);
    lastContextTab.current = beforeWeb.current ?? 'tasks';
    setContextPanel(beforeWeb.current);
  };
  const [previewAttachment, setPreviewAttachment] = useState<{ file: PreviewAttachment; returnTo: 'files' | 'tasks' | null } | null>(null);
  const openAttachmentPreview = useCallback((file: PreviewAttachment) => {
    setPreviewAttachment({ file, returnTo: contextPanel === 'files' || (dockedContext && contextPanel === 'tasks') ? contextPanel : null });
    setContextPanel('attachment-preview');
  }, [contextPanel, dockedContext, setContextPanel]);
  const [replyTo, setReplyTo] = useState<DisplayMessage | null>(null);
  const [activeThread, setActiveThread] = useState<DisplayMessage | null>(null);
  const [threadMention, setThreadMention] = useState<DisplayMessage | null>(null);
  const [landing, setLanding] = useState<MatrixEvent | null>(null);
  const [focusedMentionId, setFocusedMentionId] = useState<string | null>(null);
  const review = useContext(WorkbenchReviewContext);
  const activity = useContext(RoomActivityContext);
  const timeline = activity ?? review;
  const [mentions, setMentions] = useState<MentionEntry[]>([]);
  const { value: inputValue, setValue: setInputValue, setValueLocal: setInputValueLocal, clear: clearDraft } = usePersistedDraft(roomId);
  // Composer edit session (ArrowUp on empty input → edit my latest message)
  const [editSession, setEditSession] = useState<{ eventId: string; initialText: string; image?: MatrixImage } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<{ name: string; sender: string }>();
  const handleOpenAgentInfo = useCallback((name: string, sender: string) => setSelectedAgent({ name, sender }), []);
  const chatLayoutRef = useRef<HTMLDivElement>(null);

  const session = useMatrixStore();
  const { userId, isLoggedIn, homeserver, accessToken } = session;
  const queueKey = chatQueueKey({ homeserver, userId, roomId });
  const queue = useChatMessageQueue(state => state.queues[queueKey]);
  const [attachmentDraft, setAttachmentDraft] = useState<{ scope: string; files: DraftAttachment[] }>();
  const [sendingAttachments, setSendingAttachments] = useState(false);
  const attachmentSequence = useRef(0);
  const attachmentSendLock = useRef(false);
  const draftAttachments = attachmentDraft?.scope === queueKey ? attachmentDraft.files : [];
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
  // f5-1: MessageList 的 imperative handle（timeline 索引空间，含未读分割线
  // splice 的 +1 偏移修正）。
  const scrollRef = useRef<MessageListHandle>(null);
  const prevMsgCountRef = useRef(0);
  const prevMsgLastIdRef = useRef<string | null>(null);
  const atBottomRef = useRef(true);
  const didInitialScrollRef = useRef(false);

  // A running task may have emitted hundreds of tool updates since its start.
  const historyLimit = useRef(timeline ? 1000 : 50);
  const messagesQuery = useMatrixRoomMessages(roomId, () => historyLimit.current);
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
    if (e.status === 401 || e.errcode === 'M_UNKNOWN_TOKEN') return '登录已过期，请重新登录后再试';
    if (e.status === 403) return '当前登录账号不在该房间，或无权读取消息';
    if (e.status === 404) return '房间不存在或已被删除';
    if (e.status === 429) return '刷新过于频繁，请稍后重试';
    return `消息加载失败：${e.message || '未知错误'}`;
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
  const encrypted = stateQuery.data?.some(event => event.type === 'm.room.encryption')
    || allEvents.some(event => event.type === 'm.room.encrypted');
  const historyEvents = useRoomHistory(historyKey(session, roomId), allEvents,
    Boolean(messagesQuery.data), Boolean(messagesQuery.hasNextPage), encrypted || membershipDenied ||
    [messagesQuery.error, stateQuery.error].some(error => error instanceof MatrixRequestError && [401,403,404].includes(error.status)));
  const displayEvents = encrypted ? allEvents : historyEvents;

  // Render the first page immediately. Backfill through the normal pagination
  // path so receipts, deduplication and scroll anchoring stay consistent.
  const runCursor = useMemo(() => splitRunCursor(messagesQuery.data?.pages ?? []), [messagesQuery.data]);
  const { fetchNextPage, isFetching, isError, hasNextPage } = messagesQuery;
  useEffect(() => {
    if (!runCursor || !hasNextPage || isFetching || isError || encrypted || membershipDenied) return;
    void fetchNextPage({ cancelRefetch: false });
  }, [runCursor, hasNextPage, isFetching, isError, encrypted, membershipDenied, fetchNextPage]);
  const groupReceipts = useMemo(() => groupReadReceipts(allEvents), [allEvents]);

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
    () => formatMatrixEvents(displayEvents.filter(event => !(
      workerMatrixUserIds?.includes(event.sender) && event.content[EXECUTION_KEY]
    )), currentUserId),
    [displayEvents, currentUserId, workerMatrixUserIds],
  );
  const rawMembers = useMemo<RoomMember[]>(() => {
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

  const roomMembers = useMemo(() => rawMembers.map(member => {
    const displayName = runtimeMap[member.userId]?.displayName;
    return displayName ? { ...member, displayName } : member;
  }), [rawMembers, runtimeMap]);

  const oneToOne = roomMembers.length === 2
    && roomMembers.some(member => member.userId === userId)
    && roomMembers.some(member => member.userId === workerMatrixUserIds?.[0] && member.userId !== userId);
  const chatIr = useMemo(
    () => assembleChatTimeline(matrixMessages, displayEvents, { currentUserId, runtimeMap, now: sessionTick }),
    [matrixMessages, displayEvents, currentUserId, runtimeMap, sessionTick],
  );
  const secureManager = agentRole === 'operations' && oneToOne && !taskRoom ? workerMatrixUserIds?.[0] : undefined;
  const inputs = useMemo(() => secureReceipts(displayEvents,secureManager,currentUserId),[displayEvents,secureManager,currentUserId]);
  const choiceIds = useMemo(() => chatIr.messages.flatMap(message => {
    const answer = message.rawContent?.['com.agentteams.answer'] as { kind?: string; confirmation_id?: string } | undefined;
    return message.isMe && answer?.kind === 'ask_user' && answer.confirmation_id ? [answer.confirmation_id] : [];
  }), [chatIr.messages]);
  const resolutions = useHitlInboxStore(useShallow(state =>
    Object.fromEntries(choiceIds.map(id => [id, state.resolutions[id]]))
  ));
  const formattedMessages = useMemo(() => foldChoiceReceipts(markStoppedMessages(
    assistantTimeline(chatIr.messages, !(agentRole && oneToOne)), displayEvents, workerMatrixUserIds,
  ).filter(m => !inputs.hidden.has(m.eventId ?? m.id)), resolutions), [chatIr.messages, displayEvents, workerMatrixUserIds, agentRole, oneToOne, inputs, resolutions]);

  const roomReplies = useMemo(
    () => indexRoomReplies(formattedMessages, displayEvents), [formattedMessages, displayEvents],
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
    await messagesQuery.fetchNextPage({ cancelRefetch: false });
  }, [messagesQuery]);

  const pull = useRef<ReturnType<typeof historyPull> | null>(null);
  const cursor = messagesQuery.data?.pages.at(-1)?.end;
  useEffect(() => () => { pull.current = null; historyLimit.current = 50; }, [roomId, accessToken, homeserver]);
  const pullEarlier = useCallback(() => {
    if (pull.current || !hasNextPage || isFetching || encrypted || membershipDenied) return;
    const more = historyPull(messagesWithReplyCounts);
    if (more(messagesWithReplyCounts, cursor)) pull.current = more;
    void loadMore();
  }, [hasNextPage, isFetching, encrypted, membershipDenied, messagesWithReplyCounts, cursor, loadMore]);
  useEffect(() => {
    if (!pull.current || isFetching) return;
    if (isError || encrypted || membershipDenied || !hasNextPage || !pull.current(messagesWithReplyCounts, cursor)) {
      pull.current = null;
      historyLimit.current = 50;
      return;
    }
    historyLimit.current = 200;
    void loadMore();
  }, [isFetching, isError, encrypted, membershipDenied, hasNextPage, cursor, messagesWithReplyCounts, loadMore]);

  const directExecution = useMemo(() => taskRoom ? null : getDirectExecution(
    allEvents, userId, roomMembers.map(member => member.userId), workerMatrixUserIds,
  ), [taskRoom, allEvents, userId, roomMembers, workerMatrixUserIds]);
  const canRedirect = directExecution?.status === 'running' || directExecution?.status === 'stopping';
  const groupExecutions = useMemo(() => getGroupExecutions(
    canRedirect ? [] : allEvents, userId ?? '',
    (workerMatrixUserIds ?? []).filter(id => roomMembers.some(member => member.userId === id)),
  ), [allEvents, canRedirect, roomMembers, userId, workerMatrixUserIds]);
  // A room-level run says nothing about a particular slide or video region.
  // Keep this display independent from the chat's routing and stop targets.
  const reviewWorkers = useMemo(() => {
    if (!timeline || membershipDenied || !userId) return [];
    // The task plan can lag a handoff. Include registered agents that joined
    // the execution room, while media reviews keep their assigned roster.
    const assigned = new Set(timeline.reviewers);
    return roomMembers.flatMap(({ userId: id }) => {
      if (!id || id === userId) return [];
      const agent = activity && (runtimeMap[id] || workerMatrixUserIds?.includes(id));
      return agent || assigned.has(id) || assigned.has(id.split(':')[0].slice(1)) ? [id] : [];
    });
  }, [roomMembers, timeline, membershipDenied, userId, activity, runtimeMap, workerMatrixUserIds]);
  const [reviewTime, setReviewTime] = useState(Date.now);
  const tracking = reviewWorkers.length > 0;
  useEffect(() => {
    if (!tracking) return;
    const timer = setInterval(() => setReviewTime(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [tracking]);
  const reviewRuns = useMemo(() => review && tracking ? activeWorkers(allEvents, reviewWorkers, reviewTime) : [],
    [review, tracking, reviewWorkers, allEvents, reviewTime]);
  // Stop targets come from the room itself. Keep the roster gate for routing
  // user text (steer) independent from stopping a specific advertised run.
  const stopPeers = useMemo(() => canRedirect || !canSend || !isLoggedIn || !userId || membershipDenied || onSendMessage
    ? [] : roomMembers.map(member => member.userId).filter(id => id && id !== userId),
  [canRedirect, canSend, isLoggedIn, userId, membershipDenied, onSendMessage, roomMembers]);
  const missingRuns = useMemo(() => {
    const runs = new Map<string, string>();
    if (!allEvents.length) return [];
    for (const message of matrixMessages) {
      if (!message.runId || !stopPeers.includes(message.sender)) continue;
      if (message.isStreaming || message.rawContent?.['org.agentteams.progress_only'] === true) {
        runs.set(message.sender, message.runId);
      } else if (runs.get(message.sender) === message.runId) {
        runs.delete(message.sender);
      }
    }
    for (const event of allEvents) {
      const notice = event.content[EXECUTION_KEY] as { message_run_id?: string } | undefined;
      if (notice?.message_run_id && notice.message_run_id === runs.get(event.sender)) runs.delete(event.sender);
    }
    return [...runs];
  }, [allEvents, matrixMessages, stopPeers]);
  const olderNotices = useEarlierExecutionNotices(roomId, messagesQuery.data?.pages.at(-1)?.end, missingRuns);
  const stoppableExecutions = useMemo(() => getGroupExecutions(
    olderNotices ? [...allEvents, ...olderNotices] : allEvents, userId ?? '', stopPeers,
  ), [allEvents, olderNotices, userId, stopPeers]);
  const leaderDM = agentRole === 'leader' && oneToOne && !taskRoom;
  const directAssistantId = oneToOne && !taskRoom && (agentRole || (roomWorkerName && !team))
    ? workerMatrixUserIds?.[0] : undefined;
  // The sender heartbeat aggregates other conversations. Only use room-local activity here.
  const assistantWaiting = sessionDot.state === 'waiting_user';
  const contextAgents = useMemo(() => {
    const turns = new Map<string, string>();
    for (const message of matrixMessages) {
      if (!message.isStreaming && message.rawContent?.['org.agentteams.progress_only'] !== true) {
        turns.set(message.sender, message.id);
      }
    }
    return roomMembers.flatMap(({ userId: id, displayName }) => {
      const name = runtimeMap[id]?.workerName;
      if (!name || id === userId) return [];
      return [{ id, name, label: id === directAssistantId ? roomName : displayName || name, turn: turns.get(id) }];
    });
  }, [matrixMessages, roomMembers, runtimeMap, userId, directAssistantId, roomName]);
  // Address verified Worker DMs for Matrix AppService wake without adding
  // visible text or turning a group message into a directed request.
  const workerDM = oneToOne && !taskRoom && !agentRole && roomWorkerName;
  const implicitRecipientId = leaderDM || workerDM ? workerMatrixUserIds?.[0] : undefined;
  const replyEnterAction = useAgentTeamsStore(state => state.replyEnterAction);

  // m.fully_read account-data marker → anchor for the "unread" divider line.
  const readEventId = readMarkerQuery.data?.event_id ?? null;
  const unreadAnchor = taskRoom ? null : readEventId;

  const ownReceipt = userId ? readReceipts[userId] : undefined;
  const syncedReadTs = useRoomMetaStore(state => state.meta[roomId]?.mentionReadTs);
  const readThrough = Math.max(
    syncedReadTs ?? 0,
    ownReceipt?.eventTimestamp ?? 0,
    allEvents.find(event => event.event_id === ownReceipt?.eventId)?.origin_server_ts ?? 0,
    allEvents.find(event => event.event_id === readEventId)?.origin_server_ts ?? 0,
  );

  const handleAutoScrollChange = useCallback((auto: boolean) => {
    setAutoScrollLocal(auto);
    setAutoScroll(auto);
  }, [setAutoScroll]);

  const cancelLanding = useCallback(() => {
    setLanding(null);
    setFocusedMentionId(null);
  }, []);
  useEffect(() => {
    if (landing && !focusedMentionId && (contextPanel !== 'thread' || threadMention?.id !== landing.event_id)) {
      cancelLanding();
    }
  }, [landing, focusedMentionId, contextPanel, threadMention, cancelLanding]);

  useMentionLanding(chatLayoutRef, landing, (event, row) => {
    cancelLanding();
    // A short room may not scroll at all, so Virtuoso sends no bottom-change notification.
    const scroller = row.closest<HTMLElement>('[data-virtuoso-scroller]');
    if (scroller && scroller.clientHeight && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1) {
      atBottomRef.current = true;
      handleAutoScrollChange(true);
    }
    if (readThrough >= event.origin_server_ts) {
      useRoomMetaStore.getState().setRoomMeta(roomId, { lastMentionTs: event.origin_server_ts, mentionReadTs: readThrough });
      return;
    }
    if (setReadMarkerMutation.isPending) return;
    const relation = event.content['m.relates_to'] as { rel_type?: string } | undefined;
    const position = { roomId, eventId: event.event_id };
    // Thread receipts cannot be sent to the main room.
    if (relation?.rel_type !== 'm.thread') sendReceiptMutation.mutate(position);
    setReadMarkerMutation.mutate(position, {
      onSuccess: () => {
        if (useMatrixStore.getState().userId !== userId) return;
        const meta = useRoomMetaStore.getState();
        meta.setRoomMeta(roomId, { lastMentionTs: event.origin_server_ts, mentionReadTs: event.origin_server_ts });
        const current = useRoomMetaStore.getState().meta[roomId];
        if (chatIr.latestEventId === event.event_id &&
            Math.max(current?.lastMessageTs ?? 0, current?.lastMentionTs ?? 0) <= event.origin_server_ts) {
          meta.clearUnread(roomId);
        }
      },
      onError: () => setActionError('已读状态未同步，请重新打开这条提醒。'),
    });
  });

  // Persist the read marker and send an m.read receipt whenever the user is
  // pinned to the bottom (on arrival of new messages or on scroll-back-down).
  // Dual-write: m.read makes the homeserver clear the unread counter and tells
  // other members where we read up to; m.fully_read records our private read
  // position. UNREAD_GRACE_MS suppresses stale counters after a local read.
  const markAllRead = useCallback((targetOverride?: string) => {
    if (!messagesQuery.data) return;
    if (pendingFocus || (!targetOverride && (landing || document.hidden || contextPanel === 'thread'))) return;
    // m.fully_read follows the latest raw event (including edit revisions);
    // m.read must stay on a top-level event so the homeserver clears the
    // room's unread counter. Folded turns no longer collapse these targets.
    const latest = targetOverride || chatIr.latestEventId;
    if (!latest) return;
    const receiptTarget = targetOverride || chatIr.latestTopLevelEventId || latest;
    if (latest === readEventId || setReadMarkerMutation.isPending) return;
    // Keep outstanding mentions until the marker is acknowledged.
    const before = useRoomMetaStore.getState().meta[roomId];
    if (!before?.unreadHighlightCount) useRoomMetaStore.getState().clearUnread(roomId);
    sendReceiptMutation.mutate({ roomId, eventId: receiptTarget });
    setReadMarkerMutation.mutate({ roomId, eventId: latest }, {
      onSuccess: () => {
        if (!before?.unreadHighlightCount || useMatrixStore.getState().userId !== userId) return;
        const store = useRoomMetaStore.getState();
        const current = store.meta[roomId];
        if (current && current.lastMessageTs === before.lastMessageTs && current.lastMentionTs === before.lastMentionTs) {
          store.clearUnread(roomId);
        }
      },
      onError: (err) => {
        // m.fully_read may not be supported by all homeservers; silently ignore
        const code = (err as { errcode?: string })?.errcode;
        if (code !== 'M_BAD_JSON') console.warn('Failed to set read marker:', err);
      },
    });
  }, [messagesQuery.data, chatIr.latestEventId, chatIr.latestTopLevelEventId, readEventId, setReadMarkerMutation, sendReceiptMutation, roomId, pendingFocus, landing, contextPanel, userId]);

  // Single watcher for newly appended messages: scroll down when pinned to
  // the bottom, otherwise accumulate a "new messages" counter for the badge.
  useEffect(() => {
    const lastId = formattedMessages.length > 0 ? formattedMessages[formattedMessages.length - 1].id : null;
    const messageCount = formattedMessages.filter(message => message.id !== message.executionStartId).length;
    const lastChanged = lastId !== prevMsgLastIdRef.current;
    const countChanged = messageCount !== prevMsgCountRef.current;

    if (lastChanged) {
      const added = Math.max(0, messageCount - prevMsgCountRef.current);
      if (autoScroll && atBottomRef.current && !pendingFocus) {
        // Keep the initial append pinned while the virtual list measures it.
        // scrollToBottom reports "at bottom", which is the read-advance trigger.
        scrollRef.current?.scrollToBottom({ smooth: false });
      } else if (added > 0 && !pendingFocus) {
        setNewMessagesCount(c => c + added);
      }
    } else if (countChanged && !autoScroll) {
      // Only older pages were prepended; keep the badge untouched.
    }

    prevMsgCountRef.current = messageCount;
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

  const directMediaControl = directExecution?.status === 'running' && directExecution.steerMedia
    ? executionControl(directExecution, 'steer') : undefined;
  // Only a verified DM addresses a run implicitly. A lone active Worker
  // in a team or task room is not the recipient of an ordinary message.
  const groupMediaTarget = implicitRecipientId
    ? groupSteerTargets(groupExecutions, [implicitRecipientId])?.[0] : undefined;
  const mediaTarget = groupMediaTarget && groupExecutions.get(groupMediaTarget.agent_id)?.steerMedia
    ? groupMediaTarget : undefined;
  const { isUploading, upload: handleFileUpload } = useFileUpload({
    roomId,
    isLoggedIn,
    userId,
    control: directMediaControl ?? mediaTarget,
    implicitRecipientId,
    upload: (input) => uploadMutation.mutateAsync(input),
    send: (args) => sendMutation.mutateAsync(args),
    pushLocal,
    patchLocal,
    removeLocal,
    pushSystemNotice,
    buildSystemNotice: buildSystemNoticeFromError,
  });

  const handleSend = useCallback((content: string, _options?: { html?: boolean }, mentions?: MentionEntry[], fileRefs?: FileRef[], mode: 'send' | 'queue' = 'send', queuedFiles?: ReturnType<typeof fileMessage>[], image?: MatrixImage) => {
    if (!canSend || membershipDenied) return;
    const typed = content.trim();
    // A message may carry only file references (#87); it then falls back to a
    // short body so the send route's non-empty body contract still holds.
    if (!typed && !fileRefs?.length && !queuedFiles?.length) return;
    let trimmed = withFileReferences(typed || `引用 ${fileRefs?.length ?? 0} 个工作空间文件`, fileRefs);
    // element-style outbound commands: /me (m.emote) and /shrug
    const parsed = image ? null : parseOutboundCommand(trimmed);
    if (parsed) trimmed = parsed.body;
    const msgtype = parsed?.msgtype;
    const addressed = agentRole === 'leader' && !leaderDM && !mentions?.length && !getReplyRecipient(replyTo)
      ? buildConfirmationReply(trimmed, workerMatrixUserIds?.[0], workerMatrixUserIds)
      : { content: trimmed, mentions };

    if (mode === 'queue' && directExecution && isLoggedIn && !onSendMessage) {
      const requests = queuedFiles?.slice() ?? [];
      const request = typed || fileRefs?.length
        ? buildOutboundRequest(roomId, { content: addressed.content, options: _options, mentions: addressed.mentions, replyTo, implicitRecipientId, msgtype, fileRefs, image })
        : requests.pop();
      if (!request) return;
      useChatMessageQueue.getState().enqueue({ homeserver, userId, roomId, agentId: directExecution.agentId },
        request, requests);
    } else if (onSendMessage) {
      onSendMessage(addressed.content, _options, addressed.mentions);
      clearDraft();
      return;
    } else {
      if (!roomId || !isLoggedIn) return;
      const mentionedAgents = (mentions ?? [])
        .filter(mention => typed.includes(mention.placeholder))
        .map(mention => mention.userId);
      const canSteer = image || (!msgtype && (parsed !== null || !typed.startsWith('/')));
      const recipients = mentionedAgents.length ? mentionedAgents : implicitRecipientId ? [implicitRecipientId] : [];
      const targets = canSteer ? groupSteerTargets(groupExecutions, recipients) : undefined;
      const steerTargets = image && (targets?.length !== 1 || !groupExecutions.get(targets[0].agent_id)?.steerMedia)
        ? undefined : targets;
      const directControl = image ? directMediaControl
        : canSteer && directExecution?.status === 'running' ? executionControl(directExecution, 'steer') : undefined;
      sendOutbound({ content: addressed.content, options: _options, mentions: addressed.mentions, replyTo, implicitRecipientId, msgtype, fileRefs, image,
        control: directControl ?? (steerTargets ? groupControl('steer', steerTargets) : undefined) });
    }
    // Sending a message immediately ends the typing state, otherwise other
    // members keep seeing "typing" for up to the full timeout window.
    stopTyping();
    clearDraft();
    setMentions([]);
    setReplyTo(null);
  }, [onSendMessage, roomId, isLoggedIn, homeserver, userId, sendOutbound, stopTyping, replyTo, clearDraft, membershipDenied, agentRole, leaderDM, implicitRecipientId, workerMatrixUserIds, directExecution, directMediaControl, canSend, groupExecutions]);

  const attachFiles = (files: File[]) => {
    if (!canSend || !isLoggedIn || membershipDenied || editSession) return;
    const added = files.map(file => ({ file, id: ++attachmentSequence.current }));
    setAttachmentDraft(prev => ({ scope: queueKey, files: [...(prev?.scope === queueKey ? prev.files : []), ...added] }));
  };

  const registerDraft = review?.registerDraft;
  useEffect(() => {
    if (!registerDraft || !canSend || !isLoggedIn || membershipDenied || editSession || replyTo ||
      inputValue || draftAttachments.length || sendingAttachments || sendMutation.isPending) return;
    registerDraft(setInputValue);
    return () => registerDraft(null);
  }, [registerDraft, canSend, isLoggedIn, membershipDenied, editSession, replyTo, inputValue,
    draftAttachments.length, sendingAttachments, sendMutation.isPending, setInputValue]);

  const sendComposer = async (refs?: FileRef[], mode: 'send' | 'queue' = 'send', text = inputValue) => {
    if (!canSend || !isLoggedIn || membershipDenied || attachmentSendLock.current) return false;
    let addressed = mentions;
    if (review?.mark && !editSession && text.trim()) {
      const { mark, recipient } = review;
      const target = roomMembers.find(member => member.userId === recipient);
      const prefix = target && !mentions.length ? '@' + target.userId.split(':')[0].slice(1) : '';
      if (target && prefix) addressed = [{ userId: target.userId, displayName: prefix.slice(1), placeholder: prefix }];
      text = (prefix ? prefix + ' ' : '') + mark.request + text.trim();
    }
    if (!draftAttachments.length) {
      handleSend(text, undefined, addressed, refs, mode);
      review?.clear();
      return true;
    }
    attachmentSendLock.current = true;
    setSendingAttachments(true);
    try {
      const singleFile = draftAttachments.length === 1 ? draftAttachments[0].file : undefined;
      if (!onSendMessage && singleFile && (text.trim() || refs?.length)) {
        const { content_uri } = await uploadMutation.mutateAsync({ roomId, file: singleFile });
        handleSend(text, undefined, addressed, refs, mode, undefined, {
          url: content_uri,
          filename: singleFile.name,
          msgtype: singleFile.type.startsWith('image/') ? 'm.image' : 'm.file',
          info: { mimetype: singleFile.type || 'application/octet-stream', size: singleFile.size },
        });
      } else if (mode === 'queue') {
        const files = await Promise.all(draftAttachments.map(async ({ file }) => {
          const { content_uri } = await uploadMutation.mutateAsync({ roomId, file });
          return fileMessage(roomId, file, content_uri, { implicitRecipientId });
        }));
        handleSend(text, undefined, addressed, refs, mode, files);
      } else {
        for (const draft of draftAttachments) {
          if (!await handleFileUpload(draft.file)) return false;
          setAttachmentDraft(prev => prev?.scope === queueKey
            ? { ...prev, files: prev.files.filter(file => file !== draft) }
            : prev);
        }
        handleSend(text, undefined, addressed, refs);
        if (!text.trim() && !refs?.length) setReplyTo(null);
      }
      review?.clear();
      setAttachmentDraft(prev => prev?.scope === queueKey
        ? { ...prev, files: prev.files.filter(file => !draftAttachments.includes(file)) }
        : prev);
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '上传失败');
      return false;
    } finally {
      attachmentSendLock.current = false;
      setSendingAttachments(false);
    }
  };

  const handleStopExecution = useCallback(() => {
    if (!directExecution || !canRedirect || !canSend || membershipDenied) return;
    void sendOutbound({ content: '停止当前执行', control: executionControl(directExecution, 'stop') });
  }, [directExecution, canRedirect, canSend, membershipDenied, sendOutbound]);

  const stopGroupRun = useCallback((target: GroupTarget) => {
    sendMutation.mutate({ roomId, body: '终止本轮执行',
      extra: { [GROUP_CONTROL_EVENT]: groupControl('stop', [target]) } }, {
      onError: error => {
        const now = Date.now();
        pushSystemNotice({ id: now, kind: 'error', message: `终止请求发送失败：${error.message}`, createdAt: now, autoRetry: false });
      },
    });
  }, [roomId, sendMutation, pushSystemNotice]);
  const groupStopAction = useCallback((message: DisplayMessage) => {
    const target = groupMessageTarget(stoppableExecutions, message, 'stop');
    return target ? () => stopGroupRun(target) : undefined;
  }, [stoppableExecutions, stopGroupRun]);
  const groupStops = [...stoppableExecutions.values()].filter(run => run.stop).map(({ agent_id, run_id }) => ({
    id: agent_id,
    name: roomMembers.find(member => member.userId === agent_id)?.displayName || agent_id,
    stop: () => stopGroupRun({ agent_id, run_id }),
  }));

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
        setEditSession({ eventId: m.eventId, initialText: m.content, image: imageOf(m) });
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
        ...(editSession.image ? { image: editSession.image } : {}),
      });
      setEditSession(null);
      clearDraft();
    } catch (err) {
      // Keep the edit session open so the user can retry.
      setActionError(err instanceof Error ? err.message : '编辑消息失败');
    }
  }, [editSession, editMutation, roomId, clearDraft]);

  const handleCancelEdit = useCallback(() => {
    setEditSession(null);
    setInputValueLocal('');
    // setInputValueLocal is stable (from the hook).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { dragActive, dropZoneProps } = useFileDropZone({ onFiles: attachFiles });

  const handleJumpToNew = useCallback(() => {
    cancelLanding();
    setNewMessagesCount(0);
    handleAutoScrollChange(true);
    if (landing) {
      requestAnimationFrame(() => scrollRef.current?.scrollToBottom({ smooth: true }));
    } else {
      scrollRef.current?.scrollToBottom({ smooth: true });
    }
  }, [cancelLanding, landing, handleAutoScrollChange]);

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
    if (!pendingReminder && !readMarkerQuery.isSuccess && !readMarkerQuery.isError) return;
    didInitialScrollRef.current = true;
    const finish = () => useSectionStore.setState(state => {
      if (pendingReminder) return state.reminderTarget === pendingReminder ? { reminderTarget: null } : state;
      return state.mentionRoomId === roomId ? { mentionRoomId: null } : state;
    });
    const mentioned = allEvents.filter(event => {
      if (pendingReminder) return event.event_id === pendingReminder.eventId;
      return mentionsUser(event, userId) && event.origin_server_ts > readThrough;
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
            if (!root || !reply) throw new Error('Message unavailable');
            setFocusedMentionId(null);
            setActiveThread(root);
            setThreadMention(reply);
            if (!pendingReminder) setLanding(mentioned);
            setContextPanel('thread');
            finish();
          } catch {
            if (cancelled) return;
            setActionError('读取 @消息所在的话题失败，请稍后重试。');
            finish();
          }
        })();
        return () => { cancelled = true; };
      }
      const frame = requestAnimationFrame(() => {
        handleAutoScrollChange(false);
        atBottomRef.current = false;
        if (scrollRef.current?.scrollToEvent(target, { smooth: false })) {
          if (!pendingReminder) {
            setFocusedMentionId(target);
            setLanding(mentioned);
          }
        } else {
          setActionError('未能定位消息，请重新打开提醒。');
        }
        finish();
      });
      return () => cancelAnimationFrame(frame);
    }
    if (!pendingReminder && readThrough && allEvents.some(event => event.origin_server_ts <= readThrough && mentionsUser(event, userId))) {
      useRoomMetaStore.getState().setRoomMeta(roomId, { lastMentionTs: readThrough, mentionReadTs: readThrough });
      finish();
      return;
    }
    if (hasOlderMessages) {
      if (!fetchingOlderMessages) void fetchOlderMessages().catch(() => {
        setActionError(pendingReminder ? '读取提醒失败，请稍后重试。' : '读取更早的 @消息失败，请稍后重试。');
        finish();
      });
    } else {
      setActionError(pendingReminder ? '这条提醒已不可用。' : '未找到 @当前账号的消息，请刷新待办列表。');
      finish();
    }
  }, [pendingFocus, pendingReminder, readThrough, readMarkerQuery.isSuccess, readMarkerQuery.isError, messagesReady, hasOlderMessages, fetchingOlderMessages, fetchOlderMessages, allEvents, userId, roomId, homeserver, accessToken, handleAutoScrollChange, setContextPanel]);

  const handleReply = useCallback((message: DisplayMessage) => {
    if (message.status) return;
    const eventId = [message.eventId, message.id, ...(message.sourceEventIds ?? [])]
      .find(id => id?.startsWith('$'));
    const quoteOnly = Boolean((taskRoom || team || roomMembers.length > 2)
      && (runtimeMap[message.sender] || workerMatrixUserIds?.includes(message.sender) || groupExecutions.has(message.sender)));
    if (eventId) setReplyTo({ ...message, eventId, quoteOnly });
  }, [taskRoom, team, roomMembers.length, runtimeMap, workerMatrixUserIds, groupExecutions]);

  const { copy: copyToClipboard } = useCopyToClipboard({ resetMs: 1600 });

  // 写入走 @/lib/use-copy-to-clipboard：内网 http 部署没有 navigator.clipboard，
  // 那边留了 execCommand 兜底，并把成没成如实回到气泡上的按钮（方案 v3 B-4）。
  const handleCopy = useCallback(
    (message: DisplayMessage) => copyToClipboard(message.content),
    [copyToClipboard],
  );

  // ── 房间内容搜索（方案 v3 B-1）─────────────────────────────────────────
  const [searchOpen, setSearchOpen] = useState(false);
  // 深链带进来的检索词（从命令面板的消息命中跳进来才有）。
  const [deepLinkTerm, setDeepLinkTerm] = useState<string | null>(null);

  // 深链消费：除了挂载读一次，还听 hashchange——已经在同一个房间里再次从面板点
  // 命中时组件不会重挂载，只改地址。读法与 tasks-section 的 `?project=` 一致。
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

  // Ctrl/⌘+F 开房间搜索，同时拦掉浏览器自己的「在本页查找」：不拦的话用户按习惯
  // 按下的是另一个东西，而它只能看到已渲染的虚拟列表。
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

  // 搜索条会 await 加载更旧一页之后再回头定位，那一刻它手里的下标表必须是新的，
  // 所以用 ref 而不是闭包里的 formattedMessages（跨 await 会读到旧数组）。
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
    // messageIndexRef 仍作存在性判断/返回值；定位本身走 timeline 索引空间
    // （f5-1：未读分割线的 +1 偏移由 MessageList.scrollToEvent 修正）。
    if (messageIndexRef.current.get(eventId) === undefined) return false;
    return scrollRef.current?.scrollToEvent(eventId) ?? false;
  }, []);

  const handleEditSubmit = useCallback(async (message: DisplayMessage, newContent: string) => {
    if (!message.isMe) return;
    setActionError(null);
    const image = imageOf(message);
    await editMutation.mutateAsync({
      roomId,
      eventId: message.eventId || message.id,
      body: newContent,
      ...(image ? { image } : {}),
    });
  }, [roomId, editMutation]);

  const handleDelete = useCallback((message: DisplayMessage) => {
    // Locally tracked (failed) messages are dropped without a server call.
    if (message.status === 'error' || message.id.startsWith('local-')) {
      removeLocal(message.id);
      return;
    }
    if (!message.isMe) return;
    if (!window.confirm('确定删除这条消息吗？此操作不可撤销。')) return;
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
      implicitRecipientId: local.implicitRecipientId,
      clientId: local.clientId,
      control: local.control,
      image: local.image,
      fileRefs: local.fileRefs,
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
    // answer 为空时只发自然语言（v1 工具确认 / 启发式卡），非空时额外带
    // com.agentteams.answer，让运行时能按 confirmation_id 对上本次选择。
    return sendOutbound({ ...reply, referenceEventId: eventId, answer: answer ? { ...answer, agent_id: sender } : undefined });
  }, [sendOutbound, workerMatrixUserIds, membershipDenied, allEvents, currentUserId]);

  const handleCancelLocal = useCallback((message: DisplayMessage) => {
    removeLocal(message.id);
  }, [removeLocal]);

  const memberMap = useMemo(
    () => Object.fromEntries(roomMembers.map(m => [m.userId, m.displayName])),
    [roomMembers]
  );
  const thinking = new Map<string, number>();
  const typingPeople = typingUsers.filter(user => {
    if (!runtimeMap[user.userId] && !workerMatrixUserIds?.includes(user.userId)) return true;
    thinking.set(user.userId, user.startedAt ?? Infinity);
    return false;
  });
  // Codex can advertise a running turn before writing to the timeline,
  // even when it does not send Matrix typing notifications.
  if (directExecution?.status === 'running') {
    const start = allEvents.find(event => {
      const execution = event.content[EXECUTION_KEY] as Record<string, unknown> | undefined;
      return event.sender === directExecution.agentId && execution?.run_id === directExecution.runId
        && execution.status === 'running';
    });
    if (start) thinking.set(start.sender, Math.min(thinking.get(start.sender) ?? Infinity, start.origin_server_ts));
  }
  for (const [agentId, execution] of groupExecutions) {
    thinking.set(agentId, Math.min(thinking.get(agentId) ?? Infinity, execution.ts));
  }
  const thinkingAgents = [...thinking].filter(([userId, since]) => !formattedMessages.some(
    message => message.sender === userId && (message.timestamp >= since || message.isStreaming ||
      message.turnState === 'running' || message.turnState === 'pending')
  ));

  const assistantRunning = canRedirect || sessionDot.state === 'running'
    || (directAssistantId && groupExecutions.has(directAssistantId))
    || thinkingAgents.some(([id]) => id === directAssistantId)
    || (directAssistantId && matrixMessages.at(-1)?.sender === directAssistantId && matrixMessages.at(-1)?.isStreaming);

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

  function assistantCommand(text: string, action: string) {
    if (draftContent(text) !== undefined) return false;
    if (!canSend || membershipDenied || !isLoggedIn || onSendMessage || replyTo || text.startsWith('/')) return false;
    if (action === 'stop' && directExecution?.status === 'running') { handleStopExecution(); return true; }
    if (action === 'queue' && directExecution?.status === 'running') {
      const request = buildOutboundRequest(roomId, { content: text, implicitRecipientId });
      useChatMessageQueue.getState().enqueue({ homeserver, userId, roomId, agentId: directExecution.agentId }, request, []);
      return true;
    }
    if (action === 'supplement' && directExecution?.status === 'running') {
      sendOutbound({ content: text, implicitRecipientId, control: executionControl(directExecution, 'steer') });
      return true;
    }
    if (action !== 'send' || canRedirect) return false;
    sendOutbound({ content: text, implicitRecipientId });
    return true;
  }

  return (
    <ImplicitRecipientContext.Provider value={implicitRecipientId}>
    <SecureReceipts.Provider value={inputs.receipts}>
    <SecureInputSender.Provider value={secureManager}>
    <DirectAssistantContext.Provider value={directAssistantId}>
    <MessageReadRoomContext.Provider value={roomId}>
    <GroupReadReceiptsContext.Provider value={groupReceipts}>
    <WebPreviewContext.Provider value={openWeb}>
    <AttachmentPreviewContext.Provider value={openAttachmentPreview}>
    <div
      ref={chatLayoutRef}
      data-chat-layout
      data-assistant-dm={!!directAssistantId || undefined}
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
        label="松开以添加附件"
        description={`支持多文件，发送到 ${roomName}`}
      />
      {/* Main chat area */}
      <div data-chat-main data-assistant-chat={!!directAssistantId && !!agentRole || undefined} className={`flex-1 flex flex-col min-w-0 min-h-0 ${assistantRail ? 'relative [--assistant-rail-width:2.75rem]' : integratedSidebar && !taskRoom && !dockedContext ? 'pr-10' : ''}`}>
        {assistantRail && (contextPanel === null || dockedContext) && (
          <AssistantRail key={roomId} roomId={roomId} token={accessToken} showWeb={!!webLink}
            taskCount={roomTaskData && Math.max(0, roomTaskData.count - tasksInFlight)}
            active={contextPanel} run={voiceExecutionKey(directExecution)}
            fill={content => {
              if (!content || !canSend || membershipDenied || !isLoggedIn || onSendMessage || editSession || sendMutation.isPending || sendingAttachments) return false;
              setInputValue(inputValue + (inputValue && !/\s$/.test(inputValue) ? ' ' : '') + content);
              return true;
            }}
            locate={scope => {
              if (scope === 'latest_message' || scope === 'activity') { handleJumpToNew(); return true; }
              if (scope === 'first_unread' && unreadAnchor) {
                scrollRef.current?.scrollToItem(`read-marker-${unreadAnchor}`);
                return true;
              }
              const last = [...messagesWithReplyCounts].reverse().find(m => m.isMe === (scope === 'readers') && !m.status);
              if (!last) return false;
              if (scope === 'reply' && canSend && !membershipDenied && !replyTo && !editSession) {
                handleReply(last);
                return true;
              }
              return (scope === 'latest_reply' || scope === 'readers') && !!scrollRef.current?.scrollToEvent(last.id);
            }}
            command={assistantCommand}
            onPanel={setContextPanel} onSearch={term => { setDeepLinkTerm(term); setSearchOpen(true); }} />
        )}
        {activity
          ? activity.renderActivity(allEvents, reviewWorkers, reviewTime)
          : review && !!reviewRuns.length && <TaskActivityView events={allEvents} workers={reviewWorkers}
          host={review.activityHost} live={reviewRuns} />}
        {!timeline && <ChatRoomHeader
          workerName={roomWorkerName}
          directAssistantId={directAssistantId}
          onOpenAgentInfo={handleOpenAgentInfo}
          taskAction={taskRoom ? <RoomTaskDetailsLink roomId={roomId} taskId={taskId} roomTaskData={roomTaskData} /> : undefined}
          compact={integratedSidebar || taskRoom}
          assistantOnline={assistantOnline}
          avatarActions={avatarActions}
          titleAccessory={taskRoom && !membershipDenied && <RoomUsage room={roomId} />}
          headerActions={<>{!taskRoom && !membershipDenied && <RoomUsage room={roomId} />}{headerActions}</>}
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
          sessionDot={directAssistantId && agentRole && (assistantWaiting || assistantRunning)
            ? { ...sessionDot, state: assistantWaiting ? 'waiting_user' : 'running' } : sessionDot}
          memberCount={roomMembers.length}
          threadCount={threadRoots.length}
          activePanel={contextPanel === 'attachment-preview' ? null : contextPanel}
          onTogglePanel={handleTogglePanel}
        />}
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
                重试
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
              // 换一次深链就重挂载搜索条：预填词是它的初始值，不追打外部变化；
              // 关掉搜索条时清掉深链词，手动 Ctrl/⌘+F 重新开出来的是空条。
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
          <ReminderDraft.Provider value={canSend && isLoggedIn && !membershipDenied && !editSession && !replyTo &&
            !inputValue && !draftAttachments.length && !sendingAttachments && !sendMutation.isPending ? setInputValue : null}>
          <MessageList
            groupChat={!directAssistantId && (roomMembers.length > 2 || !!team || !!taskRoom)}
            ref={scrollRef}
            roomId={roomId}
            onRevealReply={handleRevealEvent}
            messages={messagesWithReplyCounts}
            localMessages={localMessages}
            pendingReply={thinkingAgents.length > 0 || typingPeople.length > 0 ? <>
              {thinkingAgents.map(([agentId]) => <AgentThinkingIndicator key={agentId}
                name={agentId === directAssistantId ? undefined : runtimeMap[agentId]?.displayName || runtimeMap[agentId]?.workerName || memberMap[agentId] || agentId.split(':')[0].replace(/^@/, '')} />)}
              {typingPeople.length > 0 && <TypingIndicator users={typingPeople} />}
            </> : undefined}
            readEventId={unreadAnchor}
            focusedMentionId={focusedMentionId}
            hasNextPage={messagesQuery.hasNextPage || false}
            isFetchingNextPage={messagesQuery.isFetchingNextPage}
            isFetchNextPageError={messagesQuery.isFetchNextPageError}
            onLoadMore={pullEarlier}
            loading={messagesQuery.isLoading && !displayEvents.length}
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
            onOpenAgentInfo={handleOpenAgentInfo}
            className="flex-1 min-h-0 pr-[var(--assistant-rail-width,0px)]"
          />
          </ReminderDraft.Provider>
          {selectedAgent && <AgentInfoDialog {...selectedAgent} team={team} onClose={() => setSelectedAgent(undefined)} />}
          {/* Floating "new messages" badge, element-web style jump-to-latest */}
          {!autoScroll && formattedMessages.length > 0 && !pendingFocus && (
            <div className="relative shrink-0">
              <button
                onClick={handleJumpToNew}
                className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3 py-1.5 text-xs shadow-lg hover:bg-primary/90 transition-colors"
              >
                <ArrowDown className="w-3 h-3" />
                {newMessagesCount > 0 ? `${newMessagesCount} 条新消息` : '回到最新'}
              </button>
            </div>
          )}
          <AgentActivityTrack roomId={roomId} />
          {membershipDenied && <p role="status" className="px-5 py-2 text-sm text-muted-foreground">你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。</p>}
          <ChatComposer
            voiceToken={searchOpen || activeThread || contextPanel === 'attachment-preview' || contextPanel === 'web'
              ? undefined : accessToken}
            voiceChat={encrypted || membershipDenied ? undefined : taskRoom
              ? { kind: 'task', title: roomName }
              : directAssistantId ? { kind: 'assistant', title: roomName, run: voiceExecutionKey(directExecution), command: assistantCommand } : undefined}
            voiceFocus={encrypted || membershipDenied ? undefined : messagesWithReplyCounts.slice(-12).reverse()
              .find(m => !m.isMe && m.eventId && !m.status && !m.threadId && m.rawContent?.msgtype === 'm.text'
                && !m.rawContent['org.agentteams.coordination'] && m.content?.trim())?.content}
            voiceHistory={encrypted || membershipDenied ? undefined : () => messagesWithReplyCounts.slice(-12)
              .filter(m => m.isMe && m.eventId && !m.status && !m.threadId && m.rawContent?.msgtype === 'm.text'
                && !m.rawContent['m.relates_to'] && m.content?.trim())
              .slice(-2).map(m => Array.from(m.content).slice(0, 80).join(''))}
            aboveInput={!review && taskRoom && !membershipDenied && <RoomTaskDetailsLink persistOnly roomId={roomId} taskId={taskId} roomTaskData={roomTaskData} />}
            contextUsage={!review && isLoggedIn && !membershipDenied && userId && accessToken && contextAgents.length > 0 && (
              <ContextUsage key={queueKey} room={roomId} user={userId} token={accessToken}
                agents={contextAgents} group={!directAssistantId} />
            )}
            execution={directExecution}
            replyEnterAction={replyEnterAction}
            replyTo={replyTo}
            mentionReplyRecipient={!leaderDM}
            onCancelReply={() => setReplyTo(null)}
            onStop={handleStopExecution}
            groupStops={groupStops}
            roomId={roomId}
            value={inputValue}
            onChange={handleInputChange}
            onSend={(refs, text) => sendComposer(refs, 'send', text)}
            onQueue={directExecution && !onSendMessage ? (refs) => sendComposer(refs, 'queue') : undefined}
            queue={queue}
            onSendQueued={id => {
              if (directExecution && canSend && isLoggedIn && !membershipDenied) void sendQueuedMessage(queueKey, id, directExecution, sendMutation.mutateAsync);
            }}
            onRemoveQueued={id => useChatMessageQueue.getState().remove(queueKey, id)}
            isSending={sendMutation.isPending}
            sendError={sendMutation.error?.message ?? null}
            placeholder={replyTo ? '写下你的回复…' : agentRole === 'operations' ? '描述你的运维目标，或询问平台运行情况…' : agentRole === 'leader' ? '告诉团队助手，你想推进什么…' : `发送消息给 ${roomName}…`}
            disabled={!canSend || !isLoggedIn || membershipDenied}
            members={roomMembers.map(m => ({ userId: m.userId, displayName: m.displayName, isManager: !!runtimeMap[m.userId]?.displayName }))}
            fileRefTarget={fileRefTarget}
            attachments={draftAttachments}
            onAttachFiles={attachFiles}
            onRemoveAttachment={id => setAttachmentDraft(prev => prev?.scope === queueKey
              ? { ...prev, files: prev.files.filter(item => item.id !== id) } : prev)}
            isUploading={isUploading || sendingAttachments}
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
          aria-label="关闭上下文遮罩"
          className="fixed inset-0 z-30 bg-background/70 lg:hidden"
          onClick={() => setContextPanel(contextPanel === 'attachment-preview' ? previewAttachment?.returnTo ?? null : null)}
        />
      )}

      {contextPanel === 'attachment-preview' && previewAttachment && (
        <AttachmentPreviewPanel file={previewAttachment.file} onClose={() => setContextPanel(previewAttachment.returnTo)} />
      )}
      <div
        className={taskRoom || dockedContext ? 'contents' : 'pointer-events-none absolute inset-0 z-40'}
      >
        {integratedSidebar && !assistantRail && !taskRoom && !dockedContext && contextPanel !== 'attachment-preview' && <Button
          variant="ghost" size="sm"
          className="pointer-events-auto absolute right-2 top-1.5 z-50 h-6 w-6 p-0"
          data-context-toggle
          aria-label={contextPanel ? '收起上下文面板' : '展开上下文面板'}
          title={contextPanel ? '收起面板' : '展开面板'}
          aria-expanded={contextPanel !== null}
          onClick={toggleContextPanel}
        >{contextPanel ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />}</Button>}
        {integratedSidebar && !assistantRail && !taskRoom && contextPanel === null && (
          <div className="pointer-events-auto absolute inset-y-0 right-0 w-10 border-l border-border bg-card pt-9">
            <RoomContextTabs showWeb={!!webLink} activeTab={null} vertical showMembers={!agentRole} taskCount={roomTaskData && Math.max(0, roomTaskData.count - tasksInFlight)} onTabChange={setContextPanel} />
          </div>
        )}
        {contextPanel !== null && contextPanel !== 'attachment-preview' && (
          <RoomContextPanel
            webPreview={webLink && <WebPreview key={webLink.url.href} link={webLink} onClose={closeWeb} />}
            docked={taskRoom}
            workspaceSidebar={dockedContext}
            showCloseButton={dockedContext || !integratedSidebar}
            showTasks
            accountControlsSlot={accountControlsSlot}
            implicitRecipientId={implicitRecipientId}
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
      {taskRoom && !timeline && <div className="relative z-40 w-11 shrink-0 border-l border-border bg-card">
        <RoomContextTabs vertical showWeb={!!webLink} showTasks={false} activeTab={contextPanel === 'attachment-preview' ? null : contextPanel}
          memberCount={roomMembers.length} threadCount={threadRoots.length} onTabChange={tab => { if (tab) handleTogglePanel(tab); }} />
      </div>}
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
    </WebPreviewContext.Provider>
    </GroupReadReceiptsContext.Provider>
    </MessageReadRoomContext.Provider>
    </DirectAssistantContext.Provider>
    </SecureInputSender.Provider>
    </SecureReceipts.Provider>
    </ImplicitRecipientContext.Provider>
  );
}
