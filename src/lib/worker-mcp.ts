// Shared pure functions for the Worker MCP merged view (used by both the server route and the client panel).
//
// Two data sources:
// - declared = worker detail `spec.mcpServers` (passed through by Controller /workers).
// - self-registered = read-only proxy of Controller `GET /api/v1/workers/{name}/mcp`
//   (the worker-side QwenPaw mcp.clients registry, with entries self-registered by built-in plugins
//   such as teamharness/workerflow).
//
// Normalization rules aligned with the workbench plugin (WorkerMcpPanel.tsx / worker_mcp_api.py):
// - identity name comes from key (the unique identifier of QwenPaw MCPClientInfo, same source as the CRD declaration),
//   falling back to name/id/server; the display name is stored separately as displayName (no row split when it differs from key).
// - transport comes from transport, falling back to type; enabled from enabled, falling back to negated disabled.
// - env/headers keep key names only (values always ***) — runtime-injected credentials are never sent to the browser.
// - the username segment of /home/<user> and /root in command/args is replaced with ~.
// - url has embedded scheme://user:pass@ credentials stripped.
// The upstream shape is not finalized, so normalization defensively accepts: entry arrays / wrapper objects (items/mcpServers/
// servers/mcp/clients/mcp_servers) / name→config maps; non-objects and nameless entries are skipped
// (nothing is fabricated).

/** Self-registered MCP entry (after normalization + redaction). */
export interface WorkerMcpItem {
  /** Stable identifier (QwenPaw MCPClientInfo.key; merged with CRD declarations on this). */
  name: string;
  /** Display name (MCPClientInfo.name, may differ from key). */
  displayName?: string;
  enabled?: boolean;
  transport?: string;
  command?: string;
  args?: string[];
  url?: string;
  /** Key names only — values are dropped by normalization and never carried. */
  envKeys?: string[];
  /** Key names only — values are dropped by normalization and never carried. */
  headerKeys?: string[];
  /** Source marker possibly carried by upstream (passed through as is, unknown shapes omitted). */
  source?: string;
}

export interface WorkerMcpResult {
  available: boolean;
  /** Reason when available=false: controller_too_old / no_token / forbidden / unsupported. */
  reason?: string;
  items: WorkerMcpItem[];
}

/** CRD declaration entry (minimal shape of worker detail `spec.mcpServers`). */
export interface DeclaredMcpServer {
  name: string;
  url: string;
  transport: string;
}

/** Merged row: the two sources aligned by name, each entry kept as is (self-registered wins when displaying conflicting fields). */
export interface MergedWorkerMcpRow {
  name: string;
  declared?: DeclaredMcpServer;
  self?: WorkerMcpItem;
}

// Candidate keys holding a list/map inside a wrapper object (first hit in order wins).
const WRAPPER_KEYS = ['items', 'mcpServers', 'servers', 'mcp', 'clients', 'mcp_servers'] as const;

// Username segment: /home/<user> or /root (whole value or as an absolute path prefix).
const HOME_RE = /^\/(?:home\/[^/]+|root)(?=\/|$)/;

// URL userinfo: scheme://user:pass@host → strip user:pass@.
const URL_USERINFO_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/@\s]+@)(.*)$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Username segment of absolute paths → ~ (/home/lsw/x → ~/x; /root → ~). */
export function tildeMcpPath(value: string): string {
  return value.replace(HOME_RE, '~');
}

/** Strip embedded URL credentials user:pass@ (scheme://user:pass@host → scheme://host). */
export function redactMcpUrl(value: string): string {
  const match = URL_USERINFO_RE.exec(value);
  return match ? match[1] + match[3] : value;
}

function maskedKeys(value: unknown): string[] | undefined {
  const record = asRecord(value);
  return record ? Object.keys(record) : undefined;
}

function stringArray(value: unknown, transform: (_input: string) => string): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map(transform);
}

function normalizeEntry(nameCandidate: unknown, config: unknown): WorkerMcpItem | null {
  const name = trimmedString(nameCandidate);
  if (!name) return null;
  const cfg = asRecord(config) ?? {};

  const displayName = trimmedString(cfg.displayName ?? cfg.display_name ?? cfg.name);
  let enabled: boolean | undefined;
  if (typeof cfg.enabled === 'boolean') enabled = cfg.enabled;
  else if (typeof cfg.disabled === 'boolean') enabled = !cfg.disabled;

  const transport = trimmedString(cfg.transport) || trimmedString(cfg.type);
  const url = redactMcpUrl(trimmedString(cfg.url) || trimmedString(cfg.endpoint));
  const command = tildeMcpPath(trimmedString(cfg.command));
  const args = stringArray(cfg.args, tildeMcpPath);
  const envKeys = maskedKeys(cfg.env);
  const headerKeys = maskedKeys(cfg.headers);
  const source = trimmedString(cfg.source);

  const item: WorkerMcpItem = { name };
  if (displayName && displayName !== name) item.displayName = displayName;
  if (enabled !== undefined) item.enabled = enabled;
  if (transport) item.transport = transport;
  if (url) item.url = url;
  if (command) item.command = command;
  if (args.length > 0) item.args = args;
  if (envKeys && envKeys.length > 0) item.envKeys = envKeys;
  if (headerKeys && headerKeys.length > 0) item.headerKeys = headerKeys;
  if (source) item.source = source;
  return item;
}

/** Upstream entry identity: key (unique identifier) first, falling back to name/id/server. */
function entryIdentity(entry: Record<string, unknown>): string {
  for (const key of ['key', 'name', 'id', 'server']) {
    const value = trimmedString(entry[key]);
    if (value) return value;
  }
  return '';
}

/**
 * Raw Controller response → redacted list of self-registered entries.
 *
 * The server route uses it to do allowlist normalization at the boundary (env/headers values never reach the browser):
 * 200 responses are also sent in this shape, so the client receives already-redacted data.
 */
export function normalizeWorkerMcpItems(raw: unknown): WorkerMcpItem[] {
  let data = raw;
  const wrapper = asRecord(data);
  if (wrapper) {
    for (const key of WRAPPER_KEYS) {
      const candidate = wrapper[key];
      if (Array.isArray(candidate) || asRecord(candidate)) {
        data = candidate;
        break;
      }
    }
  }

  if (Array.isArray(data)) {
    const items: WorkerMcpItem[] = [];
    for (const entry of data) {
      const record = asRecord(entry);
      if (!record) continue;
      const item = normalizeEntry(entryIdentity(record), record);
      if (item) items.push(item);
    }
    return items;
  }

  // QwenPaw mcp.clients shape: name → config map.
  const mapping = asRecord(data);
  if (mapping) {
    const items: WorkerMcpItem[] = [];
    for (const [name, config] of Object.entries(mapping)) {
      const item = normalizeEntry(name, config);
      if (item) items.push(item);
    }
    return items;
  }

  return [];
}

/**
 * The two sources merged by name: one row per name, with both Declared and self-registered origins;
 * sorted by name to keep the list stable.
 */
export function mergeWorkerMcpRows(
  declared?: readonly DeclaredMcpServer[] | null,
  self?: readonly WorkerMcpItem[] | null,
): MergedWorkerMcpRow[] {
  const rows = new Map<string, MergedWorkerMcpRow>();
  for (const entry of declared ?? []) {
    if (!entry?.name) continue;
    rows.set(entry.name, { name: entry.name, declared: entry });
  }
  for (const entry of self ?? []) {
    if (!entry?.name) continue;
    const row = rows.get(entry.name);
    if (row) row.self = entry;
    else rows.set(entry.name, { name: entry.name, self: entry });
  }
  return [...rows.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** Endpoint display: url first (self-registered > declared); stdio uses command + args. */
export function workerMcpEndpoint(row: MergedWorkerMcpRow): string {
  const url = row.self?.url || row.declared?.url || '';
  if (url) return url;
  return [row.self?.command ?? '', ...(row.self?.args ?? [])].join(' ').trim();
}

/** transport: self-registered first, declared as fallback. */
export function workerMcpTransport(row: MergedWorkerMcpRow): string {
  return row.self?.transport || row.declared?.transport || '';
}
