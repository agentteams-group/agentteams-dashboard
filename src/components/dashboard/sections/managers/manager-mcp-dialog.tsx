'use client';

// Manager MCP Servers dialog: name / url / transport row editing (same as the plugin's
// ManagerDetailPane). Saving replaces the whole table (empty table = clear all).

import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { ManagerMcpServer } from '@/lib/agentteams-api';
import { normalizeMcpDraft } from './manager-drawer-logic';
import { $t } from '@/lib/i18n';

export function ManagerMcpDialog({
  open,
  managerName,
  value,
  saving,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  managerName: string;
  value: ManagerMcpServer[];
  saving: boolean;
  onCancel: () => void;
  onSubmit: (_servers: ManagerMcpServer[]) => void;
}) {
  const [rows, setRows] = useState<ManagerMcpServer[]>(value.map((row) => ({ ...row })));
  const [error, setError] = useState<string | null>(null);
  const [initMarker, setInitMarker] = useState(managerName);
  const [wasOpen, setWasOpen] = useState(open);
  if (initMarker !== managerName) {
    setInitMarker(managerName);
    setRows(value.map((row) => ({ ...row })));
  }
  // Each open starts a fresh draft from the current spec (cancel then reopen keeps no unsaved rows).
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setRows(value.map((row) => ({ ...row })));
      setError(null);
    }
  }

  const setRow = (index: number, patch: Partial<ManagerMcpServer>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const submit = () => {
    const normalized = normalizeMcpDraft(rows);
    if (normalized.error || !normalized.servers) {
      setError(normalized.error ?? $t('components.dashboard.sections.managers.manager-mcp-dialog.submit.1'));
      return;
    }
    setError(null);
    onSubmit(normalized.servers);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.1', managerName)}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-2">
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.3')}</p>
          ) : null}

          {rows.map((row, index) => (
            <div key={index} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.10', index + 1)}
                className="w-32 shrink-0"
                placeholder="name"
                value={row.name}
                onChange={(event) => setRow(index, { name: event.target.value })}
              />
              <Input
                aria-label={$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.11', index + 1)}
                className="min-w-32 flex-1 font-mono text-xs"
                placeholder="http://host/mcp"
                value={row.url}
                onChange={(event) => setRow(index, { url: event.target.value })}
              />
              <Input
                aria-label={$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.12', index + 1)}
                className="w-32 shrink-0 font-mono text-xs"
                placeholder={$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.4')}
                value={row.transport ?? ''}
                onChange={(event) => setRow(index, { transport: event.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 w-9 shrink-0 p-0 text-destructive hover:text-destructive"
                aria-label={$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.5', index + 1)}
                onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          ))}

          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRows((current) => [...current, { name: '', url: '' }])}
          >
            <Plus className="mr-1 size-3.5" aria-hidden="true" />
            {$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.6')}
          </Button>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {$t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.7')}
          </Button>
          <Button disabled={saving} onClick={submit}>
            {saving ? $t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.8') : $t('components.dashboard.sections.managers.manager-mcp-dialog.ManagerMcpDialog.9')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
