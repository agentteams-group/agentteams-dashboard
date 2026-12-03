import { $t } from '@/lib/i18n';
// Tool execution safety (approval_level) Docker data plane — same as the workbench plugin
// (ported from agentteams_connector/router.py L3984-4360; 9/18 install check decided "follow the plugin").
//
// Why this data plane is needed:
//   Only Controller >= #1216 has GET/PUT /api/v1/workers/{name}/approval (L2 team
//   scoped read/write); old Controllers (e.g. production v1.2.3) 404 on that route. Before 1.2.4 the plugin's
//   L1 view/edit relied on the Controller Docker proxy channel below — works out of the box with old
//   Controllers. dashboard and plugin hold the same agentteams-admin SA token (projected SA), with identical
//   Docker proxy permissions (GET/HEAD always allowed; POST exec two-hop allowed — verified with the plugin).
//
// Read (L1): archive read of the container's agent.json directly (same channel as KB v2 knowledge base):
//   GET {controller}/docker/v1.41/containers/agentteams-worker-{name}/archive?path=
//       /root/agentteams-fs/agents/{name}/.qwenpaw/workspaces/default/agent.json
//   (.copaw layout fallback; candidate HEAD probing + 30min cache — same as plugin)
//   Note: this reads the value persisted by the app. When the qwenpaw app changes running-config it writes agent.json via a per-file
//   path lock, so live and persisted values agree (confirmed in #1216 pr-body).
//
// Write (L1): exec python inside the container (/opt/venv/qwenpaw/bin/python):
//   GET http://127.0.0.1:8088/api/workspace/running-config
//   → change only the approval_level field → PUT the whole object back (upstream PUT persists exactly the
//     object received; a partial body would erase fields — same safe write as #1216) → live hot reload (schedule_
//     agent_reload, no restart) → agent.json persisted → push_loop(5s) syncs MinIO.
//   exec stdout is swallowed by the Docker proxy (verified with plugin) → write result to a container /tmp file +
//   poll it back via archive (15s limit) → read agent.json to verify → rm the temp file.
//
// L2 (or Docker proxy unavailable) → caller falls back to #1216 REST.
// copaw legacy worker: no running-config route in the container → py reports ERR → 502
// passing through "worker version not supported" semantics (same version gate as plugin).

export const APPROVAL_LEVELS = ['STRICT', 'SMART', 'AUTO', 'OFF'] as const;
export type ApprovalLevel = (typeof APPROVAL_LEVELS)[number];

export const DOCKER_API_VERSION = 'v1.41';
const AGENT_JSON_CACHE_TTL_MS = 30 * 60 * 1000;
const EXEC_POLL_SECONDS = 15;
const WORKER_APP_PORT = 8088;

export class ApprovalPlaneError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApprovalPlaneError';
    this.status = status;
  }
}

const agentJsonCache = new Map<string, { path: string; ts: number }>();

// ── Base fetch (Controller Docker proxy) ──────────────────────────────

interface PlaneResp {
  status: number;
  body: Buffer;
}

async function dockerFetch(
  controllerUrl: string,
  token: string | undefined,
  path: string,
  init: { method?: string; json?: unknown; timeoutMs?: number },
): Promise<PlaneResp> {
  const url = `${controllerUrl.replace(/\/$/, '')}/docker/${DOCKER_API_VERSION}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(init.timeoutMs ?? 40_000),
    });
  } catch (err) {
    throw new ApprovalPlaneError(
      502,
      $t('lib.approval-docker.dockerFetch.1', err instanceof Error ? err.message : String(err)),
    );
  }
  return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
}

// ── Minimal ustar single-file extraction (Docker archive output, same parsing as KB v2) ──

function tarFirstFile(buf: Buffer): string | null {
  for (let off = 0; off + 512 <= buf.length; ) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const typeflag = String.fromCharCode(h[156] || 0);
    const sizeStr = h.subarray(124, 136).toString('utf8').replace(/\0/g, '').trim();
    const size = parseInt(sizeStr || '0', 8);
    const dataStart = off + 512;
    if (typeflag === '0' && buf.length >= dataStart + (Number.isFinite(size) ? size : 0)) {
      return buf.subarray(dataStart, dataStart + (Number.isFinite(size) ? size : 0)).toString('utf8');
    }
    off += 512 + Math.ceil((Number.isFinite(size) ? size : 0) / 512) * 512;
  }
  return null;
}

// ── agent.json path probing (same candidates as plugin _kb_workspace, 30min cache) ──

export async function resolveAgentJsonPath(
  controllerUrl: string,
  token: string | undefined,
  name: string,
): Promise<string> {
  const now = Date.now();
  const hit = agentJsonCache.get(name);
  if (hit && now - hit.ts < AGENT_JSON_CACHE_TTL_MS) return hit.path;

  const container = `agentteams-worker-${name}`;
  const stInspect = await dockerFetch(controllerUrl, token, `/containers/${container}/json`, {
    timeoutMs: 15_000,
  });
  if (stInspect.status === 404) {
    throw new ApprovalPlaneError(404, $t('lib.approval-docker.resolveAgentJsonPath.1', container));
  }
  if (stInspect.status === 401 || stInspect.status === 403) {
    throw new ApprovalPlaneError(stInspect.status, $t('lib.approval-docker.resolveAgentJsonPath.2'));
  }
  if (stInspect.status !== 200) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.resolveAgentJsonPath.3', stInspect.status));
  }

  const home = `/root/agentteams-fs/agents/${name}`;
  const candidates = [
    `${home}/.qwenpaw/workspaces/default/agent.json`,
    `${home}/.copaw/workspaces/default/agent.json`,
  ];
  for (const cand of candidates) {
    try {
      const st = await dockerFetch(controllerUrl, token, `/containers/${container}/archive?path=${encodeURIComponent(cand)}`, {
        method: 'HEAD',
        timeoutMs: 15_000,
      });
      if (st.status === 200 || st.status === 304) {
        agentJsonCache.set(name, { path: cand, ts: now });
        return cand;
      }
    } catch {
      // Candidate probe failed, try the next (layout differences)
    }
  }
  throw new ApprovalPlaneError(502, $t('lib.approval-docker.resolveAgentJsonPath.4'));
}

// ── Read: archive read of agent.json → approval_level ───────────────

export async function readApprovalDocker(
  controllerUrl: string,
  token: string | undefined,
  name: string,
): Promise<string> {
  const path = await resolveAgentJsonPath(controllerUrl, token, name);
  const st = await dockerFetch(
    controllerUrl,
    token,
    `/containers/agentteams-worker-${name}/archive?path=${encodeURIComponent(path)}`,
    { timeoutMs: 30_000 },
  );
  if (st.status === 401 || st.status === 403) {
    throw new ApprovalPlaneError(st.status, $t('lib.approval-docker.readApprovalDocker.1'));
  }
  if (st.status !== 200 && st.status !== 304) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.readApprovalDocker.2', st.status));
  }
  const text = tarFirstFile(st.body);
  if (!text) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.readApprovalDocker.3'));
  }
  let parsed: { approval_level?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.readApprovalDocker.4'));
  }
  const level = String((parsed as { approval_level?: string }).approval_level || 'AUTO').toUpperCase();
  if (!(APPROVAL_LEVELS as readonly string[]).includes(level)) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.readApprovalDocker.5', level));
  }
  return level;
}

// ── Write: exec python in container (GET → modify → PUT whole running-config) ──

function approvalPyCode(level: string): string {
  // Verbatim isomorphic to plugin router.py _approval_exec py_code (worker port 8088).
  return [
    'import urllib.request, json',
    `LEVEL = ${JSON.stringify(level)}`,
    `BASE = 'http://127.0.0.1:${WORKER_APP_PORT}'`,
    'def req(method, path, data=None):',
    "    r = urllib.request.Request(BASE + path, data=data,",
    "        headers={'Content-Type': 'application/json'}, method=method)",
    '    return urllib.request.urlopen(r, timeout=20)',
    'try:',
    "    cfg = json.loads(req('GET', '/api/workspace/running-config').read().decode())",
    "    cfg['approval_level'] = LEVEL",
    "    r = req('PUT', '/api/workspace/running-config', json.dumps(cfg).encode())",
    "    print('OK', LEVEL, r.status, r.read().decode()[:160])",
    'except Exception as e:',
    '    print(\'ERR\', repr(e))',
  ].join('\n');
}

async function execPythonInWorker(
  controllerUrl: string,
  token: string | undefined,
  name: string,
  pyCode: string,
  tmpPath: string,
): Promise<string> {
  const container = `agentteams-worker-${name}`;
  const b64 = Buffer.from(pyCode).toString('base64');
  const cmd = `echo ${b64} | base64 -d | /opt/venv/qwenpaw/bin/python > ${tmpPath} 2>&1; echo rc=$? >> ${tmpPath}`;

  const stExec = await dockerFetch(controllerUrl, token, `/containers/${container}/exec`, {
    method: 'POST',
    json: { Cmd: ['sh', '-c', cmd], Detach: true, Tty: false },
    timeoutMs: 30_000,
  });
  if (stExec.status === 401 || stExec.status === 403) {
    throw new ApprovalPlaneError(stExec.status, $t('lib.approval-docker.execPythonInWorker.1'));
  }
  if (stExec.status === 404) {
    throw new ApprovalPlaneError(404, $t('lib.approval-docker.execPythonInWorker.2', container));
  }
  if (stExec.status !== 200 && stExec.status !== 201) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.execPythonInWorker.3', stExec.status));
  }
  let execId = '';
  try {
    execId = String((JSON.parse(stExec.body.toString('utf8')) as { Id?: string }).Id ?? '');
  } catch {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.execPythonInWorker.4'));
  }
  if (!execId) throw new ApprovalPlaneError(502, $t('lib.approval-docker.execPythonInWorker.5'));

  const stStart = await dockerFetch(controllerUrl, token, `/exec/${execId}/start`, {
    method: 'POST',
    json: { Detach: true, Tty: false },
    timeoutMs: 30_000,
  });
  if (stStart.status !== 200 && stStart.status !== 204) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.execPythonInWorker.6', stStart.status));
  }

  // Poll the result file (exec stdout is swallowed by the proxy — verified with plugin; 15s limit).
  let out = '';
  for (let i = 0; i < EXEC_POLL_SECONDS; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const stPoll = await dockerFetch(
        controllerUrl,
        token,
        `/containers/${container}/archive?path=${encodeURIComponent(tmpPath)}`,
        { timeoutMs: 20_000 },
      );
      if (stPoll.status === 200 || stPoll.status === 304) {
        const text = tarFirstFile(stPoll.body) ?? '';
        if (text.includes('rc=')) {
          out = text;
          break;
        }
      }
    } catch {
      // File not written yet, keep polling
    }
  }
  if (!out.includes('rc=')) {
    throw new ApprovalPlaneError(502, $t('lib.approval-docker.execPythonInWorker.7'));
  }

  // Clean up the temp file (failure is harmless — /tmp is cleared on restart).
  try {
    const stRm = await dockerFetch(controllerUrl, token, `/containers/${container}/exec`, {
      method: 'POST',
      json: { Cmd: ['sh', '-c', `rm -f ${tmpPath}`], Detach: true, Tty: false },
      timeoutMs: 15_000,
    });
    if (stRm.status === 200 || stRm.status === 201) {
      const rmId = String((JSON.parse(stRm.body.toString('utf8')) as { Id?: string }).Id ?? '');
      if (rmId) {
        await dockerFetch(controllerUrl, token, `/exec/${rmId}/start`, {
          method: 'POST',
          json: { Detach: true, Tty: false },
          timeoutMs: 15_000,
        });
      }
    }
  } catch {
    // Cleanup failure is harmless
  }
  return out;
}

export async function writeApprovalDocker(
  controllerUrl: string,
  token: string | undefined,
  name: string,
  level: ApprovalLevel,
): Promise<{ verified: string | null }> {
  const ts = Date.now();
  const tmp = `/tmp/.at-appr-${ts}`;
  const out = await execPythonInWorker(controllerUrl, token, name, approvalPyCode(level), tmp);
  const first = out.split('\n')[0] ?? '';
  if (!first.startsWith('OK')) {
    throw new ApprovalPlaneError(
      502,
      $t('lib.approval-docker.writeApprovalDocker.1', first.replace(/^ERR\s*/, '').slice(0, 200)),
    );
  }
  // Verify agent.json landed (best-effort — write-back goes through a per-file path lock; on occasional delay
  // verified=null and the frontend re-reads, same semantics as the plugin's "set successfully but not read back").
  let verified: string | null = null;
  try {
    verified = await readApprovalDocker(controllerUrl, token, name);
  } catch {
    verified = null;
  }
  return { verified };
}
