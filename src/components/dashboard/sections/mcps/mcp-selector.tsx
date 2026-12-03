'use client';

import { useState } from 'react';
import { Search, Wifi, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';
import type { McpServerConfig, WorkerMcpServer } from '@/lib/agentteams-api';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export type SelectedMcpServer = WorkerMcpServer;

interface McpSelectorProps {
  value: SelectedMcpServer[];
  onChange: (_mcps: SelectedMcpServer[]) => void;
  /**
   * Catalog server names pre-checked when the picker opens with an empty
   * selection (B7 21.1: new Worker creation defaults to trusted catalog
   * servers). Worker edit dialogs omit this — editing never silently
   * changes the wiring.
   */
  defaultSelectedNames?: string[];
}

export function McpSelector({ value, onChange, defaultSelectedNames }: McpSelectorProps) {
  const { data: servers = [] } = useMcpServers();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<SelectedMcpServer[]>([]);

  const selectedNames = new Set(value.map((s) => s.name));

  const filtered = servers.filter((s) => {
    if (selectedNames.has(s.name)) return false;
    const q = search.toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q);
  });

  const handleOpen = (isOpen: boolean) => {
    if (isOpen) {
      // B7 21.1: on a fresh selection, seed the draft with the trusted
      // catalog names so a new Worker wires to them by default. Explicitly
      // selected entries (value) always win over the defaults.
      if (value.length === 0 && defaultSelectedNames && defaultSelectedNames.length > 0) {
        const defaults = defaultSelectedNames
          .map((name) => servers.find((s) => s.name === name))
          .filter((s): s is McpServerConfig => Boolean(s));
        setDraft([...value, ...defaults]);
      } else {
        setDraft([...value]);
      }
      setSearch('');
    }
    setOpen(isOpen);
  };

  const handleToggle = (srv: McpServerConfig) => {
    const exists = draft.find((d) => d.name === srv.name);
    if (exists) {
      setDraft(draft.filter((d) => d.name !== srv.name));
    } else {
      setDraft([...draft, { name: srv.name, url: srv.url, transport: srv.transport === "streaminghttp" ? "http" : srv.transport }]);
    }
  };

  const handleConfirm = () => {
    onChange(draft);
    setOpen(false);
  };

  const handleRemove = (name: string) => {
    onChange(value.filter((s) => s.name !== name));
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <InfoTip label={$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.1')}>
          <span className="block">{$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.2')}</span>
          <span className="mt-1 block">
            {$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.3')}
          </span>
          <span className="mt-1 block">
            {$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.4')}
          </span>
        </InfoTip>
        {value.length === 0 && (
          <span className="text-sm text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.5')}</span>
        )}
        {value.map((srv) => (
          <Badge key={srv.name} variant="secondary" className="max-w-full gap-1 pr-1">
            <Wifi className="w-3 h-3" />
            <span className="min-w-0 max-w-[22ch] truncate" title={srv.name}>{srv.name}</span>
            <button
              type="button"
              aria-label={$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.6', srv.name)}
              onClick={() => handleRemove(srv.name)}
              className="ml-1 rounded-full hover:bg-muted p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        ))}
      </div>
      <Dialog open={open} onOpenChange={handleOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="w-full justify-start" type="button">
            <Search className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
            {value.length > 0 ? $t('components.dashboard.sections.mcps.mcp-selector.McpSelector.7', value.length) : $t('components.dashboard.sections.mcps.mcp-selector.McpSelector.8')}
          </Button>
        </DialogTrigger>
        <DialogContent className="w-full min-w-0 max-w-[95vw] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.9')}</DialogTitle>
          </DialogHeader>

          <div className="min-w-0 space-y-3">
            <Input
              placeholder={$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.10')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-0"
            />

            <div className="max-h-[240px] overflow-y-auto space-y-1">
              {filtered.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-6">
                  {search ? $t('components.dashboard.sections.mcps.mcp-selector.McpSelector.11') : $t('components.dashboard.sections.mcps.mcp-selector.McpSelector.12')}
                </p>
              )}
              {filtered.map((srv) => {
                const isSelected = draft.some((d) => d.name === srv.name);
                return (
                  <button
                    key={srv.name}
                    type="button"
                    onClick={() => handleToggle(srv)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-lg text-left transition-colors ${
                      isSelected ? 'bg-primary/5 border border-primary/20' : 'hover:bg-accent'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0" title={$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.13')}>
                      <Wifi className="w-4 h-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="max-w-[22ch] truncate text-sm font-medium" title={srv.name}>{srv.name}</span>
                        <Badge variant="outline" className="text-xs shrink-0">{srv.transport}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground truncate" title={srv.url}>
                        {srv.url}
                      </p>
                    </div>
                    {isSelected && (
                      <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center shrink-0">
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                          <path d="M2.5 6L5 8.5L9.5 3.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {draft.length > 0 && (
              <div className="border-t pt-2">
                <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.14', draft.length)}</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {draft.map((srv) => (
                    <Badge key={srv.name} variant="secondary" className="max-w-full text-xs"><span className="max-w-[22ch] truncate" title={srv.name}>{srv.name}</span></Badge>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.15')}</Button>
            <Button onClick={handleConfirm}>{$t('components.dashboard.sections.mcps.mcp-selector.McpSelector.16', draft.length)}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
