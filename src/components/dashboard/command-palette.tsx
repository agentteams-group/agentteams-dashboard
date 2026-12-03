'use client';

import { useMemo, useState, useEffect, useRef, type RefObject } from 'react';
import { ArrowRight, AlertTriangle } from 'lucide-react';
import type { WorkerResponse, TeamResponse, ManagerResponse, HumanResponse } from '@/lib/agentteams-api';
import { isNavItemVisible, navItems, type DeploymentMode } from './nav-items';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSkills } from '@/hooks/use-skill-center';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';
import { mergeMainTaskIndex, useTaskIndex } from '@/hooks/use-projects';
import { isComposing } from '@/lib/desktop-interactions';
import { workspaceMenus, workspaceMenuFor } from './workspace-navigation';
import { useRoomMetaStore, useMatrixMessageSearch } from '@/hooks/use-matrix';
import { useMergedTaskBoard } from '@/hooks/use-task-board';
import { useAuditEvents } from '@/hooks/use-audit-events';
import { readDrafts } from './sections/loops-section';
import { shortUserId } from './sections/chat/format';
import { highlightSnippet, searchableBody } from '@/lib/matrix-search';
import { auditHash, hashForSection, loopHash, platformAssistantSettingsHash, roomHash, tasksHash } from '@/lib/nav-hash';
import { $t, getLocale } from '@/lib/i18n';

export interface SearchResult {
  entity:
    | 'task'
    | 'project'
    | 'loop'
    | 'skill'
    | 'tool'
    | 'worker'
    | 'team'
    | 'manager'
    | 'human'
    | 'room'
    | 'message'
    /**
     * Status row for cross-room message search (capability missing / request failed). Not a hit; the panel renders it as plain text,
     * not clickable: mixing "can't search" with "nothing found" in one result class is exactly what B-1 guards against.
     */
    | 'message-notice'
    | 'audit-event'
    | 'section';
  name: string;
  subtitle: string;
  phase: string;
  section: string;
  /** Set for room hits: the palette deep-links straight into the room. */
  roomId?: string;
  /**
   * Parameterized layered deep link (with leading '#'). Finer than `section`: tasks/projects select
   * their project, loops select that loop, audit events switch the entity type filter.
   * Navigation still only writes the hash, parsed by `use-active-section`'s hashchange (same convention as C-1).
   */
  hash?: string;
}

const ENTITY_LABELS = {
  get task() { return $t('components.dashboard.command-palette.ENTITY_LABELS.1'); },
  get project() { return $t('components.dashboard.command-palette.ENTITY_LABELS.2'); },
  get loop() { return $t('components.dashboard.command-palette.ENTITY_LABELS.3'); },
  get skill() { return $t('components.dashboard.command-palette.ENTITY_LABELS.4'); },
  get tool() { return $t('components.dashboard.command-palette.ENTITY_LABELS.5'); },
  worker: 'Agent',
  get team() { return $t('components.dashboard.command-palette.ENTITY_LABELS.6'); },
  manager: 'Agent',
  get human() { return $t('components.dashboard.command-palette.ENTITY_LABELS.7'); },
  get room() { return $t('components.dashboard.command-palette.ENTITY_LABELS.8'); },
  get message() { return $t('components.dashboard.command-palette.ENTITY_LABELS.9'); },
  get 'message-notice'() { return $t('components.dashboard.command-palette.ENTITY_LABELS.10'); },
  get 'audit-event'() { return $t('components.dashboard.command-palette.ENTITY_LABELS.11'); },
  get section() { return $t('components.dashboard.command-palette.ENTITY_LABELS.12'); },
} as const;

/** At equal match score, show pages before resources. */
const PALETTE_ORDER = [
  'section',
  'task',
  'project',
  'skill',
  'tool',
  'loop',
  'worker',
  'team',
  'manager',
  'human',
  'room',
  'message',
  'message-notice',
  'audit-event',
] as const;

const sectionItems = Array.from(new Map([...workspaceMenus, ...navItems].map(item => [item.id, item])).values());
const shortcutSections = workspaceMenus.flatMap(menu =>
  menu.id === 'workbench' ? menu.sections : ['overview', 'chat', 'my-teams'].includes(menu.id) ? [menu.id] : []
);

function resourceSearchHash(section: 'skills' | 'tools', name: string) {
  return `#${hashForSection(section)}?q=${encodeURIComponent(name)}`;
}

/**
 * Status row for message search (unsupported by server / request failed).
 *
 * Borrows the SearchResult shell only to go through the same render and truncation path; `entity` is
 * `message-notice`, which the panel renders as button-less explanatory text, excluded from keyboard indexing.
 */
function messageNotice(text: string): SearchResult {
  return { entity: 'message-notice', name: text, subtitle: '', phase: '', section: 'chat' };
}

export function useGlobalSearch(
  query: string,
  workers?: WorkerResponse[],
  teams?: TeamResponse[],
  managers?: ManagerResponse[],
  humans?: HumanResponse[],
  options: { enabled?: boolean; mode?: DeploymentMode | null } = {}
): SearchResult[] {
  const roomMeta = useRoomMetaStore((s) => s.meta);
  const userLevel = useAgentTeamsStore(state => state.userLevel);
  const taskBoardVisible = useAgentTeamsStore(state => state.taskBoardVisible);
  const q = query.toLowerCase().trim();
  const mode = options.mode;
  const sections = useMemo(() => sectionItems.flatMap(item => {
    const nav = navItems.find(nav => nav.id === item.id);
    if (nav && !isNavItemVisible(nav, mode, taskBoardVisible, userLevel)) return [];
    const group = workspaceMenuFor(item.id)?.label ?? $t('components.dashboard.command-palette.useGlobalSearch.1');
    return [{
      entity: 'section' as const,
      name: item.id === 'chat' ? $t('components.dashboard.command-palette.useGlobalSearch.2') : item.label,
      subtitle: group,
      phase: group,
      section: item.id,
    }];
  }), [mode, taskBoardVisible, userLevel]);
  // Four new entity types (plan v3 C-2): fetched only while the panel is open, with polling off —
  // the top bar shouldn't keep an 8s/15s background fetch just for search (board and audit pages fetch their own
  // with the same queryKey; the panel just peeks at the cache early).
  const enabled = options.enabled !== false && q.length > 0;
  const board = useMergedTaskBoard({ enabled, refetchInterval: false });
  const taskIndex = useTaskIndex({ enabled: enabled && taskBoardVisible, refetchInterval: false });
  const skills = useSkills(query.trim() || undefined, null, 1, 5, { enabled });
  const tools = useMcpServers({ enabled });
  const audit = useAuditEvents({ limit: 100 }, { enabled, refetchInterval: false });
  // Cross-room messages (extension of plan v3 B-1): hit /search only while the panel is open and the term is long enough (length gate in the hook).
  const messages = useMatrixMessageSearch(query, { enabled });
  // Loops exist only in local drafts (no server-side loop list before publishing); re-read once per panel open.
  const loopDrafts = useMemo(() => (enabled ? readDrafts() : []), [enabled]);

  return useMemo(() => {
    if (!q) return sections.filter(hit => shortcutSections.includes(hit.section));

    const results: SearchResult[] = [];

    sections.forEach(hit => {
      if (hit.name.toLowerCase().includes(q)
        || workspaceMenus.some(menu => menu.id === hit.section && menu.label.toLowerCase().includes(q))
        || (hit.section === 'chat' && $t('components.dashboard.command-palette.useGlobalSearch.3').includes(q))
        || (hit.section === 'skills' && $t('components.dashboard.command-palette.useGlobalSearch.4').includes(q))
        || (hit.section === 'tools' && $t('components.dashboard.command-palette.useGlobalSearch.5').includes(q))) results.push(hit);
    });

    for (const skill of skills.data?.skills ?? []) {
      results.push({ entity: 'skill', name: skill.name, subtitle: skill.description, phase: '', section: 'skills', hash: resourceSearchHash('skills', skill.name) });
    }

    for (const tool of tools.data ?? []) {
      if (tool.name.toLowerCase().includes(q) || tool.description?.toLowerCase().includes(q)) {
        results.push({ entity: 'tool', name: tool.name, subtitle: tool.description ?? '', phase: '', section: 'tools', hash: resourceSearchHash('tools', tool.name) });
      }
    }

    // Matrix rooms already known to the global sync loop (room meta is
    // populated by useGlobalMatrixSync regardless of the active section).
    Object.entries(roomMeta).forEach(([roomId, meta]) => {
      const name = meta.roomName || roomId;
      if (name.toLowerCase().includes(q)) {
        results.push({
          entity: 'room',
          name,
          subtitle: meta.lastMessagePreview || roomId,
          phase: meta.unreadCount ? $t('components.dashboard.command-palette.useGlobalSearch.6', meta.unreadCount) : $t('components.dashboard.command-palette.useGlobalSearch.7'),
          section: 'chat',
          roomId,
        });
      }
    });

    // Cross-room messages (B-1 extension): title is the matched body snippet, subtitle includes the room name.
    // Room name is obtained as for the `room` entity above (roomMeta.roomName), falling back to room_id.
    const term = query.trim();
    (messages.data?.hits ?? []).forEach((hit) => {
      // Events returned by /search carry room_id; without it the conversation can't be located, so rather omit the result.
      const roomId = hit.event.room_id;
      if (!roomId) return;
      const body = searchableBody(hit.event);
      if (!body) return;
      const snippet = highlightSnippet(body, term);
      const meta = roomMeta[roomId];
      results.push({
        entity: 'message',
        name: snippet ? `${snippet.before}${snippet.match}${snippet.after}` : body,
        subtitle: `${meta?.roomName || roomId} · ${shortUserId(hit.event.sender)}`,
        phase: $t('components.dashboard.command-palette.useGlobalSearch.8'),
        section: 'chat',
        roomId,
        // Deep link to that conversation with the term (D): the chat side opens the search bar prefilled when it reads q.
        hash: `${roomHash(roomId)}?q=${encodeURIComponent(term)}`,
      });
    });

    // Degradation must be visible (B-1 hard requirement): if the server has no full-text index or the request failed,
    // state "can't search" explicitly — never render it as just "no matching messages".
    if (messages.data?.unsupported === true) {
      results.push(messageNotice($t('components.dashboard.command-palette.useGlobalSearch.10', messages.data.reason ? $t('components.dashboard.command-palette.useGlobalSearch.9', messages.data.reason) : '')));
    } else if (messages.isError) {
      results.push(messageNotice($t('components.dashboard.command-palette.useGlobalSearch.11')));
    }

    const indexedTasks = taskBoardVisible ? mergeMainTaskIndex(board.tasks, taskIndex.data?.tasks ?? []) : [];
    indexedTasks.forEach((t) => {
      if (
        t.title.toLowerCase().includes(q) ||
        t.runId.toLowerCase().includes(q) ||
        (t.assignedTo ?? '').toLowerCase().includes(q)
      ) {
        results.push({
          entity: 'task',
          name: t.title,
          subtitle: $t('components.dashboard.command-palette.useGlobalSearch.13', t.runId, t.assignedTo || $t('components.dashboard.command-palette.useGlobalSearch.12')),
          phase: t.status,
          section: 'tasks',
          hash: `${tasksHash()}?${new URLSearchParams({ task: t.runId, ...(t.teamId ? { team: t.teamId } : {}) })}`,
        });
      }
    });

    // Projects (C-2)
    (taskBoardVisible ? board.projects : []).forEach((p) => {
      if (p.name.toLowerCase().includes(q) || p.runId.toLowerCase().includes(q)) {
        results.push({
          entity: 'project',
          name: p.name,
          subtitle: `${p.runId}${p.leader ? $t('components.dashboard.command-palette.useGlobalSearch.14', p.leader) : ''}`,
          phase: p.status,
          section: 'tasks',
          hash: tasksHash(p.runId),
        });
      }
    });

    // Loop drafts (C-2)
    loopDrafts.forEach((draft) => {
      if (
        draft.name.toLowerCase().includes(q) ||
        (draft.definition.description ?? '').toLowerCase().includes(q)
      ) {
        const status = draft.definition.status;
        results.push({
          entity: 'loop',
          name: draft.name,
          subtitle: $t('components.dashboard.command-palette.useGlobalSearch.15', draft.definition.nodes.length, draft.id),
          phase: status === 'published' ? $t('components.dashboard.command-palette.useGlobalSearch.16') : status === 'archived' ? $t('components.dashboard.command-palette.useGlobalSearch.17') : $t('components.dashboard.command-palette.useGlobalSearch.18'),
          section: 'loops',
          hash: loopHash(draft.id),
        });
      }
    });

    // Audit events (C-2): on hit, switch the audit page's entity type filter to that type (existing filter dimension).
    (audit.data?.events ?? []).forEach((event) => {
      if (
        event.entity_name.toLowerCase().includes(q) ||
        event.action.toLowerCase().includes(q) ||
        (event.actor ?? '').toLowerCase().includes(q)
      ) {
        results.push({
          entity: 'audit-event',
          name: `${event.action} · ${event.entity_name}`,
          subtitle: `${event.actor ?? $t('components.dashboard.command-palette.useGlobalSearch.19')} · ${new Date(event.timestamp).toLocaleString(getLocale(), { hour12: false })}`,
          phase: event.severity === 'error' ? $t('components.dashboard.command-palette.useGlobalSearch.20') : event.severity === 'warning' ? $t('components.dashboard.command-palette.useGlobalSearch.21') : $t('components.dashboard.command-palette.useGlobalSearch.22'),
          section: 'audit',
          hash: auditHash(event.entity_type),
        });
      }
    });

    // Search workers
    workers?.forEach((w) => {
      if (
        w.name.toLowerCase().includes(q) ||
        (w.model || '').toLowerCase().includes(q) ||
        (w.runtime || '').toLowerCase().includes(q) ||
        (w.team || '').toLowerCase().includes(q)
      ) {
        results.push({
          entity: 'worker',
          name: w.name,
          subtitle: `${w.runtime} · ${w.model || $t('components.dashboard.command-palette.useGlobalSearch.23')}`,
          phase: w.phase,
          section: 'workers',
          hash: `#${hashForSection('workers')}?agent=${encodeURIComponent(w.name)}`,
        });
      }
    });

    // Search teams
    teams?.forEach((t) => {
      if (
        t.name.toLowerCase().includes(q) ||
        t.teamName?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q)
      ) {
        results.push({
          entity: 'team',
          name: t.teamName || t.name,
          subtitle: `${t.readyWorkers}/${t.totalWorkers} Workers · ${t.leaderName}`,
          phase: t.phase,
          section: 'teams',
          hash: `#${hashForSection('teams')}?team=${encodeURIComponent(t.name)}`,
        });
      }
    });

    // Search managers
    (userLevel >= 3 ? managers : [])?.forEach((m) => {
      if (
        m.name.toLowerCase().includes(q) ||
        (m.name === 'default' && $t('components.dashboard.command-palette.useGlobalSearch.24').includes(q)) ||
        m.model?.toLowerCase().includes(q) ||
        m.runtime?.toLowerCase().includes(q)
      ) {
        results.push({
          entity: 'manager',
          name: m.name === 'default' ? $t('components.dashboard.command-palette.useGlobalSearch.25') : m.name,
          subtitle: `${m.runtime || '-'} · ${m.model || '-'}`,
          phase: m.phase,
          section: 'platform-assistant-settings',
          hash: platformAssistantSettingsHash(m.name),
        });
      }
    });

    // Search humans
    (userLevel >= 3 ? humans : [])?.forEach((h) => {
      if (
        h.name.toLowerCase().includes(q) ||
        h.displayName?.toLowerCase().includes(q) ||
        h.email?.toLowerCase().includes(q) ||
        h.matrixUserID?.toLowerCase().includes(q)
      ) {
        results.push({
          entity: 'human',
          name: h.displayName || h.name,
          subtitle: h.email || h.matrixUserID || h.name,
          phase: h.phase,
          section: 'humans',
        });
      }
    });

    // Sort: exact name matches first, then by panel group order
    const orderIndex = new Map<string, number>(PALETTE_ORDER.map((e, i) => [e, i]));
    results.sort((a, b) => {
      const aExact = a.name.toLowerCase() === q ? 0 : 1;
      const bExact = b.name.toLowerCase() === q ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return (orderIndex.get(a.entity) ?? 99) - (orderIndex.get(b.entity) ?? 99);
    });

    // At most 5 per type, then truncate the total: with four more data sources, a screenful of tasks would completely
    // push out rooms and pages (the plan intended "tasks are findable", not "only tasks are findable").
    const perType = new Map<string, number>();
    const capped = results.filter((r) => {
      const seen = perType.get(r.entity) ?? 0;
      if (seen >= 5) return false;
      perType.set(r.entity, seen + 1);
      return true;
    });
    return capped.slice(0, 24);
  }, [query, q, sections, taskBoardVisible, userLevel, workers, teams, managers, humans, roomMeta, board.tasks, board.projects, taskIndex.data, skills.data, tools.data, audit.data, loopDrafts, messages.data, messages.isError]);
}

export function CommandPalette({ results, onSelect, onClose, inputRef, query = '', loading = false }: {
  results: SearchResult[];
  onSelect: (_result: SearchResult) => void;
  onClose: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  query?: string;
  loading?: boolean;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [keyboardSelection, setKeyboardSelection] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const selectable = useMemo(() => results.filter(result => result.entity !== 'message-notice'), [results]);
  const activeIndex = Math.min(selectedIdx, Math.max(0, selectable.length - 1));
  const notices = results.filter(result => result.entity === 'message-notice');

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || isComposing() || (inputRef && document.activeElement !== inputRef.current)) return;
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (!selectable.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setKeyboardSelection(true);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setSelectedIdx((activeIndex + step + selectable.length) % selectable.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        onSelect(selectable[activeIndex]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, inputRef, onClose, onSelect, selectable]);

  useEffect(() => {
    if (!keyboardSelection) return;
    listRef.current?.querySelector<HTMLElement>(`[data-search-index="${activeIndex}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, keyboardSelection]);

  return (
    <div ref={listRef} role="region" aria-label={query ? $t('components.dashboard.command-palette.CommandPalette.1') : $t('components.dashboard.command-palette.CommandPalette.2')}
      className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-[min(24rem,60dvh)] overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl custom-scrollbar">
      {!results.length && <p role="status" className="px-3 py-3 text-sm text-muted-foreground">{loading ? $t('components.dashboard.command-palette.CommandPalette.3') : $t('components.dashboard.command-palette.CommandPalette.4')}</p>}
      {selectable.map((result, index) => (
        <button
          key={`${result.entity}-${index}-${result.name}`}
          type="button"
          aria-label={result.entity === 'section' || result.entity === 'message' ? undefined : `${result.name} ${ENTITY_LABELS[result.entity]}`}
          data-search-index={index}
          data-highlighted={(!!query || keyboardSelection) && index === activeIndex}
          className="flex min-h-9 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent data-[highlighted=true]:bg-accent"
          onClick={() => onSelect(result)}
          onMouseDown={event => event.preventDefault()}
          onMouseEnter={() => setSelectedIdx(index)}
        >
          <span className="min-w-0">
            <span title={result.name} className="block truncate">{result.name}</span>
            {result.entity === 'message' && <span className="block truncate text-xs text-muted-foreground">{result.subtitle}</span>}
          </span>
          {result.entity === 'section'
            ? <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            : <span className="shrink-0 text-xs text-muted-foreground">{ENTITY_LABELS[result.entity]}</span>}
        </button>
      ))}
      {notices.map(result => <p key={result.name} role="status" className="flex items-start gap-2 px-3 py-2 text-xs text-status-waiting">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>{result.name}</span>
      </p>)}
    </div>
  );
}
