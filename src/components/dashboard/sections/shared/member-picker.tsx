'use client';

import { X } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { $t } from '@/lib/i18n';

export interface MemberPickerOption {
  value: string;
  label: string;
}

/**
 * Member list editor (aligned with the plugin's antd Select mode="multiple" interaction): selected members
 * render as removable chips, and the Select offers only names that "exist and are not selected" — the UI simply
 * cannot input a nonexistent name (dangling references are impossible at the input layer).
 *
 * key={selected.length}: remount the Select after each add/remove so the trigger returns to the placeholder
 * state (selected content is shown as chips and doesn't occupy the trigger again).
 */
export function MemberPicker({
  options,
  selected,
  onAdd,
  onRemove,
  placeholder = $t('components.dashboard.sections.shared.member-picker.MemberPicker.1'),
  disabled = false,
  loading = false,
  emptyHint,
  allSelectedHint,
  invalidValues,
  triggerId,
  triggerLabel,
}: {
  options: MemberPickerOption[];
  selected: string[];
  onAdd: (_value: string) => void;
  onRemove: (_value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Candidates still loading: don't render the selector, to avoid misreading "empty list = no members". */
  loading?: boolean;
  /** Note for when there are no options and nothing selected. */
  emptyHint?: string;
  /** Note for when all candidates are already selected. */
  allSelectedHint?: string;
  /** Values still kept but no longer among candidates (dangling references) — marked with red chips. */
  invalidValues?: string[];
  triggerId?: string;
  triggerLabel?: string;
}) {
  // Display-layer dedup: occasional duplicates in upstream data won't render two chips with the same name.
  const selectedValues = [...new Set(selected)];
  const invalid = new Set(invalidValues ?? []);
  const remaining = [
    ...new Map(
      options
        .filter((option) => !selectedValues.includes(option.value))
        .map((option) => [option.value, option]),
    ).values(),
  ];
  return (
    <div className="space-y-2">
      {selectedValues.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selectedValues.map((name) => (
            <span
              key={name}
              data-invalid={invalid.has(name) || undefined}
              title={invalid.has(name) ? $t('components.dashboard.sections.shared.member-picker.MemberPicker.2') : undefined}
              className={`inline-flex min-h-11 max-w-full items-center gap-1 rounded-md border bg-muted/50 px-2 py-0.5 text-xs sm:min-h-6 ${
                invalid.has(name) ? 'border-destructive/50 text-destructive' : 'border-border'
              }`}
            >
              <span className="min-w-0 truncate">{name}</span>
              <button
                type="button"
                aria-label={$t('components.dashboard.sections.shared.member-picker.MemberPicker.3', name)}
                onClick={() => onRemove(name)}
                disabled={disabled}
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:size-4"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {loading ? (
        <p role="status" className="text-xs text-muted-foreground">
          {$t('components.dashboard.sections.shared.member-picker.MemberPicker.4')}
        </p>
      ) : remaining.length > 0 ? (
        <Select key={selectedValues.length} onValueChange={onAdd} disabled={disabled}>
          <SelectTrigger id={triggerId} className="w-full" aria-label={triggerLabel}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {remaining.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-xs text-muted-foreground">
          {selectedValues.length > 0
            ? (allSelectedHint ?? $t('components.dashboard.sections.shared.member-picker.MemberPicker.5'))
            : (emptyHint ?? $t('components.dashboard.sections.shared.member-picker.MemberPicker.6'))}
        </p>
      )}
    </div>
  );
}

/** Worker option label (aligned with plugin workerOptionLabel: name + current state;
 *  dashboard WorkerResponse has no team field, so only the model is appended). */
export function workerPickerLabel(
  name: string,
  model?: string | null,
): string {
  return model?.trim() ? $t('components.dashboard.sections.shared.member-picker.workerPickerLabel.1', name, model.trim()) : name;
}
