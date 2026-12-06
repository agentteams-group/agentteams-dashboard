'use client';

// The single "Provider first, then Model" model selection implementation (aligned with the workbench plugin ModelPicker).
//
// Invariants:
//   1. Control order is always Provider → Model;
//   2. Model candidates = aliases carried by the selected Provider; empty/sentinel Provider = all;
//   3. After changing Provider, an old Model not belonging to the new Provider → cleared (not silently kept);
//   4. A current Model not among candidates is still displayed as-is and kept in the list (unknown values aren't lost).
//
// Both boxes reuse the project's existing Combobox (searchable + free input); no separate selector is built.

import { useId } from 'react';
import { Combobox } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { $t } from '@/lib/i18n';

/** "No Provider (serving + in use)" sentinel: the UI shows it as no provider (= follow default/all). */
export const LOCAL_PROVIDER = $t('components.dashboard.sections.shared.model-picker.LOCAL_PROVIDER.1');

export interface ModelPickerProps {
  /** Gateway provider name (from buildModelCandidateCatalog(...).providers). */
  providers: string[];
  requireProvider?: boolean;
  /** Real provider; empty string = not bound to a provider. */
  provider: string;
  model: string;
  modelsByProvider: Record<string, string[]>;
  allModels: string[];
  onChange: (_provider: string, _model: string) => void;
  localProviderLabel?: string;
  disabled?: boolean;
  providerLabel?: string;
  modelLabel?: string;
  providerPlaceholder?: string;
  modelPlaceholder?: string;
  providerAriaLabel?: string;
  modelAriaLabel?: string;
}

/** Model candidates for the selected provider; empty provider / no declared model table → all. */
export function modelOptionsForProvider(
  modelsByProvider: Record<string, string[]>,
  allModels: string[],
  provider: string,
): string[] {
  const key = provider.trim();
  if (!key) return allModels;
  const mapped = modelsByProvider[key];
  return mapped && mapped.length > 0 ? mapped : allModels;
}

/** Model to keep after changing provider: not among new candidates → cleared. */
export function keepModelForProvider(
  modelsByProvider: Record<string, string[]>,
  allModels: string[],
  provider: string,
  model: string,
): string {
  if (!model) return '';
  return modelOptionsForProvider(modelsByProvider, allModels, provider).includes(model)
    ? model
    : '';
}

export function ModelPicker({
  providers,
  provider,
  model,
  modelsByProvider,
  allModels,
  onChange,
  localProviderLabel = LOCAL_PROVIDER,
  requireProvider = false,
  disabled,
  providerLabel = $t('components.dashboard.sections.shared.model-picker.ModelPicker.1'),
  modelLabel = $t('components.dashboard.sections.shared.model-picker.ModelPicker.2'),
  providerPlaceholder = $t('components.dashboard.sections.shared.model-picker.ModelPicker.3'),
  modelPlaceholder = $t('components.dashboard.sections.shared.model-picker.ModelPicker.4'),
  providerAriaLabel = $t('components.dashboard.sections.shared.model-picker.ModelPicker.5'),
  modelAriaLabel = $t('components.dashboard.sections.shared.model-picker.ModelPicker.6'),
}: ModelPickerProps) {
  const providerId = useId();
  const modelId = useId();

  const currentProvider = provider.trim();
  // An empty provider shows as the sentinel in the UI and is restored to an empty string on write-back.
  const providerDisplay = currentProvider || (requireProvider ? "" : localProviderLabel);
  const providerOptions = [
    ...(requireProvider ? [] : [localProviderLabel]),
    ...providers.filter((item) => item !== localProviderLabel),
    // The current value must be visible and kept even if not in the catalog (free-input providers).
    ...(currentProvider &&
    currentProvider !== localProviderLabel &&
    !providers.includes(currentProvider)
      ? [currentProvider]
      : []),
  ];

  const modelCandidates = modelOptionsForProvider(
    modelsByProvider,
    allModels,
    currentProvider,
  );
  const modelOptions =
    model && !modelCandidates.includes(model)
      ? [model, ...modelCandidates]
      : modelCandidates;

  const handleProviderChange = (next: string) => {
    const real = next.trim() === localProviderLabel ? '' : next.trim();
    onChange(real, keepModelForProvider(modelsByProvider, allModels, real, model));
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="min-w-0 space-y-1">
        <Label htmlFor={providerId}>{providerLabel}</Label>
        <Combobox
          allowCustom={!requireProvider}
          id={providerId}
          className="w-full min-w-0"
          value={providerDisplay}
          options={providerOptions}
          onChange={handleProviderChange}
          placeholder={providerPlaceholder}
          disabled={disabled}
          ariaLabel={providerAriaLabel}
        />
      </div>
      <div className="min-w-0 space-y-1">
        <Label htmlFor={modelId}>{modelLabel}</Label>
        <Combobox
          id={modelId}
          className="w-full min-w-0"
          value={model}
          options={modelOptions}
          onChange={(next) => onChange(currentProvider, next)}
          placeholder={modelPlaceholder}
          disabled={disabled}
          ariaLabel={modelAriaLabel}
        />
      </div>
    </div>
  );
}
