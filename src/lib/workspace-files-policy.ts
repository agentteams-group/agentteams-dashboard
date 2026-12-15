/**
 * Dashboard-side mirror of the Controller's knowledge-base path allowlist.
 *
 * Source of truth: AgentTeams `agentteams-controller/internal/server/
 * worker_workspace_files.go` — `kbFileRoots = ["MEMORY.md"]`,
 * `kbDirRoots = ["memory", "digest"]`, `kbPathMaxSegments = 4`, and
 * `validateKbPath(path, forFile=true)`.
 *
 * The Controller exposes no endpoint that publishes this allowlist, and the
 * Dashboard's write route forwards to the Controller's PUT endpoint, whose
 * allowlist is deliberately unchanged. Both sides of the Dashboard therefore
 * share this module: the workspace-files panel uses it to keep non-KB files
 * read-only, and the PUT route uses it as a cheap pre-flight gate so a
 * disallowed path never reaches the Controller and fails there with
 * `400 path is not in the knowledge base allowlist`.
 *
 * Keep this module in lockstep with the Controller: if the Controller ever
 * widens or narrows the allowlist, update this mirror in the same change.
 */
export const KB_FILE_ROOTS = ['MEMORY.md'] as const;
export const KB_DIR_ROOTS = ['memory', 'digest'] as const;
export const KB_PATH_MAX_SEGMENTS = 4;
export const KB_SEGMENT_MAX_BYTES = 255;

/** User-facing list of paths that can be written through the KB endpoint. */
export const KB_WRITE_SCOPE_LABEL = 'MEMORY.md、memory/**、digest/**';

const encoder = new TextEncoder();

/**
 * Mirrors the Controller's `validateKbPath(path, true)` (the file-content
 * write path). Returns an error message, or null when the path is writable.
 */
export function validateKnowledgeBaseWritePath(path: string): string | null {
  if (!path) {
    return 'path is required (memory/ or digest/)';
  }
  if (path.includes('\\') || path.includes('\0') || path.startsWith('/')) {
    return 'path must be a relative POSIX path';
  }
  const segments = path.split('/');
  if (segments.length > KB_PATH_MAX_SEGMENTS) {
    return 'path is too deep';
  }
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      return 'path contains an invalid segment';
    }
    if (segment.startsWith('.')) {
      return 'hidden paths are not accessible';
    }
    if (encoder.encode(segment).length > KB_SEGMENT_MAX_BYTES) {
      return 'path segment is too long';
    }
  }
  const first = segments[0];
  for (const root of KB_FILE_ROOTS) {
    if (first === root) {
      if (segments.length !== 1) {
        return 'file roots are single top-level files (e.g. MEMORY.md); use memory/ or digest/ for nested paths';
      }
      return null;
    }
  }
  if ((KB_DIR_ROOTS as readonly string[]).includes(first)) {
    return null;
  }
  return 'path is not in the knowledge base allowlist';
}

/** True only for paths the Controller's KB write endpoint accepts. */
export function isKnowledgeBaseWritablePath(path: string): boolean {
  return validateKnowledgeBaseWritePath(path) === null;
}
