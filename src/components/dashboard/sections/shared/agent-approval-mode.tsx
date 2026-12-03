'use client';

import { useId } from 'react';
import { $t } from '@/lib/i18n';

export function AgentApprovalMode({ value, disabled, onChange }: {
  value?: 'ask' | 'allow';
  disabled?: boolean;
  onChange: (_value: 'ask' | 'allow') => void;
}) {
  const name = useId();
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">{$t('components.dashboard.sections.shared.agent-approval-mode.AgentApprovalMode.1')}</legend>
      <div className="flex gap-4 text-sm">
        {([['ask', $t('components.dashboard.sections.shared.agent-approval-mode.AgentApprovalMode.2')], ['allow', $t('components.dashboard.sections.shared.agent-approval-mode.AgentApprovalMode.3')]] as const).map(([mode, label]) => (
          <label key={mode} className="flex items-center gap-2">
            <input type="radio" name={name} value={mode} checked={value === mode} onChange={() => onChange(mode)} />
            {label}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {value ? $t('components.dashboard.sections.shared.agent-approval-mode.AgentApprovalMode.4') : $t('components.dashboard.sections.shared.agent-approval-mode.AgentApprovalMode.5')}
      </p>
    </fieldset>
  );
}
