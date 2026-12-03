'use client';

// Shared presentation components for LLM tuning fields (#146 gap 3). Used by the Worker panel and team defaults,
// ensuring consistent field order, units, default hints and validation at both entry points.

import { Input } from '@/components/ui/input';
import {
  LLM_TUNING_FIELDS,
  LLM_TUNING_GROUP_LABELS,
  validateLlmTuningValue,
  type LlmTuningGroup,
  type LlmTuningKey,
  type LlmTuningRecord,
} from '@/lib/llm-tuning';
import { $t } from '@/lib/i18n';

const GROUP_ORDER: readonly LlmTuningGroup[] = ['startup', 'stream'];

export function LlmTuningFields({
  values,
  onChange,
  disabled,
  idPrefix,
}: {
  values: LlmTuningRecord;
  onChange: (_key: LlmTuningKey, _value: string) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  return (
    <div className="space-y-3">
      {GROUP_ORDER.map((group) => (
        <div key={group} className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {LLM_TUNING_GROUP_LABELS[group]}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {LLM_TUNING_FIELDS.filter((field) => field.group === group).map((field) => {
              const value = values[field.key];
              const invalid = validateLlmTuningValue(value) !== null;
              return (
                <label key={field.key} className="space-y-1">
                  <span className="text-xs text-muted-foreground">
                    {field.label}
                    {field.unit ? $t('components.dashboard.sections.workers.llm-tuning-fields.LlmTuningFields.1', field.unit) : ''}
                  </span>
                  <Input
                    id={`${idPrefix}-${field.key}`}
                    type="number"
                    min={0}
                    step="any"
                    disabled={disabled}
                    aria-invalid={invalid}
                    className="h-8 text-xs font-mono"
                    placeholder={field.registryDefault ? $t('components.dashboard.sections.workers.llm-tuning-fields.LlmTuningFields.2', field.registryDefault) : $t('components.dashboard.sections.workers.llm-tuning-fields.LlmTuningFields.3')}
                    value={value}
                    onChange={(e) => onChange(field.key, e.target.value)}
                  />
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
