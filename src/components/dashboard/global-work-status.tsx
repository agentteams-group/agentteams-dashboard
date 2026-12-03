'use client';

import { useState } from 'react';
import { useAssistantTaskFeed } from '@/hooks/use-assistant-task-feed';
import { workflowTaskNotes } from '@/lib/assistant-task-notes';
import { hashForSection } from '@/lib/nav-hash';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { $t } from '@/lib/i18n';

const groups = [
  { get label() { return $t('components.dashboard.global-work-status.groups.1'); }, statuses: ['running'] },
  { get label() { return $t('components.dashboard.global-work-status.groups.2'); }, statuses: ['review'] },
  { get label() { return $t('components.dashboard.global-work-status.groups.3'); }, statuses: ['failed', 'blocked', 'revision'] },
];

export function GlobalWorkStatus({ onNavClick }: { onNavClick: (_section: string) => void }) {
  // Controller projects are filtered by the authenticated account; share the
  // same workflow queries used by the conversation intervention entry.
  const { workflows, loading, degraded, partialError } = useAssistantTaskFeed();
  const tasks = workflowTaskNotes(workflows);
  const [open, setOpen] = useState<string | null>(null);
  const unavailable = degraded || partialError;
  return <div role="group" aria-label={$t('components.dashboard.global-work-status.GlobalWorkStatus.1')} className="hidden shrink-0 items-center gap-1 xl:flex">
    {groups.map(group => {
      const items = tasks.filter(task => group.statuses.includes(task.group));
      const count = loading ? '…' : unavailable ? '—' : items.length;
      return <Popover key={group.label} open={open === group.label} onOpenChange={value => setOpen(value ? group.label : null)}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" aria-label={`${group.label} ${count}`}>
            {group.label}<span className="font-mono text-foreground">{count}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 max-w-[90vw]">
          <h3 className="text-sm font-semibold">{group.label}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{$t('components.dashboard.global-work-status.GlobalWorkStatus.2')}</p>
          {loading && <p className="mt-3 text-sm" role="status">{$t('components.dashboard.global-work-status.GlobalWorkStatus.3')}</p>}
          {unavailable && <p className="mt-3 text-sm" role="status">{$t('components.dashboard.global-work-status.GlobalWorkStatus.4')}</p>}
          {!loading && !unavailable && items.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{$t('components.dashboard.global-work-status.GlobalWorkStatus.5', group.label)}</p>}
          <div className="mt-3 max-h-[50vh] space-y-2 overflow-y-auto custom-scrollbar">
            {items.map(task => <button key={task.id} className="block w-full rounded-md border border-border p-3 text-left text-sm hover:bg-muted" onClick={() => {
              if (!task.projectId) return;
              useHitlInboxStore.getState().setPendingProjectKey({ id: task.projectId, ...(task.teamId ? { team: task.teamId } : {}) });
              setOpen(null);
              onNavClick('tasks');
              window.location.hash = `#${hashForSection('tasks')}?project=${encodeURIComponent(task.projectId)}`;
            }}>
              <span className="block font-medium">{task.title}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{[task.projectTitle, task.assignee].filter(Boolean).join(' · ')}</span>
            </button>)}
          </div>
        </PopoverContent>
      </Popover>;
    })}
  </div>;
}
