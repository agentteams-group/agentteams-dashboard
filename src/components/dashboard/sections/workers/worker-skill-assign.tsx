'use client';

// Skill assignment (worker × skill matrix): spec.skills checkboxes inside Worker details.
// Semantics = full overwrite (this page is authoritative): non-nil skills in PUT /workers replaces the whole list
// （controller resource_handler.go `if req.Skills != nil { worker.Spec.Skills = req.Skills }`），
// Save submits the full checked set; unchecking = removing that skill. No re-read merge before saving: this component is
// the full management surface for spec.skills, so skills written meanwhile by other entry points (upload/distribution) get overwritten —
// the UI copy already states "this page is authoritative".
// Catalog = GET /skills (same source as the skill center, MinIO skills bucket); checked baseline =
// the set of the most recent successful save (local baseline savedBase), initially = worker.skills
// (CR spec.skills). Existing entries not in the catalog are listed separately (amber mark) — the real
// scenario = leftovers in spec.skills after a catalog skill entry was deleted/renamed (catalog skill names
// are plain SkillEntry.name; in this repo nacos:// is only used as a registry URL, not a skill name
// form). A full overwrite removes the leftovers, so the user must be able to see them.
// After a successful save, explicitly restartWorker: the controller's spec hash does not include skills,
// reconcile does not recreate the container, and reconcileMemberSkills only adds files without restarting — same as
// useUploadWorkerSkill: a restart failure = soft failure (spec already persisted).
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useSkills } from '@/hooks/use-skill-center';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { agentteamsApi } from '@/lib/agentteams-api';
import type { WorkerResponse } from '@/lib/agentteams-api';
import { $t } from '@/lib/i18n';

export function WorkerSkillAssign({
  worker,
  onSaved,
}: {
  worker: WorkerResponse;
  onSaved?: () => void;
}) {
  // The catalog must be complete: stray detection depends on the full set. useSkills defaults to pageSize=200;
  // skills beyond 200 would all fall into strays, be marked "not in catalog", and under full-overwrite semantics
  // could be removed by a mistaken user — the skills route has no hard limit (in-memory slice), so pass a large value to fetch all at once.
  const { data: catalog = { skills: [], total: 0 } } = useSkills(undefined, undefined, 1, 10000);
  const qc = useQueryClient();
  // The repo's single existing entry point for worker updates: unified invalidation set (workers / worker-detail /
  // cluster-status) + toast + notification; no more hand-built useMutation.
  const updateWorker = useUpdateWorker();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [inited, setInited] = useState<string | null>(null);
  // Local baseline = set of the most recent successful save. After a successful save the parent's detailWorker snapshot
  // is not refreshed (onSaved only refetches the list); if worker.skills were still the baseline,
  // dirty would stay true and the "saved" badge would not disappear while the selection keeps changing.
  const [savedBase, setSavedBase] = useState<string[] | null>(null);
  // The count in the success message is locked at the moment of saving — checked keeps changing with user actions,
  // so rendering [...checked].length directly would count the "unsaved current selection" as saved.
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [restartNote, setRestartNote] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  // Checked baseline = CR spec.skills. React's official "reset state to respond to props
  // changes" pattern: reset by name during render (applies when switching Worker / reopening details; after a successful
  // save the prop is unchanged → no reset, so the user's selection is not wiped).
  if (inited !== worker.name) {
    setInited(worker.name);
    setChecked(new Set(worker.skills ?? []));
    setSavedBase(null);
  }

  const catalogNames = useMemo(
    () => new Set(catalog.skills.map((s) => s.name)),
    [catalog.skills],
  );
  const strays = useMemo(
    () => [...(worker.skills ?? [])].filter((s) => !catalogNames.has(s)),
    [worker.skills, catalogNames],
  );
  const baseSkills = useMemo(
    () => new Set(savedBase ?? worker.skills ?? []),
    [savedBase, worker.skills],
  );

  const dirty = useMemo(() => {
    if (inited !== worker.name) return false;
    if (checked.size !== baseSkills.size) return true;
    for (const s of checked) if (!baseSkills.has(s)) return true;
    return false;
  }, [checked, baseSkills, inited, worker.name]);

  const saving = updateWorker.isPending || restarting;

  const handleSave = async () => {
    const skills = [...checked];
    setSavedCount(null);
    setRestartNote(null);
    try {
      // non-nil skills in PUT /workers = replace the whole table (controller semantics)
      await updateWorker.mutateAsync({ name: worker.name, data: { skills } });
    } catch {
      // The failure toast is already given uniformly by onError, apart from useUpdateWorker.onSuccess
      return;
    }
    // A spec.skills change does not trigger the controller to recreate the container (the qwenpaw spec hash excludes
    // skills), so an explicit restart is required for the running Worker to load the new skill set.
    // restart failure = soft failure: spec is persisted and takes effect on the next restart/recreation
    // (same soft-failure handling as useUploadWorkerSkill).
    setRestarting(true);
    let note: string | null = null;
    try {
      const reload = await agentteamsApi.restartWorker(worker.name);
      if (reload?.success === false) note = reload?.note || $t('components.dashboard.sections.workers.worker-skill-assign.handleSave.1');
    } catch (err) {
      note = err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-skill-assign.handleSave.2');
    } finally {
      setRestarting(false);
    }
    // Move the baseline to the set just submitted → dirty drops to zero, and the "saved" badge disappears
    // via setSavedCount(null) when the selection keeps changing
    setSavedBase(skills);
    setSavedCount(skills.length);
    setRestartNote(note);
    // chips (files already distributed to disk) are invalidated too — useUpdateWorker's invalidation set does not include this query
    qc.invalidateQueries({ queryKey: ['agentteams-worker-skills', worker.name] });
    onSaved?.();
  };

  const clearSavedBadge = () => {
    setSavedCount(null);
    setRestartNote(null);
  };

  const toggle = (name: string) => {
    clearSavedBadge();
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const allNames = useMemo(
    () => [...new Set([...catalog.skills.map((s) => s.name), ...strays])],
    [catalog.skills, strays],
  );

  if (allNames.length === 0 && baseSkills.size === 0) {
    return (
      <div className="pt-2">
        <p className="text-muted-foreground mb-1">{$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.1')}</p>
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.2')}
        </p>
        <p className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.3')}
        </p>
      </div>
    );
  }

  return (
    <div className="pt-2">
      <div className="flex items-center justify-between mb-1">
        <p className="text-muted-foreground">{$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.4')}</p>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => { setChecked(new Set(allNames)); clearSavedBadge(); }}
          >
            {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.5')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => { setChecked(new Set()); clearSavedBadge(); }}
          >
            {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.6')}
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground mb-2">
        {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.7')}
        {strays.length > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.8', strays.length)}
          </span>
        )}
      </p>
      <div className="space-y-1 max-h-48 overflow-y-auto rounded-md border border-border/60 p-2">
        {catalog.skills.map((s) => (
          <label
            key={s.name}
            className="flex items-center gap-2 text-xs cursor-pointer py-0.5"
          >
            <input
              type="checkbox"
              className="accent-primary"
              checked={checked.has(s.name)}
              onChange={() => toggle(s.name)}
            />
            <span className="font-mono">{s.name}</span>
            {s.source === 'nacos' && (
              <Badge variant="secondary" className="text-xs px-1 h-4">
                nacos
              </Badge>
            )}
            {s.description && (
              <span className="text-muted-foreground truncate flex-1">
                {s.description}
              </span>
            )}
          </label>
        ))}
        {strays.map((s) => (
          <label
            key={s}
            className="flex items-center gap-2 text-xs cursor-pointer py-0.5"
          >
            <input
              type="checkbox"
              className="accent-amber-500"
              checked={checked.has(s)}
              onChange={() => toggle(s)}
            />
            <span className="font-mono">{s}</span>
            <Badge variant="outline" className="text-xs px-1 h-4 text-amber-600 dark:text-amber-400">
              {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.9')}
            </Badge>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <Button
          size="sm"
          disabled={!dirty || saving}
          onClick={handleSave}
        >
          {saving ? (
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
          ) : (
            <Check className="w-3 h-3 mr-1" />
          )}
          {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.10')}
        </Button>
        {savedCount !== null && (
          <span className="text-xs text-green-600 dark:text-green-400">
            {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.11', savedCount)}
          </span>
        )}
        {savedCount !== null && restartNote && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            {$t('components.dashboard.sections.workers.worker-skill-assign.WorkerSkillAssign.12', restartNote)}
          </span>
        )}
      </div>
    </div>
  );
}
