'use client';

import { useState } from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { HumanResponse, UpdateHumanRequest } from '@/lib/agentteams-api';
import { PERMISSION_LABELS, PERMISSION_LEVELS } from './human-types';
import { MemberPicker } from '../shared/member-picker';
import { TeamAccessField, type TeamCandidateSource } from './team-access-field';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export function parseNameList(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface HumanEditDraft {
  displayName: string;
  email: string;
  permissionLevel: 1 | 2 | 3;
  accessibleTeams: string;
  accessibleWorkers: string;
  note: string;
}

function toDraft(human: HumanResponse | null): HumanEditDraft {
  return {
    displayName: human?.displayName ?? '',
    email: human?.email ?? '',
    // Default 2 (team member) without a level, consistent with controller/plugin defaults (not 1:
    // 1 = admin, defaulting to the highest permission is wrong).
    permissionLevel: (human?.permissionLevel ?? 2) as 1 | 2 | 3,
    accessibleTeams: (human?.accessibleTeams ?? []).join(', '),
    accessibleWorkers: (human?.accessibleWorkers ?? []).join(', '),
    note: human?.note ?? '',
  };
}

/**
 * #1209 PUT /humans/{name} is merge-patch semantics: absent key = unchanged,
 * present key = replace, explicit empty list = clear. This builds the minimal
 * diff so an untouched field is never re-sent (and a cleared list is sent as
 * `[]` rather than omitted, which would leave it unchanged).
 */
export function buildHumanUpdatePayload(
  human: HumanResponse,
  draft: HumanEditDraft,
): UpdateHumanRequest {
  const payload: UpdateHumanRequest = {};
  if (draft.displayName !== (human.displayName ?? '')) {
    payload.displayName = draft.displayName;
  }
  if (draft.email !== (human.email ?? '')) {
    payload.email = draft.email;
  }
  if (draft.permissionLevel !== (human.permissionLevel ?? 2)) {
    payload.permissionLevel = draft.permissionLevel;
  }
  if (parseNameList(draft.accessibleTeams).join('|') !== (human.accessibleTeams ?? []).join('|')) {
    payload.accessibleTeams = parseNameList(draft.accessibleTeams);
  }
  if (
    parseNameList(draft.accessibleWorkers).join('|') !== (human.accessibleWorkers ?? []).join('|')
  ) {
    payload.accessibleWorkers = parseNameList(draft.accessibleWorkers);
  }
  if (draft.note !== (human.note ?? '')) {
    payload.note = draft.note;
  }
  return payload;
}

export function HumanEditDialog({
  human,
  teams,
  workers,
  teamSource,
  isPending,
  onOpenChange,
  onSubmit,
}: {
  human: HumanResponse | null;
  teams: string[];
  workers: string[];
  /** Team candidate source (with loading/failed state); defaults to just the teams list. */
  teamSource?: TeamCandidateSource;
  isPending: boolean;
  onOpenChange: (_open: boolean) => void;
  onSubmit: (_payload: UpdateHumanRequest) => void;
}) {
  // Re-sync the draft whenever the target human changes (dialog open/close).
  const [lastHuman, setLastHuman] = useState<HumanResponse | null>(human);
  const [draft, setDraft] = useState<HumanEditDraft>(() => toDraft(human));
  if (human !== lastHuman) {
    setLastHuman(human);
    setDraft(toDraft(human));
  }

  // Client-side pre-flight for the server's dangling-reference rejection
  // (#1209: missing team/worker → 400 named) — surface it before submit.
  // No dangling check when the team list cannot be read (an "incomplete list" is not "team does not exist").
  const teamCandidates = teamSource ?? { names: teams };
  const missingTeams =
    teamCandidates.isLoading || teamCandidates.isError
      ? []
      : parseNameList(draft.accessibleTeams).filter((t) => !teamCandidates.names.includes(t));
  const missingWorkers = parseNameList(draft.accessibleWorkers).filter((w) => !workers.includes(w));
  const payload = human ? buildHumanUpdatePayload(human, draft) : {};
  const hasChanges = Object.keys(payload).length > 0;

  return (
    <Dialog open={!!human} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.1')}{human?.name}</DialogTitle>
        </DialogHeader>
        {human && (
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.2')}</Label>
              <Input
                value={draft.displayName}
                onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                placeholder={$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.3')}
              />
            </div>
            <div className="space-y-2">
              <Label>{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.4')}</Label>
              <Input
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                placeholder="user@example.com"
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-1">
                <Label>{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.5')}</Label>
                <InfoTip label={$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.6')}>
                  {$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.7')}
                </InfoTip>
              </div>
              <Select
                value={String(draft.permissionLevel)}
                onValueChange={(v) => setDraft({ ...draft, permissionLevel: Number(v) as 1 | 2 | 3 })}
              >
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERMISSION_LEVELS.map((lvl) => (
                    <SelectItem key={lvl} value={String(lvl)}>
                      {lvl} - {PERMISSION_LABELS[lvl]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="human-edit-teams">{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.8')}</Label>
              <TeamAccessField
                triggerId="human-edit-teams"
                selected={parseNameList(draft.accessibleTeams)}
                source={teamCandidates}
                onChange={(next) =>
                  setDraft({
                    ...draft,
                    accessibleTeams: next.join(', '),
                  })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.9')}</Label>
              <MemberPicker
                options={workers.map((worker) => ({ value: worker, label: worker }))}
                selected={parseNameList(draft.accessibleWorkers)}
                onAdd={(worker) =>
                  setDraft({
                    ...draft,
                    accessibleWorkers: [...parseNameList(draft.accessibleWorkers), worker].join(
                      ', ',
                    ),
                  })
                }
                onRemove={(worker) =>
                  setDraft({
                    ...draft,
                    accessibleWorkers: parseNameList(draft.accessibleWorkers)
                      .filter((name) => name !== worker)
                      .join(', '),
                  })
                }
                placeholder={$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.10')}
              />
              {missingWorkers.length > 0 && (
                <p className="text-xs text-destructive">
                  {$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.12', missingWorkers.join($t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.11')))}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>{$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.13')}</Label>
              <Textarea
                value={draft.note}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                placeholder={$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.14')}
                rows={2}
              />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
            {$t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.15')}
          </Button>
          <Button
            className="min-h-11"
            onClick={() => onSubmit(payload)}
            disabled={
              !hasChanges || missingTeams.length > 0 || missingWorkers.length > 0 || isPending
            }
          >
            {isPending ? $t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.16') : $t('components.dashboard.sections.humans.human-edit-dialog.HumanEditDialog.17')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
