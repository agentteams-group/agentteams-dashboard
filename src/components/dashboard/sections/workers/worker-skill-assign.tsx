'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useSkills } from '@/hooks/use-skill-center';
import { useWorkerSkills } from '@/hooks/use-agentteams-worker-skills';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { agentteamsApi } from '@/lib/agentteams-api';
import type { WorkerResponse } from '@/lib/agentteams-api';

export function WorkerSkillAssign({
  worker,
  onSaved,
}: {
  worker: WorkerResponse;
  onSaved?: () => void;
}) {
  // 目录必须全量：stray 判定依赖完整集合。useSkills 默认 pageSize=200，
  // 超过 200 条的技能会全部落进 strays 被标「不在目录」，全量覆盖语义下
  // 可能被用户误判清掉——skills route 无硬上限（内存 slice），传大值一次取全。
  const { data: catalog = { skills: [], total: 0 } } = useSkills(undefined, undefined, 1, 10000);
  const { data: distributedSkills } = useWorkerSkills(worker.name);
  const qc = useQueryClient();
  // 仓库既有 worker 更新单一入口：统一失效集合（workers / worker-detail /
  // cluster-status）+ toast + 通知，不再自建 useMutation。
  const updateWorker = useUpdateWorker();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [inited, setInited] = useState<string | null>(null);
  // 本地基线 = 最近一次保存成功的集合。保存成功后父级 detailWorker 快照
  // 不会刷新（onSaved 只 refetch 列表），若仍拿 worker.skills 当基线，
  // dirty 恒为 true、「已保存」徽章在继续改选时也不消失。
  const [savedBase, setSavedBase] = useState<string[] | null>(null);
  // 成功提示的计数在保存成功瞬间锁定——checked 随后随用户操作继续变化，
  // 直接渲染 [...checked].length 会把「未保存的当前勾选集」当已保存数。
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [restartNote, setRestartNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // 勾选基线 = CR spec.skills。React 官方「reset state to respond to props
  // changes」模式：渲染期间按 name 重置（换 Worker / 重开详情时生效；保存
  // 成功后 prop 未变 → 不重置，避免把用户勾选冲掉）。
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

  const missingFiles = new Set(distributedSkills === undefined ? [] : catalog.skills
    .filter((skill) => checked.has(skill.name) && !distributedSkills.includes(skill.name))
    .map((skill) => skill.name));

  const hotReload = worker.skillHotReload === true;

  const handleSave = async () => {
    const skills = [...checked];
    const selectedCatalogSkills = catalog.skills.filter((skill) => checked.has(skill.name));
    const filesQueryKey = ['agentteams-worker-skills', worker.name];
    setSaving(true);
    setSaveError(null);
    setSavedCount(null);
    setRestartNote(null);
    try {
      if (selectedCatalogSkills.length > 0) {
        const installed = await agentteamsApi.listWorkerSkills(worker.name, worker.runtime);
        const toDistribute = selectedCatalogSkills.filter((skill) => !installed.skills.includes(skill.name));
        for (const skill of toDistribute) {
          const file = await (skill.source === 'nacos'
            ? agentteamsApi.downloadNacosSkill(skill.name)
            : agentteamsApi.downloadSkill(skill.name));
          const uploaded = await agentteamsApi.uploadWorkerSkill(worker.name, file, worker.runtime, { restart: false });
          if (!uploaded.success || uploaded.skillName !== skill.name) {
            throw new Error(`未能分发技能 ${skill.name}`);
          }
        }
        qc.setQueriesData<string[]>(
          { queryKey: filesQueryKey },
          [...new Set([...installed.skills, ...toDistribute.map((skill) => skill.name)])],
        );
        if (!dirty && toDistribute.length === 0) return;
      }
      const latest = await agentteamsApi.getWorker(worker.name);
      if (dirty) await updateWorker.mutateAsync({ name: worker.name, data: { skills } });

      let note: string | null = null;
      if (latest.skillHotReload !== true) {
        try {
          const reload = await agentteamsApi.restartWorker(worker.name);
          if (reload?.success === false) note = reload?.note || 'Worker 重启未确认';
        } catch (err) {
          note = err instanceof Error ? err.message : 'Worker 重启失败';
        }
      }
      setSavedBase(skills);
      setSavedCount(skills.length);
      setRestartNote(note);
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存分配失败');
    } finally {
      setSaving(false);
      void qc.invalidateQueries({ queryKey: filesQueryKey });
    }
  };

  const clearSavedBadge = () => {
    setSavedCount(null);
    setRestartNote(null);
    setSaveError(null);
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
        <p className="text-muted-foreground mb-1">技能分配</p>
        <p className="text-xs text-muted-foreground">
          技能目录为空。请先到资产中心上传技能包。
        </p>
      </div>
    );
  }

  return (
    <div className="pt-2">
      <div className="flex items-center justify-between mb-1">
        <p className="text-muted-foreground">技能分配</p>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            disabled={saving}
            onClick={() => { setChecked(new Set(allNames)); clearSavedBadge(); }}
          >
            全选
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            disabled={saving}
            onClick={() => { setChecked(new Set()); clearSavedBadge(); }}
          >
            清空
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground mb-2">
        {hotReload
          ? '保存会分发缺失的技能文件，并自动同步当前分配。'
          : '保存会分发缺失的技能文件，按当前勾选更新分配并重启 Worker。'}
        {strays.length > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            有 {strays.length} 个已分配技能不在目录中，保存前请确认是否保留。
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
              disabled={saving}
              className="accent-primary"
              checked={checked.has(s.name)}
              onChange={() => toggle(s.name)}
            />
            <span className="font-mono">{s.name}</span>
            {missingFiles.has(s.name) && <span className="text-amber-600 dark:text-amber-400">未分发</span>}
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
              disabled={saving}
              className="accent-amber-500"
              checked={checked.has(s)}
              onChange={() => toggle(s)}
            />
            <span className="font-mono">{s}</span>
            <Badge variant="outline" className="text-xs px-1 h-4 text-amber-600 dark:text-amber-400">
              不在目录
            </Badge>
          </label>
        ))}
      </div>
      {saveError && <p role="alert" className="mt-2 text-xs text-destructive">{saveError}</p>}
      <div className="flex items-center gap-2 mt-2">
        <Button
          size="sm"
          disabled={saving || (!dirty && missingFiles.size === 0)}
          onClick={handleSave}
        >
          {saving ? (
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
          ) : (
            <Check className="w-3 h-3 mr-1" />
          )}
          保存分配
        </Button>
        {savedCount !== null && (
          <span className="text-xs text-green-600 dark:text-green-400">
            已保存（{savedCount} 个技能）
          </span>
        )}
        {savedCount !== null && restartNote && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            {restartNote}（技能分配已保存，重启后生效）
          </span>
        )}
      </div>
    </div>
  );
}
