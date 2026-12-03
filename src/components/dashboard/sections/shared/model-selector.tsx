'use client';

import { useState } from 'react';
import { Cpu, Pencil, Sparkles } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
import type { ModelSelectionOption } from '@/lib/model-catalog';
import { describeRouteAuthorization } from '@/lib/model-catalog';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

const CUSTOM_ALIAS = '__custom_alias__';

interface ModelSelectorProps {
  value?: string;
  onChange: (_value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  options?: ModelSelectionOption[];
  // F9②/F10: explicit reason + way out when Higress model data fails to load (Console session invalid / unreachable /
  // not configured): no silent flat listing (showing only built-ins without explanation = users think aliases are lost).
  sessionIssue?: string | null;
}

function SessionIssueNote({ message }: { message: string }) {
  return (
    <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words">
      {$t('components.dashboard.sections.shared.model-selector.SessionIssueNote.1', message)}
    </p>
  );
}

export function ModelSelector({
  value,
  onChange,
  placeholder = $t('components.dashboard.sections.shared.model-selector.ModelSelector.1'),
  disabled,
  options,
  sessionIssue,
}: ModelSelectorProps) {
  const uniqueOptions = [
    ...new Map((options ?? []).map((option) => [option.alias, option])).values(),
  ];
  // Grouping aligned with the plugin (recognizability): route-resolvable aliases and built-in templates needing routes are two groups,
  // sorted by name within a group (buildModelSelectionOptions already sorts overall, filter preserves order).
  const configuredOptions = uniqueOptions.filter((option) => option.kind === 'configured');
  const builtinOptions = uniqueOptions.filter((option) => option.kind === 'builtin');
  const sglangOptions = uniqueOptions.filter((option) => option.kind === 'sglang');
  const known = uniqueOptions.some((option) => option.alias === value);
  const [customMode, setCustomMode] = useState(false);

  // Leave custom mode once the external value resolves to a selectable alias
  // (adjust state during render, per React guidance).
  if (customMode && value && known) {
    setCustomMode(false);
  }

  const selectedOption = uniqueOptions.find((option) => option.alias === value);
  const selectedRouteAuth = describeRouteAuthorization(
    selectedOption?.kind === 'configured' ? selectedOption.routeAuth : undefined,
  );
  // Enter the input only when the user explicitly clicks "custom alias"; an unknown current value keeps the Select visible,
  // with a "current value" item prepended to the candidates (otherwise the trigger shows only the placeholder and candidates are not visible).
  const unknownValue = Boolean(value && !known);
  const customActive = customMode;

  if (customActive) {
    return (
      <div className="space-y-1.5 min-w-0 w-full">
        <div className="flex gap-2 min-w-0">
          <Input
            className="min-w-0 flex-1"
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            disabled={disabled}
            aria-label={$t('components.dashboard.sections.shared.model-selector.ModelSelector.2')}
          />
          <InfoTip label={$t('components.dashboard.sections.shared.model-selector.ModelSelector.3')}>
            {$t('components.dashboard.sections.shared.model-selector.ModelSelector.4')}
          </InfoTip>
          {uniqueOptions.length > 0 && (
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
              {$t('components.dashboard.sections.shared.model-selector.ModelSelector.5')}
            </Button>
          )}
        </div>
        {sessionIssue ? <SessionIssueNote message={sessionIssue} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-1.5 min-w-0 w-full">
      <Select
        value={value ?? ''}
        onValueChange={(next) => {
          if (next === CUSTOM_ALIAS) {
            setCustomMode(true);
            onChange('');
          } else {
            onChange(next);
          }
        }}
        disabled={disabled}
      >
        <SelectTrigger className="w-full min-w-0 overflow-hidden" aria-label={$t('components.dashboard.sections.shared.model-selector.ModelSelector.6')}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent className="max-h-[min(60vh,320px,var(--radix-select-content-available-height))] max-w-[min(100vw-2rem,28rem)]">
          {unknownValue && value && (
            <SelectGroup>
              <SelectLabel>{$t('components.dashboard.sections.shared.model-selector.ModelSelector.7')}</SelectLabel>
              <SelectItem value={value} className="min-w-0">
                <span className="block min-w-0 truncate font-mono">{value}</span>
                <span className="block min-w-0 truncate text-xs text-muted-foreground">
                  {$t('components.dashboard.sections.shared.model-selector.ModelSelector.8')}
                </span>
              </SelectItem>
            </SelectGroup>
          )}
          {configuredOptions.length > 0 && (
            <SelectGroup>
              <SelectLabel>{$t('components.dashboard.sections.shared.model-selector.ModelSelector.9')}</SelectLabel>
              {configuredOptions.map((option) => (
                <SelectItem key={option.alias} value={option.alias} className="min-w-0">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono truncate">{option.alias}</span>
                  </span>
                  {option.kind === 'configured' && option.binding ? (
                    <span className="block min-w-0 truncate text-xs text-muted-foreground">
                      {option.binding.routeName} / {option.binding.providerName} / {option.binding.targetModel}
                    </span>
                  ) : (
                    <span className="block min-w-0 truncate text-xs text-muted-foreground">
                      {$t('components.dashboard.sections.shared.model-selector.ModelSelector.10')}
                    </span>
                  )}
                  {option.kind === 'configured' && option.routeAuth ? (
                    <span className="block min-w-0 truncate text-xs text-muted-foreground">
                      {describeRouteAuthorization(option.routeAuth)}
                    </span>
                  ) : null}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          {builtinOptions.length > 0 && (
            <SelectGroup>
              <SelectLabel>{$t('components.dashboard.sections.shared.model-selector.ModelSelector.11')}</SelectLabel>
              {builtinOptions.map((option) => (
                <SelectItem key={option.alias} value={option.alias} className="min-w-0">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono truncate">{option.alias}</span>
                    <Badge variant="secondary" className="text-xs shrink-0">
                      <Sparkles className="mr-0.5 size-2.5" />
                      {$t('components.dashboard.sections.shared.model-selector.ModelSelector.12')}
                    </Badge>
                  </span>
                  <span className="block min-w-0 truncate text-xs text-muted-foreground">
                    {$t('components.dashboard.sections.shared.model-selector.ModelSelector.13')}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          {sglangOptions.length > 0 && (
            <SelectGroup>
              <SelectLabel>{$t('components.dashboard.sections.shared.model-selector.ModelSelector.14')}</SelectLabel>
              {sglangOptions.map((option) => (
                <SelectItem key={option.alias} value={option.alias} className="min-w-0">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono truncate">{option.alias}</span>
                    <Badge variant="secondary" className="text-xs shrink-0">
                      <Cpu className="mr-0.5 size-2.5" />
                      SGLang
                    </Badge>
                  </span>
                  <span className="block min-w-0 truncate text-xs text-muted-foreground">
                    {$t('components.dashboard.sections.shared.model-selector.ModelSelector.15')}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          )}

          {uniqueOptions.length === 0 && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              {$t('components.dashboard.sections.shared.model-selector.ModelSelector.16')}
            </p>
          )}
          {uniqueOptions.length > 0 && <SelectSeparator />}
          <SelectItem value={CUSTOM_ALIAS}>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Pencil className="size-3.5" />
              {$t('components.dashboard.sections.shared.model-selector.ModelSelector.17')}
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
      {selectedOption?.kind === 'configured' && selectedOption.binding ? (
        <p className="text-xs text-muted-foreground break-words">
          {$t('components.dashboard.sections.shared.model-selector.ModelSelector.19', selectedOption.binding.routeName, selectedOption.binding.providerName, selectedOption.binding.targetModel, selectedRouteAuth ? $t('components.dashboard.sections.shared.model-selector.ModelSelector.18', selectedRouteAuth) : '')}
        </p>
      ) : selectedOption?.kind === 'sglang' ? (
        <p className="text-xs text-muted-foreground break-words">
          {$t('components.dashboard.sections.shared.model-selector.ModelSelector.20')}
        </p>
      ) : selectedOption?.kind === 'builtin' ? (
        <p className="text-xs text-amber-600/80 break-words">
          {$t('components.dashboard.sections.shared.model-selector.ModelSelector.21')}
        </p>
      ) : unknownValue ? (
        <p className="text-xs text-muted-foreground break-words">
          {$t('components.dashboard.sections.shared.model-selector.ModelSelector.22')}{value}{$t('components.dashboard.sections.shared.model-selector.ModelSelector.23')}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground break-words">
          {uniqueOptions.length === 0
            ? $t('components.dashboard.sections.shared.model-selector.ModelSelector.24')
            : $t('components.dashboard.sections.shared.model-selector.ModelSelector.25')}
        </p>
      )}
      {sessionIssue ? <SessionIssueNote message={sessionIssue} /> : null}
    </div>
  );
}
