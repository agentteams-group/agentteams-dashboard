'use client';

// "浏览…" (browse) directory tree for workspace access rules (read-only version of the plugin's WorkspacePathPicker):
// root = workspace files/, subdirectories fetched only on expand (lazy), directories only; clicking one
// fills `files/<rel>` into the current path input row. The root outputs `files/**` (bare `files` is not
// a valid rule path). 403/404/endpoint failure → show "目录列表不可用", manual input unaffected.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Folder, FolderOpen, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { humanFilesApi, joinHumanDir } from '@/lib/human-files-api';
import { cn } from '@/lib/utils';
import { $t } from '@/lib/i18n';

const ROOT = '';

interface DirNode {
  status: 'loading' | 'loaded' | 'error';
  dirs: string[];
}

type DirMap = Record<string, DirNode>;

export interface PickerRow {
  /** Directory path relative to files/ ('' = root). */
  path: string;
  depth: number;
  expanded: boolean;
}

/** Visible rows = root + children of expanded directories (lazy: unfetched subdirectories still show their row names). */
export function pickerRows(dirs: DirMap, expanded: string[]): PickerRow[] {
  const rows: PickerRow[] = [];
  const walk = (rel: string, depth: number) => {
    const open = expanded.includes(rel);
    rows.push({ path: rel, depth, expanded: open });
    const children = dirs[rel]?.status === 'loaded' ? dirs[rel].dirs : [];
    if (!open) return;
    for (const child of children) walk(child, depth + 1);
  };
  walk(ROOT, 0);
  return rows;
}

/** Directory → rule path: root = files/**, others files/<rel>. */
export function dirRulePath(rel: string): string {
  return rel ? `files/${rel}` : 'files/**';
}

export function DirectoryPickerDialog({
  open,
  humanName,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  humanName: string;
  onOpenChange: (_open: boolean) => void;
  onPick: (_path: string) => void;
}) {
  const [dirs, setDirs] = useState<DirMap>({});
  const [expanded, setExpanded] = useState<string[]>([ROOT]);
  const [unavailable, setUnavailable] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  // Open generation: drop in-flight responses when switching person / reopening.
  const genRef = useRef(0);
  const nodeRefs = useRef<Array<HTMLDivElement | null>>([]);

  const load = useCallback(
    async (rel: string) => {
      const gen = genRef.current;
      setDirs((prev) => ({ ...prev, [rel]: { status: 'loading', dirs: [] } }));
      try {
        const res = await humanFilesApi.listDirectory(humanName, rel);
        if (gen !== genRef.current) return;
        const subdirs = res.entries
          .filter((entry) => entry.type === 'directory')
          .map((entry) => joinHumanDir(rel, entry.name))
          .sort((a, b) => a.localeCompare(b));
        setDirs((prev) => ({ ...prev, [rel]: { status: 'loaded', dirs: subdirs } }));
      } catch {
        if (gen !== genRef.current) return;
        setDirs((prev) => ({ ...prev, [rel]: { status: 'error', dirs: [] } }));
        if (rel === ROOT) setUnavailable(true);
      }
    },
    [humanName],
  );

  useEffect(() => {
    if (!open) return;
    genRef.current += 1;
    setDirs({});
    setExpanded([ROOT]);
    setUnavailable(false);
    setFocusIdx(0);
    nodeRefs.current = [];
    void load(ROOT);
  }, [open, humanName, load]);

  const rows = pickerRows(dirs, expanded);
  const idx = rows.length === 0 ? 0 : Math.min(focusIdx, rows.length - 1);

  const toggle = (rel: string) => {
    setExpanded((prev) => {
      if (prev.includes(rel)) return prev.filter((item) => item !== rel);
      if (dirs[rel] === undefined) void load(rel);
      return [...prev, rel];
    });
  };

  const pick = (rel: string) => {
    onPick(dirRulePath(rel));
    onOpenChange(false);
  };

  const onRowKeyDown = (i: number) => (event: React.KeyboardEvent<HTMLDivElement>) => {
    const row = rows[i];
    if (!row) return;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const next = event.key === 'ArrowDown' ? Math.min(i + 1, rows.length - 1) : Math.max(i - 1, 0);
        setFocusIdx(next);
        nodeRefs.current[next]?.focus();
        return;
      }
      case 'ArrowRight':
        event.preventDefault();
        if (!row.expanded) toggle(row.path);
        return;
      case 'ArrowLeft':
        event.preventDefault();
        if (row.expanded) {
          toggle(row.path);
          return;
        }
        if (row.path) {
          const parent = row.path.split('/').slice(0, -1).join('/');
          const parentIdx = rows.findIndex((item) => item.path === parent);
          if (parentIdx >= 0) {
            setFocusIdx(parentIdx);
            nodeRefs.current[parentIdx]?.focus();
          }
        }
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        pick(row.path);
        return;
      default:
    }
  };

  const label = (rel: string) => (rel ? rel.split('/').pop() || rel : $t('components.dashboard.sections.humans.directory-picker-dialog.label.1'));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[95vw] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.1')}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.2')}
          </DialogDescription>
        </DialogHeader>

        {unavailable ? (
          <div className="space-y-2 py-2">
            <p
              role="alert"
              className="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
            >
              {$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.3')}
            </p>
            <p className="text-xs text-muted-foreground">
              {$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.4')}
            </p>
          </div>
        ) : (
          <div
            role="tree"
            aria-label={$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.5')}
            className="max-h-[52vh] space-y-0.5 overflow-y-auto py-1"
          >
            {rows.map((row, i) => {
              const state = dirs[row.path];
              const loading = state?.status === 'loading';
              const loaded = state?.status === 'loaded';
              const hasChildren = loaded && state.dirs.length > 0;
              return (
                <div
                  key={row.path || '/'}
                  ref={(el) => {
                    nodeRefs.current[i] = el;
                  }}
                  role="treeitem"
                  aria-label={label(row.path)}
                  aria-level={row.depth + 1}
                  aria-expanded={hasChildren || !loaded ? row.expanded : undefined}
                  tabIndex={i === idx ? 0 : -1}
                  data-dir-rel={row.path}
                  className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded px-1.5 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  style={{ paddingLeft: 6 + row.depth * 16 }}
                  onClick={() => pick(row.path)}
                  onKeyDown={onRowKeyDown(i)}
                  onFocus={() => setFocusIdx(i)}
                >
                  <button
                    type="button"
                    className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    aria-label={`${row.expanded ? $t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.6') : $t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.7')} ${label(row.path)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggle(row.path);
                    }}
                  >
                    {loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ChevronRight
                        className={cn('h-3.5 w-3.5 transition-transform', row.expanded && 'rotate-90')}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                  {row.expanded ? (
                    <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <Folder className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="min-w-0 truncate">{label(row.path)}</span>
                  {row.path === ROOT && (
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">files/</span>
                  )}
                  {state?.status === 'error' && (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.8')}</span>
                  )}
                  {loaded && state.dirs.length === 0 && (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{$t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.9')}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
            {unavailable ? $t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.10') : $t('components.dashboard.sections.humans.directory-picker-dialog.DirectoryPickerDialog.11')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
