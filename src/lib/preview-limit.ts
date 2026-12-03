/**
 * Artifact inline-preview size cap (PRD F6.1).
 *
 * The 1MB hardcode was once scattered in two places (artifacts-section / artifact-link); server-side streaming
 * passthrough has no limit of its own, so it is unified into this config: overridden by NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES,
 * default 5MB. Oversized files go through download/Range, with no inline preview. The knowledge base 1MB per-block limit
 * is a separate mechanism (workspace-files), not covered here.
 */

const DEFAULT_PREVIEW_MAX_BYTES = 5 * 1024 * 1024;

export function previewMaxBytes(): number {
  const raw = process.env.NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PREVIEW_MAX_BYTES;
}

/** For copy: human-readable limit in MB (e.g. "5MB"). */
export function previewMaxBytesLabel(): string {
  const mb = previewMaxBytes() / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb}MB` : `${mb.toFixed(1)}MB`;
}
