// Sensitive file filtering (shared definition: server routes + client file panels).
// Aligned with the workbench plugin _kb_is_sensitive (agentteams_connector/router.py):
// worker-files-panel / room-files-panel each used to hold a duplicate copy;
// knowledge base v2 (docker-proxy data plane) server-side filtering needs the same definition → lifted into a shared lib.
export const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /^\.hermes\/config\.yaml$/,
  /^\.(?:qwenpaw|copaw)\.secret(?:\/|$)/,
  /^\.ssh\//,
  // The plugin _kb_is_sensitive dual rule: the credentials directory itself + its contents
  /^credentials$/,
  /^credentials\//,
  // B1 (maintainer 1.2.4 integration acceptance report): credentials.yaml is a standalone credential file,
  // not under the credentials/ directory — the plugin _kb_is_sensitive also failed to protect it;
  // the file management view (a wider exposure than the KB view) must cover it; the plugin side added the rule too.
  /^credentials\.ya?ml$/,
  /^(?:worker|service-account)\.token$/,
  /^openclaw\.json$/,
  /\.lock$/,
];

/**
 * @param name  file name (basename)
 * @param rel   path relative to the workspace (e.g. memory/2026-09-15.md)
 * Any match means sensitive (same two-argument semantics as the plugin: top-level files name=rel, subdirectory files match prefixes on rel).
 */
export function isSensitiveFileName(name: string, rel: string): boolean {
  return SENSITIVE_PATTERNS.some((p) => p.test(rel) || p.test(name));
}

/**
 * Sensitivity check for object storage bucket keys. Bucket keys often carry arbitrary prefixes
 * (e.g. workers/demo/.ssh/id_rsa); the directory rules in SENSITIVE_PATTERNS are designed for
 * top-level relative paths, so testing the full key alone would miss sensitive directories nested under a prefix —
 * here each relative suffix path is retested level by level (basename and full key are already covered by
 * isSensitiveFileName).
 */
export function isSensitiveObjectKey(key: string): boolean {
  const segments = key.split('/');
  const base = segments[segments.length - 1] || key;
  if (isSensitiveFileName(base, key)) return true;
  for (let i = 1; i < segments.length - 1; i++) {
    const suffix = segments.slice(i).join('/');
    if (isSensitiveFileName(segments[i], suffix)) return true;
  }
  return false;
}
