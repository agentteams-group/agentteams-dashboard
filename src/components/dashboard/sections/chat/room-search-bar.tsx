'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useMatrixRoomSearch } from '@/hooks/use-matrix';
import { formatDate, formatTime, shortUserId, type MemberMap } from '@/components/dashboard/sections/chat/format';
import type { MatrixEvent } from '@/lib/matrix-api';
import { highlightSnippet, searchableBody, searchInLoadedMessages, type RoomSearchHit } from '@/lib/matrix-search';
import { $t } from '@/lib/i18n';

/** Max pages to page back when a hit isn't in the loaded window (50 per page). */
const MAX_EARLIER_PAGES = 8;
/** Throttle for search-as-you-type: no upstream call while input continues within 300ms. */
const DEBOUNCE_MS = 300;

interface RoomSearchBarProps {
  roomId: string;
  /** Raw events currently loaded: the match scope when the server lacks full-text search. */
  loadedEvents: MatrixEvent[];
  /** MXID → member display name; hit rows show "who said it". */
  memberMap?: MemberMap;
  /** Locate a message; returns true if found in the current timeline and scrolled to. */
  onReveal: (_eventId: string) => boolean;
  /** Load one earlier page; new events are in the cache on return. */
  onLoadEarlier: () => Promise<unknown>;
  /**
   * Prefilled search term: after the command palette hits a cross-room message and deep-links with `?q=`,
   * the search bar must have the term ready. Initial value only; external changes aren't chased.
   */
  initialTerm?: string;
  onClose: () => void;
}

/** One-line summary of a hit row: sender + time + snippet with <mark>. */
function HitRow({
  hit,
  term,
  memberMap,
  active,
  onSelect,
}: {
  hit: RoomSearchHit;
  term: string;
  memberMap?: MemberMap;
  active: boolean;
  onSelect: () => void;
}) {
  const body = searchableBody(hit.event);
  const snippet = highlightSnippet(body, term);
  const sender = memberMap?.[hit.event.sender] || shortUserId(hit.event.sender);
  const ts = hit.event.origin_server_ts ?? 0;

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? 'true' : undefined}
        className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
          active ? 'bg-status-info/15 text-status-info' : 'hover:bg-muted text-card-foreground'
        }`}
      >
        <span className="flex items-center gap-2">
          <span className="font-medium shrink-0">{sender}</span>
          <span className="text-muted-foreground shrink-0 tabular-nums">
            {formatDate(ts)} {formatTime(ts)}
          </span>
        </span>
        <span className="block truncate text-muted-foreground">
          {snippet ? (
            <>
              {snippet.before}
              <mark className="bg-status-info/25 text-status-info rounded-sm px-0.5">{snippet.match}</mark>
              {snippet.after}
            </>
          ) : (
            body || $t('components.dashboard.sections.chat.room-search-bar.HitRow.1')
          )}
        </span>
      </button>
    </li>
  );
}

/**
 * Room content search bar (plan v3 B-1): opened with Ctrl/⌘+F; hit count, prev/next, click to locate.
 *
 * Why the local fallback path: full-text search depends on the homeserver enabling message indexing (Synapse's
 * `search_indexing_enabled`, which operators can turn off). When off, upstream returns an error rather than empty results;
 * rendering it as "0 hits" would make users think the room has no such sentence. So the two cases are distinguished,
 * and when falling back to matching loaded messages, "covers loaded messages only" is stated explicitly, not silently.
 */
export function RoomSearchBar({
  roomId,
  loadedEvents,
  memberMap,
  onReveal,
  onLoadEarlier,
  initialTerm,
  onClose,
}: RoomSearchBarProps) {
  // The prefill goes straight into initial state (incl. debounced): chasing it via an effect would rerun the 300ms debounce
  // on mount, delaying the first search of a deep link and possibly overwriting input the user already changed.
  const [term, setTerm] = useState(initialTerm ?? '');
  const [debounced, setDebounced] = useState(initialTerm ?? '');
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchingEarlier, setSearchingEarlier] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(term), DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [term]);

  const search = useMatrixRoomSearch(roomId, debounced, { enabled: debounced.trim().length >= 2 });
  const result = search.data;
  const unsupported = result?.unsupported === true || search.isError;

  const hits = useMemo<RoomSearchHit[]>(() => {
    if (debounced.trim().length < 2) return [];
    if (unsupported) return searchInLoadedMessages(loadedEvents, debounced);
    return result?.hits ?? [];
  }, [debounced, unsupported, result, loadedEvents]);

  // A new search round returns to the first hit, matching in-browser find muscle memory.
  useEffect(() => {
    setActiveIndex(0);
  }, [debounced]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    // On deep-link prefill put the caret at the end of the word: the user wants to edit it, not overwrite it.
    const len = input.value.length;
    input.setSelectionRange(len, len);
    // Only at mount: depending on term would bounce the caret to the end on every keystroke.
  }, []);

  /**
   * Locate a hit. Within the loaded window scroll right to it; otherwise page back and keep looking,
   * and if still not found at the page limit, tell the user "this is in older history not loaded in the current window".
   */
  const reveal = useCallback(
    async (hit: RoomSearchHit) => {
      if (onReveal(hit.event.event_id)) return;
      setSearchingEarlier(true);
      try {
        for (let page = 0; page < MAX_EARLIER_PAGES; page += 1) {
          if (!onReveal(hit.event.event_id)) {
            await onLoadEarlier();
          } else {
            return;
          }
        }
      } finally {
        setSearchingEarlier(false);
      }
    },
    [onReveal, onLoadEarlier],
  );

  const step = useCallback(
    (delta: number) => {
      if (hits.length === 0) return;
      const next = (activeIndex + delta + hits.length) % hits.length;
      setActiveIndex(next);
      void reveal(hits[next]);
    },
    [activeIndex, hits, reveal],
  );

  // Jump to the first hit whenever the result set changes: the user should see the hit, not the list.
  const firstHit = hits[0];
  const jumpedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!firstHit || jumpedFor.current === `${debounced}:${firstHit.event.event_id}`) return;
    jumpedFor.current = `${debounced}:${firstHit.event.event_id}`;
    void reveal(firstHit);
  }, [firstHit, debounced, reveal]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // Up/down keys step through hits, not move the caret — a single-line input has no lines to move.
      event.preventDefault();
      step(event.key === 'ArrowDown' ? 1 : -1);
    }
  };

  const total = result?.totalHits;
  const countLabel =
    hits.length === 0
      ? debounced.trim().length >= 2
        ? $t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.1')
        : ''
      : `${activeIndex + 1}/${hits.length}${total && total > hits.length ? $t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.2', total) : ''}`;

  return (
    <div
      role="search"
      aria-label={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.3')}
      className="shrink-0 border-b border-border bg-card px-3 py-2 space-y-1.5"
    >
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.4')}
            aria-label={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.5')}
            className="h-8 pl-8 pr-2 text-sm"
          />
        </div>
        {search.isFetching && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground shrink-0" />}
        {countLabel && <span className="text-xs tabular-nums text-muted-foreground shrink-0">{countLabel}</span>}
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0 shrink-0"
          onClick={() => step(-1)}
          disabled={hits.length === 0}
          aria-label={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.6')}
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0 shrink-0"
          onClick={() => step(1)}
          disabled={hits.length === 0}
          aria-label={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.7')}
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </Button>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0" onClick={onClose} aria-label={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.8')}>
          <X className="w-3.5 h-3.5" />
        </Button>
      </div>

      {unsupported && (
        <p className="text-xs text-status-waiting">
          {$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.10', result?.reason ? $t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.9', result.reason) : '')}
        </p>
      )}
      {searchingEarlier && (
        <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.11')}</p>
      )}
      {hits.length > 0 && (
        <ul className="max-h-56 overflow-y-auto space-y-0.5" aria-label={$t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.12')}>
          {hits.slice(0, 50).map((hit) => (
            <HitRow
              key={hit.event.event_id}
              hit={hit}
              term={debounced}
              memberMap={memberMap}
              active={hit.event.event_id === hits[activeIndex]?.event.event_id}
              onSelect={() => {
                const idx = hits.findIndex((h) => h.event.event_id === hit.event.event_id);
                if (idx >= 0) setActiveIndex(idx);
                void reveal(hit);
              }}
            />
          ))}
        </ul>
      )}
      {hits.length === 0 && debounced.trim().length >= 2 && !search.isFetching && (
        <p className="text-xs text-muted-foreground">
          {unsupported ? $t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.13') : $t('components.dashboard.sections.chat.room-search-bar.RoomSearchBar.14')}
        </p>
      )}
    </div>
  );
}
