'use client';

import { apiUrl } from '@/lib/api-base';
import { NativeSelect } from '@/components/ui/native-select';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  ExternalLink,
  type LucideIcon,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { OverflowText } from '@/components/dashboard/overflow-text';
import { ListPagination, useListPagination } from '@/components/dashboard/list-pagination';
import { SectionHeader } from '@/components/dashboard/section-header';
import { currentHashParams } from '@/lib/nav-hash';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuditEvents, type AuditEvent, type AuditQuery } from '@/hooks/use-audit-events';
import { parseAuditRef, type ParsedAuditRef } from '@/lib/replay/audit-ref';
import { $t, getLocale } from '@/lib/i18n';

function AuditReplayLink({ auditRef }: { auditRef: ParsedAuditRef }) {
  const [opening, setOpening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!auditRef.roomId && !auditRef.replayId) return null;

  const handleOpen = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (auditRef.replayId) {
      const url = `/replay/${auditRef.replayId}${auditRef.eventId ? `?eventId=${encodeURIComponent(auditRef.eventId)}` : ''}`;
      window.open(url, '_blank');
      return;
    }
    if (auditRef.roomId) {
      setOpening(true);
      setNotice(null);
      try {
        const res = await fetch(apiUrl(`/api/agentteams/replay/export?room=${encodeURIComponent(auditRef.roomId)}`));
        if (res.ok) {
          const data = (await res.json()) as { found?: boolean; replayId?: string };
          if (data.replayId) {
            const url = `/replay/${data.replayId}${auditRef.eventId ? `?eventId=${encodeURIComponent(auditRef.eventId)}` : ''}`;
            window.open(url, '_blank');
            setOpening(false);
            return;
          }
        }
        // 未找到已导出的静态回放包时引导至空间对应房间
        setNotice($t('components.dashboard.sections.audit-section.handleOpen.1'));
        setTimeout(() => {
          window.location.hash = `#workbench/space/${encodeURIComponent(auditRef.roomId!)}`;
        }, 600);
      } catch {
        setNotice($t('components.dashboard.sections.audit-section.handleOpen.2'));
      } finally {
        setOpening(false);
      }
    }
  };

  return (
    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
      <button
        onClick={handleOpen}
        disabled={opening}
        className="inline-flex items-center gap-1 text-xs text-primary hover:underline hover:text-primary/80 transition-colors disabled:opacity-50"
        title={$t('components.dashboard.sections.audit-section.AuditReplayLink.1')}
      >
        <ExternalLink className="h-3 w-3" />
        <span>{opening ? $t('components.dashboard.sections.audit-section.AuditReplayLink.2') : $t('components.dashboard.sections.audit-section.AuditReplayLink.3')}</span>
      </button>
      {notice && <span className="text-xs text-muted-foreground">{notice}</span>}
    </div>
  );
}

type EntityFilter = AuditEvent['entity_type'] | 'all';

const ENTITY_OPTIONS: { id: EntityFilter; label: string }[] = [
  { id: 'all', get label() { return $t('components.dashboard.sections.audit-section.ENTITY_OPTIONS.1'); } },
  { id: 'worker', label: 'Agent' },
  { id: 'team', get label() { return $t('components.dashboard.sections.audit-section.ENTITY_OPTIONS.2'); } },
  { id: 'manager', label: 'Manager' },
  { id: 'human', get label() { return $t('components.dashboard.sections.audit-section.ENTITY_OPTIONS.3'); } },
  { id: 'system', get label() { return $t('components.dashboard.sections.audit-section.ENTITY_OPTIONS.4'); } },
];

const SEVERITY_META: Record<AuditEvent['severity'], { label: string; icon: LucideIcon; className: string }> = {
  info: {
    get label() { return $t('components.dashboard.sections.audit-section.SEVERITY_META.1'); },
    icon: ShieldCheck,
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  warning: {
    get label() { return $t('components.dashboard.sections.audit-section.SEVERITY_META.2'); },
    icon: AlertTriangle,
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  error: {
    get label() { return $t('components.dashboard.sections.audit-section.SEVERITY_META.3'); },
    icon: ShieldAlert,
    className: 'bg-red-500/10 text-red-700 dark:text-red-300',
  },
};

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString(getLocale())} ${d.toLocaleTimeString(getLocale())}`;
}

function actionLabel(action: string): string {
  const labels: Record<string, string> = { create: $t('components.dashboard.sections.audit-section.actionLabel.1'), update: $t('components.dashboard.sections.audit-section.actionLabel.2'), delete: $t('components.dashboard.sections.audit-section.actionLabel.3'), human_created: $t('components.dashboard.sections.audit-section.actionLabel.4'), human_deleted: $t('components.dashboard.sections.audit-section.actionLabel.5'), human_file_write: $t('components.dashboard.sections.audit-section.actionLabel.6'), capability_grant: $t('components.dashboard.sections.audit-section.actionLabel.7'), capability_revoke: $t('components.dashboard.sections.audit-section.actionLabel.8'), channel_update: $t('components.dashboard.sections.audit-section.actionLabel.9') };
  if (labels[action]) return labels[action];
  if (action.startsWith('rbac.deny.')) return $t('components.dashboard.sections.audit-section.actionLabel.10', action.slice('rbac.deny.'.length));
  if (action.endsWith('-failed')) return $t('components.dashboard.sections.audit-section.actionLabel.11', action.replace(/-failed$/, ''));
  return action;
}

function eventSummary(event: AuditEvent): string {
  if (!event.details || event.details === '—') return $t('components.dashboard.sections.audit-section.eventSummary.1');
  if (/^\s*[{[]/.test(event.details)) return $t('components.dashboard.sections.audit-section.eventSummary.2');
  return event.details.replaceAll('permission_level', $t('components.dashboard.sections.audit-section.eventSummary.3')).replaceAll('accessible_teams', $t('components.dashboard.sections.audit-section.eventSummary.4')).replaceAll('∅', $t('components.dashboard.sections.audit-section.eventSummary.5'));
}

export function AuditSection() {
  const [entityType, setEntityType] = useState<EntityFilter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const query: AuditQuery = useMemo(() => ({ limit: 200, ...(entityType === 'all' ? {} : { entityType }) }), [entityType]);
  const { data, isLoading, isFetching, refetch } = useAuditEvents(query);
  const filtered = (data?.events ?? []).filter(event => [event.actor, event.entity_name, event.action, event.details].some(value => value?.toLowerCase().includes(search.toLowerCase())));
  const pagination = useListPagination(filtered, 20, `${entityType}:${search}`);
  const entityLabel = (type: string) => ENTITY_OPTIONS.find(option => option.id === type)?.label || type;

  useEffect(() => {
    const applyEntityParam = () => {
      if (window.location.hash.replace(/^#/, '').split('?')[0] !== 'console/governance/audit') return;
      const raw = currentHashParams()?.get('entity');
      if (raw && ENTITY_OPTIONS.some(option => option.id === raw)) setEntityType(raw as EntityFilter);
    };
    applyEntityParam();
    window.addEventListener('hashchange', applyEntityParam);
    return () => window.removeEventListener('hashchange', applyEntityParam);
  }, []);

  const scopeNote = data?.scope === 'team'
    ? $t('components.dashboard.sections.audit-section.AuditSection.1', data.team ?? '?')
    : data?.scope === 'self' ? $t('components.dashboard.sections.audit-section.AuditSection.2') : $t('components.dashboard.sections.audit-section.AuditSection.3');
  return <div className="space-y-4">
    <SectionHeader title={$t('components.dashboard.sections.audit-section.AuditSection.4')} onRefresh={() => void refetch()} isRefreshing={isFetching}
      actions={data?.source && <Badge variant="outline">{$t('components.dashboard.sections.audit-section.AuditSection.6', data.source === 'controller' ? 'Controller' : $t('components.dashboard.sections.audit-section.AuditSection.5'))}</Badge>}
      meta={<div className="flex min-w-0 flex-wrap items-center gap-3">
      <Input aria-label={$t('components.dashboard.sections.audit-section.AuditSection.7')} placeholder={$t('components.dashboard.sections.audit-section.AuditSection.8')} value={search} onChange={event => setSearch(event.target.value)} className="h-9 w-72 max-w-full" />
      <NativeSelect aria-label={$t('components.dashboard.sections.audit-section.AuditSection.9')} value={entityType} onChange={event => setEntityType(event.target.value as EntityFilter)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
        {ENTITY_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </NativeSelect>
      </div>} />
    {data?.scope && data.scope !== 'all' && <p className="text-xs text-muted-foreground">{scopeNote}</p>}
    {data?.source === 'local' && data.note && <p className="rounded-lg border border-amber-500/30 p-3 text-xs text-muted-foreground">{data.note}</p>}
    {data?.success === false ? <div className="rounded-lg border border-amber-500/30 p-4 text-sm">
      <p className="font-medium">{data.error}</p>
      <p className="mt-1 text-xs text-muted-foreground">{data.observedLevel == null ? $t('components.dashboard.sections.audit-section.AuditSection.10') : $t('components.dashboard.sections.audit-section.AuditSection.11', data.observedLevel, data.requiredLevel ?? 2)}</p>
    </div> : isLoading ? <div role="status" aria-label={$t('components.dashboard.sections.audit-section.AuditSection.12')} className="space-y-2">{Array.from({length:6},(_,i)=><Skeleton key={i} className="h-10 w-full" />)}</div> :
      <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-none">
        {!filtered.length ? <SectionEmptyState title={search ? $t('components.dashboard.sections.audit-section.AuditSection.13') : $t('components.dashboard.sections.audit-section.AuditSection.14')} /> :
          <Table className="min-w-[1000px] table-fixed"><TableHeader><TableRow>
            <TableHead className="w-[164px]">{$t('components.dashboard.sections.audit-section.AuditSection.15')}</TableHead><TableHead className="w-[140px]">{$t('components.dashboard.sections.audit-section.AuditSection.16')}</TableHead><TableHead className="w-[180px]">{$t('components.dashboard.sections.audit-section.AuditSection.17')}</TableHead><TableHead className="w-[150px]">{$t('components.dashboard.sections.audit-section.AuditSection.18')}</TableHead><TableHead className="w-20">{$t('components.dashboard.sections.audit-section.AuditSection.19')}</TableHead><TableHead>{$t('components.dashboard.sections.audit-section.AuditSection.20')}</TableHead><TableHead className="w-20 text-right">{$t('components.dashboard.sections.audit-section.AuditSection.21')}</TableHead>
          </TableRow></TableHeader><TableBody>{pagination.items.map(event => <TableRow key={event.id}>
            <TableCell className="py-3 text-xs text-muted-foreground">{formatTimestamp(event.timestamp)}</TableCell>
            <TableCell><OverflowText text={event.actor || $t('components.dashboard.sections.audit-section.AuditSection.22')} className="font-medium" />{event.actor_level !== undefined && <span className="text-xs text-muted-foreground">L{event.actor_level}</span>}</TableCell>
            <TableCell><OverflowText text={event.entity_name} className="font-medium" /><OverflowText text={`${entityLabel(event.entity_type)}${event.team ? $t('components.dashboard.sections.audit-section.AuditSection.23', event.team) : ''}`} className="mt-1 text-xs text-muted-foreground" /></TableCell>
            <TableCell><OverflowText text={actionLabel(event.action)} /></TableCell>
            <TableCell><Badge variant="outline" className={SEVERITY_META[event.severity].className}>{SEVERITY_META[event.severity].label}</Badge></TableCell>
            <TableCell><OverflowText text={eventSummary(event)} className="text-xs text-muted-foreground" /></TableCell>
            <TableCell className="text-right"><Button size="sm" variant="ghost" onClick={() => setSelected(event)}>{$t('components.dashboard.sections.audit-section.AuditSection.24')}</Button></TableCell>
          </TableRow>)}</TableBody></Table>}
      </Card>}
    {data?.success !== false && !isLoading && <ListPagination {...pagination} label={$t('components.dashboard.sections.audit-section.AuditSection.25')} />}
    <Sheet open={Boolean(selected)} onOpenChange={open => !open && setSelected(null)}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>{$t('components.dashboard.sections.audit-section.AuditSection.26')}</SheetTitle><SheetDescription>{$t('components.dashboard.sections.audit-section.AuditSection.27')}</SheetDescription></SheetHeader>
        {selected && <div className="space-y-5 p-5">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.audit-section.AuditSection.28')}</dt><dd>{formatTimestamp(selected.timestamp)}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.audit-section.AuditSection.29')}</dt><dd className="break-all">{selected.actor || $t('components.dashboard.sections.audit-section.AuditSection.30')}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.audit-section.AuditSection.31')}</dt><dd className="break-all">{entityLabel(selected.entity_type)} · {selected.entity_name}</dd>
            <dt className="text-muted-foreground">{$t('components.dashboard.sections.audit-section.AuditSection.32')}</dt><dd className="break-all">{actionLabel(selected.action)}</dd>
            {selected.kind && <><dt className="text-muted-foreground">{$t('components.dashboard.sections.audit-section.AuditSection.33')}</dt><dd className="break-all">{selected.kind}</dd></>}
            {selected.source_ip && <><dt className="text-muted-foreground">{$t('components.dashboard.sections.audit-section.AuditSection.34')}</dt><dd>{selected.source_ip}</dd></>}
          </dl>
          <div><h3 className="mb-2 text-sm font-medium">{$t('components.dashboard.sections.audit-section.AuditSection.35')}</h3><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs leading-6">{selected.details || $t('components.dashboard.sections.audit-section.AuditSection.36')}</pre></div>
          <AuditReplayLink auditRef={parseAuditRef(selected)} />
        </div>}
      </SheetContent>
    </Sheet>
  </div>;
}
