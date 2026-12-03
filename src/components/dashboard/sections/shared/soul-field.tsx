'use client';

import { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { $t } from '@/lib/i18n';

/** Worker SOUL line budget (design constraint v2.39.2: Worker ≤150 lines) — exceeding warns without blocking, same as plugin. */
export const WORKER_SOUL_LINE_BUDGET = 150;

/**
 * SOUL input (aligned with plugin: multiline textarea + 📎 upload .md/.txt to paste + line budget hint).
 * Shared by WorkerCreateDialog and inline new Worker creation during team creation.
 */
export function SoulField({
  value,
  onChange,
  placeholder = $t('components.dashboard.sections.shared.soul-field.SoulField.1'),
  rows = 3,
}: {
  value: string;
  onChange: (_soul: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const lineCount = value ? value.split('\n').length : 0;

  const handleFile = (file: File) => {
    if (!/\.(md|txt)$/i.test(file.name)) {
      setFileError($t('components.dashboard.sections.shared.soul-field.handleFile.1'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!text) {
        setFileError($t('components.dashboard.sections.shared.soul-field.handleFile.2'));
        return;
      }
      setFileError(null);
      onChange(text);
    };
    reader.onerror = () => setFileError($t('components.dashboard.sections.shared.soul-field.handleFile.3'));
    reader.readAsText(file);
  };

  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <Textarea
          className="w-full min-w-0 resize-y"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={rows}
        />
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <input
          ref={fileRef}
          type="file"
          accept=".md,.txt"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-1.5 text-xs text-muted-foreground"
          onClick={() => fileRef.current?.click()}
        >
          <Paperclip className="h-3 w-3 mr-1" aria-hidden="true" />
          {$t('components.dashboard.sections.shared.soul-field.SoulField.2')}
        </Button>
        {lineCount > WORKER_SOUL_LINE_BUDGET && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            {$t('components.dashboard.sections.shared.soul-field.SoulField.3', WORKER_SOUL_LINE_BUDGET, lineCount)}
          </span>
        )}
        {fileError && <span className="text-xs text-red-600 dark:text-red-400">{fileError}</span>}
      </div>
    </div>
  );
}
