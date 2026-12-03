import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { parse, stringify } from 'yaml';
import { createMinioClient, getMinioBucket } from '@/lib/minio-client';
import { pickBackendUrl } from '@/lib/backend-config';
import { callHigressConsole, collectSetCookieHeader, getHigressConsoleURL } from '@/app/api/higress/proxy-helper';
import { getSessionCookie, isRecord, unwrapData } from '@/app/api/higress/helpers';
import { getControllerUrl, proxyToAgentTeams } from '@/app/api/agentteams/proxy-helper';
import { mergeMcpSecrets, publicMcpConnection, validateMcpInput, type McpConnection, type McpManagedInput, type McpVerification } from '@/lib/mcp-management';
import { listMcpTools, withMcpClient } from './mcp-client';
import { $t } from '@/lib/i18n';

export interface ManagedMcpRecord extends McpManagedInput {
  managed: true;
  url: string;
  transport: 'streaminghttp' | 'sse';
  createdAt: string;
  updatedAt: string;
  gatewayState: 'ready' | 'error';
  authorizedWorkers: string[];
  pendingRemovalWorkers?: string[];
  workerConsumers?: Record<string, string>;
  verification?: McpVerification;
  probe: { name: string; key: string };
}

export class McpManagementError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

const PARAMETER_PLUGIN = 'agentteams-mcp-headers';
let adminSession: { url: string; cookie: string } | undefined;
// Next bundles legacy and managed routes separately; share the same lock map
// across their module instances, just like the Dashboard session store.
const processState = globalThis as typeof globalThis & { __agentteamsMcpWrites?: Map<string, Promise<void>> };
const writes = processState.__agentteamsMcpWrites ??= new Map<string, Promise<void>>();

/** Serialize this Dashboard process's writes, including legacy registration. */
export async function withMcpRecordLock<T>(name: string, action: () => Promise<T>): Promise<T> {
  const previous = writes.get(name);
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  writes.set(name, current);
  await previous;
  try { return await action(); }
  finally { release(); if (writes.get(name) === current) writes.delete(name); }
}

async function consoleApi(request: NextRequest, path: string, method = 'GET', body?: Record<string, unknown>): Promise<unknown> {
  let cookie = getSessionCookie(request);
  const url = getHigressConsoleURL();
  let result = await callHigressConsole(path, { method, body, cookie: adminSession?.url === url ? adminSession.cookie : cookie });
  if (result.response.status === 401 || result.response.status === 403) {
    // Only called behind the level-3 gate. These are operator-configured,
    // server-only credentials; a Controller token is never sent to Console.
    const username = process.env.AGENTTEAMS_ADMIN_USER;
    const password = process.env.AGENTTEAMS_ADMIN_PASSWORD;
    if (!username || !password) throw new McpManagementError($t('lib.server.mcp-management.consoleApi.1'), 401);
    const login = await callHigressConsole('/session/login', { method: 'POST', body: { username, password } });
    cookie = login.response.ok ? collectSetCookieHeader(login.response.headers) ?? null : null;
    if (!cookie) throw new McpManagementError($t('lib.server.mcp-management.consoleApi.2'), 503);
    adminSession = { url, cookie };
    result = await callHigressConsole(path, { method, body, cookie });
  }
  if (method === 'GET' && result.response.status === 404 && /^\/v1\/(consumers|mcpServer|wasm-plugins|service-sources)\/[^/]+$/.test(path)) return null;
  // Embedded Console wraps this SDK NotFoundException in HTTP 502.
  // Match the requested route exactly so actual upstream failures still fail.
  const missingMcp = method === 'GET' && path.match(/^\/v1\/mcpServer\/([a-z][a-z0-9-]*)$/);
  if (missingMcp && result.response.status === 502 && isRecord(result.body) && result.body.success === false
    && result.body.message === `com.alibaba.higress.sdk.exception.NotFoundException: can't found the bound route by name: mcp-server-${missingMcp[1]}.internal`) return null;
  if (method === 'DELETE' && result.response.status === 404 && /^\/v1\/(consumers|mcpServer)\/[^/]+$/.test(path)) return null;
  if (!result.response.ok || (isRecord(result.body) && result.body.success === false)) {
    throw new McpManagementError($t('lib.server.mcp-management.consoleApi.3', result.response.status), result.response.status === 409 ? 409 : 502);
  }
  return unwrapData(result.body);
}

function bucket() {
  const value = getMinioBucket();
  if (!value) throw new McpManagementError($t('lib.server.mcp-management.bucket.1'), 503);
  return value;
}

export async function readMcpRecord(name: string): Promise<ManagedMcpRecord | null> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new McpManagementError($t('lib.server.mcp-management.readMcpRecord.1'));
  try {
    const stream = await createMinioClient().getObject(bucket(), `mcp-servers/${name}.json`);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return JSON.parse(Buffer.concat(chunks).toString()) as ManagedMcpRecord;
  } catch (error) {
    if (isRecord(error) && ['NoSuchKey', 'NotFound', 'NoSuchObject'].includes(String(error.code))) return null;
    throw error;
  }
}

async function writeRecord(record: ManagedMcpRecord) {
  const data = Buffer.from(JSON.stringify(record));
  await createMinioClient().putObject(bucket(), `mcp-servers/${record.name}.json`, data, data.length, { 'Content-Type': 'application/json' });
}

export function publicMcpRecord(record: ManagedMcpRecord, includeConnection = true) {
  const { probe: _, connection, verification, authorizedWorkers, pendingRemovalWorkers, workerConsumers: __, ...rest } = record;
  const active = authorizedWorkers.filter((name) => !pendingRemovalWorkers?.includes(name));
  const summary = { ...rest, kind: connection.kind, toolCount: verification?.tools?.length ?? 0, authorizedWorkerCount: active.length,
    verification: verification ? { success: verification.success, message: verification.message, checkedAt: verification.checkedAt } : undefined };
  return includeConnection ? { ...summary, connection: publicMcpConnection(connection), authorizedWorkers: active, pendingRemovalWorkers, verification } : summary;
}

function gatewayBase(): URL {
  const raw = pickBackendUrl('higress-gateway') || process.env.AGENTTEAMS_AI_GATEWAY_URL || 'http://aigw-local.agentteams.io:8080';
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new McpManagementError($t('lib.server.mcp-management.gatewayBase.1'), 503);
  return url;
}

export function backendParameters(c: McpConnection) {
  const headers: Record<string, string> = Object.fromEntries(c.headers.map((row) => [row.name, row.value]));
  const query = Object.fromEntries(c.query.map((row) => [row.name, row.value]));
  const auth = c.auth;
  if (auth.type === 'bearer') headers.Authorization = `Bearer ${auth.secret}`;
  if (auth.type === 'basic') headers.Authorization = `Basic ${Buffer.from(`${auth.username}:${auth.secret}`).toString('base64')}`;
  if (auth.type === 'api-key') (auth.in === 'query' ? query : headers)[auth.name!] = auth.secret!;
  return { headers, query };
}

/** The visual editor deliberately uses templates supported by deployed Higress. */
export function compileRestConfig(input: McpManagedInput) {
  const c = input.connection;
  const base = new URL(c.backendUrl);
  const { headers, query } = backendParameters(c);
  let config: Record<string, unknown>;
  if (c.rawConfig?.trim()) {
    const parsed: unknown = parse(c.rawConfig, { maxAliasCount: 0 });
    if (!isRecord(parsed) || !Array.isArray(parsed.tools) || !parsed.tools.length) throw new McpManagementError($t('lib.server.mcp-management.compileRestConfig.1'));
    config = parsed;
  } else {
    config = { tools: c.tools.map((tool) => {
      const fixedQuery = new URLSearchParams(query).toString();
      return { name: tool.name, description: tool.description,
        args: tool.parameters.map((p) => ({ name: p.name, description: p.description || p.name, type: p.type, required: p.required, position: p.position })),
        requestTemplate: { method: tool.method, url: `${base.origin}${base.pathname.replace(/\/$/, '')}${tool.path}${fixedQuery ? `${tool.path.includes('?') ? '&' : '?'}${fixedQuery}` : ''}`, headers: Object.entries(headers).map(([key, value]) => ({ key, value })),
          ...(tool.parameters.some((p) => p.position === 'body') ? { argsToJsonBody: true } : {}),
        },
      };
    }) };
  }
  const tools = config.tools as Record<string, unknown>[];
  const names = new Set<string>();
  for (const tool of tools) {
    if (!isRecord(tool) || typeof tool.name !== 'string' || names.has(tool.name) || !isRecord(tool.requestTemplate) || typeof tool.requestTemplate.url !== 'string') throw new McpManagementError($t('lib.server.mcp-management.compileRestConfig.2'));
    names.add(tool.name);
    // Route services have one origin. Silently accepting unrelated origins
    // would send tools to the wrong backend.
    if (!tool.requestTemplate.url.startsWith(base.origin + '/')) throw new McpManagementError($t('lib.server.mcp-management.compileRestConfig.3', tool.name, base.origin));
    if (c.rawConfig?.trim()) {
      const existing = Array.isArray(tool.requestTemplate.headers) ? tool.requestTemplate.headers.filter((h) => {
        if (!isRecord(h) || typeof h.key !== 'string') return false;
        const headerName = h.key.toLowerCase();
        return !Object.keys(headers).some((key) => key.toLowerCase() === headerName);
      }) : [];
      tool.requestTemplate.headers = [...existing, ...Object.entries(headers).map(([key, value]) => ({ key, value }))];
      const suffix = new URLSearchParams(query).toString();
      if (suffix) tool.requestTemplate.url += `${tool.requestTemplate.url.includes('?') ? '&' : '?'}${suffix}`;
    }
  }
  // Server credentials are configured only through the connection form.
  return stringify({ server: { name: input.name, type: 'rest' }, tools });
}

async function ensureParameterPlugin(request: NextRequest) {
  const existing = await consoleApi(request, `/v1/wasm-plugins/${PARAMETER_PLUGIN}`);
  if (isRecord(existing) && existing.name === PARAMETER_PLUGIN) {
    if (existing.phase !== 'AUTHZ' || existing.priority !== 10) throw new McpManagementError($t('lib.server.mcp-management.ensureParameterPlugin.1'), 409);
    return;
  }
  const template = await consoleApi(request, '/v1/wasm-plugins/transformer');
  if (!isRecord(template) || typeof template.imageRepository !== 'string') throw new McpManagementError($t('lib.server.mcp-management.ensureParameterPlugin.2'), 503);
  await consoleApi(request, '/v1/wasm-plugins', 'POST', { ...template, version: undefined, name: PARAMETER_PLUGIN, builtIn: false,
    title: $t('lib.server.mcp-management.ensureParameterPlugin.3'), description: $t('lib.server.mcp-management.ensureParameterPlugin.4'), phase: 'AUTHZ', priority: 10 });
}

async function applyGateway(request: NextRequest, record: ManagedMcpRecord) {
  const c = record.connection;
  const gateway = gatewayBase();
  {
    const target = c.kind === 'database' ? new URL(`http://${c.database!.host}:${c.database!.port}`) : new URL(c.backendUrl);
    const service = { type: 'dns', name: `at-mcp-${record.name}`, domain: target.hostname, port: Number(target.port || (target.protocol === 'https:' ? 443 : 80)), protocol: target.protocol.slice(0, -1) };
    const source = await consoleApi(request, `/v1/service-sources/${service.name}`);
    if (!source) await consoleApi(request, '/v1/service-sources', 'POST', service);
    else if (isRecord(source) && (source.domain !== service.domain || source.port !== service.port || source.protocol !== service.protocol)) {
      await consoleApi(request, `/v1/service-sources/${service.name}`, 'PUT', { ...source, ...service });
    }
  }
  const consumers = [record.probe.name, ...record.authorizedWorkers.filter((name) => !record.pendingRemovalWorkers?.includes(name)).map((name) => record.workerConsumers?.[name] ?? `worker-${name}`)];
  const consumer = await consoleApi(request, `/v1/consumers/${record.probe.name}`);
  if (!consumer) await consoleApi(request, '/v1/consumers', 'POST', { name: record.probe.name, credentials: [{ type: 'key-auth', source: 'BEARER', values: [record.probe.key] }] });
  const payload: Record<string, unknown> = { name: record.name, description: record.description || '', domains: [gateway.hostname],
    consumerAuthInfo: { type: 'key-auth', enable: true, allowedConsumers: consumers },
  };
  if (c.kind === 'database') {
    payload.type = 'DATABASE'; payload.dbType = c.database!.type;
    const { type: _, configured: __, ...db } = c.database!;
    payload.dbConfig = { ...db, port: String(db.port) };
    payload.services = [{ name: `at-mcp-${record.name}.dns`, port: c.database!.port, weight: 100 }];
  } else {
    const target = new URL(c.backendUrl);
    payload.services = [{ name: `at-mcp-${record.name}.dns`, port: Number(target.port || (target.protocol === 'https:' ? 443 : 80)), weight: 100 }];
    if (c.kind === 'rest') { payload.type = 'OPEN_API'; payload.rawConfigurations = compileRestConfig(record); }
    else { payload.type = 'DIRECT_ROUTE'; payload.directRouteConfig = { path: target.pathname, transportType: c.transport === 'sse' ? 'sse' : 'streamable' }; }
  }
  await consoleApi(request, '/v1/mcpServer', 'PUT', payload);
  if (c.kind === 'proxy') {
    await ensureParameterPlugin(request);
    const { headers, query } = backendParameters(c);
    // Consumer authentication happens in AUTHN. This scoped AUTHZ instance
    // replaces that credential with backend auth; it never changes the
    // priority of Higress's shared transformer plugin.
    await consoleApi(request, `/v1/routes/mcp-server-${record.name}.internal/plugin-instances/${PARAMETER_PLUGIN}`, 'PUT', { enabled: true, configurations: { reqRules: [
      { operate: 'remove', headers: [...new Set(['Authorization', ...Object.keys(headers)])].map((key) => ({ key })), querys: Object.keys(query).map((key) => ({ key })) },
      { operate: 'add', headers: Object.entries(headers).map(([key, value]) => ({ key, value })), querys: Object.entries(query).map(([key, value]) => ({ key, value })) },
    ] } });
  }
}

export async function saveManagedMcp(request: NextRequest, input: McpManagedInput) {
  return withMcpRecordLock(input?.name ?? '', () => saveManagedMcpLocked(request, input));
}

async function saveManagedMcpLocked(request: NextRequest, input: McpManagedInput) {
  if (!isRecord(input) || typeof input.name !== 'string' || !isRecord(input.connection)) throw new McpManagementError($t('lib.server.mcp-management.saveManagedMcpLocked.1'));
  const validation = validateMcpInput(input);
  if (validation) throw new McpManagementError(validation);
  const existing = await readMcpRecord(input.name);
  if (existing && !existing.managed) throw new McpManagementError($t('lib.server.mcp-management.saveManagedMcpLocked.2'), 409);
  if (existing && existing.connection.kind !== input.connection.kind) throw new McpManagementError($t('lib.server.mcp-management.saveManagedMcpLocked.3'), 409);
  if (existing?.authorizedWorkers.length && input.connection.kind === 'proxy' && existing.connection.transport !== input.connection.transport) throw new McpManagementError($t('lib.server.mcp-management.saveManagedMcpLocked.4'), 409);
  const now = new Date().toISOString();
  const connection = mergeMcpSecrets(input.connection, existing?.connection);
  const mergedValidation = validateMcpInput({ ...input, connection });
  if (mergedValidation) throw new McpManagementError(mergedValidation);
  const gateway = gatewayBase();
  const url = new URL(`/mcp-servers/${input.name}${connection.kind === 'proxy' && connection.transport === 'sse' ? '/sse' : ''}`, gateway).toString();
  const record: ManagedMcpRecord = { ...input, connection, managed: true, url,
    transport: connection.kind === 'proxy' ? connection.transport : 'streaminghttp',
    authorizedWorkers: existing?.authorizedWorkers ?? [], gatewayState: 'error', createdAt: existing?.createdAt ?? now, updatedAt: now,
    pendingRemovalWorkers: existing?.pendingRemovalWorkers, workerConsumers: existing?.workerConsumers,
    probe: existing?.probe ?? { name: `at-mcp-check-${randomBytes(6).toString('hex')}`, key: randomBytes(32).toString('hex') },
  };
  if (connection.kind === 'rest') compileRestConfig(record); // preflight before any gateway mutation
  if (!existing) {
    const gatewayRecord = await consoleApi(request, `/v1/mcpServer/${input.name}`);
    const source = await consoleApi(request, `/v1/service-sources/at-mcp-${input.name}`);
    if (gatewayRecord || source) throw new McpManagementError($t('lib.server.mcp-management.saveManagedMcpLocked.5'), 409);
  }
  // Persist retry data before touching remote resources; failures remain
  // editable and are never displayed as ready.
  await writeRecord(record);
  try { await applyGateway(request, record); record.gatewayState = 'ready'; }
  finally { await writeRecord(record); }
  return publicMcpRecord(record);
}

export async function requireManagedMcp(name: string) {
  const record = await readMcpRecord(name);
  if (!record?.managed) throw new McpManagementError($t('lib.server.mcp-management.requireManagedMcp.1'), 404);
  return record;
}

function redact(record: ManagedMcpRecord, value: unknown): unknown {
  const c = record.connection;
  const secrets = [record.probe.key, c.auth.secret, c.database?.password, ...c.headers.filter((p) => p.secret).map((p) => p.value), ...c.query.filter((p) => p.secret).map((p) => p.value)].filter((s): s is string => Boolean(s));
  if (c.auth.type === 'basic' && c.auth.secret) secrets.push(Buffer.from(`${c.auth.username}:${c.auth.secret}`).toString('base64'));
  const forms = [...new Set(secrets.flatMap((secret) => [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]))];
  const mask = (item: unknown): unknown => {
    if (typeof item === 'string') return forms.reduce((text, form) => text.split(form).join('••••••'), item);
    if (Array.isArray(item)) return item.map(mask);
    if (isRecord(item)) return Object.fromEntries(Object.entries(item).map(([key, field]) => [key, mask(field)]));
    return item;
  };
  return mask(value);
}

export async function verifyManagedMcp(name: string, tool?: string, args?: Record<string, unknown>) {
  const record = await requireManagedMcp(name);
  if (record.gatewayState !== 'ready') throw new McpManagementError($t('lib.server.mcp-management.verifyManagedMcp.1'), 409);
  const started = Date.now();
  try {
    const result = await withMcpClient(record.url, record.transport, { Authorization: `Bearer ${record.probe.key}` }, record.connection.timeout, async (rpc) => {
      const tools = await listMcpTools(rpc);
      if (tool && !tools.some((item) => item.name === tool)) throw new McpManagementError($t('lib.server.mcp-management.verifyManagedMcp.2'));
      return { tools, ...(tool ? { result: await rpc('tools/call', { name: tool, arguments: args ?? {} }) } : {}) };
    });
    const toolFailed = 'result' in result && isRecord(result.result) && result.result.isError === true;
    const verification = redact(record, { success: !toolFailed, message: `${tool ? toolFailed ? $t('lib.server.mcp-management.verifyManagedMcp.3') : $t('lib.server.mcp-management.verifyManagedMcp.4') : $t('lib.server.mcp-management.verifyManagedMcp.5', result.tools.length)} · ${Date.now() - started} ms`, ...result, checkedAt: new Date().toISOString() }) as McpVerification;
    return tool ? verification : persistVerification(record, verification);
  } catch (error) {
    if (tool) throw error;
    const message = record.connection.kind === 'database'
      ? $t('lib.server.mcp-management.verifyManagedMcp.6')
      : error instanceof Error ? error.message : $t('lib.server.mcp-management.verifyManagedMcp.7');
    const verification: McpVerification = { success: false, message, checkedAt: new Date().toISOString() };
    return persistVerification(record, verification);
  }
}

async function persistVerification(record: ManagedMcpRecord, verification: McpVerification): Promise<McpVerification> {
  return withMcpRecordLock(record.name, async () => {
    const latest = await readMcpRecord(record.name);
    if (!latest?.managed || latest.updatedAt !== record.updatedAt) return { success: false, message: $t('lib.server.mcp-management.persistVerification.1') };
    await writeRecord({ ...latest, verification });
    return verification;
  });
}

async function controllerApi(request: NextRequest, path: string, method = 'GET', body?: Record<string, unknown>) {
  const headers = new Headers(request.headers); headers.set('content-type', 'application/json');
  const forwarded = new NextRequest(request.url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  const res = await proxyToAgentTeams(forwarded, getControllerUrl(request), `/api/v1${path}`, { method, forwardBody: Boolean(body) });
  if (!res.ok) throw new McpManagementError($t('lib.server.mcp-management.controllerApi.1', res.status), res.status === 404 ? 404 : 502);
  return res.json();
}

export async function authorizeManagedMcp(request: NextRequest, name: string, workers: string[]) {
  return withMcpRecordLock(name, () => authorizeManagedMcpLocked(request, name, workers));
}

async function authorizeManagedMcpLocked(request: NextRequest, name: string, workers: string[]) {
  if (!Array.isArray(workers) || workers.length > 100 || workers.some((w) => typeof w !== 'string' || !/^[a-zA-Z0-9][\w.-]*$/.test(w))) throw new McpManagementError($t('lib.server.mcp-management.authorizeManagedMcpLocked.1'));
  const record = await requireManagedMcp(name);
  if (record.gatewayState !== 'ready') throw new McpManagementError($t('lib.server.mcp-management.authorizeManagedMcpLocked.2'), 409);
  const desired = [...new Set(workers)];
  const previous = record.authorizedWorkers;
  const results: { name: string; success: boolean; message: string }[] = [];
  for (const workerName of new Set([...previous, ...desired, ...(record.pendingRemovalWorkers ?? [])])) {
    const enable = desired.includes(workerName);
    let revoked = false;
    try {
      const knownConsumer = record.workerConsumers?.[workerName] ?? `worker-${workerName}`;
      // Persist revocation before touching Controller: a failed spec update
      // must never cause a later connection edit to restore gateway access.
      if (!enable) {
        record.pendingRemovalWorkers = [...new Set([...(record.pendingRemovalWorkers ?? []), workerName])];
        await writeRecord(record); // durable intent before the remote permission change
        await consoleApi(request, '/v1/mcpServer/consumers', 'DELETE', { mcpServerName: name, consumers: [knownConsumer] });
        revoked = true;
        record.authorizedWorkers = record.authorizedWorkers.filter((n) => n !== workerName);
        await writeRecord(record);
      }
      let worker;
      try { worker = await controllerApi(request, `/workers/${encodeURIComponent(workerName)}`); }
      catch (error) {
        if (enable || !(error instanceof McpManagementError) || error.status !== 404) throw error;
        // The Worker no longer exists; gateway revocation is still required.
        worker = { name: workerName, mcpServers: [] };
      }
      const consumerName = `worker-${worker.workerName || worker.name || workerName}`;
      const servers = Array.isArray(worker.mcpServers) ? worker.mcpServers.filter((s: { name: string }) => s.name !== name) : [];
      if (enable) servers.push({ name, url: record.url, transport: record.transport === 'streaminghttp' ? 'http' : 'sse' });
      if (!enable && knownConsumer !== consumerName) await consoleApi(request, '/v1/mcpServer/consumers', 'DELETE', { mcpServerName: name, consumers: [consumerName] });
      // A missing Worker needs no spec cleanup.
      if (enable || (Array.isArray(worker.mcpServers) && worker.mcpServers.length)) await controllerApi(request, `/workers/${encodeURIComponent(workerName)}`, 'PUT', { mcpServers: servers });
      if (enable) {
        try { await consoleApi(request, '/v1/mcpServer/consumers', 'PUT', { mcpServerName: name, consumers: [consumerName] }); }
        catch {
          await controllerApi(request, `/workers/${encodeURIComponent(workerName)}`, 'PUT', { mcpServers: worker.mcpServers ?? [] });
          throw new McpManagementError($t('lib.server.mcp-management.authorizeManagedMcpLocked.3'), 502);
        }
      }
      record.authorizedWorkers = enable ? [...new Set([...record.authorizedWorkers, workerName])] : record.authorizedWorkers.filter((n) => n !== workerName);
      record.pendingRemovalWorkers = (record.pendingRemovalWorkers ?? []).filter((n) => n !== workerName);
      record.workerConsumers = { ...record.workerConsumers, [workerName]: consumerName };
      await writeRecord(record);
      results.push({ name: workerName, success: true, message: enable ? $t('lib.server.mcp-management.authorizeManagedMcpLocked.4') : $t('lib.server.mcp-management.authorizeManagedMcpLocked.5') });
    } catch (error) { results.push({ name: workerName, success: false, message: revoked ? $t('lib.server.mcp-management.authorizeManagedMcpLocked.6') : error instanceof Error ? error.message : $t('lib.server.mcp-management.authorizeManagedMcpLocked.7') }); }
  }
  return { success: results.every((r) => r.success), results, authorizedWorkers: record.authorizedWorkers.filter((name) => !record.pendingRemovalWorkers?.includes(name)), pendingRemovalWorkers: record.pendingRemovalWorkers ?? [] };
}

export async function deleteManagedMcp(request: NextRequest, name: string) {
  return withMcpRecordLock(name, () => deleteManagedMcpLocked(request, name));
}

async function deleteManagedMcpLocked(request: NextRequest, name: string) {
  const record = await requireManagedMcp(name);
  if (record.authorizedWorkers.length || record.pendingRemovalWorkers?.length) throw new McpManagementError($t('lib.server.mcp-management.deleteManagedMcpLocked.1'), 409);
  const workers = await controllerApi(request, '/workers');
  const workerList = Array.isArray(workers) ? workers : workers.workers;
  if (!Array.isArray(workerList)) throw new McpManagementError($t('lib.server.mcp-management.deleteManagedMcpLocked.2'), 502);
  let managers;
  try { managers = await controllerApi(request, '/managers'); }
  catch (error) { if (error instanceof McpManagementError && error.status === 404) managers = []; else throw error; }
  const managerList = Array.isArray(managers) ? managers : managers.managers;
  if (!Array.isArray(managerList)) throw new McpManagementError($t('lib.server.mcp-management.deleteManagedMcpLocked.3'), 502);
  if ([...workerList, ...managerList].some((agent) => Array.isArray(agent.mcpServers) && agent.mcpServers.some((server: { name: string }) => server.name === name))) throw new McpManagementError($t('lib.server.mcp-management.deleteManagedMcpLocked.4'), 409);
  await consoleApi(request, `/v1/mcpServer/${name}`, 'DELETE');
  await consoleApi(request, `/v1/consumers/${record.probe.name}`, 'DELETE');
  // DNS sources are left in place: other gateway routes may reference them.
  await createMinioClient().removeObject(bucket(), `mcp-servers/${name}.json`);
  return { success: true };
}

export async function importMcpOpenApi(request: NextRequest, content: string) {
  if (typeof content !== 'string' || !content.trim() || content.length > 512000) throw new McpManagementError($t('lib.server.mcp-management.importMcpOpenApi.1'));
  const result = await consoleApi(request, '/v1/mcpServer/swaggerToMcpConfig', 'POST', { content });
  if (typeof result !== 'string') throw new McpManagementError($t('lib.server.mcp-management.importMcpOpenApi.2'), 502);
  const parsed: unknown = parse(result, { maxAliasCount: 0 });
  if (!isRecord(parsed) || !Array.isArray(parsed.tools)) throw new McpManagementError($t('lib.server.mcp-management.importMcpOpenApi.3'));
  return { rawConfig: stringify({ tools: parsed.tools }), toolCount: parsed.tools.length };
}

export async function mcpCapabilities(request: NextRequest) {
  await consoleApi(request, '/v1/mcpServer?pageSize=1');
  return { available: true, kinds: ['proxy', 'rest', 'database'], gateway: gatewayBase().origin };
}
