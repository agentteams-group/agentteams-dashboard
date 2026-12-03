'use client';

// LLM tuning panel (#146 gap 3).
// Read display: GET /api/v1/workers/{name}; save: PUT /api/v1/workers/{name} (field-level diff).
// Precedence: Worker override → team default → QwenPaw registry default (see src/lib/llm-tuning.ts).

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  diffLlmTuning,
  findLlmTuningError,
  pickLlmTuning,
  type LlmTuningKey,
  type LlmTuningRecord,
} from '@/lib/llm-tuning';
import { LlmTuningFields } from './llm-tuning-fields';
import { $t } from '@/lib/i18n';

type LoadState = 'loading' | 'ready' | 'error';

export function WorkerLlmTuningPanel({ workerName }: { workerName: string }) {
  const [state, setState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [current, setCurrent] = useState<LlmTuningRecord | null>(null);
  const [draft, setDraft] = useState<LlmTuningRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const worker = await agentteamsApi.getWorker(workerName);
      const picked = pickLlmTuning(worker);
      setCurrent(picked);
      setDraft(picked);
      setState('ready');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.1'));
      setState('error');
    }
  }, [workerName]);

  // The host remounts this component with key={worker.name} (edit state cleared on unmount). Delay load by one
  // macrotask to avoid entering load's setState chain in the effect's synchronous phase
  // （react-hooks/set-state-in-effect）。
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const onField = useCallback((key: LlmTuningKey, value: string) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setSaveMsg(null);
  }, []);

  const handleSave = useCallback(async () => {
    if (!current || !draft || saving) return;
    if (findLlmTuningError(draft)) return;
    const diff = diffLlmTuning(current, draft);
    if (Object.keys(diff).length === 0) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      await agentteamsApi.updateWorker(workerName, diff);
      // Apply values locally (= server merge result): doesn't depend on the PUT echo shape.
      setCurrent((prev) => (prev ? { ...prev, ...diff } : prev));
      setDraft((prev) => (prev ? { ...prev, ...diff } : prev));
      setSaveMsg({ kind: 'ok', text: $t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.2') });
    } catch (err) {
      setSaveMsg({ kind: 'err', text: err instanceof Error ? err.message : $t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.3') });
    } finally {
      setSaving(false);
    }
  }, [current, draft, saving, workerName]);

  if (state === 'loading') {
    return (
      <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.4')}
      </div>
    );
  }

  if (state === 'error' || !current || !draft) {
    return (
      <div className="space-y-1 pt-2">
        <p className="text-muted-foreground">{$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.5')}</p>
        <p className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
          <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
          {loadError || $t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.6')}
        </p>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => void load()}>
          <RotateCcw className="mr-1 h-3 w-3" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.7')}
        </Button>
      </div>
    );
  }

  const error = findLlmTuningError(draft);
  const hasChanges = Object.keys(diffLlmTuning(current, draft)).length > 0;

  return (
    <div className="space-y-2 pt-2">
      <p
        className="text-muted-foreground"
        title={$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.8')}
      >
        {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.9')}
      </p>

      <LlmTuningFields
        values={draft}
        onChange={onField}
        disabled={saving}
        idPrefix={`llm-${workerName}`}
      />

      <p className="text-xs text-muted-foreground">
        {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.10')}
      </p>

      {error && (
        <p className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
          <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
          {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.11', error.label, error.message)}
        </p>
      )}

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="h-7 text-xs"
          disabled={!hasChanges || !!error || saving}
          onClick={() => void handleSave()}
        >
          {saving ? (
            <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="mr-1 h-3 w-3" aria-hidden="true" />
          )}
          {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.12')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-xs"
          onClick={() => {
            setDraft(current);
            setSaveMsg(null);
          }}
        >
          {$t('components.dashboard.sections.workers.worker-llm-tuning-panel.WorkerLlmTuningPanel.13')}
        </Button>
        {saveMsg && (
          <span
            className={`flex items-center gap-1 text-xs ${
              saveMsg.kind === 'ok'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {saveMsg.kind === 'ok' ? (
              <Check className="h-3 w-3" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            {saveMsg.text}
          </span>
        )}
      </div>
    </div>
  );
}
