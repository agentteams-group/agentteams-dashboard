import { $t } from '@/lib/i18n';
/**
 * Pre-write validation of the model field (aligned with the plugin's G2 discipline; 9/13 install feedback "model Worker creation on the plugin").
 *
 * Pure functions — shared by WorkerCreateDialog and inline new-Worker creation during team setup, one set of candidates and
 * verdicts, zero behavior divergence. Candidates = gateway alias group (configured ∪ builtin 16);
 * SGLang at the serving layer belongs to a separate F4 PR (frozen), not introduced here.
 *
 * Hard rule from the 9/2 "/models incident": path/URL/space-containing forms cannot be model names,
 * and must be blocked even when the candidate list itself is polluted (always in effect, independent of candidate availability).
 */

export interface ModelVerdict {
  level: 'ok' | 'warn' | 'error';
  /** warn subtype: list = no candidate hit; nocands = candidate list unavailable (not validated). */
  reason?: 'list' | 'nocands';
}

/** Path/URL/space-containing forms = cannot be a model name (always-on hard rule). */
export function isPathLikeModel(v: string): boolean {
  const value = (v || '').trim();
  return value.startsWith('/') || value.includes('://') || /\s/.test(value);
}

/** Pre-write validation of the model field. Blank = explicit "follow cluster default" (ok, model field not written). */
export function validateModelValue(raw: string, candidates: string[]): ModelVerdict {
  const value = (raw || '').trim();
  if (!value) return { level: 'ok' };
  if (isPathLikeModel(value)) return { level: 'error' };
  if (candidates.length === 0) return { level: 'warn', reason: 'nocands' };
  if (!candidates.includes(value)) return { level: 'warn', reason: 'list' };
  return { level: 'ok' };
}

/** Verdict text (isomorphic to the plugin's modelVerdictText, wording adapted to the alias layer). */
export function modelVerdictText(v: ModelVerdict, value: string, candidates: string[]): string {
  if (v.level === 'error') {
    return $t('lib.model-verdict.modelVerdictText.1');
  }
  if (v.level === 'warn' && v.reason === 'list') {
    const list = `${candidates.slice(0, 8).join(', ')}${candidates.length > 8 ? '…' : ''}`;
    return $t('lib.model-verdict.modelVerdictText.2', list);
  }
  if (v.level === 'warn' && v.reason === 'nocands') {
    return $t('lib.model-verdict.modelVerdictText.3');
  }
  if (!(value || '').trim()) {
    return $t('lib.model-verdict.modelVerdictText.4');
  }
  return $t('lib.model-verdict.modelVerdictText.5');
}
