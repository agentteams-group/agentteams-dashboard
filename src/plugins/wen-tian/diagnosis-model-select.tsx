'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useModelSelection } from '@/hooks/use-model-selection';
import { $t } from '@/lib/i18n';

// ────────────────────────────────────────────
// Diagnosis model selector
// ────────────────────────────────────────────

const DEFAULT_MODEL_VALUE = '__server_default__';
const CUSTOM_MODEL_VALUE = '__custom__';

export function DiagnosisModelSelect({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (_value: string) => void;
  disabled?: boolean;
}) {
  const { options, sessionIssue } = useModelSelection();
  // F9②/F10: sessionIssue = Higress model data failed to load (Console session invalid/unreachable)
  const configured = options.filter((o) => o.kind === 'configured');
  const builtin = options.filter((o) => o.kind === 'builtin');
  const [customMode, setCustomMode] = useState(false);

  // Leave custom mode once the external value resolves to a selectable alias
  // (adjust state during render, per React guidance).
  if (customMode && value && options.some((o) => o.alias === value)) {
    setCustomMode(false);
  }

  const known = options.some((o) => o.alias === value);
  const customActive = customMode || (value !== '' && !known);
  const selectedOption = options.find((o) => o.alias === value);

  if (customActive) {
    return (
      <div className="space-y-1.5">
        <div className="flex gap-2">
          <Input
            className="flex-1"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.1')}
            disabled={disabled}
            aria-label={$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.2')}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={disabled}
            onClick={() => {
              setCustomMode(false);
              onChange('');
            }}
          >
            {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.3')}
          </Button>
        </div>
        {sessionIssue && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
            {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.4', sessionIssue)}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Select
        value={value === '' ? DEFAULT_MODEL_VALUE : value}
        onValueChange={(next) => {
          if (next === CUSTOM_MODEL_VALUE) {
            setCustomMode(true);
            onChange('');
          } else if (next === DEFAULT_MODEL_VALUE) {
            onChange('');
          } else {
            onChange(next);
          }
        }}
        disabled={disabled}
      >
        <SelectTrigger className="w-full" aria-label={$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.5')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-[min(100vw-2rem,28rem)]">
          <SelectItem value={DEFAULT_MODEL_VALUE}>
            <span className="flex flex-col">
              <span className="font-medium">{$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.6')}</span>
              <span className="text-xs text-muted-foreground">
                {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.7')}
              </span>
            </span>
          </SelectItem>
          {configured.length > 0 && (
            <SelectGroup>
              <SelectLabel>{$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.8')}</SelectLabel>
              {configured.map((option) => (
                <SelectItem key={option.alias} value={option.alias}>
                  <span className="flex flex-col">
                    <span className="font-mono">{option.alias}</span>
                    <span className="text-xs text-muted-foreground">
                      {option.binding
                        ? `${option.binding.routeName} → ${option.binding.providerName} / ${option.binding.targetModel}`
                        : ''}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          {builtin.length > 0 && (
            <SelectGroup>
              <SelectLabel>{$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.9')}</SelectLabel>
              {builtin.map((option) => (
                <SelectItem key={option.alias} value={option.alias}>
                  <span className="flex items-center gap-1.5">
                    <span className="font-mono">{option.alias}</span>
                    <Badge variant="secondary" className="text-xs">{$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.10')}</Badge>
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          <SelectSeparator />
          <SelectItem value={CUSTOM_MODEL_VALUE}>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.11')}
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
      {value === '' ? (
        <p className="text-xs text-muted-foreground">
          {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.12')}
        </p>
      ) : selectedOption?.kind === 'configured' && selectedOption.binding ? (
        <p className="text-xs text-muted-foreground">
          {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.13', selectedOption.binding.routeName, selectedOption.binding.providerName, selectedOption.binding.targetModel)}
        </p>
      ) : selectedOption?.kind === 'builtin' ? (
        <p className="text-xs text-amber-600/80">
          {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.14')}
        </p>
      ) : null}
      {sessionIssue && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
          {$t('plugins.wen-tian.diagnosis-model-select.DiagnosisModelSelect.15', sessionIssue)}
        </p>
      )}
    </div>
  );
}
