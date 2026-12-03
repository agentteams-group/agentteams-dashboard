'use client';

import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MemberPicker } from '@/components/dashboard/sections/shared/member-picker';
import { $t } from '@/lib/i18n';

/**
 * Candidate source for a Human's "accessible teams" (aligned with the workbench plugin ChipPicker: candidates come from
 * the Team CRD list, chips show the selection, and only candidates can be added).
 *
 * isError / isLoading must be passed in: when the team list cannot be read we must not pretend "there are no teams"
 * (that would treat existing values as dangling references, or make users think teams were deleted).
 */
export interface TeamCandidateSource {
  /** Team names from useTeams(); on load failure may be the last successful data (kept untouched). */
  names: string[];
  isLoading?: boolean;
  isError?: boolean;
  /** Failure reason (403/404/network, optional, only for a visible explanation). */
  errorMessage?: string;
  onRetry?: () => void;
}

export function uniqueTeamNames(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function TeamSourceNotice({
  source,
  retryLabel = $t('components.dashboard.sections.humans.team-access-field.TeamSourceNotice.1'),
}: {
  source: TeamCandidateSource;
  retryLabel?: string;
}) {
  if (source.isError) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
      >
        <span className="min-w-0 flex-1 break-words">
          {$t('components.dashboard.sections.humans.team-access-field.TeamSourceNotice.3', source.errorMessage ? $t('components.dashboard.sections.humans.team-access-field.TeamSourceNotice.2', source.errorMessage) : '')}
        </span>
        {source.onRetry && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0"
            onClick={source.onRetry}
          >
            <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {retryLabel}
          </Button>
        )}
      </div>
    );
  }
  if (source.isLoading) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {$t('components.dashboard.sections.humans.team-access-field.TeamSourceNotice.4')}
      </p>
    );
  }
  return null;
}

/**
 * Accessible teams field: multi-select via candidate chips (no comma-separated typing); dangling team names stay visible
 * with a clear remove action, instead of being silently dropped.
 */
export function TeamAccessField({
  selected,
  source,
  onChange,
  disabled = false,
  triggerId,
  triggerLabel = $t('components.dashboard.sections.humans.team-access-field.TeamAccessField.1'),
}: {
  selected: string[];
  source: TeamCandidateSource;
  onChange: (_next: string[]) => void;
  disabled?: boolean;
  triggerId?: string;
  triggerLabel?: string;
}) {
  const selectedNames = uniqueTeamNames(selected);
  const candidateNames = uniqueTeamNames(source.names);
  // Do not judge dangling while loading/failed: an incomplete list does not mean the team does not exist.
  const unavailable =
    source.isLoading || source.isError
      ? []
      : selectedNames.filter((name) => !candidateNames.includes(name));

  const add = (name: string) => {
    if (selectedNames.includes(name)) return;
    onChange([...selectedNames, name]);
  };

  const emptyHint = source.isError
    ? $t('components.dashboard.sections.humans.team-access-field.TeamAccessField.2')
    : source.isLoading
      ? $t('components.dashboard.sections.humans.team-access-field.TeamAccessField.3')
      : $t('components.dashboard.sections.humans.team-access-field.TeamAccessField.4');

  return (
    <div className="space-y-2">
      {(source.isError || (source.isLoading && candidateNames.length > 0)) && (
        <TeamSourceNotice source={source} />
      )}
      <MemberPicker
        options={candidateNames.map((name) => ({ value: name, label: name }))}
        selected={selectedNames}
        invalidValues={unavailable}
        onAdd={add}
        onRemove={(name) => onChange(selectedNames.filter((item) => item !== name))}
        placeholder={$t('components.dashboard.sections.humans.team-access-field.TeamAccessField.5')}
        emptyHint={emptyHint}
        allSelectedHint={$t('components.dashboard.sections.humans.team-access-field.TeamAccessField.6')}
        loading={source.isLoading && candidateNames.length === 0}
        disabled={disabled}
        triggerId={triggerId}
        triggerLabel={triggerLabel}
      />
      {unavailable.length > 0 && (
        <div
          role="alert"
          className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/5 p-2"
        >
          <p className="text-xs text-destructive">
            {$t('components.dashboard.sections.humans.team-access-field.TeamAccessField.8', unavailable.join($t('components.dashboard.sections.humans.team-access-field.TeamAccessField.7')))}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={disabled}
            onClick={() => onChange(selectedNames.filter((name) => !unavailable.includes(name)))}
          >
            {$t('components.dashboard.sections.humans.team-access-field.TeamAccessField.9')}
          </Button>
        </div>
      )}
    </div>
  );
}
