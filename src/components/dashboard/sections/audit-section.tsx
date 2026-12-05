'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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

function AuditReplayLink({ auditRef }: { auditRef: ParsedAuditRef }) {
  const { t: translate } = useDashboardLocale();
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
        setNotice(tr('已指引至协作空间'));
        setTimeout(() => {
          window.location.hash = `#workbench/space/${encodeURIComponent(auditRef.roomId!)}`;
        }, 600);
      } catch {
        setNotice(tr('查询回放失败'));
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
        title={translate('在会话回放或空间中打开对应的消息上下文')}
      >
        <ExternalLink className="h-3 w-3" />
        <span>{opening ? translate('定位中...') : translate('在回放中打开')}</span>
      </button>
      {notice && <span className="text-xs text-muted-foreground">{notice}</span>}
    </div>
  );
}

type EntityFilter = AuditEvent['entity_type'] | 'all';

const ENTITY_OPTIONS: { id: EntityFilter; label: string }[] = [
  { id: 'all', get label() { return tr('全部'); } },
  { id: 'worker', label: 'Agent' },
  { id: 'team', label: '团队' },
  { id: 'manager', label: 'Manager' },
  { id: 'human', get label() { return tr('用户'); } },
  { id: 'system', get label() { return tr('系统'); } },
];

const SEVERITY_META: Record<AuditEvent['severity'], { label: string; icon: LucideIcon; className: string }> = {
  info: {
    get label() { return tr('信息'); },
    icon: ShieldCheck,
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  warning: {
    get label() { return tr('警告'); },
    icon: AlertTriangle,
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  error: {
    get label() { return tr('错误'); },
    icon: ShieldAlert,
    className: 'bg-red-500/10 text-red-700 dark:text-red-300',
  },
};

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString('zh-CN')} ${d.toLocaleTimeString('zh-CN')}`;
}

function actionLabel(action: string): string {
  const labels: Record<string, string> = { create: tr('创建'), update: tr('编辑'), delete: tr('删除'), human_created: tr('创建用户'), human_deleted: tr('删除用户'), human_file_write: tr('写入用户文件'), capability_grant: tr('授予权限'), capability_revoke: tr('撤销权限'), channel_update: tr('更新渠道配置') };
  if (labels[action]) return labels[action];
  if (action.startsWith('rbac.deny.')) return tr('拒绝：{1}', { 1: String(action.slice('rbac.deny.'.length)) });
  if (action.endsWith('-failed')) return tr('{1} 失败', { 1: String(action.replace(/-failed$/, '')) });
  return action;
}

function eventSummary(event: AuditEvent): string {
  if (!event.details || event.details === '—') return tr('无附加内容');
  if (/^\s*[{[]/.test(event.details)) return tr('已记录操作上下文，详情中可查看');
  return event.details.replaceAll('permission_level', tr('权限等级')).replaceAll('accessible_teams', tr('可访问团队')).replaceAll('∅', tr('无'));
}

export function AuditSection() {
  const { t: translate } = useDashboardLocale();
  const [entityType, setEntityType] = useState<EntityFilter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const query: AuditQuery = useMemo(() => ({ limit: 200, ...(entityType === 'all' ? {} : { entityType }) }), [entityType]);
  const { data, isLoading, isFetching, refetch } = useAuditEvents(query);
  const filtered = (data?.events ?? []).filter(event => [event.actor, event.entity_name, event.action, event.details].some(value => value?.toLowerCase().includes(search.toLowerCase())));
  const pagination = useListPagination(filtered, 20, `${entityType}:${search}`);
  const entityLabel = (type: string) => translate(ENTITY_OPTIONS.find(option => option.id === type)?.label ?? type);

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
    ? translate('你的视图限定在团队「{team}」，展示已记录的操作。', { team: data.team ?? '?' })
    : data?.scope === 'self' ? translate('视图限定为你本人执行的操作。') : translate('查看已接入的操作记录，当前最多读取最近 200 条。');
  return <div className="space-y-4">
    <SectionHeader title={translate('操作审计')} onRefresh={() => void refetch()} isRefreshing={isFetching}
      actions={data?.source && <Badge variant="outline">{translate('数据源：')}{data.source === 'controller' ? 'Controller' : translate('本地日志')}</Badge>}
      meta={<div className="flex min-w-0 flex-wrap items-center gap-3">
      <Input aria-label={translate('搜索审计记录')} placeholder={translate('搜索操作者、资源或操作…')} value={search} onChange={event => setSearch(event.target.value)} className="h-9 w-72 max-w-full" />
      <NativeSelect aria-label={translate('资源类型')} value={entityType} onChange={event => setEntityType(event.target.value as EntityFilter)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
        {ENTITY_OPTIONS.map(option => <option key={option.id} value={option.id}>{translate(option.label)}</option>)}
      </NativeSelect>
      </div>} />
    {data?.scope && data.scope !== 'all' && <p className="text-xs text-muted-foreground">{scopeNote}</p>}
    {data?.source === 'local' && data.note && <p className="rounded-lg border border-amber-500/30 p-3 text-xs text-muted-foreground">{data.note}</p>}
    {data?.success === false ? <div className="rounded-lg border border-amber-500/30 p-4 text-sm">
      <p className="font-medium">{data.error}</p>
      <p className="mt-1 text-xs text-muted-foreground">{data.observedLevel == null ? translate('未收到身份头，请重新登录后再试。') : translate('当前权限 L{1}，需要 ≥ L{2}。', { 1: String(data.observedLevel), 2: String(data.requiredLevel ?? 2) })}</p>
    </div> : isLoading ? <div role="status" aria-label={translate('加载中')} className="space-y-2">{Array.from({length:6},(_,i)=><Skeleton key={i} className="h-10 w-full" />)}</div> :
      <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-none">
        {!filtered.length ? <SectionEmptyState title={search ? translate('没有匹配的审计记录') : translate('暂无审计事件')} /> :
          <Table className="min-w-[1000px] table-fixed"><TableHeader><TableRow>
            <TableHead className="w-[164px]">{translate('时间')}</TableHead><TableHead className="w-[140px]">{translate('操作者')}</TableHead><TableHead className="w-[180px]">{translate('资源')}</TableHead><TableHead className="w-[150px]">{translate('操作')}</TableHead><TableHead className="w-20">{translate('级别')}</TableHead><TableHead>{translate('摘要')}</TableHead><TableHead className="w-20 text-right">{translate('操作')}</TableHead>
          </TableRow></TableHeader><TableBody>{pagination.items.map(event => <TableRow key={event.id}>
            <TableCell className="py-3 text-xs text-muted-foreground">{formatTimestamp(event.timestamp)}</TableCell>
            <TableCell><OverflowText text={event.actor || translate('系统')} className="font-medium" />{event.actor_level !== undefined && <span className="text-xs text-muted-foreground">L{event.actor_level}</span>}</TableCell>
            <TableCell><OverflowText text={event.entity_name} className="font-medium" /><OverflowText text={`${entityLabel(event.entity_type)}${event.team ? tr(' · 团队：{1}', { 1: String(event.team) }) : ''}`} className="mt-1 text-xs text-muted-foreground" /></TableCell>
            <TableCell><OverflowText text={actionLabel(event.action)} /></TableCell>
            <TableCell><Badge variant="outline" className={SEVERITY_META[event.severity].className}>{SEVERITY_META[event.severity].label}</Badge></TableCell>
            <TableCell><OverflowText text={eventSummary(event)} className="text-xs text-muted-foreground" /></TableCell>
            <TableCell className="text-right"><Button size="sm" variant="ghost" onClick={() => setSelected(event)}>{translate('详情')}</Button></TableCell>
          </TableRow>)}</TableBody></Table>}
      </Card>}
    {data?.success !== false && !isLoading && <ListPagination {...pagination} label={translate('记录')} />}
    <Sheet open={Boolean(selected)} onOpenChange={open => !open && setSelected(null)}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>{translate('审计详情')}</SheetTitle><SheetDescription>{translate('查看操作来源和已记录的上下文。')}</SheetDescription></SheetHeader>
        {selected && <div className="space-y-5 p-5">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
            <dt className="text-muted-foreground">{translate('时间')}</dt><dd>{formatTimestamp(selected.timestamp)}</dd>
            <dt className="text-muted-foreground">{translate('操作者')}</dt><dd className="break-all">{selected.actor || translate('系统')}</dd>
            <dt className="text-muted-foreground">{translate('资源')}</dt><dd className="break-all">{entityLabel(selected.entity_type)} · {selected.entity_name}</dd>
            <dt className="text-muted-foreground">{translate('操作')}</dt><dd className="break-all">{actionLabel(selected.action)}</dd>
            {selected.kind && <><dt className="text-muted-foreground">{translate('事件类型')}</dt><dd className="break-all">{selected.kind}</dd></>}
            {selected.source_ip && <><dt className="text-muted-foreground">{translate('来源 IP')}</dt><dd>{selected.source_ip}</dd></>}
          </dl>
          <div><h3 className="mb-2 text-sm font-medium">{translate('记录内容')}</h3><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs leading-6">{selected.details || translate('此事件没有附加内容。')}</pre></div>
          <AuditReplayLink auditRef={parseAuditRef(selected)} />
        </div>}
      </SheetContent>
    </Sheet>
  </div>;
}
