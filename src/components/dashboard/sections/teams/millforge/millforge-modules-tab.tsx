'use client';

// "模块更新" (module update) tab of the MillForge dialog: three planes (team / manager / worker, team plane defaults to
// the current team): publish index (GET /millforge/index) × installed registry (teams/{name}/
// modules, workers|managers/{name}/plugins). One row per module: status label
// (updatable / up to date / version mismatch) + one version dropdown + one install/update button
// (no pile of per-version buttons). Install reuses the existing Controller install endpoint, with a confirmation first.
// Old Controller without this read endpoint (404/405) → that plane shows "控制器不支持", other tabs unaffected.
//
// The CodingCLI bridge (qwenpaw-qwencode-bridge / pluginId qwen-code-bridge) is not on this surface:
// it only serves QwenPaw × QwenCode, its install/update entry is fixed on the CodingCLI → QwenCode card,
// and it must be filtered out even if present in the index, to avoid two entries of one module fighting over versions.

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Download, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { agentteamsApi, type MillforgeIndexQuery, type ModuleInstallRequest } from '@/lib/agentteams-api';
import { isCodingCliBridgeModule } from '@/lib/qwen-code-bridge';
import { ApiError } from '@/lib/api-error';
import { formatErrorMessage } from '@/lib/api-error';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useManagers } from '@/hooks/use-agentteams-managers';
import {
  buildModuleVersionOptions,
  indexModules,
  installedVersionsLabel,
  moduleInstallDirection,
  moduleUpdateState,
  pickDefaultModuleVersion,
  type IndexModule,
  type MillforgeModuleEntry,
  type ModuleUpdateState,
} from '@/lib/module-updates';
import { $t } from '@/lib/i18n';

type TargetKind = 'team' | 'worker' | 'manager';
type ReleaseChannel = NonNullable<MillforgeIndexQuery['channel']>;

const CHANNELS: ReleaseChannel[] = ['alpha', 'beta', 'stable'];
const TARGET_LABELS: Record<TargetKind, string> = {
  get team() { return $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.TARGET_LABELS.1'); },
  worker: 'Worker',
  manager: 'Manager',
};

interface InstalledRow {
  module: string;
  name?: string;
  versions: string[];
  consistent?: boolean;
  loaded?: boolean;
  members?: { worker: string; version?: string; loaded: boolean }[];
}

const STATE_LABELS: Record<ModuleUpdateState | 'inconsistent', string> = {
  get 'update-available'() { return $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.STATE_LABELS.1'); },
  get uptodate() { return $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.STATE_LABELS.2'); },
  get 'not-installed'() { return $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.STATE_LABELS.3'); },
  get unknown() { return $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.STATE_LABELS.4'); },
  get inconsistent() { return $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.STATE_LABELS.5'); },
};

const STATE_CLASSES: Record<ModuleUpdateState | 'inconsistent', string> = {
  'update-available': 'text-amber-600 dark:text-amber-400 border-amber-500/40',
  uptodate: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/40',
  'not-installed': 'text-muted-foreground',
  unknown: 'text-muted-foreground',
  inconsistent: 'text-amber-600 dark:text-amber-400 border-amber-500/40',
};

/** 404/405 = the Controller does not provide the route yet (old version) → honest degradation. */
function isUnsupported(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 405);
}

async function loadInstalled(kind: TargetKind, name: string): Promise<InstalledRow[]> {
  if (kind === 'team') {
    const { modules } = await agentteamsApi.getTeamModules(name);
    return (modules ?? []).map((module) => ({
      module: module.module,
      name: module.name,
      versions: Object.keys(module.versions ?? {}),
      consistent: module.consistent,
      members: module.members,
    }));
  }
  const entries = kind === 'worker'
    ? await agentteamsApi.getWorkerPlugins(name)
    : await agentteamsApi.getManagerPlugins(name);
  return entries
    .map((entry) => ({
      module: entry.id || entry.name || '',
      name: entry.name,
      versions: entry.version ? [entry.version] : [],
      loaded: entry.loaded,
    }))
    .filter((row) => row.module.length > 0);
}

interface PendingInstall {
  entry: IndexModule;
  version: string;
  currentVersion: string | null;
  installedLabel: string;
}

function ModuleRow({
  entry,
  rawEntry,
  installed,
  canInstall,
  onStart,
}: {
  entry: IndexModule;
  rawEntry: MillforgeModuleEntry | undefined;
  installed: InstalledRow | undefined;
  canInstall: boolean;
  onStart: (_target: {
    entry: IndexModule;
    version: string;
    currentVersion: string | null;
    installedLabel: string;
  }) => void;
}) {
  const versions = installed?.versions ?? [];
  const currentVersion = versions.length === 1 ? versions[0] : null;
  const state: ModuleUpdateState | 'inconsistent' =
    installed?.consistent === false
      ? 'inconsistent'
      : moduleUpdateState(versions, entry.latest);
  const options = buildModuleVersionOptions(rawEntry, currentVersion);
  const [picked, setPicked] = useState<string | null>(() => pickDefaultModuleVersion(options));
  const versionKey = options.map((option) => option.value).join(',');

  useEffect(() => {
    setPicked(pickDefaultModuleVersion(buildModuleVersionOptions(rawEntry, currentVersion)));
  }, [versionKey, currentVersion, rawEntry]);

  const pickable =
    state === 'update-available' || state === 'not-installed' || state === 'inconsistent';
  const pickedDisabled = !!options.find((option) => option.value === picked)?.disabled;
  const direction = picked ? moduleInstallDirection(picked, currentVersion) : 'install';
  const actionLabel = state === 'inconsistent'
    ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.1')
    : direction === 'install'
      ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.2')
      : direction === 'downgrade'
        ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.3')
        : $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.4');
  const isRunner = entry.kind === 'runner';

  return (
    <div className="space-y-1.5 rounded-lg border p-2.5" data-testid={`module-row-${entry.module}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-medium">{entry.module}</span>
        {entry.pluginId && entry.pluginId !== entry.module ? (
          <span className="font-mono text-xs text-muted-foreground">{entry.pluginId}</span>
        ) : null}
        {entry.kind ? (
          <Badge variant="secondary" className="text-xs">
            {isRunner ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.5') : entry.kind}
          </Badge>
        ) : null}
        <Badge variant="outline" className={`text-xs ${STATE_CLASSES[state]}`}>
          {STATE_LABELS[state]}
        </Badge>
        {installed?.consistent === false ? (
          <Badge variant="outline" className={`text-xs ${STATE_CLASSES.inconsistent}`}>
            {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.6')}
          </Badge>
        ) : null}
        {installed?.loaded === false ? (
          <Badge variant="outline" className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.7')}
          </Badge>
        ) : null}
        <span className="ml-auto flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.8')}<span className="font-mono">{installedVersionsLabel(versions)}</span>
          </span>
          <span>
            {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.9')}<span className="font-mono">{entry.latest ?? '—'}</span>
          </span>
        </span>
      </div>

      {installed?.members && installed.members.length > 0 ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {installed.members.map((member) => (
            <span key={member.worker} className="inline-flex items-center gap-1">
              <span
                className={`size-1.5 rounded-full ${member.loaded ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`}
                aria-hidden="true"
              />
              <span className="font-mono">{member.worker}</span>
              <span className="font-mono text-muted-foreground">{member.version || '—'}</span>
            </span>
          ))}
        </div>
      ) : null}

      {entry.note ? <p className="text-xs text-muted-foreground">{entry.note}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        {!isRunner && pickable && options.length > 0 ? (
          <>
            <Select value={picked ?? undefined} onValueChange={setPicked}>
              <SelectTrigger className="h-9 min-w-40 text-xs" aria-label={$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.10', entry.module)}>
                <SelectValue placeholder={$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.11')} />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    className="text-xs"
                  >
                    {option.value}
                    {option.reason === 'current'
                      ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.12')
                      : option.reason === 'unavailable'
                        ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.13')
                        : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              className="h-9 min-h-9 min-w-24"
              disabled={!canInstall || !picked || pickedDisabled}
              onClick={() => {
                if (!picked) return;
                onStart({
                  entry,
                  version: picked,
                  currentVersion,
                  installedLabel: installedVersionsLabel(versions),
                });
              }}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {actionLabel}
            </Button>
          </>
        ) : null}
        {!canInstall && pickable ? (
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.14')}</span>
        ) : null}
        {isRunner ? (
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.15')}</span>
        ) : null}
        {!isRunner && pickable && options.length === 0 ? (
          <span className="text-xs text-muted-foreground">
            {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.16')}
          </span>
        ) : null}
        {state === 'uptodate' ? (
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.17')}</span>
        ) : null}
        {state === 'unknown' && !isRunner ? (
          <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.ModuleRow.18')}</span>
        ) : null}
      </div>
    </div>
  );
}

export function MillforgeModulesTab({
  defaultTeam,
  canInstall,
}: {
  /** Default target of the team plane (team drawer = current team). */
  defaultTeam: string;
  canInstall: boolean;
}) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState<ReleaseChannel>('beta');
  const [targetKind, setTargetKind] = useState<TargetKind>('team');
  const [teamName, setTeamName] = useState(defaultTeam);
  const [workerName, setWorkerName] = useState('');
  const [managerName, setManagerName] = useState('');
  const [pending, setPending] = useState<PendingInstall | null>(null);
  const [installing, setInstalling] = useState(false);

  const { data: teams } = useTeams();
  const { data: workers } = useWorkers();
  const { data: managers } = useManagers();

  const teamOptions = useMemo(
    () => [...(teams ?? []).map((team) => team.name)].sort((a, b) => a.localeCompare(b)),
    [teams],
  );
  const workerOptions = useMemo(
    () => [...(workers ?? []).map((worker) => worker.name)].sort((a, b) => a.localeCompare(b)),
    [workers],
  );
  const managerOptions = useMemo(
    () => [...(managers ?? []).map((manager) => manager.name)].sort((a, b) => a.localeCompare(b)),
    [managers],
  );

  // Team plane defaults to the current team; still use it when not in the list (the drawer source is the team CR).
  const target = targetKind === 'team' ? teamName : targetKind === 'worker' ? workerName : managerName;
  const targetOptions =
    targetKind === 'team' ? teamOptions : targetKind === 'worker' ? workerOptions : managerOptions;

  const indexQuery = useQuery({
    queryKey: ['millforge-index', channel],
    queryFn: () => agentteamsApi.getMillforgeIndex({ source: 'github', channel }),
    retry: 1,
    staleTime: 60_000,
  });

  const installedQuery = useQuery({
    queryKey: ['module-installed', targetKind, target],
    queryFn: () => loadInstalled(targetKind, target),
    enabled: !!target,
    retry: 1,
  });

  const installed = useMemo(
    () => (installedQuery.data ?? []).filter((row) => !isCodingCliBridgeModule(row.module)),
    [installedQuery.data],
  );
  const entries = useMemo(
    () =>
      indexModules(indexQuery.data).filter(
        (entry) => !isCodingCliBridgeModule(entry.module, entry.pluginId),
      ),
    [indexQuery.data],
  );

  const rows = useMemo(() => {
    const byKey = new Map(installed.map((row) => [row.module, row] as const));
    return entries.map((entry) => ({
      entry,
      rawEntry: indexQuery.data?.modules?.[entry.module],
      installed: byKey.get(entry.module) ?? byKey.get(entry.pluginId),
    }));
  }, [entries, installed, indexQuery.data]);

  const unmatched = useMemo(
    () =>
      installed.filter(
        (row) =>
          !entries.some((entry) => entry.module === row.module || entry.pluginId === row.module),
      ),
    [entries, installed],
  );

  const runInstall = async () => {
    if (!pending || !target) return;
    setInstalling(true);
    try {
      const body: ModuleInstallRequest = {
        module: pending.entry.module,
        source: 'github',
        channel,
        version: pending.version,
      };
      const result = targetKind === 'team'
        ? await agentteamsApi.installTeamModule(target, pending.entry.module, body)
        : targetKind === 'worker'
          ? await agentteamsApi.installWorkerPlugin(target, body)
          : await agentteamsApi.installManagerPlugin(target, body);
      const memberCount = result.updated?.length ?? 0;
      toast.success(
        $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.runInstall.2', pending.entry.module, memberCount > 0 ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.runInstall.1', memberCount) : ''),
      );
      setPending(null);
      await queryClient.invalidateQueries({ queryKey: ['module-installed'] });
    } catch (error) {
      toast.error($t('components.dashboard.sections.teams.millforge.millforge-modules-tab.runInstall.3', formatErrorMessage(error)));
    } finally {
      setInstalling(false);
    }
  };

  const indexUnsupported = isUnsupported(indexQuery.error);
  const installedUnsupported = isUnsupported(installedQuery.error);

  return (
    <div className="space-y-3" data-testid="millforge-modules-tab">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label className="text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.1')}</Label>
          <Select value={channel} onValueChange={(value) => setChannel(value as ReleaseChannel)}>
            <SelectTrigger className="h-8 w-24 text-xs" aria-label={$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.2')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHANNELS.map((value) => (
                <SelectItem key={value} value={value} className="text-xs">
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.3')}</Label>
          <Select
            value={targetKind}
            onValueChange={(value) => setTargetKind(value as TargetKind)}
          >
            <SelectTrigger className="h-8 w-28 text-xs" aria-label={$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.4')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(TARGET_LABELS) as TargetKind[]).map((kind) => (
                <SelectItem key={kind} value={kind} className="text-xs">
                  {TARGET_LABELS[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{TARGET_LABELS[targetKind]}</Label>
          <Select
            value={target || undefined}
            onValueChange={(value) => {
              if (targetKind === 'team') setTeamName(value);
              else if (targetKind === 'worker') setWorkerName(value);
              else setManagerName(value);
            }}
            disabled={targetOptions.length === 0}
          >
            <SelectTrigger className="h-8 w-44 text-xs" aria-label={TARGET_LABELS[targetKind]}>
              <SelectValue placeholder={targetOptions.length === 0 ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.5') : $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.6')} />
            </SelectTrigger>
            <SelectContent>
              {targetOptions.map((name) => (
                <SelectItem key={name} value={name} className="text-xs">
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          disabled={indexQuery.isFetching || installedQuery.isFetching}
          onClick={() => {
            void indexQuery.refetch();
            void installedQuery.refetch();
          }}
        >
          <RefreshCw
            className={`size-3.5 ${indexQuery.isFetching || installedQuery.isFetching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.7')}
        </Button>
      </div>

      {indexQuery.isLoading ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.8')}
        </p>
      ) : null}

      {indexQuery.isError ? (
        <Alert variant={indexUnsupported ? 'default' : 'destructive'} className="py-2">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>{indexUnsupported ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.9') : $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.10')}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
            <span>
              {indexUnsupported
                ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.11')
                : formatErrorMessage(indexQuery.error)}
            </span>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => void indexQuery.refetch()}>
              {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.12')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {installedQuery.isError ? (
        <Alert variant={installedUnsupported ? 'default' : 'destructive'} className="py-2">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>{installedUnsupported ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.13') : $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.14')}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2 text-xs">
            <span>
              {installedUnsupported
                ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.15', TARGET_LABELS[targetKind])
                : formatErrorMessage(installedQuery.error)}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => void installedQuery.refetch()}
            >
              {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.16')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {!target ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.17')}</p> : null}

      {!indexQuery.isLoading && !indexQuery.isError ? (
        <div className="space-y-2">
          {rows.length === 0 ? <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.18')}</p> : null}
          {rows.map(({ entry, rawEntry, installed: current }) => (
            <ModuleRow
              key={entry.module}
              entry={entry}
              rawEntry={rawEntry}
              installed={current}
              canInstall={canInstall}
              onStart={(next) => setPending(next)}
            />
          ))}
          {unmatched.length > 0 ? (
            <div className="space-y-1 pt-1">
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.19')}</p>
              <div className="flex flex-wrap gap-1">
                {unmatched.map((row) => (
                  <Badge key={row.module} variant="outline" className="font-mono text-xs">
                    {row.module}
                    {row.versions.length > 0 ? `@${row.versions.join('/')}` : ''}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open && !installing) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending
                ? `${moduleInstallDirection(pending.version, pending.currentVersion) === 'install' ? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.20') : $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.21')} ${pending.entry.module}`
                : $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.22')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.23', TARGET_LABELS[targetKind], target)}
              <span className="font-mono"> {pending?.entry.module} </span>
              {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.25', pending?.installedLabel ?? $t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.24'))}
              <span className="font-mono"> {pending?.version} </span>{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.26', channel)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={installing}>{$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.27')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={installing}
              onClick={(event) => {
                event.preventDefault();
                void runInstall();
              }}
            >
              {installing ? (
                <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {$t('components.dashboard.sections.teams.millforge.millforge-modules-tab.MillforgeModulesTab.28')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
