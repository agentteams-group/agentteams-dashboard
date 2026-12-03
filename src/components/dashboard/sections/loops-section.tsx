'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Download, Library, ListChecks, Play, RotateCcw, Save, Send, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SectionHeader } from '@/components/dashboard/section-header';
import { toast } from 'sonner';
import {
  LOOP_STATE_EVENT,
  LOOP_TEMPLATES,
  canPublish,
  canRollback,
  isValidLoopDefinition,
  templateToDraft,
  type LoopDefinition,
  type LoopEdge,
  type LoopNode,
} from '@/lib/loop-definition';
import { listProjects, getProjectWorkflow } from '@/lib/agentteams-projects-api';
import { matrixProxyFetch } from '@/lib/matrix-write';
import { useSectionStore } from '@/lib/section-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useCapabilityStore, capabilityNote } from '@/lib/capability-probe';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { currentHashParams } from '@/lib/nav-hash';
import { LoopDryRunDialog } from './loops/loop-dry-run-dialog';
import { $t } from '@/lib/i18n';

// Canvas code-split on demand (§8.4): zero canvas bytes in the main bundle (@xyflow/react ~100KB+).
const LoopCanvas = lazy(() => import('./loops/loop-canvas'));

const DRAFTS_STORAGE_KEY = 'agentteams-loop-drafts';

export interface StoredLoopDraft {
  id: string;
  name: string;
  definition: LoopDefinition;
}

/** Exported to the command palette: global search must hit loops, which exist only in local drafts. */
export function readDrafts(): StoredLoopDraft[] {
  try {
    const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredLoopDraft[]) : [];
    return parsed.filter((d) => isValidLoopDefinition(d.definition));
  } catch {
    return [];
  }
}

function writeDrafts(drafts: StoredLoopDraft[]): void {
  try {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    /* localStorage unavailable */
  }
}

/** Write the loop definition to the room (reuses the state-event BFF; admin). */
async function publishLoopToRoom(roomId: string, def: LoopDefinition): Promise<void> {
  // The state-event BFF only accepts the com.agentteams.* prefix — loop definitions reuse it directly.
  const res = await matrixProxyFetch(`/api/matrix/rooms/${encodeURIComponent(roomId)}/state-event`, {
    method: 'POST',
    body: JSON.stringify({
      eventType: LOOP_STATE_EVENT,
      stateKey: `loop:${def.id}:v${def.version}`,
      content: def,
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error ?? $t('components.dashboard.sections.loops-section.publishLoopToRoom.1', res.status));
  }
}

export function LoopsSection() {
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const currentUserId = useMatrixStore((s) => s.userId);
  const roomMeta = useRoomMetaStore((s) => s.meta);
  const loopsWrite = useCapabilityStore((s) => s.loopsWrite);
  const probeLoops = useCapabilityStore((s) => s.probeLoops);

  const [drafts, setDrafts] = useState<StoredLoopDraft[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<LoopDefinition | null>(null);
  const [bindRoomId, setBindRoomId] = useState<string>('');

  // F5.6: probe loops write capability on entering the loops area (404 = not wired → degradation badge).
  useEffect(() => {
    void probeLoops();
  }, [probeLoops]);

  useEffect(() => {
    setDrafts(readDrafts());
  }, []);

  // Command palette deep link (`#workbench/loop?loop=<id>`): drafts load asynchronously from localStorage,
  // so the target can only be matched once drafts arrive; searching again while already on the loops page relies on hashchange
  // to rerun.
  useEffect(() => {
    const apply = () => {
      const target = currentHashParams()?.get('loop');
      if (!target) return;
      if (drafts.some((d) => d.id === target)) setSelectedId(target);
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, [drafts]);

  const roomOptions = useMemo(
    () =>
      Object.entries(roomMeta)
        .filter(([, meta]) => Boolean(meta.roomName))
        .map(([id, meta]) => ({ id, name: meta.roomName! })),
    [roomMeta],
  );

  const selected = useMemo(
    () => drafts.find((d) => d.id === selectedId) ?? null,
    [drafts, selectedId],
  );

  useEffect(() => {
    setEditing(selected?.definition ?? null);
  }, [selected]);

  const persistDrafts = useCallback((next: StoredLoopDraft[]) => {
    setDrafts(next);
    writeDrafts(next);
  }, []);

  const instantiateTemplate = (tpl: (typeof LOOP_TEMPLATES)[number]) => {
    const def = templateToDraft(tpl, currentUserId ?? 'unknown');
    const stored: StoredLoopDraft = { id: `${def.id}-${Date.now().toString(36)}`, name: def.name, definition: def };
    persistDrafts([stored, ...drafts]);
    setSelectedId(stored.id);
    toast.success($t('components.dashboard.sections.loops-section.instantiateTemplate.1', def.name));
  };

  const saveDraft = () => {
    if (!editing || !selected) return;
    const next = drafts.map((d) =>
      d.id === selected.id ? { ...d, name: editing.name, definition: { ...editing, status: 'draft' as const } } : d,
    );
    persistDrafts(next);
    toast.success($t('components.dashboard.sections.loops-section.saveDraft.1'));
  };

  const publish = async () => {
    if (!editing || !selected) return;
    if (userLevel < 3) {
      toast.error($t('components.dashboard.sections.loops-section.publish.1'));
      return;
    }
    const check = canPublish(editing);
    if (!check.ok) {
      toast.error(check.reason ?? $t('components.dashboard.sections.loops-section.publish.2'));
      return;
    }
    if (!bindRoomId) {
      toast.error($t('components.dashboard.sections.loops-section.publish.3'));
      return;
    }
    const version: LoopDefinition = {
      ...editing,
      status: 'published',
      publishedBy: currentUserId ?? 'unknown',
      publishedAt: Date.now(),
    };
    try {
      await publishLoopToRoom(bindRoomId, version);
      const next = drafts.map((d) =>
        d.id === selected.id ? { ...d, definition: version } : d,
      );
      persistDrafts(next);
      toast.success($t('components.dashboard.sections.loops-section.publish.4', version.version));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.loops-section.publish.5'));
    }
  };

  const [dryRunOpen, setDryRunOpen] = useState(false);

  const rollback = async () => {
    if (!editing || !selected) return;
    if (userLevel < 3) {
      toast.error($t('components.dashboard.sections.loops-section.rollback.1'));
      return;
    }
    const check = canRollback(editing);
    if (!check.ok) {
      toast.error(check.reason ?? $t('components.dashboard.sections.loops-section.rollback.2'));
      return;
    }
    const nextVersion = editing.version + 1;
    const rolledBackDef: LoopDefinition = {
      ...editing,
      version: nextVersion,
      status: 'rolled_back',
      updatedAt: Date.now(),
      updatedBy: currentUserId ?? 'unknown',
    };
    const next = drafts.map((d) =>
      d.id === selected.id ? { ...d, name: rolledBackDef.name, definition: rolledBackDef } : d,
    );
    persistDrafts(next);
    setEditing(rolledBackDef);
    toast.success($t('components.dashboard.sections.loops-section.rollback.3', nextVersion));
  };

  const exportJson = () => {
    if (!editing) return;
    const blob = new Blob([JSON.stringify(editing, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${editing.id}-v${editing.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJson = (file: File) => {
    void file.text().then((text) => {
      try {
        const parsed = JSON.parse(text) as LoopDefinition;
        if (!isValidLoopDefinition(parsed)) throw new Error($t('components.dashboard.sections.loops-section.importJson.1'));
        const stored: StoredLoopDraft = {
          id: `${parsed.id}-import-${Date.now().toString(36)}`,
          name: parsed.name,
          definition: { ...parsed, status: 'draft', version: 1 },
        };
        persistDrafts([stored, ...drafts]);
        setSelectedId(stored.id);
        toast.success($t('components.dashboard.sections.loops-section.importJson.2', parsed.name));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.loops-section.importJson.3'));
      }
    });
  };

  const rooms = roomOptions.length > 0 ? roomOptions : Object.entries(roomMeta).map(([id]) => ({ id, name: id }));

  // ── F5.4 run instances: project list + save a past run as a loop (reuses F5.5) ──
  const [showRuns, setShowRuns] = useState(false);
  const projectsQuery = useQuery({
    queryKey: ['loops-run-instances'],
    queryFn: listProjects,
    enabled: showRuns,
    refetchInterval: 15000,
    staleTime: 5000,
  });

  const saveRunAsLoop = async (runId: string, teamId?: string) => {
    try {
      const wf = await getProjectWorkflow(runId, { includeTasks: true, teamId });
      const nodesById = new Map(wf.nodes.map((n) => [n.id, n]));
      const loopNodes: LoopNode[] = wf.nodes.map((n) => ({
        id: n.id,
        type: n.id === 'start' ? 'start' : n.id === 'end' ? 'end' : 'agent',
        label: n.name || n.id,
        ...(n.assignee ? { assignee: n.assignee } : {}),
      }));
      const loopEdges: LoopEdge[] = wf.edges.map((e, i) => ({
        id: `e${i}`,
        source: e.source,
        target: e.target,
        ...(e.conditional === true ? { conditional: true } : {}),
      }));
      if (!nodesById.has('start')) {
        loopNodes.unshift({ id: 'start', type: 'start', label: $t('components.dashboard.sections.loops-section.saveRunAsLoop.1') });
      }
      if (!nodesById.has('end')) {
        loopNodes.push({ id: 'end', type: 'end', label: $t('components.dashboard.sections.loops-section.saveRunAsLoop.2') });
      }
      const def: LoopDefinition = {
        id: `loop-${runId}`,
        name: $t('components.dashboard.sections.loops-section.saveRunAsLoop.3', wf.title || runId),
        description: $t('components.dashboard.sections.loops-section.saveRunAsLoop.4'),
        version: 1,
        status: 'draft',
        nodes: loopNodes,
        edges: loopEdges,
        updatedAt: Date.now(),
        updatedBy: currentUserId ?? 'unknown',
      };
      if (!isValidLoopDefinition(def)) throw new Error($t('components.dashboard.sections.loops-section.saveRunAsLoop.5'));
      const stored = { id: def.id, name: def.name, definition: def };
      persistDrafts([stored, ...drafts]);
      setSelectedId(stored.id);
      setShowRuns(false);
      toast.success($t('components.dashboard.sections.loops-section.saveRunAsLoop.6', def.name));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : $t('components.dashboard.sections.loops-section.saveRunAsLoop.7'));
    }
  };

  const openRunInTaskCenter = (runId: string, teamId?: string) => {
    useHitlInboxStore.getState().setPendingProjectKey({ id: runId, ...(teamId ? { team: teamId } : {}) });
    useSectionStore.getState().setActiveSection('tasks');
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={$t('components.dashboard.sections.loops-section.LoopsSection.1')}
      />

      {/* F5.6 capability badge (§7.4 visible degradation): always shown while the loops write API is not wired */}
      {!loopsWrite && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{capabilityNote('loopsWrite')}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
        {/* Left column: template library + my loops */}
        <div className="space-y-3">
          <Card className="py-3">
            <CardContent className="px-3 space-y-2">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Library className="h-3.5 w-3.5" aria-hidden="true" />
                {$t('components.dashboard.sections.loops-section.LoopsSection.2')}
              </p>
              {LOOP_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => instantiateTemplate(tpl)}
                  className="w-full text-left rounded-md border border-border/60 hover:border-sky-500/40 hover:bg-accent/50 px-2.5 py-1.5 transition-colors"
                >
                  <span className="block text-xs font-medium">{tpl.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{tpl.description}</span>
                </button>
              ))}
            </CardContent>
          </Card>

          <Card className="py-3">
            <CardContent className="px-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-muted-foreground">{$t('components.dashboard.sections.loops-section.LoopsSection.3', drafts.length)}</p>
                <label className="cursor-pointer text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  {$t('components.dashboard.sections.loops-section.LoopsSection.4')}
                  <input
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) importJson(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className={`w-full text-left rounded-md border px-2.5 py-1.5 transition-colors ${
                    selectedId === d.id ? 'border-sky-500/60 bg-sky-500/10' : 'border-border/60 hover:bg-accent/50'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">{d.name}</span>
                    <Badge variant="outline" className="text-xs shrink-0">
                      v{d.definition.version} · {d.definition.status === 'published' ? $t('components.dashboard.sections.loops-section.LoopsSection.5') : $t('components.dashboard.sections.loops-section.LoopsSection.6')}
                    </Badge>
                  </span>
                </button>
              ))}
              {drafts.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.loops-section.LoopsSection.7')}
                </p>
              )}
            </CardContent>
          </Card>

          {/* F5.4 run instances (P0 read-only subitem): project list → task center detail / save as loop */}
          <Card className="py-3">
            <CardContent className="px-3 space-y-2">
              <button
                type="button"
                onClick={() => setShowRuns((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold text-muted-foreground"
              >
                <span className="flex items-center gap-1.5">
                  <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.loops-section.LoopsSection.8')}
                </span>
                <span className="text-xs">{showRuns ? $t('components.dashboard.sections.loops-section.LoopsSection.9') : $t('components.dashboard.sections.loops-section.LoopsSection.10')}</span>
              </button>
              {showRuns && (
                <div className="space-y-1">
                  {projectsQuery.isLoading && (
                    <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.loops-section.LoopsSection.11')}</p>
                  )}
                  {projectsQuery.data?.projects.slice(0, 10).map((p) => (
                    <div key={p.project_id} className="rounded-md border border-border/60 px-2 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium truncate">{p.title}</span>
                        <Badge variant="outline" className="text-xs shrink-0">
                          {p.status}
                        </Badge>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-5 px-1.5 text-xs"
                          onClick={() => openRunInTaskCenter(p.project_id, p.team_id)}
                        >
                          {$t('components.dashboard.sections.loops-section.LoopsSection.12')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-5 px-1.5 text-xs"
                          onClick={() => void saveRunAsLoop(p.project_id, p.team_id)}
                        >
                          {$t('components.dashboard.sections.loops-section.LoopsSection.13')}
                        </Button>
                      </div>
                    </div>
                  ))}
                  {projectsQuery.data?.projects.length === 0 && (
                    <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.loops-section.LoopsSection.14')}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right column: canvas + toolbar */}
        <Card className="py-3">
          <CardContent className="px-3 space-y-3">
            {!editing ? (
              <div className="flex h-[480px] items-center justify-center text-sm text-muted-foreground">
                {$t('components.dashboard.sections.loops-section.LoopsSection.15')}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <Input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="h-8 w-56 text-sm"
                    aria-label={$t('components.dashboard.sections.loops-section.LoopsSection.16')}
                  />
                  <Badge variant="outline" className="text-xs">
                    v{editing.version} ·{' '}
                    {editing.status === 'published'
                      ? $t('components.dashboard.sections.loops-section.LoopsSection.17')
                      : editing.status === 'rolled_back'
                        ? $t('components.dashboard.sections.loops-section.LoopsSection.18')
                        : $t('components.dashboard.sections.loops-section.LoopsSection.19')}
                  </Badge>
                  <span className="ml-auto flex items-center gap-1.5 flex-wrap">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 text-xs"
                      onClick={() => setDryRunOpen(true)}
                      title={$t('components.dashboard.sections.loops-section.LoopsSection.20')}
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.loops-section.LoopsSection.21')}
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={saveDraft}>
                      <Save className="h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.loops-section.LoopsSection.22')}
                    </Button>
                    <NativeSelect
                      value={bindRoomId}
                      onChange={(e) => setBindRoomId(e.target.value)}
                      className="h-7 rounded-md border border-border/60 bg-background/60 px-1.5 text-xs"
                      aria-label={$t('components.dashboard.sections.loops-section.LoopsSection.23')}
                    >
                      <option value="">{$t('components.dashboard.sections.loops-section.LoopsSection.24')}</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 text-xs"
                      onClick={() => void publish()}
                      disabled={userLevel < 3}
                      title={userLevel < 3 ? $t('components.dashboard.sections.loops-section.LoopsSection.25') : $t('components.dashboard.sections.loops-section.LoopsSection.26')}
                    >
                      <Send className="h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.loops-section.LoopsSection.27')}
                    </Button>
                    {editing.status === 'published' && editing.version > 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 text-xs border-amber-500/40 text-amber-600 dark:text-amber-400"
                        onClick={() => void rollback()}
                        disabled={userLevel < 3}
                        title={$t('components.dashboard.sections.loops-section.LoopsSection.28')}
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        {$t('components.dashboard.sections.loops-section.LoopsSection.29')}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={exportJson}>
                      <Download className="h-3 w-3" aria-hidden="true" />
                      {$t('components.dashboard.sections.loops-section.LoopsSection.30')}
                    </Button>
                  </span>
                </div>

                <Suspense
                  fallback={
                    <div className="h-[480px] flex items-center justify-center text-sm text-muted-foreground">
                      {$t('components.dashboard.sections.loops-section.LoopsSection.31')}
                    </div>
                  }
                >
                  <LoopCanvas
                    definition={editing}
                    onChange={setEditing}
                    readOnly={false}
                  />
                </Suspense>

                <p className="text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.loops-section.LoopsSection.32')}
                </p>

                <LoopDryRunDialog
                  definition={editing}
                  open={dryRunOpen}
                  onOpenChange={setDryRunOpen}
                />
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
