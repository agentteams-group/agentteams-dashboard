'use client';

import { OverflowText } from '@/components/dashboard/overflow-text';
import { useState, useMemo, useCallback, useEffect } from 'react';
import { currentHashParams, hashForSection } from '@/lib/nav-hash';
import { Wifi } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { SectionEmptyState } from '@/components/dashboard/section-empty-state';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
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
import { McpServerDialog } from './mcp-server-dialog';
import { McpOnboardingPanel } from './mcp-onboarding-panel';
import { useMcpServers, useDeleteMcpServer } from '@/hooks/use-agentteams-mcps';
import { useMcpCatalog } from '@/hooks/use-mcp-catalog';
import type { McpServerConfig } from '@/lib/agentteams-api';
import { SectionHeader } from '@/components/dashboard/section-header';
import { ListPagination, useListPagination } from '@/components/dashboard/list-pagination';
import { ResourceListMenu } from '@/components/dashboard/resource-list-menu';
import { McpSetupDialog } from './mcp-setup-dialog';
import { McpDetailDialog } from './mcp-detail-dialog';
import { mcpManagementApi } from '@/lib/mcp-management-api';
import { MCP_KIND_LABELS } from '@/lib/mcp-management';
import { $t } from '@/lib/i18n';

export function McpServersSection() {
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<McpServerConfig | undefined>();
  const [setupOpen, setSetupOpen] = useState(false);
  const [managedEdit, setManagedEdit] = useState<McpServerConfig>();
  const [detail, setDetail] = useState<McpServerConfig>();
  const [actionError, setActionError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [testingServer, setTestingServer] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { success: boolean; message: string }>>({});

  const { data: servers = [], refetch, isRefetching } = useMcpServers();
  const deleteMutation = useDeleteMcpServer();
  // "Who is wired to it" column (upstream #1250 deployment catalog, Controller read-only) — the MinIO registry carries no
  // wiring relationships; this catalog is the authoritative source. Old Controller 404 → catalog.off=true → hide the column.
  const catalog = useMcpCatalog();

  useEffect(() => {
    const syncSearch = () => {
      if (window.location.hash.split('?')[0] !== `#${hashForSection('tools')}`) return;
      setSearch(currentHashParams()?.get('q') ?? '');
    };
    syncSearch();
    window.addEventListener('hashchange', syncSearch);
    return () => window.removeEventListener('hashchange', syncSearch);
  }, []);

  const handleRefresh = useCallback(() => {
    refetch();
  }, [refetch]);

  const filteredServers = useMemo(() => {
    const q = search.toLowerCase();
    if (!q) return servers;
    return servers.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.url || '').toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q)
    );
  }, [servers, search]);
  const pagination = useListPagination(filteredServers, 20, search);
  const listedDetail = detail && servers.find((server) => server.name === detail.name);
  // A save already contains verified tools; the directory can still be stale
  // until refetch completes. Prefer it only once it catches up with the save.
  const detailServer = listedDetail && (!detail?.updatedAt || (listedDetail.updatedAt ?? '') >= detail.updatedAt) ? listedDetail : detail;

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setActionError('');
    try {
      if (servers.find((s) => s.name === deleteTarget)?.managed) { await mcpManagementApi.remove(deleteTarget); refetch(); }
      else await deleteMutation.mutateAsync(deleteTarget);
      setDeleteTarget(null);
    } catch (e) { setActionError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.1')); setDeleteTarget(null); }
  }, [deleteTarget, deleteMutation, servers, refetch]);

  const handleTest = useCallback(async (server: McpServerConfig) => {
    setTestingServer(server.name);
    try {
      const { agentteamsApi } = await import('@/lib/agentteams-api');
      const result = server.managed ? await mcpManagementApi.verify(server.name) : await agentteamsApi.testMcpServer({
        url: server.url,
        transport: server.transport,
        headers: server.headers,
        timeout: server.timeout,
      });
      if (server.managed) refetch();
      setTestResults((prev) => ({
        ...prev,
        [server.name]: { success: result.success, message: result.message },
      }));
    } catch (error) {
      setTestResults((prev) => ({
        ...prev,
        [server.name]: { success: false, message: error instanceof Error ? (error.message || $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.2')) : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.3') },
      }));
    } finally {
      setTestingServer(null);
    }
  }, [refetch]);

  return (
    <div className="space-y-4">
      <SectionHeader title={$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.4', servers.length)} onRefresh={handleRefresh} isRefreshing={isRefetching}
        meta={<Input aria-label={$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.5')} placeholder={$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.6')} value={search} onChange={(event) => setSearch(event.target.value)} className="h-9 w-72" />}
        actions={<><Button size="sm" onClick={() => { setManagedEdit(undefined); setSetupOpen(true); }}>{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.7')}</Button><ResourceListMenu label={$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.8')} items={[{ label: $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.9'), onSelect: () => { setEditingServer(undefined); setDialogOpen(true); } }]} /></>} />
      <McpOnboardingPanel />
      {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}

      {filteredServers.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            <SectionEmptyState
              icon={Wifi}
              title={servers.length === 0 ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.10') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.11')}
              description={
                servers.length === 0 ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.12') : undefined
              }
              action={
                servers.length === 0
                  ? {
                      label: $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.13'),
                      onClick: () => {
                        setManagedEdit(undefined);
                        setSetupOpen(true);
                      },
                    }
                  : undefined
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[940px] table-fixed text-sm">
            <thead><tr className="border-b bg-muted/40 text-left"><th className="w-[28%] px-4 py-3 font-medium">{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.14')}</th><th className="w-[160px] px-4 py-3 font-medium">{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.15')}</th><th className="px-4 py-3 font-medium">{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.16')}</th><th className="w-[100px] px-4 py-3 font-medium">{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.47')}</th><th className="w-[190px] px-4 py-3 text-right font-medium">{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.17')}</th></tr></thead>
            <tbody>{pagination.items.map((server) => <tr key={server.name} className="border-b last:border-0 hover:bg-muted/20">
              <td className="px-4 py-4"><button type="button" disabled={server.gatewayOnly || (server.managed && !server.connection)} title={server.name} className={`block max-w-full truncate font-medium ${server.managed && server.connection ? 'hover:underline underline-offset-4' : ''}`} onClick={() => { if (server.managed && server.connection) setDetail(server); }}>{server.name}</button><OverflowText text={server.description || ''} className="mt-1 text-xs leading-5 text-muted-foreground" />
                {testResults[server.name] && <p className={`mt-2 text-xs ${testResults[server.name].success ? 'text-emerald-600' : 'text-destructive'}`}>{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.20', testResults[server.name].success ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.18') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.19'), testResults[server.name].message)}</p>}
              </td>
              <td className="px-4 py-4"><Badge variant="outline">{server.kind ? MCP_KIND_LABELS[server.kind] : server.connection ? MCP_KIND_LABELS[server.connection.kind] : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.21')}</Badge><p className="mt-1.5 text-xs text-muted-foreground">{server.transport === 'sse' ? 'SSE' : 'Streamable HTTP'}</p></td>
              <td className="px-4 py-4"><span className={`text-xs ${server.verification?.success ? 'text-emerald-600' : server.gatewayState === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>{server.gatewayState === 'error' ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.22') : server.gatewayOnly ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.23') : server.verification?.success ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.24', server.toolCount ?? server.verification.tools?.length ?? 0) : server.managed ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.25') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.26')}</span><OverflowText text={server.url} className="mt-1.5 text-xs text-muted-foreground" /></td>
              <td className="whitespace-nowrap px-4 py-4 text-xs text-muted-foreground">{server.gatewayOnly ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.27') : server.managed ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.28', server.authorizedWorkerCount ?? server.authorizedWorkers?.length ?? 0) : catalog.off ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.29') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.30', (catalog.workersByServer.get(server.name) ?? []).length)}</td>
              <td className="px-4 py-4"><div className="flex items-center justify-end gap-1 whitespace-nowrap">
                {server.gatewayOnly || (server.managed && !server.connection) ? <span className="text-xs text-muted-foreground">{server.gatewayOnly ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.31') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.32')}</span> : <><Button variant="ghost" size="sm" disabled={testingServer === server.name} onClick={() => handleTest(server)}>{testingServer === server.name ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.33') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.34')}</Button>
                  <Button variant="ghost" size="sm" onClick={() => { if (server.managed) setDetail(server); else { setEditingServer(server); setDialogOpen(true); } }}>{server.managed ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.35') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.36')}</Button>
                  <ResourceListMenu label={$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.37', server.name)} items={[{ label: server.managed ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.38') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.39'), onSelect: () => setDeleteTarget(server.name) }]} /></>}
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>
      )}

      <ListPagination {...pagination} label="MCP" />
      <McpServerDialog
        key={dialogOpen ? editingServer?.name ?? 'new' : 'closed'}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setEditingServer(undefined);
          }
        }}
        server={editingServer ? {
          name: editingServer.name,
          url: editingServer.url,
          transport: editingServer.transport,
          type: editingServer.type,
          timeout: editingServer.timeout,
          headers: editingServer.headers,
          description: editingServer.description,
        } : undefined}
        onSuccess={() => {
          handleRefresh();
          setDialogOpen(false);
          setEditingServer(undefined);
        }}
      />

      <McpSetupDialog key={setupOpen ? managedEdit?.name ?? 'new-managed' : 'closed-managed'} open={setupOpen} onOpenChange={setSetupOpen} server={managedEdit} onSaved={(saved) => { refetch(); setDetail(saved); }} />
      {detailServer && <McpDetailDialog server={detailServer} onClose={() => setDetail(undefined)} onChanged={() => { refetch(); }} onEdit={() => { setManagedEdit(detailServer); setDetail(undefined); setSetupOpen(true); }} />}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.40')}</AlertDialogTitle>
            <AlertDialogDescription>{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.43', servers.find((s) => s.name === deleteTarget)?.managed ? $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.41') : $t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.42'))}{deleteTarget}{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.44')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.45')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {$t('components.dashboard.sections.mcps.mcp-servers-section.McpServersSection.46')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
