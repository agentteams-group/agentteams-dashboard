'use client';

// Artifacts (9/14 install-check feedback: "add an artifacts tab on the left, copy the plugin's artifacts feature" — direction:
// plugin Artifacts.tsx → dashboard sidebar section).
//
// Feature parity with the plugin Artifacts tab (v0.4.98 reissue 9 form):
//   · Source of truth: Controller project artifacts (#1169 endpoint; dashboard goes through the /api/agentteams/
//     projects proxy) — project → task → artifact file tree, left/right split
//   · Sorting (newest→oldest/oldest→newest/name) + team filter (frontend only)
//   · Files typed by extension (image/document/data/code/other) + icons
//   · Preview (md via MarkdownMessage, images <img>, text <pre>) + download
//     (fetch→blob; the proxy passes through the controller JSON error body → show the real reason)
//   · Degradation banner: api-not-deployed (404, not upgraded) / controller-error (5xx)
//
// 9/14 UX alignment with the plugin (five install-check items, implemented by comparing plugin Artifacts.tsx one by one):
//   ① Fix for sorting doing nothing — upstream list endpoint v1.2.3 has no created_at/updated_at (confirmed by
//     plugin comments); same multi-source fallback as pluginTs: real fields → date embedded in project_id
//     (approximated from the YYYYMMDD segment); tree node second line shows team·time so the sort result is visible
//   ② Clicking a file = open preview directly (the plugin's filename column is an openPreview link) — before, clicking a row only
//     selected it (list shrank to one row, "like opening a folder and having to open again")
//   ③ Breadcrumb to go up — top of the right pane All artifacts › project › task, every segment clickable
//   ④ Wider preview dialog — 672px (max-w-2xl) → 1024px (max-w-5xl) + 70vh content
//   ⑤ Type categories — left tree adds image/document/data/code/other category nodes (with counts),
//     selecting one filters by kind (same semantics as the plugin grouping room attachments by kind)
//
// Dashboard version differences (recorded honestly, items not copied):
//   · No "room attachment scan" fallback — the plugin's fallback scans Matrix room m.file;
//     the dashboard chat area has its own file browser, not duplicated in this section;
//   · No tree width dragging (limited sidebar space, fixed 280px);
//   · The third source of the plugin's projectActivityTs (project room last_ts) relies on the Matrix room
//     cache, which this dashboard section doesn't hold → only the field + id-embedded date sources are used.
//
// Data contract (agentteams-projects-api.ts, aligned with project_handler.go):
//   listProjects()            → { projects, degraded, degradedReason, error }
//   getProjectWorkflow(id, { includeTasks: true, teamId })
//                             → tasks_detail[]（deliverables[] + result_path）
//   getTaskArtifactUrl(id, taskId, path?)  → download/preview URL (allowlist is in the controller)

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { previewMaxBytes, previewMaxBytesLabel } from '@/lib/preview-limit';
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Database,
  Download,
  Eye,
  File,
  FileCode2,
  FileImage,
  FileText,
  FolderOpen,
  Loader2,
  SearchX,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SectionHeader } from '@/components/dashboard/section-header';
import { projectTs } from '@/lib/project-time';
import {
  getProjectWorkflow,
  getTaskArtifactUrl,
  listProjects,
  type ProjectListResponse,
  type ProjectSummary,
  type WorkflowTaskDetail,
} from '@/lib/agentteams-projects-api';
import { agentteamsApi } from '@/lib/agentteams-api';
import { MarkdownMessage } from '@/components/dashboard/sections/chat/markdown-message';
import { HtmlPreview } from '@/components/dashboard/html-preview';
import { DocumentPreview } from '@/components/dashboard/document-preview';
import { isSlideDocument } from '@/lib/document-preview';
import { $t } from '@/lib/i18n';

// ── File types (same extension grouping as plugin Artifacts.kindOf) ──────────────────
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp']);
const DOC_EXT = new Set(['md', 'markdown', 'txt', 'rst', 'pdf', 'doc', 'docx', 'html']);
const DATA_EXT = new Set(['json', 'csv', 'tsv', 'yaml', 'yml', 'xml', 'sql']);
const CODE_EXT = new Set(['py', 'ts', 'tsx', 'js', 'jsx', 'go', 'rs', 'java', 'c', 'cpp', 'sh', 'toml', 'ini']);

type ArtifactKind = 'image' | 'document' | 'data' | 'code' | 'other';

const KIND_ORDER: ArtifactKind[] = ['image', 'document', 'data', 'code', 'other'];

function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function kindOf(name: string): ArtifactKind {
  const ext = extOf(name);
  if (IMAGE_EXT.has(ext)) return 'image';
  if (DOC_EXT.has(ext)) return 'document';
  if (DATA_EXT.has(ext)) return 'data';
  if (CODE_EXT.has(ext)) return 'code';
  return 'other';
}

const KIND_META: Record<ArtifactKind, { label: string; icon: LucideIcon; className: string }> = {
  image: { get label() { return $t('components.dashboard.sections.artifacts-section.KIND_META.1'); }, icon: FileImage, className: 'text-amber-500' },
  document: { get label() { return $t('components.dashboard.sections.artifacts-section.KIND_META.2'); }, icon: FileText, className: 'text-blue-500' },
  data: { get label() { return $t('components.dashboard.sections.artifacts-section.KIND_META.3'); }, icon: Database, className: 'text-emerald-500' },
  code: { get label() { return $t('components.dashboard.sections.artifacts-section.KIND_META.4'); }, icon: FileCode2, className: 'text-violet-500' },
  other: { get label() { return $t('components.dashboard.sections.artifacts-section.KIND_META.5'); }, icon: File, className: 'text-muted-foreground' },
};

/** Unified file entry (dashboard version of the plugin FileEntry: no mxc direct-link fallback). */
interface FileEntry {
  key: string;
  name: string;
  kind: ArtifactKind;
  source: string; // project title
  taskLabel: string; // task_id / assignee
  projectId: string;
  teamId?: string;
  taskId: string;
  /** Download/preview parameter: path=undefined → result file (result_path). */
  path?: string;
}

type SortMode = 'time_desc' | 'time_asc' | 'name';

type Selection =
  | { kind: 'root' }
  | { kind: 'type'; artifactKind: ArtifactKind }
  | { kind: 'project'; projectId: string }
  | { kind: 'task'; projectId: string; taskId: string };

interface PreviewState {
  entry: FileEntry;
  status: 'loading' | 'ready' | 'binary' | 'error' | 'document';
  text?: string;
  error?: string;
}

// Preview fetch limit (F6.1 unified config, default 5MB): larger files are not previewed inline; guide to download.
const PREVIEW_MAX_BYTES = previewMaxBytes();

// projectTs (multi-source fallback timestamp) is unified in @/lib/project-time (extracted 9/16,
// reused by the projects section's topological sort).

/** Time label (same as plugin formatTime: HH:MM same day, "M月D日 HH:MM" across days). */
function formatTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  return $t('components.dashboard.sections.artifacts-section.formatTime.1', d.getMonth() + 1, d.getDate(), hh, mm);
}

export function ArtifactsSection() {
  const [data, setData] = useState<ProjectListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tasksByProject, setTasksByProject] = useState<Record<string, WorkflowTaskDetail[]>>({});
  const [tasksLoading, setTasksLoading] = useState<Record<string, boolean>>({});
  const [tasksError, setTasksError] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [projectsGroupOpen, setProjectsGroupOpen] = useState(true);
  const [selected, setSelected] = useState<Selection>({ kind: 'root' });
  const [sort, setSort] = useState<SortMode>('time_desc');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [teamNames, setTeamNames] = useState<string[]>([]);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  // Project ids whose tasks_detail was already auto-loaded (prevents duplicate fetches; cleared and refetched on manual refresh).
  const loadedRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await listProjects();
      setData(list);
      // Manual refresh = full refetch (category counts refresh too, no leftover tasks_detail from old projects).
      loadedRef.current.clear();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.1'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Team filter options (failure does not block the main flow).
    agentteamsApi
      .listTeams()
      .then((teams) => setTeamNames(teams.map((t) => t.name)))
      .catch(() => setTeamNames([]));
  }, [refresh]);

  const projects = useMemo(() => data?.projects ?? [], [data]);

  const sortedProjects = useMemo(() => {
    const list = projects.filter(
      (p) => teamFilter === 'all' || p.team_id === teamFilter,
    );
    return [...list].sort((a, b) => {
      if (sort === 'name') return (a.title || a.project_id).localeCompare(b.title || b.project_id);
      const ta = projectTs(a);
      const tb = projectTs(b);
      // Entries without a timestamp sink to the bottom
      if (ta === 0 && tb === 0) return a.title.localeCompare(b.title);
      if (ta === 0) return 1;
      if (tb === 0) return -1;
      return sort === 'time_desc' ? tb - ta : ta - tb;
    });
  }, [projects, sort, teamFilter]);

  /** Lazy-load tasks_detail when a project is expanded (as the plugin does: tree nodes fetch on demand). */
  const loadTasks = useCallback(async (project: ProjectSummary) => {
    setTasksLoading((prev) => ({ ...prev, [project.project_id]: true }));
    setTasksError((prev) => {
      const next = { ...prev };
      delete next[project.project_id];
      return next;
    });
    try {
      const wf = await getProjectWorkflow(project.project_id, {
        includeTasks: true,
        teamId: project.team_id,
      });
      setTasksByProject((prev) => ({
        ...prev,
        [project.project_id]: wf.tasks_detail ?? [],
      }));
    } catch (err) {
      setTasksError((prev) => ({
        ...prev,
        [project.project_id]: err instanceof Error ? err.message : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.2'),
      }));
    } finally {
      setTasksLoading((prev) => ({ ...prev, [project.project_id]: false }));
    }
  }, []);

  // Auto-load for categories (9/16 install-check feedback: category counts only appeared after expanding a project): once the project list
  // is ready, fetch tasks_detail for all projects automatically (concurrency 3), so type category counts/all artifacts
  // are available immediately without manual expansion.
  useEffect(() => {
    const pending = projects.filter((p) => !loadedRef.current.has(p.project_id));
    if (pending.length === 0) return;
    let i = 0;
    const worker = async () => {
      while (i < pending.length) {
        const p = pending[i++];
        loadedRef.current.add(p.project_id);
        await loadTasks(p);
      }
    };
    void Promise.all(
      Array.from({ length: Math.min(3, pending.length) }, () => worker()),
    );
  }, [projects, loadTasks]);

  const toggleProject = useCallback(
    (project: ProjectSummary) => {
      setExpanded((prev) => {
        const next = { ...prev, [project.project_id]: !prev[project.project_id] };
        if (next[project.project_id] && !tasksByProject[project.project_id]) {
          void loadTasks(project);
        }
        return next;
      });
    },
    [loadTasks, tasksByProject],
  );

  /** All artifact file entries (expanded/loaded projects only — on-demand semantics like the plugin). */
  const allFiles = useMemo<FileEntry[]>(() => {
    const out: FileEntry[] = [];
    for (const project of projects) {
      const tasks = tasksByProject[project.project_id];
      if (!tasks) continue;
      const title = project.title || project.project_id;
      for (const task of tasks) {
        const taskLabel = task.assigned_to
          ? `${task.task_id} · ${task.assigned_to}`
          : task.task_id;
        if (task.result_path) {
          out.push({
            key: `${project.project_id}/${task.task_id}/result`,
            name: task.result_path.split('/').pop() || $t('components.dashboard.sections.artifacts-section.ArtifactsSection.3'),
            kind: kindOf(task.result_path.split('/').pop() || 'result'),
            source: title,
            taskLabel,
            projectId: project.project_id,
            teamId: project.team_id,
            taskId: task.task_id,
          });
        }
        for (const d of Array.isArray(task.deliverables)
          ? task.deliverables.filter((x): x is string => typeof x === 'string')
          : []) {
          const name = d.split('/').pop() || d;
          out.push({
            key: `${project.project_id}/${task.task_id}/${d}`,
            name,
            kind: kindOf(name),
            source: title,
            taskLabel,
            projectId: project.project_id,
            teamId: project.team_id,
            taskId: task.task_id,
            path: d,
          });
        }
      }
    }
    return out;
  }, [projects, tasksByProject]);

  /** Count per type (category node badge). */
  const kindCounts = useMemo(() => {
    const counts: Record<ArtifactKind, number> = { image: 0, document: 0, data: 0, code: 0, other: 0 };
    for (const f of allFiles) counts[f.kind] += 1;
    return counts;
  }, [allFiles]);

  const visibleFiles = useMemo<FileEntry[]>(() => {
    switch (selected.kind) {
      case 'type':
        return allFiles.filter((f) => f.kind === selected.artifactKind);
      case 'task':
        return allFiles.filter(
          (f) => f.projectId === selected.projectId && f.taskId === selected.taskId,
        );
      case 'project':
        return allFiles.filter((f) => f.projectId === selected.projectId);
      case 'root':
        return allFiles;
    }
  }, [selected, allFiles]);

  const openPreview = useCallback((entry: FileEntry) => {
    if (isSlideDocument(entry.name)) {
      setPreview({ entry, status: 'document' });
      return;
    }
    const url = getTaskArtifactUrl(entry.projectId, entry.taskId, entry.path);
    setPreview({ entry, status: 'loading' });
    void (async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const body = (await res.json()) as { error?: string; message?: string };
            if (typeof body?.message === 'string' && body.message) detail = body.message;
            else if (typeof body?.error === 'string' && body.error) detail = body.error;
          } catch {
            // non-JSON error body; keep the status
          }
          setPreview({ entry, status: 'error', error: detail });
          return;
        }
        const type = res.headers.get('content-type') ?? '';
        if (entry.kind === 'image' || type.startsWith('image/')) {
          // Image: <img> uses the proxy direct link (same origin, carries session cookie)
          setPreview({ entry, status: 'ready' });
          return;
        }
        const blob = await res.blob();
        if (blob.size > PREVIEW_MAX_BYTES) {
          setPreview({ entry, status: 'binary' });
          return;
        }
        const text = await blob.text();
        // Text sniffing: containing a NUL byte is treated as binary
        if (text.includes('\u0000')) {
          setPreview({ entry, status: 'binary' });
          return;
        }
        setPreview({ entry, status: 'ready', text });
      } catch (err) {
        setPreview({ entry, status: 'error', error: err instanceof Error ? err.message : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.4') });
      }
    })();
  }, []);

  const degraded = data?.degraded ? data : null;

  /** Breadcrumb (go up a level): All artifacts › project › task, every segment clickable. */
  const breadcrumb = useMemo(() => {
    const segs: { label: string; onSelect: () => void; active: boolean }[] = [
      { label: $t('components.dashboard.sections.artifacts-section.ArtifactsSection.5'), onSelect: () => setSelected({ kind: 'root' }), active: selected.kind === 'root' },
    ];
    if (selected.kind === 'type') {
      segs.push({
        label: KIND_META[selected.artifactKind].label,
        onSelect: () => setSelected(selected),
        active: true,
      });
    }
    if (selected.kind === 'task') {
      const proj = projects.find((p) => p.project_id === selected.projectId);
      segs.push({
        label: proj?.title || proj?.project_id || selected.projectId,
        onSelect: () => setSelected({ kind: 'project', projectId: selected.projectId }),
        active: false,
      });
      segs.push({
        label: selected.taskId,
        onSelect: () => setSelected(selected),
        active: true,
      });
    }
    if (selected.kind === 'project') {
      const proj = projects.find((p) => p.project_id === selected.projectId);
      segs.push({
        label: proj?.title || proj?.project_id || selected.projectId,
        onSelect: () => setSelected(selected),
        active: true,
      });
    }
    return segs;
  }, [selected, projects]);

  return (
    <div className="space-y-4">
      <SectionHeader
        title={$t('components.dashboard.sections.artifacts-section.ArtifactsSection.6')}
        isLive
        onRefresh={() => void refresh()}
        isRefreshing={loading}
        actions={
          <div className="flex items-center gap-2">
            <Select value={sort} onValueChange={(v) => setSort(v as SortMode)}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="time_desc">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.7')}</SelectItem>
                <SelectItem value="time_asc">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.8')}</SelectItem>
                <SelectItem value="name">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.9')}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={teamFilter} onValueChange={setTeamFilter}>
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.10')}</SelectItem>
                {teamNames.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      {loadError && (
        <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <CircleAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.11', loadError)}</span>
        </div>
      )}

      {degraded && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <CircleAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-medium">
              {degraded.degradedReason === 'api-not-deployed'
                ? $t('components.dashboard.sections.artifacts-section.ArtifactsSection.12')
                : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.13')}
            </p>
            {degraded.error && (
              <p className="mt-1 break-all text-muted-foreground">{degraded.error.slice(0, 220)}</p>
            )}
            <p className="mt-1 text-muted-foreground">
              {$t('components.dashboard.sections.artifacts-section.ArtifactsSection.14')}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row items-stretch overflow-hidden rounded-lg border bg-background/40" style={{ minHeight: 420 }}>
        {/* Left pane: artifact tree (all / type categories / project→task); on small screens a full-width row with details below */}
        <div className="w-full lg:w-[280px] shrink-0 overflow-y-auto border-b lg:border-b-0 lg:border-r bg-muted/20 p-2 lg:max-h-[calc(100vh-320px)]" style={{ minHeight: 420 }}>
          <TreeRow
            label={$t('components.dashboard.sections.artifacts-section.ArtifactsSection.15')}
            icon={FolderOpen}
            selected={selected.kind === 'root'}
            onClick={() => setSelected({ kind: 'root' })}
            trailing={allFiles.length > 0 ? String(allFiles.length) : undefined}
          />
          {KIND_ORDER.map((k) => {
            const meta = KIND_META[k];
            const KindIcon = meta.icon;
            return (
              <TreeRow
                key={k}
                label={meta.label}
                icon={KindIcon}
                depth={1}
                selected={selected.kind === 'type' && selected.artifactKind === k}
                onClick={() => setSelected({ kind: 'type', artifactKind: k })}
                trailing={kindCounts[k] > 0 ? String(kindCounts[k]) : undefined}
              />
            );
          })}
          <button
            type="button"
            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs cursor-pointer hover:bg-muted"
            onClick={() => setProjectsGroupOpen((v) => !v)}
          >
            {projectsGroupOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.16')}</span>
            <span className="ml-auto text-xs text-muted-foreground">
              {sortedProjects.length > 0 ? String(sortedProjects.length) : ''}
            </span>
          </button>
          {projectsGroupOpen && (
            <>
              {sortedProjects.length === 0 && !loading && !degraded && (
                <p className="px-2 py-3 text-xs text-muted-foreground">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.17')}</p>
              )}
              {sortedProjects.map((project) => {
                const tasks = tasksByProject[project.project_id];
                const isExpanded = !!expanded[project.project_id];
                const ts = projectTs(project);
                const title = project.title || project.project_id;
                return (
                  <div key={project.project_id}>
                    <div
                      className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs cursor-pointer hover:bg-muted ${
                        selected.kind === 'project' && selected.projectId === project.project_id
                          ? 'bg-muted font-medium'
                          : ''
                      }`}
                      onClick={() => {
                        setSelected({ kind: 'project', projectId: project.project_id });
                        if (!isExpanded) void loadTasks(project);
                      }}
                    >
                      <button
                        type="button"
                        className="shrink-0 rounded p-0.5 hover:bg-muted-foreground/10"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleProject(project);
                        }}
                        aria-label={isExpanded ? $t('components.dashboard.sections.artifacts-section.ArtifactsSection.18') : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.19')}
                      >
                        {tasksLoading[project.project_id] ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="truncate" title={title}>
                            {title}
                          </span>
                          {project.status && project.status !== 'active' && (
                            <Badge variant="secondary" className="ml-auto h-4 px-1 text-xs shrink-0">
                              {project.status}
                            </Badge>
                          )}
                        </div>
                        {(project.team_id || ts > 0) && (
                          <p className="truncate text-xs text-muted-foreground">
                            {project.team_id || ''}
                            {project.team_id && ts > 0 ? ' · ' : ''}
                            {ts > 0 ? formatTime(ts) : ''}
                          </p>
                        )}
                      </div>
                    </div>
                    {isExpanded && (
                      <div className="ml-4 border-l pl-1">
                        {tasksError[project.project_id] && (
                          <p className="px-1.5 py-1 text-xs text-red-600 dark:text-red-400">
                            {tasksError[project.project_id].slice(0, 120)}
                          </p>
                        )}
                        {tasks && tasks.length === 0 && (
                          <p className="px-1.5 py-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.artifacts-section.ArtifactsSection.20')}</p>
                        )}
                        {tasks?.map((task) => {
                          const taskFiles = allFiles.filter(
                            (f) => f.projectId === project.project_id && f.taskId === task.task_id,
                          );
                          return (
                            <div
                              key={task.task_id}
                              className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs cursor-pointer hover:bg-muted ${
                                selected.kind === 'task' && selected.projectId === project.project_id && selected.taskId === task.task_id
                                  ? 'bg-muted font-medium'
                                  : ''
                              }`}
                              onClick={() =>
                                setSelected({
                                  kind: 'task',
                                  projectId: project.project_id,
                                  taskId: task.task_id,
                                })
                              }
                            >
                              <span className="truncate font-mono text-xs text-muted-foreground" title={task.task_id}>
                                {task.task_id}
                              </span>
                              {task.assigned_to && (
                                <span className="truncate text-xs text-muted-foreground">· {task.assigned_to}</span>
                              )}
                              <span className="ml-auto text-xs text-muted-foreground shrink-0">
                                {taskFiles.length > 0 ? $t('components.dashboard.sections.artifacts-section.ArtifactsSection.21', taskFiles.length) : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Right pane: breadcrumb (go up) + file list */}
        <div className="flex-1 overflow-y-auto p-3" style={{ maxHeight: 'calc(100vh - 320px)', minHeight: 420 }}>
          <nav className="mb-2 flex items-center gap-1 text-xs text-muted-foreground" aria-label={$t('components.dashboard.sections.artifacts-section.ArtifactsSection.22')}>
            {breadcrumb.map((seg, i) => (
              <span key={i} className="flex items-center gap-1 min-w-0">
                {i > 0 && (
                  <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                )}
                <button
                  type="button"
                  className={`truncate max-w-[220px] hover:text-foreground hover:underline ${
                    seg.active ? 'font-medium text-foreground cursor-default' : ''
                  }`}
                  onClick={() => !seg.active && seg.onSelect()}
                  disabled={seg.active}
                >
                  {seg.label}
                </button>
              </span>
            ))}
          </nav>
          {visibleFiles.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <SearchX className="h-8 w-8" aria-hidden="true" />
              <p className="text-xs">
                {selected.kind === 'root' && sortedProjects.length > 0
                  ? $t('components.dashboard.sections.artifacts-section.ArtifactsSection.23')
                  : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.24')}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {visibleFiles.map((entry) => {
                const meta = KIND_META[entry.kind];
                const KindIcon = meta.icon;
                return (
                  <div
                    key={entry.key}
                    className="flex items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-xs cursor-pointer hover:border-border hover:bg-muted/50"
                    onClick={() => openPreview(entry)}
                    title={$t('components.dashboard.sections.artifacts-section.ArtifactsSection.25')}
                  >
                    <KindIcon className={`h-4 w-4 shrink-0 ${meta.className}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium" title={entry.name}>
                        {entry.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {entry.source}
                        {entry.path ? '' : $t('components.dashboard.sections.artifacts-section.ArtifactsSection.26')}
                      </p>
                    </div>
                    <Badge variant="secondary" className="h-4 px-1 text-xs shrink-0">
                      {meta.label}
                    </Badge>
                    <span className="hidden text-xs text-muted-foreground sm:inline shrink-0">
                      {entry.taskLabel}
                    </span>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title={$t('components.dashboard.sections.artifacts-section.ArtifactsSection.27')}
                        onClick={() => openPreview(entry)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <ArtifactDownloadButton
                        href={getTaskArtifactUrl(entry.projectId, entry.taskId, entry.path)}
                        filename={entry.name}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Preview dialog (widened 9/14: max-w-2xl→max-w-5xl, 70vh content) */}
      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className={preview?.status === 'document'
          ? 'inset-y-0 left-auto right-0 top-0 flex h-dvh w-[min(52rem,100vw)] max-w-none translate-x-0 translate-y-0 flex-col rounded-none sm:max-w-none'
          : 'sm:max-w-5xl max-w-[95vw]'}>
          <DialogHeader>
            <DialogTitle className="truncate">
              {preview ? $t('components.dashboard.sections.artifacts-section.ArtifactsSection.28', preview.entry.name) : ''}
            </DialogTitle>
            <DialogDescription className="truncate">
              {preview ? `${preview.entry.source} · ${preview.entry.taskLabel}` : ''}
            </DialogDescription>
          </DialogHeader>
          {preview?.status === 'document' && (
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
              <DocumentPreview
                url={getTaskArtifactUrl(preview.entry.projectId, preview.entry.taskId, preview.entry.path)}
                filename={preview.entry.name}
              />
            </div>
          )}
          {preview && preview.status !== 'document' && (
            <div className="max-h-[70vh] overflow-y-auto rounded-md border bg-muted/20 p-3">
              {preview.status === 'loading' && (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {$t('components.dashboard.sections.artifacts-section.ArtifactsSection.29')}
                </div>
              )}
              {preview.status === 'error' && (
                <p className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
                  <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {$t('components.dashboard.sections.artifacts-section.ArtifactsSection.30')}{preview.error}
                </p>
              )}
              {preview.status === 'binary' && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {$t('components.dashboard.sections.artifacts-section.ArtifactsSection.31', previewMaxBytesLabel())}
                </p>
              )}
              {preview.status === 'ready' &&
                (preview.entry.kind === 'image' ? (
                  <img
                    src={getTaskArtifactUrl(preview.entry.projectId, preview.entry.taskId, preview.entry.path)}
                    alt={preview.entry.name}
                    className="max-w-full rounded-md"
                  />
                ) : ['md', 'markdown'].includes(extOf(preview.entry.name)) ? (
                  <MarkdownMessage content={preview.text ?? ''} formattedContent={undefined} />
                ) : ['html', 'htm'].includes(extOf(preview.entry.name)) ? (
                  <div className="space-y-2">
                    <div className="flex justify-end">
                      <ArtifactDownloadButton
                        href={getTaskArtifactUrl(preview.entry.projectId, preview.entry.taskId, preview.entry.path)}
                        filename={preview.entry.name}
                        withLabel
                      />
                    </div>
                    <HtmlPreview
                      html={preview.text ?? ''}
                      title={$t('components.dashboard.sections.artifacts-section.ArtifactsSection.32', preview.entry.name)}
                      baseHref={getTaskArtifactUrl(preview.entry.projectId, preview.entry.taskId, preview.entry.path)}
                    />
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
                    {preview.text}
                  </pre>
                ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TreeRow({
  label,
  icon: Icon,
  depth = 0,
  selected,
  onClick,
  trailing,
}: {
  label: string;
  icon: LucideIcon;
  depth?: number;
  selected: boolean;
  onClick: () => void;
  trailing?: string;
}) {
  return (
    <div
      className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs cursor-pointer hover:bg-muted ${
        selected ? 'bg-muted font-medium' : ''
      }`}
      style={{ marginLeft: depth * 12 }}
      onClick={onClick}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="truncate">{label}</span>
      {trailing && <span className="ml-auto text-xs text-muted-foreground">{trailing}</span>}
    </div>
  );
}

/** Download (fetch→blob; the proxy passes through the controller JSON error body → toast the real reason).
 *  Same semantics as ArtifactLink in projects-section (implemented separately to avoid cross-section coupling). */
function ArtifactDownloadButton({
  href,
  filename,
  withLabel = false,
}: {
  href: string;
  filename: string;
  withLabel?: boolean;
}) {
  const [downloading, setDownloading] = useState(false);
  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch(href, { cache: 'no-store' });
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const body = (await res.json()) as { error?: string; message?: string };
          if (typeof body?.message === 'string' && body.message) detail = body.message;
          else if (typeof body?.error === 'string' && body.error) detail = body.error;
        } catch {
          // non-JSON error body
        }
        toast.error($t('components.dashboard.sections.artifacts-section.handleDownload.1', detail));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error($t('components.dashboard.sections.artifacts-section.handleDownload.2', err instanceof Error ? err.message : String(err)));
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Button
      variant="ghost"
      size={withLabel ? 'sm' : 'icon'}
      className={withLabel ? 'h-7 text-xs' : 'h-7 w-7'}
      title={$t('components.dashboard.sections.artifacts-section.ArtifactDownloadButton.1')}
      disabled={downloading}
      onClick={() => void handleDownload()}
    >
      {downloading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {withLabel && $t('components.dashboard.sections.artifacts-section.ArtifactDownloadButton.2')}
    </Button>
  );
}
