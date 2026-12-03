'use client';

// Manager Skills dialog: free-form tags input + quick add from the skill center catalog.
// Save semantics = whole-list replacement (PUT /managers {skills}; non-nil overwrites the whole list).

import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
import { $t } from '@/lib/i18n';

/** Normalize: split by comma/space, drop empties, dedupe preserving order. */
export function normalizeSkillTags(raw: string[]): string[] {
  const out: string[] = [];
  for (const entry of raw) {
    for (const part of entry.split(/[,，\s]+/)) {
      const name = part.trim();
      if (name && !out.includes(name)) out.push(name);
    }
  }
  return out;
}

export function ManagerSkillsDialog({
  open,
  managerName,
  value,
  suggestions,
  saving,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  managerName: string;
  value: string[];
  /** Skill center catalog (quick add; existing entries not in the catalog are kept as usual). */
  suggestions?: string[];
  saving: boolean;
  onCancel: () => void;
  onSubmit: (_skills: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(value);
  const [input, setInput] = useState('');
  const [initMarker, setInitMarker] = useState(`${managerName}\u0000${value.join('\u0001')}`);
  const [wasOpen, setWasOpen] = useState(open);
  const marker = `${managerName}\u0000${value.join('\u0001')}`;
  if (initMarker !== marker) {
    setInitMarker(marker);
    setDraft(value);
  }
  // Every open drafts anew from the current spec (reopening after cancel doesn't keep unsaved changes).
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDraft(value);
      setInput('');
    }
  }

  const add = (raw: string) => {
    const next = normalizeSkillTags([...draft, raw]);
    setDraft(next);
    setInput('');
  };

  const catalogOnly = (suggestions ?? []).filter((name) => !draft.includes(name));
  const changed = normalizeSkillTags(draft).join('\u0001') !== normalizeSkillTags(value).join('\u0001');

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-[95vw] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.1', managerName)}</DialogTitle>
          <DialogDescription>
            {$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.2')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (input.trim()) add(input);
            }}
          >
            <Input
              aria-label={$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.3')}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.4')}
            />
            <Button type="submit" variant="outline" disabled={!input.trim()}>
              <Plus className="mr-1 size-3.5" aria-hidden="true" />
              {$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.5')}
            </Button>
          </form>

          <div className="flex min-h-8 flex-wrap gap-1.5">
            {draft.length === 0 ? (
              <span className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.6')}</span>
            ) : (
              draft.map((skill) => (
                <Badge key={skill} variant="secondary" className="gap-1 pr-1">
                  {skill}
                  <button
                    type="button"
                    aria-label={$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.7', skill)}
                    className="rounded-full p-0.5 hover:bg-muted"
                    onClick={() => setDraft((rows) => rows.filter((row) => row !== skill))}
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </Badge>
              ))
            )}
          </div>

          {catalogOnly.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.8')}</p>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {catalogOnly.slice(0, 100).map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => add(name)}
                    className="rounded-full border px-2 py-0.5 text-xs hover:bg-muted"
                  >
                    + {name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {$t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.9')}
          </Button>
          <Button disabled={saving} onClick={() => onSubmit(normalizeSkillTags(draft))}>
            {saving ? $t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.10') : changed ? $t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.11') : $t('components.dashboard.sections.managers.manager-skills-dialog.ManagerSkillsDialog.12')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
