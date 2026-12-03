'use client';

// MCP assignment follows Core's mcpServers; the native registry takes no part in config read/write.

import { useCallback, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import type { SelectedMcpServer } from '@/components/dashboard/sections/mcps/mcp-selector';
import { agentteamsApi, type WorkerResponse } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { $t } from '@/lib/i18n';

export function WorkerMcpPanel({
  worker,
  workerName,
  workerTeam,
  canEdit,
  onChanged,
}: {
  worker: WorkerResponse;
  workerName: string;
  workerTeam?: string;
  canEdit: boolean;
  onChanged?: () => void;
}) {
  const { data: catalog = [] } = useMcpServers();
  const [policyName, setPolicyName] = useState<string>();
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState<SelectedMcpServer[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const rows = worker.mcpServers ?? [];

  const openEdit = useCallback((name?: string) => {
    setPolicyName(name);
    setDraft(worker.mcpServers ?? []);
    setSaveError('');
    setEditOpen(true);
  }, [worker.mcpServers]);

  const handleSave = useCallback(async (next = draft) => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      // Submit only mcpServers: PUT /workers updates all fields, and sending the whole form would overwrite model/env
      // and other fields someone else just changed.
      await agentteamsApi.updateWorker(workerName, { mcpServers: next });
    } catch (err) {
      // Show the backend message of 403/400 as is (e.g. controller RBAC / validation failure reason).
      setSaveError(formatErrorMessage(err));
      setSaving(false);
      return;
    }
    setSaving(false);
    setEditOpen(false);
    onChanged?.();
  }, [draft, onChanged, saving, workerName]);

  return (
    <div className="space-y-2 pt-2">
      <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.1')}</p>

      {canEdit && <Combobox value="" ariaLabel={$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.2')} placeholder={$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.3')} allowCustom={false}
        disabled={saving}
        options={catalog.filter(server => !worker.mcpServers?.some(item => item.name === server.name)).map(server => server.name)}
        onChange={name => {
          const server = catalog.find(item => item.name === name);
          if (server) void handleSave([...(worker.mcpServers || []), { name: server.name, url: server.url, transport: server.transport === 'streaminghttp' ? 'http' : server.transport }]);
        }} />}
      {saveError && !editOpen && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
      {rows.length === 0 && <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.4')}</p>}

      {rows.length > 0 && (
        <ul aria-label={$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.5')} className="divide-y rounded-md border">
          {rows.map((row) => (
            <li key={row.name} className="flex min-w-0 items-center gap-3 px-3 py-2">
              <span className="min-w-0 max-w-[22ch] truncate text-sm font-medium"
                title={row.name}>{row.name}</span>
              {canEdit && <Button variant="ghost" size="sm" disabled={saving} aria-label={$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.6', row.name)}
                onClick={() => void handleSave((worker.mcpServers || []).filter(item => item.name !== row.name))}><X className="size-4" /></Button>}
              {canEdit && (
                <Button variant="ghost" size="sm" className="ml-auto shrink-0" onClick={() => openEdit(row.name)}>
                  {$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.7')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={editOpen}
        onOpenChange={(next) => {
          if (saving) return;
          setEditOpen(next);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{policyName ? $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.8') : $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.9', workerName)}</DialogTitle>
            <DialogDescription className="text-xs">
              {policyName ? $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.10') : $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.11')}
              {!policyName && workerTeam ? $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.12', workerTeam) : ''}
            </DialogDescription>
          </DialogHeader>
          {policyName && draft.filter(server => server.name === policyName).map(server => (
            <label key={server.name} className="flex min-w-0 items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block max-w-[22ch] truncate font-medium" title={server.name}>{server.name}</span>
                <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.13')}</span>
              </span>
              <select aria-label={$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.14', server.name)} className="shrink-0 rounded-md border bg-background px-2 py-1" value={server.approvals?.mode ?? ''}
                onChange={event => {
                  const mode = event.target.value;
                  setDraft(items => items.map(item => {
                    if (item.name !== server.name) return item;
                    const next = { ...item };
                    if (mode === 'allow' || mode === 'ask') next.approvals = { tools: '*', mode };
                    else delete next.approvals;
                    return next;
                  }));
                }}>
                <option value="">{$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.15')}</option>
                <option value="ask">{$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.16')}</option>
                <option value="allow">{$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.17')}</option>
              </select>
            </label>
          ))}
          {saveError && (
            <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{saveError}</span>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setEditOpen(false)}
            >
              {$t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.18')}
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.19') : $t('components.dashboard.sections.workers.worker-mcp-panel.WorkerMcpPanel.20')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
