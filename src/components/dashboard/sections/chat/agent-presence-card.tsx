'use client';

/**
 * Agent "what it is doing right now" hover card (proposal v3 C-5).
 *
 * Why a separate file: MessageBubble only handles how one message is laid out, while this card is all
 * "runtime facts about this Agent right now": Controller heartbeat status, this room's workflow nodes,
 * and pending HITL confirmations. Letting it subscribe to stores/hooks itself avoids adding props to MessageBubble:
 * adding props means changing what ChatRoom passes, and the reply contract C-3 just delivered (the four-argument
 * onSendConfirmation signature) hangs on that very chain.
 *
 * Mount condition: only avatars with a workerName (= messages sent by a Worker) mount it. Human senders
 * and "my own" messages have no runtime to report and their avatars are not clickable; wrapping them would only create
 * focus stops that cannot be activated.
 *
 * Honesty (the most important rule for this card): old Controller versions do not report agentStatus /
 * runningTaskCount / lastRunAt / lastFinishAt (the `useWorkerAgentStatusMap`
 * comment states "all fields undefined → falls back to typing + message age").
 * So: any item without data simply drops its row, and filler such as "unknown tool" is never written; if all four
 * are missing, the whole card degrades to a single line, "this server did not report the Agent's run status".
 * Same for task names: TaskEntry has no "owned by Agent" field; the only attributable thing is
 * `steps[].assignedTo` (WorkflowItem). When nothing matches, fall back to the room-level task and say so in the label
 * ("current in this room"), without pretending it is this Agent's node.
 *
 * Interaction: opens on hover or keyboard focus of the avatar; closes on Esc / pointer leave / outside click. The card hangs
 * on `PopoverAnchor` rather than `PopoverTrigger`: Trigger would layer "toggle the card" onto
 * the button's click, so on touch screens tapping the avatar would take two taps; Anchor only positions, and the avatar's
 * existing "open this Worker's read-only sessions" behavior is untouched.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, ExternalLink } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useSessionTick, useWorkerAgentStatusMap } from '@/hooks/use-worker-session-state';
import type { WorkerAgentStatusInfo, WorkerSessionState } from '@/lib/worker-session-state';
import { selectTaskList, useTaskStore } from '@/lib/task-store';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import { isProjectMiss, workflowLiveFromProject } from '@/lib/chat-workflow-live';
import type { WorkflowItem } from '@/lib/a2ui/workflow';
import { formatAgoZh, formatDurationZh } from '@/lib/worker-activity';
import { PHASE_STATUS_TOKEN, statusBadgeClass } from '@/lib/status-tokens';
import type { StatusToken } from '@/lib/status-tokens';
import { tasksHash } from '@/lib/nav-hash';
import { $t } from '@/lib/i18n';

/** Leaves some slack while the pointer moves from avatar to card, otherwise it closes as soon as the mouse heads over. */
const HOVER_CLOSE_GRACE_MS = 150;

/** One row in the card (label + already-worded value); rows without data never enter the array. */
export interface PresenceRow {
  label: string;
  value: string;
  /** Trailing badge text (optional). */
  badge?: string;
  /** Badge colored with semantic status tokens; defaults to info. */
  token?: StatusToken;
  /**
   * Attribution downgrade marker (optional, fixed info color): this row's data is not attributed per Agent.
   * The wave-two exit criterion is "every downgrade has a badge", so wording like "current in this room" alone does not pass:
   * a glance at the row end must show that this is the room's data, not this Agent's.
   */
  scopeBadge?: { label: string; title: string };
}

const ROOM_SCOPE_BADGE = {
  get label() { return $t('components.dashboard.sections.chat.agent-presence-card.ROOM_SCOPE_BADGE.1'); },
  get title() { return $t('components.dashboard.sections.chat.agent-presence-card.ROOM_SCOPE_BADGE.2'); },
};

/** Current node/task name. scope decides the label wording; do not mislead the user. */
export interface PresenceNode {
  scope: 'agent' | 'room';
  title: string;
  status?: string;
}

const ACTIVE_NODE_STATUSES = new Set(['running', 'in_progress', 'active']);
const DONE_NODE_STATUSES = new Set(['done', 'completed', 'success', 'succeeded']);
const FAILED_NODE_STATUSES = new Set(['failed', 'error', 'cancelled', 'canceled', 'aborted']);
const BLOCKED_NODE_STATUSES = new Set(['blocked', 'paused', 'on_hold']);

const NODE_STATUS_ZH: Record<string, string> = {
  get running() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.1'); },
  get in_progress() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.2'); },
  get active() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.3'); },
  get done() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.4'); },
  get completed() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.5'); },
  get success() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.6'); },
  get succeeded() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.7'); },
  get failed() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.8'); },
  get error() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.9'); },
  get cancelled() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.10'); },
  get canceled() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.11'); },
  get aborted() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.12'); },
  get blocked() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.13'); },
  get paused() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.14'); },
  get on_hold() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.15'); },
  get pending() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.16'); },
  get queued() { return $t('components.dashboard.sections.chat.agent-presence-card.NODE_STATUS_ZH.17'); },
};

/** agentStatus values from the Controller heartbeat (idle/running/disabled). */
const AGENT_STATUS_ZH: Record<string, string> = {
  get waiting_user() { return $t('components.dashboard.sections.chat.agent-presence-card.AGENT_STATUS_ZH.1'); },
  get running() { return $t('components.dashboard.sections.chat.agent-presence-card.AGENT_STATUS_ZH.2'); },
  get idle() { return $t('components.dashboard.sections.chat.agent-presence-card.AGENT_STATUS_ZH.3'); },
  get disabled() { return $t('components.dashboard.sections.chat.agent-presence-card.AGENT_STATUS_ZH.4'); },
};

const SESSION_STATE_ZH: Record<WorkerSessionState, string> = {
  get waiting_user() { return $t('components.dashboard.sections.chat.agent-presence-card.SESSION_STATE_ZH.1'); },
  get running() { return $t('components.dashboard.sections.chat.agent-presence-card.SESSION_STATE_ZH.2'); },
  get done() { return $t('components.dashboard.sections.chat.agent-presence-card.SESSION_STATE_ZH.3'); },
  get idle() { return $t('components.dashboard.sections.chat.agent-presence-card.SESSION_STATE_ZH.4'); },
};

const SESSION_STATE_TOKEN: Record<WorkerSessionState, StatusToken> = {
  waiting_user: 'waiting',
  running: 'running',
  done: 'done',
  idle: 'info',
};

function normalize(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Whether the node assignee is this Worker. Upstream writes it two ways: display name (`designer`) and
 * Matrix form (`@designer:server`); for the latter compare the localpart.
 */
export function assignedToMatches(assignedTo: string | undefined, workerName: string): boolean {
  const a = normalize(assignedTo);
  if (!a) return false;
  const w = normalize(workerName);
  if (!w) return false;
  if (a === w) return true;
  if (!a.startsWith('@')) return false;
  return a.slice(1).split(':')[0] === w;
}

function nodeTitle(step: WorkflowItem): string {
  return step.title || step.name || step.id || $t('components.dashboard.sections.chat.agent-presence-card.nodeTitle.1');
}

function nodeToken(status: string | undefined): StatusToken {
  const s = normalize(status);
  if (ACTIVE_NODE_STATUSES.has(s)) return 'running';
  if (DONE_NODE_STATUSES.has(s)) return 'done';
  if (FAILED_NODE_STATUSES.has(s)) return 'failed';
  if (BLOCKED_NODE_STATUSES.has(s)) return 'blocked';
  return 'waiting';
}

function nodeBadge(status: string | undefined): string {
  const s = normalize(status);
  return NODE_STATUS_ZH[s] ?? (s || $t('components.dashboard.sections.chat.agent-presence-card.nodeBadge.1'));
}

/** Nodes under this Agent: prefer one still executing, otherwise the first one under its name. */
export function pickAgentNode(
  steps: readonly WorkflowItem[],
  workerName: string,
): PresenceNode | null {
  const owned = steps.filter((step) => assignedToMatches(step.assignedTo, workerName));
  if (owned.length === 0) return null;
  const active = owned.find((step) => ACTIVE_NODE_STATUSES.has(normalize(step.status)));
  const picked = active ?? owned[0];
  return { scope: 'agent', title: nodeTitle(picked), status: picked.status };
}

export interface PresenceRowInput {
  /** This Agent's status in the Controller heartbeat; entirely missing on old servers. */
  status?: WorkerAgentStatusInfo & { phase?: string };
  node?: PresenceNode | null;
  /** Names of tools pending confirmation that this Agent triggered. */
  pendingToolName?: string | null;
  now: number;
}

/**
 * Assembly rule for the four rows: a missing item means one row fewer.
 * The "current tool" slot is only called a tool when there really is a tool name (HITL pending);
 * otherwise it falls back to runtime info reported by the heartbeat, and with neither the row does not appear.
 */
export function buildPresenceRows({
  status,
  node,
  pendingToolName,
  now,
}: PresenceRowInput): PresenceRow[] {
  const rows: PresenceRow[] = [];

  if (node) {
    rows.push({
      label: node.scope === 'agent' ? $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.1') : $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.2'),
      value: node.title,
      ...(node.status ? { badge: nodeBadge(node.status), token: nodeToken(node.status) } : {}),
      ...(node.scope === 'room' ? { scopeBadge: ROOM_SCOPE_BADGE } : {}),
    });
  }

  if (pendingToolName) {
    rows.push({ label: $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.3'), value: pendingToolName, badge: 'HITL', token: 'waiting' });
  } else if (status) {
    const parts: string[] = [];
    if (status.agentStatus) {
      parts.push(AGENT_STATUS_ZH[normalize(status.agentStatus)] ?? status.agentStatus);
    }
    if (typeof status.runningTaskCount === 'number' && status.runningTaskCount > 0) {
      parts.push($t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.4', status.runningTaskCount));
    }
    if (parts.length > 0) rows.push({ label: $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.5'), value: parts.join(' · ') });
  }

  const running = status?.lastRunAt ? formatDurationZh(status.lastRunAt, now) : null;
  if (running) rows.push({ label: $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.6'), value: $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.7', running) });

  const finished = status?.lastFinishAt ? formatAgoZh(status.lastFinishAt, now) : null;
  if (finished) rows.push({ label: $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.8'), value: $t('components.dashboard.sections.chat.agent-presence-card.buildPresenceRows.9', finished) });

  return rows;
}

export interface AgentPresenceCardProps {
  /** MXID of this message's sender: both the heartbeat status table and HITL attribute people by it. */
  sender: string;
  /** Name of the Worker that owns this message; empty = human/unknown sender, no card. */
  workerName?: string;
  /** Display name next to the avatar; the card title reuses it so the two places do not differ. */
  senderLabel: string;
  /** Three-state session dot already computed by ChatRoom; only a supplementary hint when the server reports no phase. */
  senderStatus?: WorkerSessionState | null;
  /** The avatar itself (the button in MessageBubble; click behavior unchanged). */
  children: ReactNode;
}

/**
 * The outer layer only decides "mount or not" and touches no subscriptions: human senders get children as-is,
 * so MessageBubble mounting this card carries no react-query dependency (old test pages lacking a
 * QueryClientProvider are not dragged down).
 */
export function AgentPresenceCard({
  sender,
  workerName,
  senderLabel,
  senderStatus,
  children,
}: AgentPresenceCardProps) {
  if (!workerName) return <>{children}</>;
  return (
    <PresenceCardHost
      sender={sender}
      workerName={workerName}
      senderLabel={senderLabel}
      senderStatus={senderStatus}
    >
      {children}
    </PresenceCardHost>
  );
}

interface HostProps extends Required<Pick<AgentPresenceCardProps, 'sender' | 'workerName' | 'senderLabel'>> {
  senderStatus?: AgentPresenceCardProps['senderStatus'];
  children: ReactNode;
}

/**
 * Interaction shell: only manages open/close, subscribes to no data.
 *
 * The card content (`PresenceCard`) mounts only when open, so react-query subscriptions such as the heartbeat query,
 * task table and project overlay happen only after the user actually takes a look: keeping them permanently on every
 * message avatar is not practical (dozens of messages in a room means dozens of subscriptions).
 */
function PresenceCardHost({ sender, workerName, senderLabel, senderStatus, children }: HostProps) {
  const [open, setOpen] = useState(false);
  /**
   * Open source: focus moves into the card only for keyboard opens; stealing focus on hover would be noisy.
   * Uses state, not a ref: it directly decides autoFocus when the card renders, and reading a ref during render
   * is a react-hooks/refs error (this repo grants no exemption from that rule).
   */
  const [openedBy, setOpenedBy] = useState<'pointer' | 'keyboard'>('pointer');
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_GRACE_MS);
  }, [cancelClose]);

  const closeNow = useCallback(() => {
    cancelClose();
    setOpen(false);
  }, [cancelClose]);

  const openBy = useCallback(
    (source: 'pointer' | 'keyboard') => {
      cancelClose();
      setOpenedBy(source);
      setOpen(true);
    },
    [cancelClose],
  );

  // The shell may be unmounted while a timer is still pending (room switch, messages reordered by m.replace).
  useEffect(() => cancelClose, [cancelClose]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          cancelClose();
          setOpen(true);
          return;
        }
        closeNow();
      }}
    >
      <PopoverAnchor asChild>
        <div
          onMouseEnter={() => openBy('pointer')}
          onMouseLeave={scheduleClose}
          onFocus={() => openBy('keyboard')}
          onBlur={(event) => {
            // After a keyboard open Radix gives focus to the link inside the card; the avatar's blur does not count as "leaving".
            const next = event.relatedTarget as Node | null;
            if (next && contentRef.current?.contains(next)) return;
            scheduleClose();
          }}
          // Touch/mouse clicks on the avatar still do what they did (open this Worker's read-only sessions):
          // a card stacked on top would only block the panel, so a press closes the card.
          onClick={closeNow}
        >
          {children}
        </div>
      </PopoverAnchor>
      {open && (
        <PresenceCard
          sender={sender}
          workerName={workerName}
          senderLabel={senderLabel}
          senderStatus={senderStatus}
          autoFocusLink={openedBy === 'keyboard'}
          contentRef={contentRef}
          onArrive={cancelClose}
          onDepart={scheduleClose}
          onClose={closeNow}
        />
      )}
    </Popover>
  );
}

interface PresenceCardContentProps {
  sender: string;
  workerName: string;
  senderLabel: string;
  senderStatus?: AgentPresenceCardProps['senderStatus'];
  /** Give focus to the in-card link on keyboard open; mouse hover does not steal focus. */
  autoFocusLink: boolean;
  contentRef: RefObject<HTMLDivElement | null>;
  /** Pointer entered the card: cancel the pending close timer. */
  onArrive: () => void;
  /** Pointer left / focus left the card: delayed close (slack for moving from avatar to card). */
  onDepart: () => void;
  onClose: () => void;
}

/**
 * Phase chip next to the title: prefer the container phase reported by the Controller; when an old server has no phase field,
 * fall back to the three-state session dot computed by ChatRoom and state in the title that it is "inferred from typing state and latest
 * messages", not passed off as server-reported. When all four data items are missing (see the downgrade below) the card does not render it,
 * to avoid "running" and "server did not report status" contradicting each other on one screen.
 */
function buildHeaderChip(
  status: (WorkerAgentStatusInfo & { phase?: string }) | undefined,
  senderStatus?: AgentPresenceCardProps['senderStatus'],
): { label: string; token: StatusToken; title: string } | null {
  if (status?.phase) {
    return {
      label: status.phase,
      token: PHASE_STATUS_TOKEN[status.phase] ?? 'info',
      title: $t('components.dashboard.sections.chat.agent-presence-card.buildHeaderChip.1'),
    };
  }
  if (senderStatus) {
    return {
      label: SESSION_STATE_ZH[senderStatus],
      token: SESSION_STATE_TOKEN[senderStatus],
      title: $t('components.dashboard.sections.chat.agent-presence-card.buildHeaderChip.2'),
    };
  }
  return null;
}

/**
 * Card content layer: fetches all data itself, requiring no extra props from MessageBubble/ChatRoom.
 * Mounted only when the shell opens the card, so the heartbeat table, task table and project overlay subscriptions here
 * exist only after "the user actually took a look".
 */
function PresenceCard({
  sender,
  workerName,
  senderLabel,
  senderStatus,
  autoFocusLink,
  contentRef,
  onArrive,
  onDepart,
  onClose,
}: PresenceCardContentProps) {
  // Shared 60s clock (same basis as the status dot): durations / "X minutes ago" advance with it,
  // the card starts no timer of its own.
  const now = useSessionTick();
  // The heartbeat status table attributes by MXID; entries from old Controllers have all fields undefined.
  const status = useWorkerAgentStatusMap()[sender];
  const roomId = useRoomMetaStore((s) => s.activeRoomId) ?? undefined;
  const tasks = useTaskStore((s) => s.tasks);
  const confirmations = useHitlInboxStore((s) => s.confirmations);

  // Most recently updated workflow message in this room (TaskStore written by the global /sync). Room-level:
  // the base has no server API to "query tasks by Agent"; only assignedTo on nodes is attributable.
  const roomTask = useMemo(() => {
    if (!roomId) return undefined;
    return selectTaskList(tasks).find((task) => task.roomId === roomId);
  }, [tasks, roomId]);

  // Authoritative project overlay (node name / assignee / node status). queryKey is identical to the relay card and
  // RoomTasksPanel → same room hits the same cache, no extra polling round;
  // runId is not a project (404/409/400) → isProjectMiss stops probing, falls back to the message snapshot.
  const { data: project } = useQuery({
    queryKey: ['chat-workflow-live', String(roomTask?.runId ?? '')],
    queryFn: () => getProjectWorkflow(String(roomTask?.runId), { includeTasks: true }),
    enabled: !!roomTask?.runId,
    retry: false,
    staleTime: 5000,
    refetchInterval: (query) => (isProjectMiss(query.state.error) ? false : 15_000),
  });
  // Overlay resolution goes in the useMemo below: workflowLiveFromProject returns a new object every time,
  // leaving it outside would recompute downstream memos every render (exhaustive-deps flags it too).

  // Pending-confirmation tools: only those "caused by this Agent" (the event sender is it, or
  // triggeredBy names it); others' pending confirmations must not appear on its card.
  const pendingToolName = useMemo(() => {
    if (!roomId) return null;
    const mine = selectConfirmationList(confirmations).find(
      (item) => item.roomId === roomId && (item.sender === sender || assignedToMatches(item.triggeredBy, workerName)),
    );
    return mine?.toolName ?? null;
  }, [confirmations, roomId, sender, workerName]);

  const enriched = useMemo(() => {
    const live = project ? workflowLiveFromProject(project) : null;
    const steps = live && live.steps.length > 0 ? live.steps : (roomTask?.steps ?? []);
    const owned = pickAgentNode(steps, workerName);
    if (owned) return { node: owned, projectId: live?.projectId };
    // If it cannot be attributed, honestly give room-level and let buildPresenceRows attach the "room-level" badge.
    const roomNode: PresenceNode | null = roomTask
      ? { scope: 'room', title: roomTask.title, status: roomTask.status }
      : null;
    return { node: roomNode, projectId: live?.projectId };
  }, [project, roomTask, workerName]);

  const rows = useMemo(
    () => buildPresenceRows({ status, node: enriched.node, pendingToolName, now }),
    [status, enriched.node, pendingToolName, now],
  );

  // One direct link: the project_id recognized by the project overlay is most trustworthy, then the room task's
  // runId (a project workflow card's runId is the project id; when workerflow's run-xxxx is not recognized,
  // the task board ignores the unknown selection per isStaleProjectSelection, landing on "open board").
  const projectTarget = enriched.projectId ?? roomTask?.runId;
  const boardHash = projectTarget ? tasksHash(projectTarget) : null;

  const chip = rows.length > 0 ? buildHeaderChip(status, senderStatus) : null;

  return (
    <PopoverContent
      ref={contentRef}
      side="right"
      align="start"
      sideOffset={8}
      collisionPadding={12}
      onMouseEnter={onArrive}
      onMouseLeave={onDepart}
      onBlur={onDepart}
      // Giving focus to the in-card link is decided by autoFocusLink (see CardProps); do not let Radix
      // steal focus on hover opens: that would make focus jump on every message mouse hover.
      onOpenAutoFocus={(event) => event.preventDefault()}
      className="w-72 max-w-[85vw] p-3"
      data-presence-card={workerName}
    >
      <div className="flex items-center gap-1.5">
        <Bot className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold" title={workerName}>
          {senderLabel}
        </p>
        {chip && (
          <Badge variant="outline" className={statusBadgeClass(chip.token)} title={chip.title}>
            {chip.label}
          </Badge>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          {$t('components.dashboard.sections.chat.agent-presence-card.PresenceCard.1')}
        </p>
      ) : (
        <>
          <dl className="mt-2 space-y-1.5">
            {rows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-xs text-muted-foreground">{row.label}</dt>
                <dd className="flex min-w-0 items-baseline justify-end gap-1.5">
                  <span className="min-w-0 truncate text-sm" title={row.value}>
                    {row.value}
                  </span>
                  {row.badge && (
                    <Badge variant="outline" className={statusBadgeClass(row.token ?? 'info')}>
                      {row.badge}
                    </Badge>
                  )}
                  {row.scopeBadge && (
                    <Badge variant="outline" className={statusBadgeClass('info')} title={row.scopeBadge.title}>
                      {row.scopeBadge.label}
                    </Badge>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {boardHash && (
            <a
              href={boardHash}
              onClick={(event) => {
                // Single navigation path convention (same basis as mobile-quick-bar / header):
                // only write the hash and leave the rest to use-active-section's hashchange parsing;
                // the card never calls setActiveSection itself. href is still kept so right-click copy link
                // and disabled JS point to the same destination.
                event.preventDefault();
                window.location.hash = boardHash;
                onClose();
              }}
              autoFocus={autoFocusLink}
              className="mt-2.5 inline-flex items-center gap-1.5 self-start rounded-md border border-border/60 px-2 py-1 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{$t('components.dashboard.sections.chat.agent-presence-card.PresenceCard.2')}</span>
            </a>
          )}
        </>
      )}
    </PopoverContent>
  );
}
