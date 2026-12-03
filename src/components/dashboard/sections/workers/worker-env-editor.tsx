'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

export function validateEnvRows(rows: [string, string][]): string | null {
  const names = new Set<string>();
  for (const [name, value] of rows) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return $t('components.dashboard.sections.workers.worker-env-editor.validateEnvRows.1');
    if (names.has(name)) return $t('components.dashboard.sections.workers.worker-env-editor.validateEnvRows.2');
    if (value.includes('\0')) return $t('components.dashboard.sections.workers.worker-env-editor.validateEnvRows.3');
    names.add(name);
  }
  return null;
}

export function WorkerEnvEditor({ value, onChange, onValidityChange, resource = 'Worker' }: {
  value: Record<string, string>;
  onChange: (_env: Record<string, string>) => void;
  onValidityChange: (_valid: boolean) => void;
  resource?: 'Worker' | 'Manager';
}) {
  const [rows, setRows] = useState<[string, string][]>(Object.entries(value));
  const error = validateEnvRows(rows);
  function update(next: [string, string][]) {
    setRows(next);
    const valid = !validateEnvRows(next);
    onValidityChange(valid);
    if (valid) onChange(Object.fromEntries(next));
  }
  return <div className="space-y-2">
    <div className="flex items-start gap-1">
      <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.1', resource)}</p>
      <InfoTip label={$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.2')}>
        <span className="block">{$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.3', resource)}</span>
        <span className="mt-1 block">{$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.4')}</span>
      </InfoTip>
    </div>
    {rows.map(([name, val], index) => <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]" key={index}>
      <Input aria-label={$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.5', index + 1)} placeholder={$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.6')} value={name} onChange={(event) => update(rows.map((row, i) => i === index ? [event.target.value, row[1]] : row))} />
      <textarea aria-label={$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.7', index + 1)} placeholder={$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.8')} rows={2} className="col-span-2 row-start-2 min-h-16 w-full min-w-0 resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm sm:col-span-1 sm:col-start-2 sm:row-start-1" value={val} onChange={(event) => update(rows.map((row, i) => i === index ? [row[0], event.target.value] : row))} />
      <Button type="button" variant="outline" className="col-start-2 row-start-1 sm:col-start-3" onClick={() => update(rows.filter((_, i) => i !== index))}>{$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.9')}</Button>
    </div>)}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <Button type="button" variant="outline" onClick={() => update([...rows, ['', '']])}>{$t('components.dashboard.sections.workers.worker-env-editor.WorkerEnvEditor.10')}</Button>
  </div>;
}
