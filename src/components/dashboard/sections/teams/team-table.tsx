'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { Bot, Eye, UserPlus } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ResourceListMenu } from '@/components/dashboard/resource-list-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

export function TeamTable({
  teams,
  getAvailableFor,
  isAddWorkerOpen,
  onAddWorkerPopoverChange,
  onView,
  onEdit,
  onDelete,
  onAddWorker,
  onShowTopology,
  deletingTeamNames,
}: {
  teams: TeamResponse[];
  getAvailableFor: (_teamName: string, _currentWorkerNames: string[]) => WorkerResponse[];
  isAddWorkerOpen: (_teamName: string) => boolean;
  onAddWorkerPopoverChange: (_teamName: string, _open: boolean) => void;
  onView: (_team: TeamResponse) => void;
  onEdit: (_team: TeamResponse) => void;
  onDelete: (_name: string) => void;
  onAddWorker: (_teamName: string, _workerName: string) => void;
  onShowTopology: (_team: TeamResponse) => void;
  deletingTeamNames: Set<string>;
}) {
  const { t: translate } = useDashboardLocale();
  return (
    <Card className="glass-card overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{translate('名称')}</TableHead>
            <TableHead>{translate('阶段')}</TableHead>
            <TableHead>Leader</TableHead>
            <TableHead>{translate('成员就绪')}</TableHead>
            <TableHead className="text-right">{translate('操作')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {teams.map((team) => {
            const isDeleting = deletingTeamNames.has(team.name);
            return (
              // 整行点击打开团队设置抽屉（右侧 Sheet）；操作列自行阻断冒泡。
              <TableRow
                key={team.name}
                className="cursor-pointer"
                data-testid={`team-row-${team.name}`}
                onClick={() => onView(team)}
              >
              <TableCell>
                <div className="flex items-center gap-2">
                  <StatusDot phase={team.phase} />
                  <Bot className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    className="font-medium truncate max-w-[180px] text-left hover:underline"
                    onClick={(event) => {
                      event.stopPropagation();
                      onView(team);
                    }}
                  >
                    {team.name}
                  </button>
                </div>
              </TableCell>
              <TableCell>
                <PhaseBadge kind="team" phase={team.phase} />
                {isDeleting && <span role="status" className="ml-2 text-xs text-amber-600">{translate('删除中')}</span>}
              </TableCell>
              <TableCell>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="text-xs truncate max-w-[120px] block cursor-help">
                      {team.leaderName || '-'}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Leader: {team.leaderName || translate('未指定')}</p>
                    <p>{translate('就绪:')} {team.leaderReady ? translate('是') : translate('否')}</p>
                  </TooltipContent>
                </Tooltip>
              </TableCell>
              <TableCell>
                <span className="text-xs">
                  {team.readyWorkers}/{team.totalWorkers}
                </span>
              </TableCell>
              <TableCell>
                <div
                  className="flex items-center justify-end gap-1"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => onView(team)}
                    title={translate('查看详情')}
                    aria-label={translate('查看 {1} 详情', { 1: String(team.name) })}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                    <Popover
                      open={isAddWorkerOpen(team.name)}
                      onOpenChange={(open) =>
                        !isDeleting && onAddWorkerPopoverChange(team.name, open)
                      }
                  >
                    <PopoverTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0"
                        title={translate('添加 Worker')}
                        aria-label={translate('为 {1} 添加 Worker', { 1: String(team.name) })}
                        disabled={isDeleting}
                      >
                        <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-56 p-2" align="end">
                      <div className="space-y-1">
                        <p className="text-xs font-medium px-2 py-1 text-muted-foreground">
                          {translate('可添加的 Workers')}
                        </p>
                        {getAvailableFor(team.name, team.workerNames || []).length === 0 ? (
                          <p className="text-xs text-muted-foreground px-2 py-2">
                            {translate('没有可添加的 Worker')}
                          </p>
                        ) : (
                          <div className="max-h-40 overflow-y-auto">
                            {getAvailableFor(team.name, team.workerNames || []).map((w) => (
                              <button
                                key={w.name}
                                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs rounded-md hover:bg-muted/50 transition-colors text-left"
                                onClick={() => onAddWorker(team.name, w.name)}
                                disabled={isDeleting}
                              >
                                <StatusDot phase={w.phase} />
                                <Bot className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                                <span className="truncate">{w.name}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                  <ResourceListMenu label={translate('{1} 更多操作', { 1: String(team.name) })} disabled={isDeleting} items={[
                    { label: tr('查看拓扑'), onSelect: () => onShowTopology(team) },
                    { label: tr('编辑'), onSelect: () => onEdit(team) },
                    { label: tr('删除'), onSelect: () => onDelete(team.name), destructive: true },
                  ]} />
                </div>
              </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
