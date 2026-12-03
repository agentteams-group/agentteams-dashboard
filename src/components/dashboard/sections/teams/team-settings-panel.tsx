'use client';

// Team settings panel (body without Sheet / Dialog): the single implementation shared by the inline detail on the
// "Teams & Agents" page and TeamDrawer (F7 single source). Aligned with the workbench plugin's "configure team"
// tabs: basic info / member management / Agent management.
//
// Save boundaries (consistent with the plugin):
//   · basic info (incl. heartbeat interval / subagent default model) + team LLM tuning = a single
//     PUT /teams (field-level diff; blank heartbeat/subagent = null to clear);
//   · team members = PUT /teams (full replacement of workerMembers) + only for changed rows
//     PUT /workers {model, modelProvider?}；
//   · team skills / assignment matrix / MCP = each saved independently (PUT /workers).
//
// Team deletion has a 6-second undo (plugin doDeleteTeam semantics): snapshot first (including
// workerMembers / heartbeatEvery / peerMentions / subagentModel），
// after successful deletion toast.warning + "Undo (rebuild from snapshot)" = createTeam.

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Loader2,
  Puzzle,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TeamAssistantButton } from './team-assistant-button';
import { TeamDeleteDialog } from './team-delete-dialog';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { CopyButton } from '@/components/dashboard/copy-button';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { StatusDot } from '@/components/dashboard/status-dot';
import { useCreateTeam, useDeleteTeam, useUpdateTeam } from '@/hooks/use-agentteams-mutations';
import { teamHumanMembers, type TeamResponse, type WorkerResponse } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { getRuntimeMeta } from '@/lib/runtime-meta';
import { pickLlmTuning } from '@/lib/llm-tuning';
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { computeTeamAnalytics } from '@/lib/team-analytics';
import { toast } from 'sonner';

import { TeamMembersPanel } from './team-members-panel';
import { TeamUsersPanel } from './team-users-panel';
import { TeamSkillsPanel } from './team-skills-panel';
import {
  buildBasicDraft,
  buildBasicUpdate,
  type TeamBasicDraft,
} from './team-drawer-logic';
import { $t } from '@/lib/i18n';

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <span className="w-24 shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 text-xs">{children}</span>
    </div>
  );
}

function SettingsSection({
  title,
  icon: Icon,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  icon: typeof Users;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-lg border">
      <div className="flex min-w-0 items-center gap-1 pr-1.5">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 p-2.5 text-left text-xs font-semibold hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{title}</span>
          <ChevronDown
            className={`ml-auto size-3.5 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>
      {expanded && <div className="min-w-0 border-t p-2.5">{children}</div>}
    </section>
  );
}

export type TeamSettingsPanelProps = {
  team: TeamResponse;
  /** All teams (the reference set for deciding unassigned Workers). */
  allTeams?: TeamResponse[];
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onChanged?: () => void;
  /** Callback after successful deletion (drawer = close it; inline page = clear selection and fall back). */
  onDeleted?: () => void;
  initialTab?: string;
  chrome?: 'full' | 'section';
};

/**
 * Panel root: title bar (name + phase + save) + scrollable section body.
 * Callers must remount keyed by team.name, guaranteeing "switching teams rebuilds the draft, same team keeps it".
 */
export function TeamSettingsPanel({
  team,
  workers,
  modelOptions,
  sessionIssue,
  userLevel,
  onChanged,
  onDeleted,
  initialTab,
  chrome = 'full',
}: TeamSettingsPanelProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const initial = initialTab && ['basic', 'users', 'agents'].includes(initialTab) ? initialTab : 'basic';
  const [tab, setTab] = useState(initial);
  const [visitedTabs, setVisitedTabs] = useState(() => new Set([initial]));
  const { data: humans = [] } = useHumans();
  const humanNames = new Set([
    ...teamHumanMembers(team).map((member) => member.name),
    ...humans.filter((human) => human.accessibleTeams?.includes(team.name)).map((human) => human.name),
    ...(team.admin?.name ? [team.admin.name] : []),
  ]);
  const agentCount = new Set([...(team.workerNames ?? []), ...(team.leaderName ? [team.leaderName] : [])]).size;
  const [basic, setBasic] = useState<TeamBasicDraft>(() => buildBasicDraft(team));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const updateTeam = useUpdateTeam();
  const deleteTeam = useDeleteTeam();
  const createTeam = useCreateTeam();

  const analytics = useMemo(() => computeTeamAnalytics(team, workers), [team, workers]);
  const failureSummary = /matrix/i.test(team.message) && /connection refused|ECONNREFUSED/i.test(team.message)
    ? $t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.1')
    : $t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.2');
  const showPeerMentions = typeof team.peerMentions === 'boolean';
  const teamLeader = workers.find(worker => worker.name === team.leaderName);
  const supportsHeartbeat = getRuntimeMeta(teamLeader?.runtime)?.supportsAutonomousHeartbeat === true &&
    (teamLeader?.autonomousChecksAvailable ?? teamLeader?.runtime === 'openclaw');

  const toggle = (id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveBasic = async () => {
    if (saving) return;
    const data = buildBasicUpdate(team, basic, pickLlmTuning(team));
    if (Object.keys(data).length === 0) {
      toast.info($t('components.dashboard.sections.teams.team-settings-panel.handleSaveBasic.1'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updateTeam.mutateAsync({ name: team.name, data });
      // Report honestly the silent ignores of the upstream PUT (empty description / workerIdleTimeout not accepted).
      const nextNotices: string[] = [];
      if (data.description !== undefined && (updated?.description ?? '') !== data.description) {
        nextNotices.push($t('components.dashboard.sections.teams.team-settings-panel.handleSaveBasic.2'));
      }
      if (
        data.workerIdleTimeout !== undefined &&
        (updated?.workerIdleTimeout ?? '').trim() !== (data.workerIdleTimeout ?? '').trim()
      ) {
        nextNotices.push(
          $t('components.dashboard.sections.teams.team-settings-panel.handleSaveBasic.3'),
        );
      }
      if (data.leaderResponsibilities !== undefined && (updated?.leaderResponsibilities ?? '') !== data.leaderResponsibilities) {
        nextNotices.push($t('components.dashboard.sections.teams.team-settings-panel.handleSaveBasic.4'));
      }
      if (data.teamName && (updated?.teamName ?? '') !== data.teamName) {
        nextNotices.push($t('components.dashboard.sections.teams.team-settings-panel.handleSaveBasic.5'));
      }
      setNotices(nextNotices);
      onChanged?.();
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting || userLevel < 3) return;
    setDeleting(true);
    // Snapshot before deletion (plugin doDeleteTeam): undo = rebuild via createTeam from the snapshot.
    const snapshot = {
      name: team.name,
      ...(team.teamName ? { teamName: team.teamName } : {}),
      ...(team.description ? { description: team.description } : {}),
      ...(team.githubRepository ? { githubRepository: team.githubRepository } : {}),
      ...(team.leaderResponsibilities ? { leaderResponsibilities: team.leaderResponsibilities } : {}),
      ...(team.leaderName ? { leader: { name: team.leaderName } } : {}),
      workerNames: (team.workerNames ?? []).filter(Boolean),
      ...(team.heartbeatEvery ? { heartbeatEvery: team.heartbeatEvery } : {}),
      ...(typeof team.peerMentions === 'boolean' ? { peerMentions: team.peerMentions } : {}),
      ...(team.subagentModel ? { subagentModel: team.subagentModel } : {}),
    };
    try {
      await deleteTeam.mutateAsync(team.name);
      setDeleteOpen(false);
      onDeleted?.();
      toast.warning($t('components.dashboard.sections.teams.team-settings-panel.handleDelete.1', team.name), {
        duration: 6000,
        action: {
          label: $t('components.dashboard.sections.teams.team-settings-panel.handleDelete.2'),
          onClick: () => {
            createTeam.mutate(snapshot, {
              onSuccess: () => {
                toast.success($t('components.dashboard.sections.teams.team-settings-panel.handleDelete.3', team.name));
                onChanged?.();
              },
              onError: (err) => {
                toast.error($t('components.dashboard.sections.teams.team-settings-panel.handleDelete.4', formatErrorMessage(err)));
              },
            });
          },
        },
      });
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div data-slot="team-drawer-body" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
      {(chrome === 'full' || tab === 'basic') && <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
        {chrome === 'full' && <><Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{team.name}</span></>}
        <div className="flex min-h-8 shrink-0 items-center gap-2">
          {chrome === 'full' && <PhaseBadge kind="team" phase={team.phase} />}
          {tab === 'basic' && <Button size="sm" data-testid="basic-save" disabled={saving} onClick={() => void handleSaveBasic()}>
            {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
            {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.3')}
          </Button>}
        </div>
      </div>}

      <Tabs value={tab} onValueChange={(next) => {
        setTab(next);
        setVisitedTabs((previous) => new Set([...previous, next]));
      }} className="min-h-0 flex-1 gap-0">
        {chrome === 'full' && <div className="shrink-0 border-b px-4 py-3">
          <TabsList aria-label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.4')} className="grid h-10 w-full max-w-lg grid-cols-3">
            <TabsTrigger value="basic">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.5')}</TabsTrigger>
            <TabsTrigger value="users">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.6')}<span className="text-xs text-muted-foreground">{humanNames.size}</span></TabsTrigger>
            <TabsTrigger value="agents">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.7')}<span className="text-xs text-muted-foreground">{agentCount}</span></TabsTrigger>
          </TabsList>
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <TabsContent value="basic" forceMount hidden={tab !== 'basic'} className="m-0 space-y-5">
            {team.phase === 'Failed' && team.message ? (
              <Alert className="min-w-0 border-destructive/20 bg-destructive/5 px-3 py-2.5 text-destructive">
                <AlertTriangle aria-hidden="true" />
                <AlertTitle className="text-xs">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.8')}</AlertTitle>
                <AlertDescription className="min-w-0 w-full gap-2 text-xs">
                  <p>{failureSummary}</p>
                  <details className="w-full min-w-0 border-t border-destructive/10 pt-2">
                    <summary className="cursor-pointer rounded-sm text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.9')}</summary>
                    <div className="mt-2 flex min-w-0 items-start gap-2 rounded-md border bg-background/80 p-2">
                      <pre className="max-h-32 min-w-0 flex-1 overflow-y-auto font-mono text-xs leading-5 break-all whitespace-pre-wrap">{team.message}</pre>
                      <CopyButton text={team.message} label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.10')} className="shrink-0" />
                    </div>
                  </details>
                </AlertDescription>
              </Alert>
            ) : null}

            <dl className="grid grid-cols-1 gap-x-8 gap-y-5 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2">
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.11')}</dt><dd className="text-sm">{humans.find((human) => human.name === team.admin?.name)?.displayName || team.admin?.name || $t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.12')}</dd></div>
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.45')}</dt><dd className="break-all text-sm">{team.leaderName || $t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.13')}</dd></div>
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.14')}</dt><dd className="text-sm">{humanNames.size}</dd></div>
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.15')}</dt><dd className="text-sm">{agentCount}</dd></div>
            </dl>
            <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="team-drawer-team-name" className="text-xs">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.16')}
              </Label>
              <Input
                id="team-drawer-team-name"
                className="min-h-11 text-xs sm:min-h-9"
                value={basic.teamName}
                placeholder={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.17')}
                onChange={(event) => setBasic({ ...basic, teamName: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="team-drawer-description" className="text-xs">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.18')}
              </Label>
              <Textarea
                id="team-drawer-description"
                className="min-h-16 text-xs"
                rows={2}
                value={basic.description}
                placeholder={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.19')}
                onChange={(event) => setBasic({ ...basic, description: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="team-drawer-leader-responsibilities" className="text-xs">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.20')}
              </Label>
              <Textarea
                id="team-drawer-leader-responsibilities"
                className="min-h-16 text-xs"
                rows={3}
                maxLength={4000}
                aria-describedby="team-drawer-leader-responsibilities-hint"
                value={basic.leaderResponsibilities}
                onChange={(event) => setBasic({ ...basic, leaderResponsibilities: event.target.value })}
              />
              <p id="team-drawer-leader-responsibilities-hint" className="text-xs text-muted-foreground">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.21')}
              </p>
            </div>

            {notices.length > 0 && (
              <div role="status" className="space-y-1 rounded-md border border-status-waiting/30 bg-status-waiting/10 p-2">
                {notices.map((notice) => (
                  <p key={notice} className="text-xs text-status-waiting">
                    {notice}
                  </p>
                ))}
              </div>
            )}
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            </div>
            <SettingsSection title={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.22')} icon={SlidersHorizontal} expanded={expanded.has('advanced')} onToggle={() => toggle('advanced')}>
              <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="team-drawer-idle-timeout" className="text-xs">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.23')}
              </Label>
              <Input
                id="team-drawer-idle-timeout"
                className="min-h-11 text-xs sm:min-h-9"
                value={basic.workerIdleTimeout}
                placeholder="720m"
                onChange={(event) =>
                  setBasic({ ...basic, workerIdleTimeout: event.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="team-drawer-heartbeat" className="text-xs">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.24')}
              </Label>
              <Input
                id="team-drawer-heartbeat"
                disabled={!supportsHeartbeat}
                className="min-h-11 text-xs sm:min-h-9"
                value={basic.heartbeatEvery}
                placeholder={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.25')}
                onChange={(event) =>
                  setBasic({ ...basic, heartbeatEvery: event.target.value })
                }
              />
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.26')}</p>
              {!supportsHeartbeat && <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.27')}</p>}
            </div>
            {showPeerMentions && (
              <div className="flex min-h-11 items-center gap-2">
                <Switch
                  id="team-drawer-peer-mentions"
                  checked={basic.peerMentions ?? false}
                  onCheckedChange={(checked) => setBasic({ ...basic, peerMentions: checked })}
                />
                <Label htmlFor="team-drawer-peer-mentions" className="text-xs">
                  {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.28')}
                </Label>
              </div>
            )}

              </div>
            </SettingsSection>
            <SettingsSection title={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.29')} icon={Users} expanded={expanded.has('status')} onToggle={() => toggle('status')}>
            <div className="mb-2"><TeamAssistantButton team={team} /></div>
            <div className="space-y-1 rounded-md bg-muted/20 p-2">
              <SummaryRow label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.30')}>
                <span className="flex items-center gap-1.5">
                  <StatusDot phase={team.phase} />
                  <PhaseBadge kind="team" phase={team.phase} />
                </span>
              </SummaryRow>
              <SummaryRow label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.46')}>
                <span className="font-mono">{team.leaderName || '-'}</span>
              </SummaryRow>
              <SummaryRow label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.47')}>
                <span>
                  {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.31', team.readyWorkers, team.totalWorkers)}
                </span>
              </SummaryRow>
              <SummaryRow label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.32')}>
                {team.teamRoomID ? (
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-mono">{team.teamRoomID}</span>
                    <CopyButton text={team.teamRoomID} />
                  </span>
                ) : (
                  '-'
                )}
              </SummaryRow>
              <SummaryRow label={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.33')}>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={analytics.trend === 'critical' ? 'destructive' : analytics.trend === 'healthy' ? 'secondary' : 'outline'}
                    className="text-xs"
                  >
                    {analytics.label}
                  </Badge>
                  <span className="text-muted-foreground">
                    {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.34', analytics.readinessPct, analytics.healthScore)}
                  </span>
                </span>
              </SummaryRow>
            </div>


            </SettingsSection>
        <SettingsSection
          title={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.35')}
          icon={AlertTriangle}
          expanded={expanded.has('danger')}
          onToggle={() => toggle('danger')}
        >
          <div className="space-y-2">
            {userLevel >= 3 ? (
              <>
                <Button
                  variant="destructive"
                  className="min-h-11 text-xs"
                  data-testid="danger-delete"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.36')}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.37')}
                </p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                {$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.38')}
              </p>
            )}
          </div>
        </SettingsSection>
          </TabsContent>

          {visitedTabs.has('users') && <TabsContent value="users" forceMount hidden={tab !== 'users'} className="m-0 space-y-4">
            <div><h3 className="text-sm font-medium">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.39')}</h3><p className="mt-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.40')}</p></div>
            {userLevel >= 3 ? <TeamUsersPanel team={team} onChanged={onChanged} /> : <p className="text-sm text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.41')}</p>}
          </TabsContent>}

          {visitedTabs.has('agents') && <TabsContent value="agents" forceMount hidden={tab !== 'agents'} className="m-0 space-y-5">
            <div><h3 className="text-sm font-medium">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.42')}</h3><p className="mt-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.43')}</p></div>
            <TeamMembersPanel team={team} workers={workers} modelOptions={modelOptions} sessionIssue={sessionIssue} onChanged={onChanged} />
        <SettingsSection
          title={$t('components.dashboard.sections.teams.team-settings-panel.TeamSettingsPanel.44')}
          icon={Puzzle}
          expanded={expanded.has('skills')}
          onToggle={() => toggle('skills')}
        >
          <TeamSkillsPanel team={team} workers={workers} onChanged={onChanged} />
        </SettingsSection>
          </TabsContent>}
        </div>
      </Tabs>

      {userLevel >= 3 && deleteOpen && <TeamDeleteDialog
        teamName={team.name}
        deleting={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => void handleDelete()}
      />}
    </div>
  );
}
