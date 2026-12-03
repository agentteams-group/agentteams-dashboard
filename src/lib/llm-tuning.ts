import { $t } from '@/lib/i18n';
// LLM tuning parameters (#146 gap 3).
//
// Data plane: the llm* fields of the AgentTeams Controller's WorkerSpec / TeamSpec
// (agentteams-controller/api/v1beta1/types.go). The Dashboard reads/writes them via
// PUT /api/v1/workers/{name} and POST|PUT /api/v1/teams.
//
// Precedence (answers issue acceptance criterion 3): Worker override → team default → QwenPaw
// registry fallback. The Worker value wins; unset inherits the team default; still unset uses the
// registry default. The UI offers entries only at Worker and team level, avoiding repeated config in several places.
//
// Two semantic groups:
//   · startup: read by QwenPaw at startup; changes need a container rebuild to take effect (spec-hash driven).
//   · stream: hot-updated; the runtime rereads it on every streaming request, no restart (QwenPaw >= 2.2.1).
//
// Value semantics (aligned with upstream pointer semantics): empty string = not set (fall back to team / registry default);
// non-empty = override. Numbers must be non-negative integers or decimals.

export type LlmTuningGroup = 'startup' | 'stream';

export type LlmTuningKey =
  | 'llmMaxRetries'
  | 'llmBackoffBase'
  | 'llmBackoffCap'
  | 'llmMaxConcurrent'
  | 'llmMaxQpm'
  | 'llmRateLimitPause'
  | 'llmRateLimitJitter'
  | 'llmAcquireTimeout'
  | 'llmStreamFirstContentTimeout'
  | 'llmStreamIdleTimeout';

export interface LlmTuningField {
  key: LlmTuningKey;
  label: string;
  group: LlmTuningGroup;
  unit?: string;
  /** QwenPaw registry default (from upstream field comments; upstream gives no fixed default for the stream group). */
  registryDefault?: string;
}

export const LLM_TUNING_GROUP_LABELS: Record<LlmTuningGroup, string> = {
  get startup() { return $t('lib.llm-tuning.LLM_TUNING_GROUP_LABELS.1'); },
  get stream() { return $t('lib.llm-tuning.LLM_TUNING_GROUP_LABELS.2'); },
};

export const LLM_TUNING_FIELDS: readonly LlmTuningField[] = [
  { key: 'llmMaxRetries', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.1'); }, group: 'startup', registryDefault: '3' },
  { key: 'llmBackoffBase', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.2'); }, group: 'startup', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.3'); }, registryDefault: '1' },
  { key: 'llmBackoffCap', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.4'); }, group: 'startup', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.5'); }, registryDefault: '10' },
  { key: 'llmMaxConcurrent', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.6'); }, group: 'startup', registryDefault: '10' },
  { key: 'llmMaxQpm', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.7'); }, group: 'startup', registryDefault: '600' },
  { key: 'llmRateLimitPause', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.8'); }, group: 'startup', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.9'); }, registryDefault: '5' },
  { key: 'llmRateLimitJitter', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.10'); }, group: 'startup', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.11'); }, registryDefault: '1' },
  { key: 'llmAcquireTimeout', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.12'); }, group: 'startup', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.13'); }, registryDefault: '300' },
  { key: 'llmStreamFirstContentTimeout', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.14'); }, group: 'stream', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.15'); } },
  { key: 'llmStreamIdleTimeout', get label() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.16'); }, group: 'stream', get unit() { return $t('lib.llm-tuning.LLM_TUNING_FIELDS.17'); } },
] as const;

export type LlmTuningValues = Partial<Record<LlmTuningKey, string>>;
export type LlmTuningRecord = Record<LlmTuningKey, string>;

const NON_NEGATIVE_NUMBER = /^\d+(\.\d+)?$/;

/** Empty string is valid (= fall back to default); otherwise must be a non-negative integer or decimal. Returns an error message or null. */
export function validateLlmTuningValue(value: string): string | null {
  const v = value.trim();
  if (v === '') return null;
  if (!NON_NEGATIVE_NUMBER.test(v)) return $t('lib.llm-tuning.validateLlmTuningValue.1');
  return null;
}

/** Extract all fields from a Worker/Team record (omitted / non-string → empty string). */
export function pickLlmTuning(record: LlmTuningValues | null | undefined): LlmTuningRecord {
  const out = {} as LlmTuningRecord;
  for (const field of LLM_TUNING_FIELDS) {
    const value = record?.[field.key];
    out[field.key] = typeof value === 'string' ? value : '';
  }
  return out;
}

/** Keep only non-empty fields — for the "whole object overwrite" write path (team editing), where empty strings would be taken as "clear". */
export function pickLlmTuningSet(record: LlmTuningValues | null | undefined): LlmTuningValues {
  const out: LlmTuningValues = {};
  for (const field of LLM_TUNING_FIELDS) {
    const value = record?.[field.key];
    if (typeof value === 'string' && value !== '') out[field.key] = value;
  }
  return out;
}

/** Field-level diff: collect only changed keys; clearing (→ '') counts too. */
export function diffLlmTuning(current: LlmTuningRecord, draft: LlmTuningRecord): LlmTuningValues {
  const diff: LlmTuningValues = {};
  for (const field of LLM_TUNING_FIELDS) {
    if (draft[field.key] !== current[field.key]) diff[field.key] = draft[field.key];
  }
  return diff;
}

/** Validate the whole group, returning the first invalid field (in field order). */
export function findLlmTuningError(
  draft: LlmTuningRecord,
): { key: LlmTuningKey; label: string; message: string } | null {
  for (const field of LLM_TUNING_FIELDS) {
    const message = validateLlmTuningValue(draft[field.key]);
    if (message) return { key: field.key, label: field.label, message };
  }
  return null;
}
