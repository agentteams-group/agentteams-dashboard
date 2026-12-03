/**
 * quotaEdit pure mapping (no React / window dependency): human workspace quota form.
 *
 * Unit convention (decimal, not MiB/GiB):
 *   1 MB = 1,000,000 bytes，1 GB = 1,000,000,000 bytes。
 *
 * Semantics:
 *   - Capacity / file count left empty (null) = unlimited (API receives null);
 *   - Input 0 = zero quota (API receives 0, not unlimited);
 *   - Display uses the largest applicable unit (≥1 GB → GB, otherwise MB), 1 decimal place.
 * quotaFiles is a forward-compatibility field: the current Controller only recognizes quotaBytes; unknown fields are ignored.
 */

export type QuotaUnit = 'MB' | 'GB';

export const QUOTA_UNIT_BYTES: Record<QuotaUnit, number> = {
  MB: 1_000_000,
  GB: 1_000_000_000,
};

/** Quota form values (null = left empty = unlimited; 0 = zero quota). */
export interface QuotaForm {
  value: number | null;
  unit: QuotaUnit;
  files: number | null;
}

export interface QuotaLike {
  quotaBytes: number | null;
  quotaFiles?: number | null;
}

/** Shared quota view: response shape of GET /humans/{name}/quota. */
export interface QuotaView extends QuotaLike {
  usedBytes: number;
}

/** Numeric normalization of form input: non-finite → null; 0 kept (zero quota). */
export function quotaInputNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

export function quotaFormValid(form: QuotaForm): boolean {
  const capOk =
    form.value === null || (Number.isFinite(form.value) && form.value >= 0);
  const filesOk =
    form.files === null ||
    (Number.isFinite(form.files) && form.files >= 0 && Number.isInteger(form.files));
  return capOk && filesOk;
}

/** Capacity value + unit → bytes (decimal; null → null; 0 → 0; rounded). */
export function quotaValueToBytes(
  value: number | null,
  unit: QuotaUnit = 'MB',
): number | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * QUOTA_UNIT_BYTES[unit]);
}

/** File count → integer (null → null; 0 → 0; positives floored). */
export function quotaFilesValue(files: number | null): number | null {
  if (files === null || !Number.isFinite(files) || files < 0) return null;
  return Math.floor(files);
}

/** Number format: integers without decimals, non-integers keep 1 place. */
export function fmtQuotaNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Bytes → form prefill (largest applicable unit; null / non-number → empty). */
export function bytesToQuotaInput(bytes: number | null | undefined): {
  value: number | null;
  unit: QuotaUnit;
} {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return { value: null, unit: 'MB' };
  }
  // 0 = zero quota (not "unlimited"): display 0, must not become empty.
  if (bytes === 0) return { value: 0, unit: 'MB' };
  if (bytes >= QUOTA_UNIT_BYTES.GB) {
    return { value: Math.round((bytes / QUOTA_UNIT_BYTES.GB) * 10) / 10, unit: 'GB' };
  }
  if (bytes >= QUOTA_UNIT_BYTES.MB) {
    return { value: Math.round((bytes / QUOTA_UNIT_BYTES.MB) * 10) / 10, unit: 'MB' };
  }
  return { value: Math.round((bytes / QUOTA_UNIT_BYTES.MB) * 1e6) / 1e6, unit: 'MB' };
}

/** Display layer: ≥1 GB → GB, ≥1 MB → MB, <1 MB → raw bytes; null → "—". */
export function formatQuotaValue(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= QUOTA_UNIT_BYTES.GB) {
    return `${fmtQuotaNumber(bytes / QUOTA_UNIT_BYTES.GB)} GB`;
  }
  if (bytes >= QUOTA_UNIT_BYTES.MB) {
    return `${fmtQuotaNumber(bytes / QUOTA_UNIT_BYTES.MB)} MB`;
  }
  return `${Math.round(bytes)} B`;
}

function groupThousands(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  const sign = n < 0 ? '-' : '';
  return sign + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Live conversion hint (e.g. `1.5 GB = 1,500,000,000 bytes`); empty → "". */
export function quotaExactText(value: number | null, unit: QuotaUnit): string {
  const bytes = quotaValueToBytes(value, unit);
  if (bytes === null || value === null) return '';
  return `${fmtQuotaNumber(value)} ${unit} = ${groupThousands(bytes)} bytes`;
}

/** API quota → form prefill (missing quotaFiles → null). */
export function quotaToForm(q: QuotaLike | null | undefined): QuotaForm {
  if (!q) return { value: null, unit: 'MB', files: null };
  const hit = bytesToQuotaInput(q.quotaBytes);
  return {
    value: hit.value,
    unit: hit.unit,
    files:
      typeof q.quotaFiles === 'number' && Number.isFinite(q.quotaFiles) && q.quotaFiles >= 0
        ? Math.floor(q.quotaFiles)
        : null,
  };
}

/** Form → PUT /humans/{name}/quota payload (null = unlimited, 0 = zero quota). */
export function quotaFormToPayload(form: QuotaForm): {
  quotaBytes: number | null;
  quotaFiles: number | null;
} {
  return {
    quotaBytes: quotaValueToBytes(form.value, form.unit),
    quotaFiles: quotaFilesValue(form.files),
  };
}
