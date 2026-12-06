import { $t } from '@/lib/i18n';
export type McpKind = 'proxy' | 'rest' | 'database';
export type McpParameterLocation = 'query' | 'path' | 'header' | 'body';

export interface McpFixedParameter {
  name: string;
  value: string;
  secret?: boolean;
  configured?: boolean;
}

export interface McpBackendAuth {
  type: 'none' | 'bearer' | 'basic' | 'api-key';
  username?: string;
  name?: string;
  in?: 'header' | 'query';
  secret?: string;
  configured?: boolean;
}

export interface McpRestTool {
  name: string;
  description: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  parameters: { name: string; description?: string; type: 'string' | 'number' | 'boolean' | 'object' | 'array'; position: McpParameterLocation; required: boolean }[];
}

export interface McpConnection {
  kind: McpKind;
  backendUrl: string;
  transport: 'streaminghttp' | 'sse';
  auth: McpBackendAuth;
  headers: McpFixedParameter[];
  query: McpFixedParameter[];
  timeout: number;
  tools: McpRestTool[];
  rawConfig?: string;
  database?: { type: 'MYSQL' | 'POSTGRESQL' | 'CLICKHOUSE'; host: string; port: number; username: string; password?: string; configured?: boolean; dbname: string };
}

export interface McpManagedInput {
  name: string;
  description?: string;
  connection: McpConnection;
}

export interface McpToolSchema {
  name: string;
  description?: string;
  inputSchema: { type?: string; properties?: Record<string, { type?: string; description?: string; enum?: unknown[]; default?: unknown }>; required?: string[]; [key: string]: unknown };
}

export interface McpVerification {
  success: boolean;
  message: string;
  tools?: McpToolSchema[];
  result?: unknown;
  checkedAt?: string;
}

export const MCP_KIND_LABELS: Record<McpKind, string> = { get proxy() { return $t('lib.mcp-management.MCP_KIND_LABELS.1'); }, get rest() { return $t('lib.mcp-management.MCP_KIND_LABELS.2'); }, get database() { return $t('lib.mcp-management.MCP_KIND_LABELS.3'); } };

export function emptyMcpConnection(): McpConnection {
  return { kind: 'proxy', backendUrl: '', transport: 'streaminghttp', auth: { type: 'none' }, headers: [], query: [], timeout: 15000, tools: [] };
}

/** Empty secret inputs mean keep the stored value; deleting the row removes it. */
export function mergeMcpSecrets(next: McpConnection, previous?: McpConnection): McpConnection {
  const mergeRows = (rows: McpFixedParameter[], old: McpFixedParameter[] = [], caseInsensitive = false) => rows.map((row) => ({ ...row,
    value: row.secret && !row.value ? old.find((item) => (caseInsensitive ? item.name.toLowerCase() === row.name.toLowerCase() : item.name === row.name) && item.secret)?.value ?? '' : row.value,
    configured: undefined,
  }));
  return { ...next,
    auth: { ...next.auth, secret: next.auth.secret || (next.auth.type === previous?.auth.type ? previous.auth.secret : ''), configured: undefined },
    headers: mergeRows(next.headers, previous?.headers, true), query: mergeRows(next.query, previous?.query),
    database: next.database ? { ...next.database, password: next.database.password || previous?.database?.password || '', configured: undefined } : undefined,
  };
}

export function publicMcpConnection(connection: McpConnection): McpConnection {
  const maskRows = (rows: McpFixedParameter[]) => rows.map((row) => row.secret ? { ...row, value: '', configured: Boolean(row.value) } : row);
  return { ...connection,
    auth: { ...connection.auth, secret: undefined, configured: Boolean(connection.auth.secret) },
    headers: maskRows(connection.headers), query: maskRows(connection.query),
    database: connection.database ? { ...connection.database, password: undefined, configured: Boolean(connection.database.password) } : undefined,
  };
}

export function validateMcpInput(input: McpManagedInput): string | undefined {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(input.name)) return $t('lib.mcp-management.validateMcpInput.1');
  const c = input.connection;
  if (!c || !['proxy', 'rest', 'database'].includes(c.kind)) return $t('lib.mcp-management.validateMcpInput.2');
  if (!['streaminghttp', 'sse'].includes(c.transport)) return $t('lib.mcp-management.validateMcpInput.3');
  if (!Number.isFinite(c.timeout) || c.timeout < 1000 || c.timeout > 30000) return $t('lib.mcp-management.validateMcpInput.4');
  if (!Array.isArray(c.headers) || !Array.isArray(c.query) || !Array.isArray(c.tools)) return $t('lib.mcp-management.validateMcpInput.5');
  if (c.headers.length + c.query.length > 32) return $t('lib.mcp-management.validateMcpInput.6');
  if (!c.auth || !['none', 'bearer', 'basic', 'api-key'].includes(c.auth.type)) return $t('lib.mcp-management.validateMcpInput.7');
  if (c.auth.type !== 'none' && !c.auth.secret && !c.auth.configured) return $t('lib.mcp-management.validateMcpInput.8');
  if (c.auth.type === 'basic' && !c.auth.username) return $t('lib.mcp-management.validateMcpInput.9');
  if (c.auth.type === 'api-key' && (!c.auth.name || !['header', 'query'].includes(c.auth.in ?? ''))) return $t('lib.mcp-management.validateMcpInput.10');
  if (c.auth.type === 'api-key' && (!/^[\w.-]+$/.test(c.auth.name!) || (c.auth.in === 'header' && /^(host|content-length|connection|transfer-encoding|mcp-.*|x-envoy-.*|x-mse-.*)$/i.test(c.auth.name!)))) return $t('lib.mcp-management.validateMcpInput.11');
  if (c.auth.secret && /[\r\n]/.test(c.auth.secret)) return $t('lib.mcp-management.validateMcpInput.12');
  if (c.rawConfig && (typeof c.rawConfig !== 'string' || c.rawConfig.length > 512000)) return $t('lib.mcp-management.validateMcpInput.13');
  for (const [group, rows] of [['Header', c.headers], ['Query', c.query]] as const) {
    const names = new Set<string>();
    for (const row of rows) {
      if (typeof row.name !== 'string' || typeof row.value !== 'string' || !row.name.trim() || /[\r\n]/.test(row.name + row.value)) return $t('lib.mcp-management.validateMcpInput.14', group);
      const key = group === 'Header' ? row.name.toLowerCase() : row.name;
      if (names.has(key)) return $t('lib.mcp-management.validateMcpInput.15', group, row.name);
      names.add(key);
      if (group === 'Header' && (!/^[!#$%&'*+.^_`|~\w-]+$/.test(row.name) || /^(host|content-length|connection|transfer-encoding|authorization|mcp-.*|x-envoy-.*|x-mse-.*)$/i.test(row.name))) return $t('lib.mcp-management.validateMcpInput.16', row.name);
    }
  }
  if (c.kind === 'database') {
    const db = c.database;
    if (!db || !['MYSQL', 'POSTGRESQL', 'CLICKHOUSE'].includes(db.type) || !db.host || !db.dbname || !db.username || !Number.isInteger(db.port) || db.port < 1 || db.port > 65535) return $t('lib.mcp-management.validateMcpInput.17');
    return;
  }
  let url: URL;
  try { url = new URL(c.backendUrl); } catch { return $t('lib.mcp-management.validateMcpInput.18'); }
  if (!['http:', 'https:'].includes(url.protocol)) return $t('lib.mcp-management.validateMcpInput.19');
  if (url.username || url.password || url.hash || url.search) return $t('lib.mcp-management.validateMcpInput.20');
  if (c.kind === 'proxy' && c.transport === 'sse' && !url.pathname.endsWith('/sse')) return $t('lib.mcp-management.validateMcpInput.21');
  if (c.kind === 'rest' && !c.rawConfig?.trim()) {
    if (!c.tools.length || c.tools.length > 100) return $t('lib.mcp-management.validateMcpInput.22');
    const names = new Set<string>();
    for (const tool of c.tools) {
      if (!/^[a-zA-Z][\w-]*$/.test(tool.name) || names.has(tool.name) || !tool.description.trim() || !tool.path.startsWith('/') || tool.path.startsWith('//') || tool.path.includes('#')) return $t('lib.mcp-management.validateMcpInput.23');
      names.add(tool.name);
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(tool.method)) return $t('lib.mcp-management.validateMcpInput.24');
      const parameters = new Set<string>();
      for (const p of tool.parameters) {
        if (!/^[a-zA-Z_][\w-]*$/.test(p.name) || parameters.has(p.name) || !['query', 'path', 'header', 'body'].includes(p.position) || !['string', 'number', 'boolean', 'object', 'array'].includes(p.type)) return $t('lib.mcp-management.validateMcpInput.25');
        parameters.add(p.name);
        if (p.position === 'header' && /^(authorization|host|content-length|connection|transfer-encoding)$/i.test(p.name)) return $t('lib.mcp-management.validateMcpInput.26');
      }
      for (const placeholder of tool.path.matchAll(/\{([\w-]+)\}/g)) if (!tool.parameters.some((p) => p.name === placeholder[1] && p.position === 'path')) return $t('lib.mcp-management.validateMcpInput.27', placeholder[1]);
    }
  }
}
