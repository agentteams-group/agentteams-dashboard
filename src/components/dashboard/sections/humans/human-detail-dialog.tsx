'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, Mail, Shield, Eye, Play, Pencil, Trash2, Sun, Moon, CheckCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CopyButton } from '@/components/dashboard/copy-button';
import { StatusDot } from '@/components/dashboard/status-dot';
import { PhaseBadge } from '@/components/dashboard/phase-badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { agentteamsApi, type HumanResponse } from '@/lib/agentteams-api';
import { PERMISSION_BADGE_CLASSES, PERMISSION_LABELS } from './human-types';
import { getAccessSummary } from '@/lib/rbac-engine';
import { HumanFilesPanel } from './human-files-panel';
import { HumanSyncPanel } from './human-sync-panel';
import { $t } from '@/lib/i18n';

const BASE_FIELDS: Array<[string, (_h: HumanResponse) => string]> = [
  [$t('components.dashboard.sections.humans.human-detail-dialog.BASE_FIELDS.1'), (h) => h.name],
  [$t('components.dashboard.sections.humans.human-detail-dialog.BASE_FIELDS.2'), (h) => h.displayName],
  [$t('components.dashboard.sections.humans.human-detail-dialog.BASE_FIELDS.3'), (h) => h.phase],
];

function DetailRow({
  label,
  value,
  copy,
}: {
  label: string;
  value: string;
  copy?: string;
}) {
  return (
    <div className="flex justify-between py-1 border-b border-border/50">
      <span className="text-muted-foreground">{label}</span>
      {copy ? (
        <div className="flex items-center gap-1 min-w-0 max-w-[60%]">
          <span className="font-mono text-xs truncate">{value}</span>
          <CopyButton text={copy} />
        </div>
      ) : (
        <span className="font-mono text-xs max-w-[60%] text-right break-all">{value}</span>
      )}
    </div>
  );
}

function RoomBadge({ room }: { room: string }) {
  const display = room.length > 20 ? `${room.slice(0, 10)}...${room.slice(-4)}` : room;
  return (
    <Badge key={room} variant="secondary" className="text-xs font-mono">
      {display}
    </Badge>
  );
}

function TagList({ items, label }: { items: string[] | undefined; label: string }) {
  return (
    <div className="pt-2">
      <p className="text-muted-foreground mb-2">{label}</p>
      <div className="flex flex-wrap gap-1">
        {items && items.length > 0 ? (
          items.map((item) => (
            <Badge key={item} variant="outline" className="text-xs">
              {item}
            </Badge>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">-</span>
        )}
      </div>
    </div>
  );
}

export function HumanDetailDialog({
  human: summary,
  onOpenChange,
}: {
  human: HumanResponse | null;
  onOpenChange: (_open: boolean) => void;
}) {
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['agentteams-human-detail', summary?.name],
    queryFn: () => agentteamsApi.getHuman(summary!.name),
    enabled: !!summary,
    gcTime: 0, // A provisioning credential must not linger after closing.
    retry: false,
  });
  const human = data ?? summary;
  const [tab, setTab] = useState('info');
  // Opening another record must not land on the previous one's file browser.
  useEffect(() => {
    setTab('info');
  }, [summary?.name]);
  return (
    <Dialog open={!!human} onOpenChange={onOpenChange}>
      <DialogContent
        className={`max-w-[95vw] max-h-[85vh] overflow-y-auto ${
          tab === 'files' ? 'sm:max-w-3xl' : 'sm:max-w-lg'
        }`}
      >
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.1')}{human?.name}</DialogTitle>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab} className="min-w-0">
          <TabsList className="w-full justify-start">
            <TabsTrigger value="info">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.2')}</TabsTrigger>
            <TabsTrigger value="files">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.3')}</TabsTrigger>
          </TabsList>
          <TabsContent value="info" className="space-y-3 py-4 text-sm">
            {isFetching && <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.4')}</p>}
            {isError && (
              <div className="flex items-center gap-2 text-xs text-destructive" role="alert">
                {$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.5')}
                <Button variant="ghost" size="sm" onClick={() => void refetch()}>{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.6')}</Button>
              </div>
            )}
            {human && (
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-2 mb-3">
                  <StatusDot phase={human.phase} />
                  <PhaseBadge kind="human" phase={human.phase} />
                </div>
                {BASE_FIELDS.map(([label, read]) => (
                  <DetailRow key={label} label={label} value={read(human)} />
                ))}
                <DetailRow
                  label={$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.7')}
                  value={human.matrixUserID || '-'}
                  copy={human.matrixUserID || undefined}
                />
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.8')}</span>
                  {human.initialPassword ? (
                    <div className="flex items-center gap-1 min-w-0 max-w-[60%]">
                      <Badge
                        variant="outline"
                        className="text-xs gap-1 bg-status-waiting/10 text-status-waiting border-status-waiting/20 shrink-0"
                      >
                        <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                        {$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.9')}
                      </Badge>
                      <span className="font-mono text-xs truncate">{human.initialPassword}</span>
                      <CopyButton text={human.initialPassword} />
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">-</span>
                  )}
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.10')}</span>
                  {human.email ? (
                    <div className="flex items-center gap-1 min-w-0 max-w-[60%]">
                      <Mail className="w-3 h-3 text-muted-foreground shrink-0" aria-hidden="true" />
                      <span className="text-xs truncate">{human.email}</span>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">-</span>
                  )}
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.11')}</span>
                  <Badge
                    variant="outline"
                    className={`text-xs ${
                      PERMISSION_BADGE_CLASSES[human.permissionLevel ?? 2] || ''
                    }`}
                  >
                    <Shield className="w-3 h-3 mr-1" aria-hidden="true" />
                    {human.permissionLevel ?? 2} - {PERMISSION_LABELS[human.permissionLevel ?? 2]}
                  </Badge>
                </div>
                {human.message && (
                  <DetailRow label={$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.12')} value={human.message} />
                )}
                <RBACSummary human={human} />
                <TagList items={human.accessibleTeams} label={$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.13')} />
                <TagList items={human.accessibleWorkers} label={$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.14')} />
                {data && <HumanSyncPanel humanName={human.name} />}
                <div className="pt-2">
                  <p className="text-muted-foreground mb-2">{$t('components.dashboard.sections.humans.human-detail-dialog.HumanDetailDialog.15', human.rooms?.length || 0)}</p>
                  <div className="max-h-32 overflow-y-auto custom-scrollbar">
                    <div className="flex flex-wrap gap-1">
                      {human.rooms && human.rooms.length > 0 ? (
                        human.rooms.map((room) => <RoomBadge key={room} room={room} />)
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </TabsContent>
          <TabsContent value="files" className="py-4">
            {human && (
              <HumanFilesPanel
                key={human.name}
                humanName={human.name}
                active={tab === 'files'}
              />
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

const PERM_ICONS: Record<string, React.ReactNode> = {
  view: <Eye className="w-3 h-3" />,
  create: <Play className="w-3 h-3" />,
  update: <Pencil className="w-3 h-3" />,
  delete: <Trash2 className="w-3 h-3" />,
  wake: <Sun className="w-3 h-3" />,
  sleep: <Moon className="w-3 h-3" />,
  'ensure-ready': <CheckCircle className="w-3 h-3" />,
};

const PERM_LABELS: Record<string, string> = {
  get view() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.1'); },
  get create() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.2'); },
  get update() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.3'); },
  get delete() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.4'); },
  get wake() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.5'); },
  get sleep() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.6'); },
  get 'ensure-ready'() { return $t('components.dashboard.sections.humans.human-detail-dialog.PERM_LABELS.7'); },
};

function RBACSummary({ human }: { human: HumanResponse }) {
  const summary = useMemo(() => getAccessSummary(human), [human]);

  return (
    <div className="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-2">
      <div className="flex items-center gap-2">
        <Shield className="w-4 h-4 text-status-info" />
        <span className="text-xs font-medium">{$t('components.dashboard.sections.humans.human-detail-dialog.RBACSummary.1')}</span>
        <Badge variant="outline" className="text-xs">{summary.level}</Badge>
      </div>
      <div className="flex flex-wrap gap-1">
        {summary.permissions.map((perm) => (
          <Badge key={perm} variant="secondary" className="text-xs gap-1">
            {PERM_ICONS[perm]}
            {PERM_LABELS[perm] || perm}
          </Badge>
        ))}
      </div>
      <div className="text-xs text-muted-foreground space-y-0.5">
        <p>{$t('components.dashboard.sections.humans.human-detail-dialog.RBACSummary.2', summary.teamScope)}</p>
        <p>{$t('components.dashboard.sections.humans.human-detail-dialog.RBACSummary.3', summary.workerScope)}</p>
      </div>
    </div>
  );
}
