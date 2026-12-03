'use client';

import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MemberPicker } from '@/components/dashboard/sections/shared/member-picker';
import { $t } from '@/lib/i18n';

/**
 * Human「可访问团队」的候选来源（对齐工作台插件 ChipPicker：候选来自
 * Team CRD 列表，chips 呈现已选，只能从候选里添加）。
 *
 * isError / isLoading 必须传进来：团队列表读不到时不能假装"没有团队"
 * （那会把已有值当悬空引用、或让用户以为团队被删了）。
 */
export interface TeamCandidateSource {
  /** useTeams() 的团队名；加载失败时可能是上一次成功的数据（保留不动）。 */
  names: string[];
  isLoading?: boolean;
  isError?: boolean;
  /** 失败原因（403/404/网络，可选，仅用于可见说明）。 */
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
 * 可访问团队字段：候选 chips 多选（无逗号手输），悬空团队名保留可见
 * 并给出明确移除动作，而不是静默丢弃。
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
  // 加载中/失败时不判悬空：列表不完整不代表团队不存在。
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
