'use client';

// 团队设置面板（无 Sheet / 无 Dialog 的 body）——「团队与Agent」页内联详情与
// TeamDrawer 共用的唯一实现（F7 单一数据源）。对齐工作台插件「配置团队」
// 基本信息 / 成员管理 / Agent 管理三个标签页。
//
// 保存边界（与插件一致）：
//   · 基本信息（含 心跳间隔 / 子代理默认模型）+ 团队 LLM 调优 = 同一次
//     PUT /teams（字段级 diff；心跳/子代理留空 = null 清空）；
//   · 团队成员 = PUT /teams（workerMembers 全量替换）+ 只对改动行
//     PUT /workers {model, modelProvider?}；
//   · 团队技能 / 分配矩阵 / MCP = 各自独立保存（PUT /workers）。
//
// 删除团队带 6 秒撤销（插件 doDeleteTeam 语义）：先快照（含
// workerMembers / heartbeatEvery / peerMentions / subagentModel），
// 删除成功后 toast.warning + 「撤销（按快照重建）」= createTeam。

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
  /** 全部团队（判定未归属 Worker 的引用集）。 */
  allTeams?: TeamResponse[];
  workers: WorkerResponse[];
  modelOptions: ModelSelectionOption[];
  sessionIssue?: string | null;
  userLevel: number;
  onChanged?: () => void;
  /** 删除成功后回调（抽屉 = 关抽屉；内联页 = 清选中回落）。 */
  onDeleted?: () => void;
  initialTab?: string;
  chrome?: 'full' | 'section';
};

/**
 * 面板根：标题栏（名称 + 阶段 + 保存）+ 可滚动分区体。
 * 调用方必须按 team.name key 重挂载，保证「切队重建草稿、同队草稿不丢」。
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
    ? '暂时无法连接对话服务，请检查服务状态。'
    : '展开技术详情，查看具体失败原因。';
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
      toast.info('没有需要保存的改动');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await updateTeam.mutateAsync({ name: team.name, data });
      // 上游 PUT 的静默忽略（空描述 / 未接收 workerIdleTimeout）如实提示。
      const nextNotices: string[] = [];
      if (data.description !== undefined && (updated?.description ?? '') !== data.description) {
        nextNotices.push('描述未生效：上游 PUT 忽略空描述（清空需另行处理）');
      }
      if (
        data.workerIdleTimeout !== undefined &&
        (updated?.workerIdleTimeout ?? '').trim() !== (data.workerIdleTimeout ?? '').trim()
      ) {
        nextNotices.push(
          '空闲超时未确认：后端未回显该字段（controller v1.2.x 的团队 PUT 尚未接收 workerIdleTimeout）',
        );
      }
      if (data.leaderResponsibilities !== undefined && (updated?.leaderResponsibilities ?? '') !== data.leaderResponsibilities) {
        nextNotices.push('Leader 职责与关注事项未保存，请检查控制器版本。');
      }
      if (data.allowLeaderPromptEdit !== undefined && (updated?.allowLeaderPromptEdit ?? false) !== data.allowLeaderPromptEdit) {
        nextNotices.push('Leader 提示词编辑权限未生效，请检查控制器版本。');
      }
      if (data.teamName && (updated?.teamName ?? '') !== data.teamName) {
        nextNotices.push('团队名称未生效：请检查后端返回');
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
    // 删除前快照（插件 doDeleteTeam）：撤销 = 按快照 createTeam 重建。
    const snapshot = {
      name: team.name,
      admin: team.admin ?? undefined,
      ...(team.teamName ? { teamName: team.teamName } : {}),
      ...(team.description ? { description: team.description } : {}),
      ...(team.githubRepository ? { githubRepository: team.githubRepository } : {}),
      ...(team.leaderResponsibilities ? { leaderResponsibilities: team.leaderResponsibilities } : {}),
      ...(team.allowLeaderPromptEdit !== undefined ? { allowLeaderPromptEdit: team.allowLeaderPromptEdit } : {}),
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
      toast.warning(`团队 ${team.name} 已删除（房间历史与容器状态不随之恢复）`, {
        duration: 6000,
        action: snapshot.admin?.name ? {
          label: '撤销（按快照重建）',
          onClick: () => {
            createTeam.mutate(snapshot, {
              onSuccess: () => {
                toast.success(`团队 ${team.name} 已按快照重建`);
                onChanged?.();
              },
              onError: (err) => {
                toast.error(`重建失败：${formatErrorMessage(err)}`);
              },
            });
          },
        } : undefined,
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
            保存基本信息
          </Button>}
        </div>
      </div>}

      <Tabs value={tab} onValueChange={(next) => {
        setTab(next);
        setVisitedTabs((previous) => new Set([...previous, next]));
      }} className="min-h-0 flex-1 gap-0">
        {chrome === 'full' && <div className="shrink-0 border-b px-4 py-3">
          <TabsList aria-label="团队编辑" className="grid h-10 w-full max-w-lg grid-cols-3">
            <TabsTrigger value="basic">基本信息</TabsTrigger>
            <TabsTrigger value="users">成员管理 <span className="text-xs text-muted-foreground">{humanNames.size}</span></TabsTrigger>
            <TabsTrigger value="agents">Agent 管理 <span className="text-xs text-muted-foreground">{agentCount}</span></TabsTrigger>
          </TabsList>
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <TabsContent value="basic" forceMount hidden={tab !== 'basic'} className="m-0 space-y-5">
            {team.phase === 'Failed' && team.message ? (
              <Alert className="min-w-0 border-destructive/20 bg-destructive/5 px-3 py-2.5 text-destructive">
                <AlertTriangle aria-hidden="true" />
                <AlertTitle className="text-xs">团队暂未就绪</AlertTitle>
                <AlertDescription className="min-w-0 w-full gap-2 text-xs">
                  <p>{failureSummary}</p>
                  <details className="w-full min-w-0 border-t border-destructive/10 pt-2">
                    <summary className="cursor-pointer rounded-sm text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">技术详情</summary>
                    <div className="mt-2 flex min-w-0 items-start gap-2 rounded-md border bg-background/80 p-2">
                      <pre className="max-h-32 min-w-0 flex-1 overflow-y-auto font-mono text-xs leading-5 break-all whitespace-pre-wrap">{team.message}</pre>
                      <CopyButton text={team.message} label="复制失败详情" className="shrink-0" />
                    </div>
                  </details>
                </AlertDescription>
              </Alert>
            ) : null}

            <dl className="grid grid-cols-1 gap-x-8 gap-y-5 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2">
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">团队 Admin</dt><dd className="text-sm">{humans.find((human) => human.name === team.admin?.name)?.displayName || team.admin?.name || '未设置'}</dd></div>
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">Leader Agent</dt><dd className="break-all text-sm">{team.leaderName || '未设置'}</dd></div>
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">成员数</dt><dd className="text-sm">{humanNames.size}</dd></div>
              <div className="space-y-1"><dt className="text-xs text-muted-foreground">Agent 数</dt><dd className="text-sm">{agentCount}</dd></div>
            </dl>
            <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="team-drawer-team-name" className="text-xs">
                团队名称
              </Label>
              <Input
                id="team-drawer-team-name"
                className="min-h-11 text-xs sm:min-h-9"
                value={basic.teamName}
                placeholder="显示名称"
                onChange={(event) => setBasic({ ...basic, teamName: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="team-drawer-description" className="text-xs">
                描述
              </Label>
              <Textarea
                id="team-drawer-description"
                className="min-h-16 text-xs"
                rows={2}
                value={basic.description}
                placeholder="团队描述"
                onChange={(event) => setBasic({ ...basic, description: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="team-drawer-leader-responsibilities" className="text-xs">
                Leader 职责与关注事项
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
                选填。Leader 每轮提醒都会检查这里的事项，也会结合近期任务和对话判断其他值得提醒的变化。
              </p>
            </div>

            <div className="space-y-2 rounded-md border p-2.5">
              <div className="flex min-h-9 items-center justify-between gap-2">
                <Label htmlFor="team-drawer-leader-prompt-edit" className="text-xs">
                  允许通过 Leader 修改提示词
                </Label>
                <Switch
                  id="team-drawer-leader-prompt-edit"
                  checked={basic.allowLeaderPromptEdit}
                  disabled={saving || userLevel < 3}
                  onCheckedChange={(checked) => setBasic({ ...basic, allowLeaderPromptEdit: checked })}
                  aria-describedby="team-drawer-leader-prompt-edit-hint"
                />
              </div>
              <p id="team-drawer-leader-prompt-edit-hint" className="text-xs text-muted-foreground">
                默认关闭。开启后，系统管理员、L1 用户或本团队 TeamAdmin 可以在 Matrix 团队房间请 Leader 修改它自己或本团队 Worker 的提示词。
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
            <SettingsSection title="高级设置" icon={SlidersHorizontal} expanded={expanded.has('advanced')} onToggle={() => toggle('advanced')}>
              <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="team-drawer-idle-timeout" className="text-xs">
                Worker 空闲休眠
              </Label>
              <Input
                id="team-drawer-idle-timeout"
                className="min-h-11 text-xs sm:min-h-9"
                value={basic.workerIdleTimeout}
                disabled
                placeholder="跟随 Manager 或 Worker 设置"
                onChange={(event) =>
                  setBasic({ ...basic, workerIdleTimeout: event.target.value })
                }
              />
              <p className="text-xs text-muted-foreground">请在默认 Manager 的运行参数中配置，团队级设置暂不生效。</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="team-drawer-heartbeat" className="text-xs">
                Leader 任务巡检间隔（如 5m）
              </Label>
              <Input
                id="team-drawer-heartbeat"
                disabled={!supportsHeartbeat}
                className="min-h-11 text-xs sm:min-h-9"
                value={basic.heartbeatEvery}
                placeholder="如 5m（留空 = 清空）"
                onChange={(event) =>
                  setBasic({ ...basic, heartbeatEvery: event.target.value })
                }
              />
              <p className="text-xs text-muted-foreground">检查团队任务中的阻塞、待确认和待验证状态。助手提醒的周期在会话的「提醒」中设置。</p>
              {!supportsHeartbeat && <p className="text-xs text-muted-foreground">当前 Leader 的运行时尚未报告任务巡检能力。</p>}
            </div>
            {showPeerMentions && (
              <div className="flex min-h-11 items-center gap-2">
                <Switch
                  id="team-drawer-peer-mentions"
                  checked={basic.peerMentions ?? false}
                  onCheckedChange={(checked) => setBasic({ ...basic, peerMentions: checked })}
                />
                <Label htmlFor="team-drawer-peer-mentions" className="text-xs">
                  peerMentions（团队成员可互 @）
                </Label>
              </div>
            )}

              </div>
            </SettingsSection>
            <SettingsSection title="运行状态与房间信息" icon={Users} expanded={expanded.has('status')} onToggle={() => toggle('status')}>
            <div className="mb-2"><TeamAssistantButton team={team} /></div>
            <div className="space-y-1 rounded-md bg-muted/20 p-2">
              <SummaryRow label="阶段">
                <span className="flex items-center gap-1.5">
                  <StatusDot phase={team.phase} />
                  <PhaseBadge kind="team" phase={team.phase} />
                </span>
              </SummaryRow>
              <SummaryRow label="Leader">
                <span className="font-mono">{team.leaderName || '-'}</span>
              </SummaryRow>
              <SummaryRow label="Workers">
                <span>
                  {team.readyWorkers}/{team.totalWorkers} 就绪
                </span>
              </SummaryRow>
              <SummaryRow label="团队房间">
                {team.teamRoomID ? (
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-mono">{team.teamRoomID}</span>
                    <CopyButton text={team.teamRoomID} />
                  </span>
                ) : (
                  '-'
                )}
              </SummaryRow>
              <SummaryRow label="健康度">
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={analytics.trend === 'critical' ? 'destructive' : analytics.trend === 'healthy' ? 'secondary' : 'outline'}
                    className="text-xs"
                  >
                    {analytics.label}
                  </Badge>
                  <span className="text-muted-foreground">
                    就绪率 {analytics.readinessPct}% · 成员健康 {analytics.healthScore}
                  </span>
                </span>
              </SummaryRow>
            </div>


            </SettingsSection>
        <SettingsSection
          title="危险区"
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
                  删除团队
                </Button>
                <p className="text-xs text-muted-foreground">
                  删除团队配置并解除成员 Agent 的团队归属。
                </p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                删除团队需要管理员（L1）权限。
              </p>
            )}
          </div>
        </SettingsSection>
          </TabsContent>

          {visitedTabs.has('users') && <TabsContent value="users" forceMount hidden={tab !== 'users'} className="m-0 space-y-4">
            <div><h3 className="text-sm font-medium">成员管理</h3><p className="mt-1 text-xs text-muted-foreground">设置团队管理员，添加成员并调整角色。</p></div>
            {userLevel >= 3 ? <TeamUsersPanel team={team} onChanged={onChanged} /> : <p className="text-sm text-muted-foreground">需要管理员权限才能编辑团队成员。</p>}
          </TabsContent>}

          {visitedTabs.has('agents') && <TabsContent value="agents" forceMount hidden={tab !== 'agents'} className="m-0 space-y-5">
            <div><h3 className="text-sm font-medium">Agent 管理</h3><p className="mt-1 text-xs text-muted-foreground">查看 Leader 和 Worker，添加或移除 Agent，并调整模型。</p></div>
            <TeamMembersPanel team={team} workers={workers} modelOptions={modelOptions} sessionIssue={sessionIssue} onChanged={onChanged} />
        <SettingsSection
          title="团队技能"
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
