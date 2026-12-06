'use client';


import { NativeSelect } from '@/components/ui/native-select';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ChevronRight,
  Download,
  FolderOpen,
  FolderPlus,
  Grid2X2,
  List,
  Loader2,
  RefreshCw,
  Search,
  Trash,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  FILE_SORT_STORAGE_KEY,
  FILES_VIEW_STORAGE_KEY,
  clearSelection,
  clickSelection,
  collectTreeEntries,
  columnsFor,
  effectiveLayoutMode,
  entryRowPath,
  filesErrorText,
  flattenTree,
  fmtBytes,
  formatQuotaValue,
  isEditableText,
  isPageBlankClickTarget,
  isTreeNavKey,
  loadedChildCount,
  makeUploadItems,
  markUploadStatus,
  nextFileSort,
  panesFor,
  parentDir,
  parseFileSort,
  parseFilesView,
  quotaPercent,
  resolveTargetDir,
  rowClickIntent,
  selectAllState,
  selectedSummary,
  serializeFileSort,
  sortFileEntries,
  sortTreeLevels,
  startableIds,
  retryUpload,
  treeKeyNav,
  uploadProgress,
  withDirPaths,
  type FileSort,
  type FilesView,
  type SelectionSet,
  type TreeRow,
  type UploadItem,
} from '@/lib/files-model';
import {
  FILES_GC_MS,
  FILES_STALE_MS,
  MIN_REFETCH_GAP_MS,
  SEARCH_STALE_MS,
  TRASH_STALE_MS,
  VISIBLE_REFRESH_AFTER_MS,
  filesQueryKeys,
  mergeOptimisticRename,
  pruneSelection,
  queryKeysForWrite,
  shouldBackgroundRefresh,
  type FilesWriteKind,
} from '@/lib/files-refresh';
import {
  humanFilesApi,
  type HumanFileEntry,
  type HumanFileListResponse,
  type HumanTrashEntry,
} from '@/lib/human-files-api';
import {
  SEARCH_DEBOUNCE_MS,
  SEARCH_FETCH_LIMIT,
  parseSearchQuery,
  rankSearchResults,
  resultRelPath,
  searchEntriesFromRecursive,
  searchEntryName,
  searchPageState,
} from '@/lib/files-search';
import { saveBlob } from '@/lib/human-files-api';
import { ApiError } from '@/lib/api-error';
import { FileDropTarget } from './files/file-drop-target';
import {
  DeleteConfirmDialog,
  MoveDialog,
  NewFolderDialog,
  QuotaDialog,
  RenameDialog,
  TextEditorDialog,
  type FileOpTarget,
} from './files/files-dialogs';
import { FileDetailCard, DetailPlaceholder } from './files/file-detail';
import { FileSearchResults, type SearchRowActions } from './files/file-search-results';
import { GridView, ListView, TreeView, type EntryActions } from './files/file-views';
import { TrashDialog } from './files/trash-dialog';
import { UploadQueuePanel } from './files/upload-panel';
import { FilesBrowserPanel } from './chat/views/worker-files-panel';
import { $t } from '@/lib/i18n';

const ROOT_LABEL = $t('components.dashboard.sections.files-section.ROOT_LABEL.1');

function readStorage(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    /* Ignore privacy mode / quota failures */
  }
}

/** sessionUser → human name (Matrix localpart). */
function humanNameFromSession(user: string | null): string {
  if (!user) return '';
  const local = user.startsWith('@') ? user.slice(1).split(':')[0] : user;
  return local.split('@')[0] ?? local;
}

function statusOf(err: unknown): '' | '404' | 'err' {
  if (err instanceof ApiError) {
    if (err.status === 404 || err.status === 403) return '404';
    return 'err';
  }
  return err ? 'err' : '';
}

function entryToTarget(entry: HumanFileEntry, dirPath: string): FileOpTarget {
  return {
    path: entryRowPath(entry, dirPath),
    name: entry.name,
    isDir: entry.type === 'directory',
    size: entry.size,
  };
}

export interface FilesSectionProps {
  /** For tests/deep links only: skip the person picker. */
  initialHuman?: string;
}

export function FilesSection(props: FilesSectionProps = {}) {
  const teamsQuery = useTeams();
  const teams = teamsQuery.data ?? [];
  const [showTeamFiles, setShowTeamFiles] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState('');
  const team = teams.find((entry) => entry.name === selectedTeam) ?? teams[0];

  return (
    <div className="space-y-4">
      <div role="group" aria-label={$t('components.dashboard.sections.files-section.FilesSection.1')} className="inline-flex gap-1 rounded-lg bg-muted p-1">
        <Button variant={showTeamFiles ? 'ghost' : 'secondary'} size="sm" aria-pressed={!showTeamFiles} onClick={() => setShowTeamFiles(false)}>
          {$t('components.dashboard.sections.files-section.FilesSection.2')}
        </Button>
        <Button variant={showTeamFiles ? 'secondary' : 'ghost'} size="sm" aria-pressed={showTeamFiles} onClick={() => setShowTeamFiles(true)}>
          {$t('components.dashboard.sections.files-section.FilesSection.3')}
        </Button>
      </div>
      <div hidden={showTeamFiles}>
        <PersonalFilesSection {...props} active={!showTeamFiles} />
      </div>
      {showTeamFiles && (team ? (
        <div className="space-y-3">
          <Select value={team.name} onValueChange={setSelectedTeam}>
            <SelectTrigger aria-label={$t('components.dashboard.sections.files-section.FilesSection.4')} className="w-64 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {teams.map((entry) => (
                <SelectItem key={entry.name} value={entry.name}>{entry.teamName || entry.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="h-[min(65vh,44rem)] min-h-96">
            <FilesBrowserPanel key={team.name} scope={{ team: team.name }} readOnly />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" role="status">
          {teamsQuery.isPending ? $t('components.dashboard.sections.files-section.FilesSection.5') : teamsQuery.isError ? $t('components.dashboard.sections.files-section.FilesSection.6') : $t('components.dashboard.sections.files-section.FilesSection.7')}
        </p>
      ))}
    </div>
  );
}

function PersonalFilesSection({ initialHuman, active }: FilesSectionProps & { active: boolean }) {
  const queryClient = useQueryClient();
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const sessionUser = useAgentTeamsStore((s) => s.sessionUser);
  const matrixUserId = useMatrixStore(s => s.userId);
  const { data: humans } = useHumans();
  const canAdmin = userLevel >= 3;

  const [humanName, setHumanName] = useState(initialHuman ?? '');
  useEffect(() => {
    if (initialHuman) return;
    if (canAdmin) {
      if (humans && humans.length > 0 && !humans.some((h) => h.name === humanName)) {
        setHumanName(humans.find(h => matrixUserId && h.matrixUserID === matrixUserId)?.name ?? humans.find(h => h.name === humanNameFromSession(sessionUser))?.name ?? humans[0].name);
      }
      return;
    }
    const fallback = humanNameFromSession(sessionUser);
    if (fallback && fallback !== humanName) setHumanName(fallback);
  }, [canAdmin, humans, humanName, initialHuman, sessionUser, matrixUserId]);

  const [dirPath, setDirPath] = useState('');
  // Global search: raw input → term after 250ms debounce → recursive flat client-side filtering.
  const [searchRaw, setSearchRaw] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const searchQuery = useMemo(() => parseSearchQuery(searchRaw), [searchRaw]);
  const [view, setView] = useState<FilesView>(() => parseFilesView(readStorage(FILES_VIEW_STORAGE_KEY)));
  const [sort, setSort] = useState<FileSort>(() => parseFileSort(readStorage(FILE_SORT_STORAGE_KEY)));
  const [recursive, setRecursive] = useState(false);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectionSet>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [multiSelect, setMultiSelect] = useState(false);
  const [uploadDir, setUploadDir] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [children, setChildren] = useState<Map<string, HumanFileEntry[]>>(() => new Map());
  const [treeLoading, setTreeLoading] = useState<Set<string>>(() => new Set());
  const [treeErrors, setTreeErrors] = useState<Record<string, string>>({});

  const [trashOpen, setTrashOpen] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<FileOpTarget | null>(null);
  const [moveTarget, setMoveTarget] = useState<FileOpTarget | null>(null);
  const [editTarget, setEditTarget] = useState<FileOpTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FileOpTarget | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [uploadItems, setUploadItems] = useState<UploadItem[]>([]);
  const [showUploads, setShowUploads] = useState(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadFiles = useRef(new Map<string, File>());
  const uploadAborts = useRef(new Map<string, AbortController>());

  // Clearing search = back to current directory: input / debounced term / search-mode focus all reset together
  // (the matched file may not be in the current directory; keeping focus would leave the detail slot dangling).
  const clearSearch = useCallback(() => {
    setSearchRaw('');
    setSearchTerm('');
    setFocusedPath(null);
  }, []);

  // 250ms input debounce; <2 chars / cleared → term becomes empty (no request).
  useEffect(() => {
    const id = setTimeout(() => {
      setSearchTerm(searchQuery.active ? searchQuery.term : '');
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [searchQuery.term, searchQuery.active]);

  // Switching person = switching file area: directory / focus / selection / upload target all reset, no carry-over.
  useEffect(() => {
    setDirPath('');
    setFocusedPath(null);
    setSelected(clearSelection());
    setAnchor(null);
    setUploadDir('');
    setExpanded(new Set());
    setChildren(new Map());
    clearSearch();
  }, [clearSearch, humanName]);

  useEffect(() => writeStorage(FILES_VIEW_STORAGE_KEY, view), [view]);
  useEffect(() => writeStorage(FILE_SORT_STORAGE_KEY, serializeFileSort(sort)), [sort]);

  // ── Data ───────────────────────────────────────────────────────────
  // Caching strategy in lib/files-refresh.ts: stale-while-revalidate — render old data first,
  // background refetch only updates data without swapping the skeleton; window focus refetches only when stale (staleTime is not bypassed).
  const dirQuery = useQuery({
    queryKey: filesQueryKeys.dir(humanName, dirPath),
    queryFn: ({ signal }) => humanFilesApi.listDirectory(humanName, dirPath, { signal }),
    enabled: Boolean(humanName) && !recursive,
    retry: false,
    staleTime: FILES_STALE_MS,
    gcTime: FILES_GC_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const recursiveQuery = useInfiniteQuery({
    queryKey: filesQueryKeys.recursive(humanName),
    queryFn: ({ pageParam, signal }) =>
      humanFilesApi.listRecursive(humanName, { cursor: pageParam ?? undefined, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextKey ?? undefined,
    enabled: Boolean(humanName) && recursive,
    retry: false,
    staleTime: FILES_STALE_MS,
    gcTime: FILES_GC_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const trashQuery = useQuery({
    queryKey: filesQueryKeys.trash(humanName),
    queryFn: ({ signal }) => humanFilesApi.listTrash(humanName, { signal }),
    enabled: Boolean(humanName),
    retry: false,
    staleTime: TRASH_STALE_MS,
    gcTime: FILES_GC_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const quotaQuery = useQuery({
    queryKey: filesQueryKeys.quota(humanName),
    queryFn: ({ signal }) => humanFilesApi.getQuota(humanName, { signal }),
    enabled: Boolean(humanName),
    retry: false,
    staleTime: FILES_STALE_MS,
    gcTime: FILES_GC_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const directoryEntries = useMemo(
    () => withDirPaths(dirQuery.data?.entries ?? [], dirPath),
    [dirQuery.data, dirPath],
  );

  const recursiveEntries = useMemo<HumanFileEntry[]>(() => {
    const pages = recursiveQuery.data?.pages ?? [];
    return pages.flatMap((page) =>
      page.entries.map((e) => ({
        name: e.path.split('/').pop() || e.path,
        type: 'file' as const,
        size: e.size,
        updatedAt: e.updatedAt,
        path: e.path,
        etag: e.etag,
      })),
    );
  }, [recursiveQuery.data]);

  const entries = recursive ? recursiveEntries : directoryEntries;

  const loading = recursive ? recursiveQuery.isPending : dirQuery.isPending;
  // With old data present, downgrade the error to a "partial update failed" notice rather than replacing the list with an error placeholder
  // (especially for failed recursive pagination: loaded pages must stay on screen).
  const listError = recursive
    ? recursiveQuery.data
      ? null
      : recursiveQuery.error
    : dirQuery.data
      ? null
      : dirQuery.error;
  const listStatus = listError ? statusOf(listError) : '';
  // "Partial update failed" copy while old data is still on screen (error placeholder is only for first-load failure).
  // Pagination failure is handled by the dedicated notice at the bottom of the list; not repeated here.
  const pageError = recursive && recursiveQuery.isFetchNextPageError;
  const staleErrorText = !loading && !listStatus && !pageError
    ? recursive
      ? recursiveQuery.isError
        ? filesErrorText(recursiveQuery.error)
        : ''
      : dirQuery.isError
        ? filesErrorText(dirQuery.error)
        : ''
    : '';

  // Global search data: first load is 1000 recursive flat entries; later cursors are fetched only explicitly via "load more".
  const searchData = useInfiniteQuery({
    queryKey: filesQueryKeys.searchTerm(humanName, searchTerm),
    queryFn: ({ pageParam, signal }) =>
      humanFilesApi.listRecursive(
        humanName,
        pageParam
          ? { cursor: pageParam, limit: SEARCH_FETCH_LIMIT, signal }
          : { limit: SEARCH_FETCH_LIMIT, signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextKey ?? undefined,
    enabled: Boolean(humanName) && searchQuery.active && searchTerm !== '',
    retry: false,
    staleTime: SEARCH_STALE_MS,
    gcTime: FILES_GC_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    // When the term changes, old results stay on screen until new ones arrive (with the "searching" indicator below).
    placeholderData: keepPreviousData,
  });

  // 404/403/501 (endpoint unavailable) → degrade to "global search unavailable"; current directory content works as usual.
  const searchStatus = searchData.error instanceof ApiError ? searchData.error.status : 0;
  const searchUnavailable =
    searchStatus === 404 || searchStatus === 403 || searchStatus === 501;
  const searchOn = searchQuery.active && !searchUnavailable;

  const searchEntries = useMemo<HumanFileEntry[]>(() => {
    const pages = searchData.data?.pages ?? [];
    return searchEntriesFromRecursive(pages.flatMap((page) => page.entries));
  }, [searchData.data]);

  const searchRanked = useMemo(
    () => rankSearchResults(searchEntries, searchQuery),
    // searchQuery is newly created on each render → depend on the fields that actually determine matching.
    [searchEntries, searchQuery.active, searchQuery.term],
  );

  const searchPage = useMemo(() => {
    const pages = searchData.data?.pages ?? [];
    const last = pages.length > 0 ? pages[pages.length - 1] : null;
    return searchPageState({
      entries: searchEntries,
      nextKey: searchData.hasNextPage ? (last?.nextKey ?? '') : null,
      limit: SEARCH_FETCH_LIMIT,
    });
  }, [searchData.data, searchData.hasNextPage, searchEntries]);

  const searchPending = searchOn && (searchTerm === '' || searchData.isPending);
  const searchErrorText =
    searchData.error && !searchUnavailable ? filesErrorText(searchData.error) : '';

  const sortedEntries = useMemo(() => sortFileEntries(entries, sort), [entries, sort]);

  const sortedChildren = useMemo(() => {
    if (view !== 'tree') return children;
    const sorted = sortTreeLevels(sortedEntries, children, sort);
    return sorted.children;
  }, [children, sortedEntries, sort, view]);

  const treeRows: TreeRow[] = useMemo(
    () =>
      view === 'tree'
        ? flattenTree({ roots: sortedEntries, children: sortedChildren, expanded })
        : [],
    [expanded, sortedChildren, sortedEntries, view],
  );

  const knownEntries = useMemo(
    () =>
      view === 'tree'
        ? collectTreeEntries(sortedEntries, sortedChildren)
        : sortedEntries,
    [sortedChildren, sortedEntries, view],
  );

  const visiblePaths = useMemo(
    () =>
      view === 'tree'
        ? treeRows.map((row) => row.path)
        : sortedEntries.map((e) => entryRowPath(e, dirPath)),
    [dirPath, sortedEntries, treeRows, view],
  );

  const detailEntry = useMemo(() => {
    if (!focusedPath) return null;
    const inDir = knownEntries.find((e) => entryRowPath(e, dirPath) === focusedPath);
    if (inDir) return inDir;
    // File in search results is not in the current directory → detail slot falls back to the search entry.
    return searchEntries.find((e) => entryRowPath(e, '') === focusedPath) ?? null;
  }, [dirPath, focusedPath, knownEntries, searchEntries]);

  const knownPathSet = useMemo(
    () => new Set(knownEntries.map((e) => entryRowPath(e, dirPath))),
    [dirPath, knownEntries],
  );

  // Selection keeps only still-visible paths (view switch / tree collapse / data refresh all go through here, silently).
  useEffect(() => {
    setSelected((prev) => {
      const next = pruneSelection(visiblePaths, prev);
      return next.removed.length === 0 ? prev : next.selected;
    });
  }, [visiblePaths]);

  // Entries that vanish after data changes: remove from selection / close dangling detail, and notify once.
  const selectedRef = useRef<SelectionSet>(selected);
  const focusedRef = useRef<string | null>(focusedPath);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  useEffect(() => {
    focusedRef.current = focusedPath;
  }, [focusedPath]);

  const prevKnownRef = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const prev = prevKnownRef.current;
    prevKnownRef.current = knownPathSet;
    // Search mode shows a separate result set; directory cache refreshes should not affect it.
    if (!prev || prev.size === 0 || searchOn) return;
    const vanished: string[] = [];
    for (const p of prev) if (!knownPathSet.has(p)) vanished.push(p);
    if (vanished.length === 0) return;
    const dropped = vanished.filter((p) => selectedRef.current.has(p));
    if (dropped.length > 0) {
      setSelected((cur) => {
        const next = pruneSelection(visiblePaths, cur);
        return next.removed.length === 0 ? cur : next.selected;
      });
      toast.info($t('components.dashboard.sections.files-section.PersonalFilesSection.1', dropped.length), {
        id: 'files-selection-pruned',
      });
    }
    if (focusedRef.current && vanished.includes(focusedRef.current)) setFocusedPath(null);
  }, [knownPathSet, searchOn, visiblePaths]);

  const targetDir = resolveTargetDir(uploadDir, dirPath);

  // ── Refresh / invalidation (stale-while-revalidate) ─────────────────────
  /** Queries needed by the current view (directory / current recursive page / quota) — manual refresh touches only these. */
  const refetchCurrent = useCallback(() => {
    if (!humanName) return;
    if (searchOn) {
      void searchData.refetch();
      return;
    }
    if (recursive) void recursiveQuery.refetch();
    else void dirQuery.refetch();
    void quotaQuery.refetch();
  }, [dirQuery, humanName, quotaQuery, recursive, recursiveQuery, searchData, searchOn]);

  /** After writes: invalidate only related keys (search snapshot and unrelated directories untouched). */
  const afterWrite = useCallback(
    (kind: FilesWriteKind, options: { dir?: string; destDir?: string } = {}) => {
      if (!humanName) return;
      const keys = queryKeysForWrite({
        kind,
        human: humanName,
        dir: options.dir ?? dirPath,
        destDir: options.destDir,
      });
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key });
      if (kind !== 'quota' && kind !== 'purge') {
        // Structure changed: the tree's lazy-loaded branch cache may have extra or missing entries; drop and refetch.
        setChildren(new Map());
        setExpanded(new Set());
        setTreeErrors({});
      }
    },
    [dirPath, humanName, queryClient],
  );

  /** Editor save / upload queue wrap-up: content changes without resetting view state. */
  const mutateDone = useCallback(() => afterWrite('upload'), [afterWrite]);

  // ── Optimistic cache patches (return rollback) ──────────────────────────
  const patchDirCache = useCallback(
    (dir: string, patch: (_entries: HumanFileEntry[]) => HumanFileEntry[]): (() => void) => {
      const key = filesQueryKeys.dir(humanName, dir);
      const prev = queryClient.getQueryData<HumanFileListResponse>(key);
      if (!prev) return () => {};
      const next = patch(prev.entries);
      if (next === prev.entries) return () => {};
      queryClient.setQueryData<HumanFileListResponse>(key, { ...prev, entries: next });
      return () => queryClient.setQueryData(key, prev);
    },
    [humanName, queryClient],
  );

  const upsertInDir = useCallback(
    (dir: string, entry: HumanFileEntry): (() => void) =>
      patchDirCache(dir, (entries) => {
        const target = entryRowPath(entry, dir);
        const index = entries.findIndex((e) => entryRowPath(e, dir) === target);
        if (index < 0) return [...entries, entry];
        const next = entries.slice();
        next[index] = { ...entries[index], ...entry };
        return next;
      }),
    [patchDirCache],
  );

  const removeFromDir = useCallback(
    (dir: string, path: string): (() => void) =>
      patchDirCache(dir, (entries) => {
        const next = entries.filter((e) => entryRowPath(e, dir) !== path);
        return next.length === entries.length ? entries : next;
      }),
    [patchDirCache],
  );

  /** Optimistic replacement for rename / move: rename in place within a directory; across directories, remove from source and insert into target. */
  const optimisticMove = useCallback(
    (entry: HumanFileEntry | null, from: string, to: string): (() => void) => {
      const sourceDir = parentDir(from);
      const destDir = parentDir(to);
      if (sourceDir === destDir) {
        return patchDirCache(sourceDir, (entries) => mergeOptimisticRename(entries, from, to));
      }
      const undoSource = removeFromDir(sourceDir, from);
      const moved = entry ? mergeOptimisticRename([entry], from, to)[0] : null;
      const undoDest = moved ? upsertInDir(destDir, moved) : () => {};
      return () => {
        undoDest();
        undoSource();
      };
    },
    [patchDirCache, removeFromDir, upsertInDir],
  );

  // No polling while the page is hidden; on becoming visible, background refetch only if >60s since last success (no skeleton swap, search kept).
  const lastAutoRefresh = useRef(0);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'hidden' || !humanName) return;
      const now = Date.now();
      if (!shouldBackgroundRefresh(lastAutoRefresh.current, now, MIN_REFETCH_GAP_MS)) return;
      const keys: ReadonlyArray<readonly unknown[]> = searchOn
        ? [filesQueryKeys.searchTerm(humanName, searchTerm)]
        : recursive
          ? [filesQueryKeys.recursive(humanName), filesQueryKeys.quota(humanName)]
          : [filesQueryKeys.dir(humanName, dirPath), filesQueryKeys.quota(humanName)];
      const lastSuccess = keys.reduce(
        (latest, key) => Math.max(latest, queryClient.getQueryState(key)?.dataUpdatedAt ?? 0),
        0,
      );
      if (!shouldBackgroundRefresh(lastSuccess, now, VISIBLE_REFRESH_AFTER_MS)) return;
      lastAutoRefresh.current = now;
      for (const key of keys) void queryClient.refetchQueries({ queryKey: key, type: 'active' });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [dirPath, humanName, queryClient, recursive, searchOn, searchTerm]);

  const refreshing = searchOn
    ? searchData.isFetching
    : recursive
      ? recursiveQuery.isFetching
      : dirQuery.isFetching;
  // Background update with existing data: give a light notice instead of covering the list with a skeleton.
  const backgroundUpdating = !loading && (refreshing || quotaQuery.isFetching);

  // ── Layout measurement ───────────────────────────────────────────────
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(1200);
  const [listWidth, setListWidth] = useState(0);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const container = containerRef.current;
    const list = listRef.current;
    const ro = new ResizeObserver(() => {
      if (container) setContainerWidth(container.getBoundingClientRect().width || container.clientWidth || 0);
      if (list) setListWidth(list.getBoundingClientRect().width || list.clientWidth || 0);
    });
    if (container) ro.observe(container);
    if (list) ro.observe(list);
    return () => ro.disconnect();
  }, []);

  const layout = effectiveLayoutMode({ containerWidth, listWidth, listMeasured: listWidth > 0 });
  const listWidthForColumns = layout === 'split' ? listWidth || containerWidth - 392 : containerWidth;
  const columns = columnsFor(listWidthForColumns, multiSelect);
  const panes = panesFor(layout, Boolean(focusedPath && detailEntry));

  // ── Selection / focus ───────────────────────────────────────────────
  const clearFocusAndSelection = useCallback(() => {
    setFocusedPath(null);
    setSelected(clearSelection());
    setAnchor(null);
    setMultiSelect(false);
    setUploadDir('');
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (trashOpen || quotaOpen || newFolderOpen || renameTarget || moveTarget || editTarget || deleteTarget) return;
      // Search mode: Esc first clears search and returns to the current directory (press again to clear selection / focus).
      if (searchRaw !== '') {
        clearSearch();
        return;
      }
      clearFocusAndSelection();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [
    active,
    clearFocusAndSelection,
    clearSearch,
    deleteTarget,
    editTarget,
    moveTarget,
    newFolderOpen,
    quotaOpen,
    renameTarget,
    searchRaw,
    trashOpen,
  ]);

  const onRowClick = useCallback(
    (entry: HumanFileEntry, e: React.MouseEvent | null) => {
      const path = entryRowPath(entry, dirPath);
      const isDir = entry.type === 'directory';
      const intent = rowClickIntent({
        multiSelect,
        shiftKey: Boolean(e?.shiftKey),
        toggleKey: Boolean(e?.ctrlKey || e?.metaKey),
      });
      setFocusedPath(path);
      if (view === 'tree') setUploadDir(isDir ? path : '');
      if (intent.focusOnly) return;
      if (intent.enterMulti) setMultiSelect(true);
      const prevFocus = focusedPath;
      const anchorPath =
        anchor ??
        (prevFocus !== null && prevFocus !== path && visiblePaths.includes(prevFocus) ? prevFocus : null);
      const r = clickSelection(selected, path, {
        shiftKey: intent.range,
        toggleKey: intent.toggle,
        anchor: anchorPath,
        paths: visiblePaths,
      });
      setSelected(new Set(r.selected));
      setAnchor(r.anchor);
    },
    [anchor, dirPath, focusedPath, multiSelect, selected, view, visiblePaths],
  );

  const onToggleSelect = useCallback(
    (entry: HumanFileEntry, e: React.MouseEvent | null) => {
      const path = entryRowPath(entry, dirPath);
      setMultiSelect(true);
      setSelected((prev) => {
        let next: Set<string>;
        if (e?.shiftKey && anchor) {
          const ai = visiblePaths.indexOf(anchor);
          const bi = visiblePaths.indexOf(path);
          if (ai >= 0 && bi >= 0) {
            const [lo, hi] = ai <= bi ? [ai, bi] : [bi, ai];
            next = new Set(prev);
            for (let i = lo; i <= hi; i += 1) next.add(visiblePaths[i]);
            return next;
          }
        }
        next = new Set(prev);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      setAnchor(path);
    },
    [anchor, dirPath, visiblePaths],
  );

  const onTreeRowClick = useCallback(
    (row: TreeRow, e: React.MouseEvent) => {
      onRowClick(row.entry, e);
      setUploadDir(row.isDir ? row.path : '');
    },
    [onRowClick],
  );

  const toggleMultiSelect = useCallback(() => {
    setMultiSelect((prev) => {
      if (prev) {
        setSelected(clearSelection());
        setAnchor(null);
      }
      return !prev;
    });
  }, []);

  // ── Directory navigation ───────────────────────────────────────────
  const enterDir = useCallback((dir: string) => {
    setDirPath(dir);
    setRecursive(false);
    setFocusedPath(null);
    setSelected(clearSelection());
    setAnchor(null);
    setUploadDir('');
    setExpanded(new Set());
    setChildren(new Map());
  }, []);

  /** Search result row: directory = enter and clear search; file = select detail (keep results). */
  const activateSearchResult = useCallback(
    (entry: HumanFileEntry) => {
      const path = resultRelPath(entry);
      if (entry.type === 'directory') {
        enterDir(path);
        clearSearch();
        return;
      }
      setFocusedPath(path);
    },
    [clearSearch, enterDir],
  );

  // ── Tree lazy loading / keyboard ────────────────────────────────
  const toggleExpand = useCallback(
    async (path: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      if (children.has(path) || treeLoading.has(path)) return;
      setTreeLoading((prev) => new Set(prev).add(path));
      try {
        const res = await humanFilesApi.listDirectory(humanName, path);
        setChildren((prev) => new Map(prev).set(path, withDirPaths(res.entries, path)));
        setTreeErrors((prev) => {
          const next = { ...prev };
          delete next[path];
          return next;
        });
      } catch (err) {
        setTreeErrors((prev) => ({ ...prev, [path]: filesErrorText(err) }));
      } finally {
        setTreeLoading((prev) => {
          const next = new Set(prev);
          next.delete(path);
          return next;
        });
      }
    },
    [children, humanName, treeLoading],
  );

  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    const focusedRow = treeRows.find((row) => row.path === focusedPath);
    if (e.key === ' ') {
      e.preventDefault();
      if (!focusedRow) return;
      if (focusedRow.isDir) void toggleExpand(focusedRow.path);
      else onToggleSelect(focusedRow.entry, null);
      return;
    }
    if (!isTreeNavKey(e.key)) return;
    e.preventDefault();
    const index = treeRows.findIndex((row) => row.path === focusedPath);
    const cur = index < 0 ? 0 : index;
    if (e.key === 'ArrowLeft') {
      const row = treeRows[cur];
      if (row?.isDir && row.expanded) {
        setExpanded((prev) => {
          const next = new Set(prev);
          next.delete(row.path);
          return next;
        });
      }
      return;
    }
    const nextIndex = treeKeyNav({ rows: treeRows, index: cur }, e.key, (p) => void toggleExpand(p));
    if (e.key === 'Enter') {
      const row = treeRows[nextIndex];
      if (row && !row.isDir) onRowClick(row.entry, null);
      return;
    }
    const row = treeRows[nextIndex];
    if (row) {
      setFocusedPath(row.path);
      setUploadDir(row.isDir ? row.path : '');
    }
  };

  // ── Download ───────────────────────────────────────────────────────
  const doDownload = useCallback(
    async (path: string, name: string, size?: number): Promise<boolean> => {
      try {
        const blob = await humanFilesApi.download(humanName, path, { size });
        saveBlob(blob, name.split('/').pop() || name);
        return true;
      } catch (err) {
        toast.error($t('components.dashboard.sections.files-section.PersonalFilesSection.2'), { description: filesErrorText(err) });
        return false;
      }
    },
    [humanName],
  );

  // ── Upload ───────────────────────────────────────────────────────
  const enqueueFiles = useCallback(
    (files: { file: File; relPath: string }[], dir: string) => {
      if (files.length === 0) return;
      const prefix = `${Date.now()}:`;
      const items = makeUploadItems(
        files.map((f) => ({ name: f.file.name, size: f.file.size, relPath: f.relPath })),
        dir,
        prefix,
      );
      items.forEach((item, i) => uploadFiles.current.set(item.id, files[i].file));
      setUploadItems((prev) => [...prev, ...items]);
      setShowUploads(true);
    },
    [],
  );

  const runUpload = useCallback(
    async (item: UploadItem) => {
      const file = uploadFiles.current.get(item.id);
      if (!file) {
        setUploadItems((prev) => markUploadStatus(prev, item.id, 'failed', $t('components.dashboard.sections.files-section.PersonalFilesSection.3')));
        return;
      }
      const ctrl = new AbortController();
      uploadAborts.current.set(item.id, ctrl);
      // Directory drag-in: create relative subdirectories first (.keep placeholder; failure doesn't block — root is still writable).
      const parent = item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/')) : '';
      if (parent) {
        try {
          await humanFilesApi.makeDirectory(humanName, parent);
        } catch {
          /* Subdirectory creation failures are reported uniformly by the upload error */
        }
      }
      try {
        await humanFilesApi.uploadFile(humanName, item.path, file, { signal: ctrl.signal });
        setUploadItems((prev) => markUploadStatus(prev, item.id, 'success'));
        uploadFiles.current.delete(item.id);
        // Apply items to the current directory cache one by one: no full-page refresh after the queue finishes; only "wrap-up" does one correction.
        upsertInDir(parent, {
          name: item.path.split('/').pop() ?? item.name,
          path: item.path,
          type: 'file',
          size: file.size,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        setUploadItems((prev) =>
          markUploadStatus(prev, item.id, 'failed', filesErrorText(err)),
        );
      } finally {
        uploadAborts.current.delete(item.id);
      }
    },
    [humanName, upsertInDir],
  );

  const progress = uploadProgress(uploadItems);

  useEffect(() => {
    const ids = startableIds(uploadItems);
    if (ids.length === 0) return;
    for (const id of ids) {
      const item = uploadItems.find((it) => it.id === id);
      if (!item) continue;
      setUploadItems((prev) => markUploadStatus(prev, id, 'uploading'));
      void runUpload(item);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadItems]);

  const completedRef = useRef<UploadItem[] | null>(null);
  const { finished, success, total } = progress;
  useEffect(() => {
    if (finished !== total || success === 0 || completedRef.current === uploadItems) return;
    completedRef.current = uploadItems;
    mutateDone();
    if (success === total) {
      toast.success($t('components.dashboard.sections.files-section.PersonalFilesSection.4'));
      const completed = new Set(uploadItems.map((item) => item.id));
      setUploadItems((prev) => prev.filter((item) => !completed.has(item.id)));
    }
  }, [finished, mutateDone, success, total, uploadItems]);

  const cancelUpload = (id: string) => {
    uploadAborts.current.get(id)?.abort();
    uploadAborts.current.delete(id);
    uploadFiles.current.delete(id);
    setUploadItems((prev) => {
      const item = prev.find((it) => it.id === id);
      if (!item) return prev;
      if (item.status === 'waiting') return prev.filter((it) => it.id !== id);
      return markUploadStatus(prev, id, 'failed', $t('components.dashboard.sections.files-section.cancelUpload.1'));
    });
  };

  const retryOne = (id: string) => {
    setUploadItems((prev) => retryUpload(prev, id));
  };

  const onPick = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    enqueueFiles(
      Array.from(fileList).map((file) => ({ file, relPath: file.name })),
      targetDir,
    );
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ── Write operations ───────────────────────────────────────────────
  const ensureNoConflict = async (target: string) => {
    const parent = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : '';
    const name = target.split('/').pop() ?? target;
    const res = await humanFilesApi.listDirectory(humanName, parent);
    if (res.entries.some((e) => e.name === name)) {
      const err = new ApiError($t('components.dashboard.sections.files-section.ensureNoConflict.1'), 409, target);
      throw err;
    }
  };

  const collectFilesUnder = async (root: string): Promise<string[]> => {
    const out: string[] = [];
    const queue: string[] = [root];
    for (let guard = 0; queue.length > 0 && guard < 200; guard += 1) {
      const dir = queue.shift() as string;
      const res = await humanFilesApi.listDirectory(humanName, dir);
      for (const e of res.entries) {
        const child = entryRowPath(e, dir);
        if (e.type === 'directory') queue.push(child);
        else out.push(child);
      }
    }
    return out;
  };

  /** Rename/move = read → write → delete (controller has no move endpoint; directories are handled file by file). */
  const copyAndRemove = async (from: string, to: string, isDir: boolean) => {
    await ensureNoConflict(to);
    if (!isDir) {
      const blob = await humanFilesApi.download(humanName, from);
      await humanFilesApi.writeFile(humanName, to, blob);
      const { trashId } = await humanFilesApi.deleteFile(humanName, from);
      if (trashId) await humanFilesApi.purgeTrash(humanName, trashId);
      return;
    }
    const files = await collectFilesUnder(from);
    if (files.length === 0) {
      await humanFilesApi.makeDirectory(humanName, to);
    }
    for (const file of files) {
      const rel = file === from ? '' : file.slice(from.length + 1);
      if (!rel) continue;
      const target = `${to}/${rel}`;
      const blob = await humanFilesApi.download(humanName, file);
      await humanFilesApi.writeFile(humanName, target, blob);
      const { trashId } = await humanFilesApi.deleteFile(humanName, file);
      if (trashId) await humanFilesApi.purgeTrash(humanName, trashId);
    }
  };

  const submitRename = async (plan: { from: string; to: string }) => {
    const entry = knownEntries.find((e) => entryRowPath(e, dirPath) === plan.from) ?? null;
    // Rename first (replace path in place within the directory); on failure roll back and let the dialog show the error.
    const rollback = optimisticMove(entry, plan.from, plan.to);
    try {
      await copyAndRemove(plan.from, plan.to, entry?.type === 'directory');
      if (focusedPath === plan.from) setFocusedPath(plan.to);
      afterWrite('rename', { dir: parentDir(plan.from), destDir: parentDir(plan.to) });
    } catch (err) {
      rollback();
      toast.error($t('components.dashboard.sections.files-section.submitRename.1'), { description: filesErrorText(err) });
      throw err;
    }
  };

  const submitMove = async (plan: { from: string; to: string }) => {
    const entry = knownEntries.find((e) => entryRowPath(e, dirPath) === plan.from) ?? null;
    const rollback = optimisticMove(entry, plan.from, plan.to);
    try {
      await copyAndRemove(plan.from, plan.to, entry?.type === 'directory');
      if (focusedPath === plan.from) setFocusedPath(plan.to);
      afterWrite('move', { dir: parentDir(plan.from), destDir: parentDir(plan.to) });
    } catch (err) {
      rollback();
      toast.error($t('components.dashboard.sections.files-section.submitMove.1'), { description: filesErrorText(err) });
      throw err;
    }
  };

  const deleteEntry = async (path: string) => {
    const { trashId } = await humanFilesApi.deleteFile(humanName, path);
    return trashId;
  };

  const confirmDelete = async (purge: boolean) => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    // Remove from the current directory first (recycle bin visibility is ensured by invalidation); roll back on failure.
    const rollback = removeFromDir(parentDir(target.path), target.path);
    let trashId = '';
    try {
      trashId = await deleteEntry(target.path);
    } catch (err) {
      rollback();
      toast.error($t('components.dashboard.sections.files-section.confirmDelete.1'), { description: filesErrorText(err) });
      throw err;
    }
    if (purge && trashId) {
      try {
        await humanFilesApi.purgeTrash(humanName, trashId);
      } catch (err) {
        toast.error($t('components.dashboard.sections.files-section.confirmDelete.2'), { description: filesErrorText(err) });
      }
    } else if (trashId) {
      // Soft delete succeeded: 8s undo bar (reuses the toast action pattern).
      toast($t('components.dashboard.sections.files-section.confirmDelete.3'), {
        description: target.name,
        duration: 8000,
        action: {
          label: $t('components.dashboard.sections.files-section.confirmDelete.4'),
          onClick: () => {
            void humanFilesApi
              .restoreTrash(humanName, trashId, false)
              .then(() => afterWrite('restore', { dir: parentDir(target.path) }))
              .catch((err) => toast.error($t('components.dashboard.sections.files-section.confirmDelete.5'), { description: filesErrorText(err) }));
          },
        },
      });
    }
    if (focusedPath === target.path) setFocusedPath(null);
    afterWrite(purge ? 'purge' : 'delete', { dir: parentDir(target.path) });
  };

  const confirmBatchDelete = async () => {
    const targets = knownEntries.filter((e) => selected.has(entryRowPath(e, dirPath)));
    const files = targets.filter((e) => e.type === 'file');
    const skippedDirs = targets.length - files.length;
    const deleted: string[] = [];
    let failed = 0;
    let firstError = '';
    for (const e of files) {
      const path = entryRowPath(e, dirPath);
      try {
        await deleteEntry(path);
        deleted.push(path);
        removeFromDir(parentDir(path), path);
      } catch (err) {
        failed += 1;
        if (!firstError) firstError = filesErrorText(err);
      }
    }
    setSelected(clearSelection());
    setAnchor(null);
    setFocusedPath(null);
    // Batch delete only rebuilds the current directory (+ recycle bin/quota); successful items are removed one by one, no full-page refresh.
    if (deleted.length > 0) afterWrite('delete');
    if (skippedDirs > 0) {
      toast.warning($t('components.dashboard.sections.files-section.confirmBatchDelete.1', skippedDirs));
    }
    toast[failed > 0 ? 'error' : 'success']($t('components.dashboard.sections.files-section.confirmBatchDelete.3', deleted.length, failed ? $t('components.dashboard.sections.files-section.confirmBatchDelete.2', failed, firstError) : ''));
  };

  const batchDownload = async () => {
    const targets = knownEntries.filter((e) => selected.has(entryRowPath(e, dirPath)));
    const files = targets.filter((e) => e.type === 'file');
    const skipped = targets.length - files.length;
    if (skipped > 0) toast.warning($t('components.dashboard.sections.files-section.batchDownload.1', skipped));
    let failed = 0;
    for (const e of files) {
      const ok = await doDownload(entryRowPath(e, dirPath), e.name, e.size);
      if (!ok) failed += 1;
    }
    if (failed > 0) toast.error($t('components.dashboard.sections.files-section.batchDownload.2', failed));
  };

  const onCreateFolder = async (name: string) => {
    const dir = targetDir ? `${targetDir}/${name}` : name;
    const rollback = upsertInDir(parentDir(dir), {
      name,
      path: dir,
      type: 'directory',
      size: 0,
      updatedAt: new Date().toISOString(),
    });
    try {
      await humanFilesApi.makeDirectory(humanName, dir);
      afterWrite('create', { dir: parentDir(dir) });
    } catch (err) {
      rollback();
      toast.error($t('components.dashboard.sections.files-section.onCreateFolder.1'), { description: filesErrorText(err) });
      throw err;
    }
  };

  const onDrop = (files: { file: File; relPath: string }[], truncated: boolean) => {
    if (truncated) toast.warning($t('components.dashboard.sections.files-section.onDrop.1'));
    enqueueFiles(files, targetDir);
  };

  // ── Derived UI ─────────────────────────────────────────────────────
  const selectionSummary = useMemo(() => {
    const list = knownEntries.map((e) => ({
      path: entryRowPath(e, dirPath),
      size: e.size,
    }));
    return selectedSummary(list, selected);
  }, [dirPath, knownEntries, selected]);

  const knownDirs = useMemo(() => {
    const dirs = new Set<string>();
    for (const e of knownEntries) {
      if (e.type !== 'directory') continue;
      dirs.add(entryRowPath(e, dirPath));
    }
    return [...dirs].sort();
  }, [dirPath, knownEntries]);

  const crumbs = useMemo(() => {
    const parts = dirPath.split('/').filter(Boolean);
    const list = [{ label: ROOT_LABEL, path: '' }];
    parts.forEach((part, i) => {
      list.push({ label: part, path: parts.slice(0, i + 1).join('/') });
    });
    return list;
  }, [dirPath]);

  const entryActions: EntryActions = {
    onDetails: (entry) => {
      setFocusedPath(entryRowPath(entry, dirPath));
      if (view === 'tree' && entry.type === 'directory') setUploadDir(entryRowPath(entry, dirPath));
    },
    onDownload: (entry) => void doDownload(entryRowPath(entry, dirPath), entry.name, entry.size),
    onRename: (entry) => setRenameTarget(entryToTarget(entry, dirPath)),
    onMove: (entry) => setMoveTarget(entryToTarget(entry, dirPath)),
    onEdit: (entry) => setEditTarget(entryToTarget(entry, dirPath)),
    onDelete: (entry) => setDeleteTarget(entryToTarget(entry, dirPath)),
    editable: (entry) => isEditableText(entry.name, entry.size),
  };

  const searchRowActions: SearchRowActions = {
    onEnter: activateSearchResult,
    onDetails: (entry) => setFocusedPath(resultRelPath(entry)),
    onDownload: (entry) =>
      void doDownload(resultRelPath(entry), searchEntryName(entry), entry.size),
    onDelete: (entry) => setDeleteTarget(entryToTarget(entry, '')),
  };

  const quota = quotaQuery.data ?? null;
  const percent = quotaPercent(quota);

  const detailNode = (target: FileOpTarget | null) => {
    if (!target) return null;
    const entry =
      knownEntries.find((e) => entryRowPath(e, dirPath) === target.path) ??
      searchEntries.find((e) => entryRowPath(e, '') === target.path) ??
      null;
    if (!entry) return null;
    const entryPath = entryRowPath(entry, dirPath);
    // A search result file may not be in the current directory: detail takes its directory context from the file's own parent.
    const entryDir = searchOn && entry.path ? parentDir(entryPath) : dirPath;
    return (
      <aside className="min-h-0 w-full shrink-0 md:w-[380px]" aria-label={$t('components.dashboard.sections.files-section.detailNode.1')}>
        <FileDetailCard
          humanName={humanName}
          entry={entry}
          path={entryPath}
          dirPath={entryDir}
          childCount={loadedChildCount(searchOn ? searchEntries : entries, target.path)}
          canAdmin={canAdmin}
          onClose={() => setFocusedPath(null)}
          onDownload={(e) => void doDownload(entryRowPath(e, dirPath), e.name, e.size)}
          onRename={(e) => setRenameTarget(entryToTarget(e, dirPath))}
          onMove={(e) => setMoveTarget(entryToTarget(e, dirPath))}
          onEdit={(e) => setEditTarget(entryToTarget(e, dirPath))}
          onDelete={(e) => setDeleteTarget(entryToTarget(e, dirPath))}
          onOpenDir={(e) => {
            enterDir(entryRowPath(e, dirPath));
            if (searchOn) clearSearch();
          }}
        />
      </aside>
    );
  };

  const overlayOpen = panes.overlay !== null && Boolean(detailEntry);
  return (
    <div
      ref={containerRef}
      className="flex min-h-0 flex-col gap-3"
      onClick={(e) => {
        if (isPageBlankClickTarget(e.target)) clearFocusAndSelection();
      }}
    >
      {/* Top: person + quota + toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {canAdmin ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.files-section.PersonalFilesSection.5')}</span>
                <Select value={humanName} onValueChange={(v) => { setHumanName(v); enterDir(''); }}>
                  <SelectTrigger className="h-11 w-40 md:h-9" aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.6')}>
                    <SelectValue placeholder={$t('components.dashboard.sections.files-section.PersonalFilesSection.7')} />
                  </SelectTrigger>
                  <SelectContent>
                    {(humans ?? []).map((h) => (
                      <SelectItem key={h.name} value={h.name}>
                        {h.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="flex h-11 items-center gap-2 rounded-md border bg-muted/30 px-3 text-xs md:h-9">
                <Users className="size-3.5" />
                {$t('components.dashboard.sections.files-section.PersonalFilesSection.9', humanName || $t('components.dashboard.sections.files-section.PersonalFilesSection.8'))}
                <Badge variant="outline" className="text-xs">{$t('components.dashboard.sections.files-section.PersonalFilesSection.10')}</Badge>
              </div>
            )}
            {quota ? (
              <button
                type="button"
                onClick={() => setQuotaOpen(true)}
                className="flex h-11 w-40 flex-col justify-center gap-1 rounded-md px-2 text-left text-xs hover:bg-accent/40 md:h-9"
                aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.11')}
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{$t('components.dashboard.sections.files-section.PersonalFilesSection.12')}</span>
                  <span className="tabular-nums">
                    {formatQuotaValue(quota.usedBytes)} / {formatQuotaValue(quota.quotaBytes)}
                  </span>
                </span>
                <Progress value={percent ?? 0} className="h-1" />
              </button>
            ) : (
              <div className="flex h-11 items-center rounded-md border px-3 text-xs text-muted-foreground md:h-9">
                {quotaQuery.isPending ? $t('components.dashboard.sections.files-section.PersonalFilesSection.13') : $t('components.dashboard.sections.files-section.PersonalFilesSection.14')}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => onPick(e.target.files)}
              data-testid="files-upload-input"
            />
            <Button className="min-h-11 md:min-h-9" onClick={() => fileInputRef.current?.click()}>
              <Upload className="size-4" />
              <span className="hidden sm:inline">{$t('components.dashboard.sections.files-section.PersonalFilesSection.15')}</span>
            </Button>
            <Button
              variant="outline"
              className="min-h-11 md:min-h-9"
              onClick={() => setNewFolderOpen(true)}
              aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.16')}
            >
              <FolderPlus className="size-4" />
              <span className="hidden sm:inline">{$t('components.dashboard.sections.files-section.PersonalFilesSection.17')}</span>
            </Button>
            <Button
              variant={multiSelect ? 'secondary' : 'outline'}
              className="min-h-11 md:min-h-9"
              aria-pressed={multiSelect}
              onClick={toggleMultiSelect}
            >
              <List className="size-4" />
              <span className="hidden sm:inline">{$t('components.dashboard.sections.files-section.PersonalFilesSection.18')}</span>
            </Button>
            <Button
              variant="outline"
              className="min-h-11 md:min-h-9"
              onClick={() => setTrashOpen(true)}
              aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.20', trashQuery.data?.length ? $t('components.dashboard.sections.files-section.PersonalFilesSection.19', trashQuery.data.length) : '')}
            >
              <Trash className="size-4" />
              <span className="hidden sm:inline">{$t('components.dashboard.sections.files-section.PersonalFilesSection.21')}</span>
              {(trashQuery.data?.length ?? 0) > 0 && (
                <Badge variant="secondary" className="ml-1 h-5 px-1 text-xs">
                  {trashQuery.data?.length}
                </Badge>
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 md:size-9"
              aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.22')}
              title={$t('components.dashboard.sections.files-section.PersonalFilesSection.23')}
              onClick={() => refetchCurrent()}
              disabled={loading || refreshing}
            >
              <RefreshCw className={cn('size-4', (loading || refreshing) && 'animate-spin')} />
            </Button>
          </div>
        </div>

        {/* Breadcrumbs + global search + view toggle + sorting */}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {searchOn ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs" data-testid="files-search-summary">
              <span className="truncate font-medium">{$t('components.dashboard.sections.files-section.PersonalFilesSection.24', searchRanked.matched)}</span>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-xs">
              {crumbs.map((crumb, index) => (
                <span key={crumb.path || 'root'} className="flex items-center gap-1">
                  {index > 0 && <ChevronRight className="size-3 text-muted-foreground" />}
                  <button
                    type="button"
                    onClick={() => enterDir(crumb.path)}
                    className={cn(
                      'min-h-11 max-w-[60vw] cursor-pointer truncate rounded px-2 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8',
                      index === crumbs.length - 1 ? 'font-medium' : 'text-muted-foreground',
                    )}
                  >
                    {crumb.label}
                  </button>
                </span>
              ))}
              {targetDir && targetDir !== dirPath && (
                <Badge variant="outline" className="ml-1 text-xs">
                  {$t('components.dashboard.sections.files-section.PersonalFilesSection.25', targetDir)}
                </Badge>
              )}
            </div>
          )}

          {/* Global search (cross-directory name / path): 44px tall; clear button when non-empty; <2 chars only shows a hint. */}
          <div className="flex w-full min-w-0 flex-col gap-1 sm:w-[280px]">
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchRaw}
                aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.26')}
                placeholder={$t('components.dashboard.sections.files-section.PersonalFilesSection.27')}
                onChange={(e) => setSearchRaw(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    clearSearch();
                  }
                }}
                className="h-11 w-full min-w-0 rounded-md border bg-background pr-12 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {searchRaw !== '' && (
                <button
                  type="button"
                  aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.28')}
                  onClick={clearSearch}
                  className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-9"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            {searchQuery.tooShort && (
              <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.files-section.PersonalFilesSection.29')}</span>
            )}
          </div>

          {!searchOn && (
            <>
              <div className="inline-flex items-center gap-1 rounded-lg bg-muted p-[3px]" role="group" aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.30')}>
                {([
                  ['list', List, $t('components.dashboard.sections.files-section.PersonalFilesSection.31')],
                  ['tree', FolderOpen, $t('components.dashboard.sections.files-section.PersonalFilesSection.32')],
                  ['grid', Grid2X2, $t('components.dashboard.sections.files-section.PersonalFilesSection.33')],
                ] as const).map(([id, Icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={view === id}
                    aria-label={label}
                    onClick={() => {
                      setView(id);
                      setUploadDir('');
                      if (id === 'tree') setRecursive(false);
                    }}
                    className={cn(
                      'flex size-11 cursor-pointer items-center justify-center rounded-md text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-9',
                      view === id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="size-4" />
                  </button>
                ))}
              </div>

              <NativeSelect
                aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.34')}
                value={sort.key}
                onChange={(e) => setSort(nextFileSort(sort, e.target.value as FileSort['key']))}
                className="min-h-11 rounded-md border bg-background px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:h-9 sm:min-h-9"
              >
                <option value="name">{$t('components.dashboard.sections.files-section.PersonalFilesSection.35')}</option>
                <option value="size">{$t('components.dashboard.sections.files-section.PersonalFilesSection.36')}</option>
                <option value="type">{$t('components.dashboard.sections.files-section.PersonalFilesSection.37')}</option>
                <option value="updatedAt">{$t('components.dashboard.sections.files-section.PersonalFilesSection.38')}</option>
              </NativeSelect>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => setSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}
                aria-label={sort.dir === 'asc' ? $t('components.dashboard.sections.files-section.PersonalFilesSection.39') : $t('components.dashboard.sections.files-section.PersonalFilesSection.40')}
              >
                {sort.dir === 'asc' ? '↑' : '↓'}
              </Button>
              {(view === 'list' || view === 'grid') && (
                <Button
                  variant={recursive ? 'secondary' : 'ghost'}
                  size="sm"
                  className="min-h-11 sm:min-h-9"
                  aria-pressed={recursive}
                  onClick={() => setRecursive((v) => !v)}
                >
                  {$t('components.dashboard.sections.files-section.PersonalFilesSection.41')}
                </Button>
              )}
            </>
          )}
        </div>

        {/* Endpoint-unavailable fallback: search is inactive; current directory content stays visible. */}
        {searchQuery.active && searchUnavailable && (
          <div
            role="alert"
            className="rounded-xl border border-status-waiting/30 bg-status-waiting/5 p-3 text-xs text-status-waiting"
          >
            {$t('components.dashboard.sections.files-section.PersonalFilesSection.42')}
          </div>
        )}
      </div>

      {backgroundUpdating && (
        <div
          role="status"
          aria-live="polite"
          className="sr-only"
          data-testid="files-updating-bar"
        >
          <Loader2 className="size-3 animate-spin" />
          {$t('components.dashboard.sections.files-section.PersonalFilesSection.43')}
        </div>
      )}

      {showUploads && uploadItems.length > 0 && (
        <UploadQueuePanel
          items={uploadItems}
          progress={progress}
          onRetry={retryOne}
          onCancel={cancelUpload}
          onDismiss={() => setShowUploads(false)}
        />
      )}

      {/* Batch bar: sticky and stays in document flow (doesn't cover the last row); narrow screens leave 8px breathing room at the bottom */}
      {multiSelect && selected.size > 0 && (
        <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 p-2 shadow-sm backdrop-blur">
          <span className="text-xs">
            {$t('components.dashboard.sections.files-section.PersonalFilesSection.44', selectionSummary.count, fmtBytes(selectionSummary.bytes))}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={() => void batchDownload()}>
              <Download className="size-3.5" />{$t('components.dashboard.sections.files-section.PersonalFilesSection.45')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11 text-destructive sm:min-h-9"
              onClick={() => setBatchDeleteOpen(true)}
            >
              <Trash className="size-3.5" />{$t('components.dashboard.sections.files-section.PersonalFilesSection.46')}
            </Button>
            <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={clearFocusAndSelection}>
              <X className="size-3.5" />{$t('components.dashboard.sections.files-section.PersonalFilesSection.47')}
            </Button>
          </div>
        </div>
      )}

      {/* Main area: list + detail */}
      <div className="flex min-h-0 flex-1 gap-3">
        <div ref={listRef} className={cn('flex min-h-0 min-w-0 flex-1 flex-col')}>
          {staleErrorText !== '' && !searchOn && (
            <div
              role="alert"
              className="mb-2 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              <span className="min-w-0 flex-1">{$t('components.dashboard.sections.files-section.PersonalFilesSection.48', staleErrorText)}</span>
              <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={() => refetchCurrent()}>
                {$t('components.dashboard.sections.files-section.PersonalFilesSection.49')}
              </Button>
            </div>
          )}
          {searchOn ? (
            <div className="min-h-0 min-w-0 flex-1 overflow-auto">
              <FileSearchResults
                ranked={searchRanked}
                page={searchPage}
                pending={searchPending}
                error={searchErrorText}
                loadingMore={searchData.isFetchingNextPage}
                selectedPath={focusedPath}
                actions={searchRowActions}
                onActivate={activateSearchResult}
                onLoadMore={() => void searchData.fetchNextPage()}
              />
            </div>
          ) : listStatus === '404' ? (
            <div role="alert" className="rounded-xl border border-status-waiting/30 bg-status-waiting/5 p-4 text-sm text-status-waiting">
              {$t('components.dashboard.sections.files-section.PersonalFilesSection.50')}
            </div>
          ) : listStatus === 'err' ? (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              <span className="min-w-0 flex-1">{filesErrorText(listError)}</span>
              <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={() => refetchCurrent()}>
                {$t('components.dashboard.sections.files-section.PersonalFilesSection.51')}
              </Button>
            </div>
          ) : loading ? (
            <div className="space-y-2 py-3" aria-hidden="true">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-6 w-full rounded shimmer" />
              ))}
            </div>
          ) : sortedEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <FolderOpen className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-2 text-sm">{recursive ? $t('components.dashboard.sections.files-section.PersonalFilesSection.52') : $t('components.dashboard.sections.files-section.PersonalFilesSection.53')}</p>
              <Button variant="link" className="mt-1 min-h-11" onClick={() => fileInputRef.current?.click()}>
                {$t('components.dashboard.sections.files-section.PersonalFilesSection.54')}
              </Button>
            </div>
          ) : (
            <FileDropTarget
              onDrop={(files, truncated) =>
                onDrop(
                  files as unknown as { file: File; relPath: string }[],
                  truncated,
                )
              }
              dropDir={view === 'tree' ? uploadDir || null : null}
            >
              <div
                className="min-h-0 flex-1 overflow-auto"
                onKeyDown={view === 'tree' ? onTreeKeyDown : undefined}
                tabIndex={view === 'tree' ? 0 : undefined}
              >
                {view === 'list' ? (
                  <ListView
                    entries={sortedEntries}
                    dirPath={dirPath}
                    columns={columns}
                    sort={sort}
                    focusedPath={focusedPath}
                    selected={selected}
                    onSort={(key) => setSort((cur) => nextFileSort(cur, key))}
                    onRowClick={onRowClick}
                    onToggleSelect={onToggleSelect}
                    onEnterDir={(entry) => enterDir(entryRowPath(entry, dirPath))}
                    onSelectAll={() =>
                      setSelected((prev) =>
                        selectAllState(prev, visiblePaths) === 'all'
                          ? clearSelection()
                          : new Set(visiblePaths),
                      )
                    }
                    allState={selectAllState(selected, visiblePaths)}
                    actions={entryActions}
                  />
                ) : view === 'tree' ? (
                  <TreeView
                    rows={treeRows}
                    columns={columns}
                    selected={selected}
                    focusedPath={focusedPath}
                    onToggleExpand={(path) => void toggleExpand(path)}
                    onRowClick={onTreeRowClick}
                    onToggleSelect={(row, e) => onToggleSelect(row.entry, e)}
                    actions={entryActions}
                    error={Object.values(treeErrors)[0]}
                  />
                ) : (
                  <GridView
                    humanName={humanName}
                    entries={sortedEntries}
                    dirPath={dirPath}
                    selected={selected}
                    focusedPath={focusedPath}
                    multiSelect={multiSelect}
                    onRowClick={onRowClick}
                    onToggleSelect={onToggleSelect}
                    onEnterDir={(entry) => enterDir(entryRowPath(entry, dirPath))}
                  />
                )}
                {recursive && recursiveQuery.isError && (
                  <div className="flex flex-wrap items-center justify-center gap-2 py-2 text-xs text-destructive">
                    <span>{$t('components.dashboard.sections.files-section.PersonalFilesSection.55', filesErrorText(recursiveQuery.error))}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11 sm:min-h-9"
                      aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.56')}
                      onClick={() =>
                        void (recursiveQuery.isFetchNextPageError
                          ? recursiveQuery.fetchNextPage()
                          : recursiveQuery.refetch())
                      }
                    >
                      {$t('components.dashboard.sections.files-section.PersonalFilesSection.57')}
                    </Button>
                  </div>
                )}
                {recursive && recursiveQuery.hasNextPage && (
                  <div className="flex justify-center py-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11 sm:min-h-9"
                      disabled={recursiveQuery.isFetchingNextPage}
                      onClick={() => void recursiveQuery.fetchNextPage()}
                    >
                      {recursiveQuery.isFetchingNextPage ? $t('components.dashboard.sections.files-section.PersonalFilesSection.58') : $t('components.dashboard.sections.files-section.PersonalFilesSection.59')}
                    </Button>
                  </div>
                )}
              </div>
            </FileDropTarget>
          )}
        </div>

        {panes.detail === 'detail' && detailNode(detailTarget())}
        {panes.detail === 'empty-state' && entries.length > 0 && (
          <div className="hidden w-[380px] shrink-0 md:block" data-testid="files-detail-rail">
            <DetailPlaceholder mode="pick" loading={loading} empty={entries.length === 0} />
          </div>
        )}
      </div>

      {/* drawer / sheet overlays */}
      {overlayOpen && detailEntry && (
        <div
          className={cn(
            'fixed inset-0 z-40 flex bg-black/40',
            panes.overlay === 'drawer' ? 'justify-end' : 'items-end',
          )}
          role="dialog"
          aria-modal="true"
          aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.60')}
        >
          <button
            type="button"
            aria-label={$t('components.dashboard.sections.files-section.PersonalFilesSection.61')}
            className="absolute inset-0 cursor-default"
            onClick={() => setFocusedPath(null)}
          />
          <div
            className={cn(
              'relative z-10 overflow-hidden bg-card shadow-xl',
              panes.overlay === 'drawer'
                ? 'h-full w-[420px] max-w-[92vw]'
                : 'max-h-[85vh] w-full rounded-t-xl',
            )}
          >
            <div className="h-full overflow-y-auto p-2">{detailNode(detailTarget())}</div>
          </div>
        </div>
      )}

      {/* Dialogs */}
      <NewFolderDialog
        open={newFolderOpen}
        onOpenChange={setNewFolderOpen}
        targetDir={targetDir}
        onCreate={onCreateFolder}
      />
      <RenameDialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => !open && setRenameTarget(null)}
        target={renameTarget}
        onSubmit={submitRename}
      />
      <MoveDialog
        open={Boolean(moveTarget)}
        onOpenChange={(open) => !open && setMoveTarget(null)}
        target={moveTarget}
        currentDir={dirPath}
        knownDirs={knownDirs}
        onSubmit={submitMove}
      />
      <TextEditorDialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => !open && setEditTarget(null)}
        humanName={humanName}
        target={editTarget}
        onSaved={mutateDone}
      />
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        target={deleteTarget}
        onConfirm={confirmDelete}
      />
      <DeleteConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        target={null}
        count={selected.size}
        onConfirm={confirmBatchDelete}
      />
      <QuotaDialog
        open={quotaOpen}
        onOpenChange={setQuotaOpen}
        quota={quota}
        canAdmin={canAdmin}
        onSave={async (bytes) => {
          // Optimistically write the quota bar: roll back on failure; the dialog shows the error from what is thrown.
          const key = filesQueryKeys.quota(humanName);
          const prev = queryClient.getQueryData<{ usedBytes: number; quotaBytes: number | null }>(key);
          if (prev) queryClient.setQueryData(key, { ...prev, quotaBytes: bytes });
          try {
            await humanFilesApi.setQuota(humanName, bytes);
          } catch (err) {
            if (prev) queryClient.setQueryData(key, prev);
            throw err;
          }
          afterWrite('quota');
        }}
      />
      <TrashDialog
        open={trashOpen}
        onOpenChange={setTrashOpen}
        entries={(trashQuery.data ?? []) as HumanTrashEntry[]}
        status={trashQuery.isError ? 'err' : ''}
        error={trashQuery.isError ? filesErrorText(trashQuery.error) : ''}
        canAdmin={canAdmin}
        onReload={() => void trashQuery.refetch()}
        onRestore={async (entry, overwrite) => {
          await humanFilesApi.restoreTrash(humanName, entry.id, overwrite);
          // The restored item's directory may not be the current one; only invalidate related keys, and refresh corrects the current directory.
          afterWrite('restore', { dir: parentDir(entry.path) });
        }}
        onPurge={async (entry) => {
          await humanFilesApi.purgeTrash(humanName, entry.id);
          afterWrite('purge');
        }}
      />
    </div>
  );

  function detailTarget(): FileOpTarget | null {
    if (!detailEntry) return null;
    return entryToTarget(detailEntry, dirPath);
  }
}
