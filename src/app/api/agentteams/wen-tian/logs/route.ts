// POST /api/agentteams/wen-tian/logs — collect debug logs with SSE progress,
// then run them (plus the user's symptom description and a dashboard snapshot)
// through an LLM and stream the diagnosis report back.
//
// Body:
//   range      string  log window, e.g. "1h" (default) — max 30d
//   redact     boolean must not be false — PII redaction is always on (400 otherwise)
//   container  string  substring filter on agentteams-* container names
//   room       string  Matrix room name filter
//   homeserver string  Matrix homeserver (paired with the Authorization header)
//   symptom    string  user-reported problem description
//   model      string  model alias override (routed by the AI gateway)
//   snapshot   string  dashboard health snapshot injected into the prompt
//
// SSE events:
//   progress  { phase, pct, message }
//   summary   { summary, fileCount, totalBytes }
//   chunk     { content }           (LLM token)
//   result    { answer }
//   error     { error }

import { NextRequest } from 'next/server';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { redactPii } from '../../debug-log/redact';
import {
  DockerContext,
  getContainerLogs,
  inspectContainer,
  listAgentTeamsContainers,
} from '../../debug-log/docker';
import { exportAgentSessions } from '../../debug-log/sessions';
import { exportMatrixMessages } from '../../debug-log/matrix';
import { getAuthToken, getControllerUrl } from '../../proxy-helper';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_RANGE_SECONDS = 30 * 24 * 3600;
const MAX_CONTAINERS = 100;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const COLLECT_DEADLINE_MS = 240_000;

// Prompt size guards — the collected bundle can be huge, but only bounded
// excerpts are actually fed to the LLM (container log tails, session tails,
// per-container inspect facts). Full logs stay available via the ZIP export.
const MAX_SYMPTOM_CHARS = 4000;
const MAX_SNAPSHOT_CHARS = 8192;
const MAX_CONTAINER_TAIL_BYTES = 16 * 1024;
const MAX_CONTAINER_LOG_PROMPT_BYTES = 96 * 1024;
const MAX_SESSION_FILES_IN_PROMPT = 12;
const MAX_SESSION_FILE_TAIL_LINES = 50;
const MAX_SESSION_PROMPT_BYTES = 32 * 1024;

function parseRange(rangeStr: string): number {
  const m = /^(\d+)\s*(m|min|h|hr|hour|d|day)s?$/i.exec(rangeStr.trim());
  if (!m) throw new Error($t('app.api.agentteams.wen-tian.logs.route.parseRange.1', rangeStr));
  const value = parseInt(m[1], 10);
  const unit = m[2][0].toLowerCase();
  const multiplier = unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400;
  if (value <= 0) throw new Error($t('app.api.agentteams.wen-tian.logs.route.parseRange.2'));
  const seconds = value * multiplier;
  if (seconds > MAX_RANGE_SECONDS) throw new Error($t('app.api.agentteams.wen-tian.logs.route.parseRange.3'));
  return seconds;
}

interface CollectBudget {
  startedAt: number;
  totalBytes: number;
  exhausted: boolean;
  reason: string;
}
function createBudget(): CollectBudget {
  return { startedAt: Date.now(), totalBytes: 0, exhausted: false, reason: '' };
}
function budgetExhausted(b: CollectBudget): boolean {
  if (b.exhausted) return true;
  if (Date.now() - b.startedAt > COLLECT_DEADLINE_MS) {
    b.exhausted = true; b.reason = 'time budget exceeded'; return true;
  }
  if (b.totalBytes >= MAX_TOTAL_BYTES) {
    b.exhausted = true; b.reason = 'byte budget exceeded'; return true;
  }
  return false;
}
function noteFor(prefix: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : 'unknown error';
  return `${prefix}: ${redactPii(msg).slice(0, 500)}`;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Keep the last `maxBytes` of `text`, dropping the (usually partial) first line. */
function tailText(text: string, maxBytes: number): string {
  if (text.length <= maxBytes) return text;
  const cut = text.slice(text.length - maxBytes);
  const firstNl = cut.indexOf('\n');
  const aligned = firstNl >= 0 ? cut.slice(firstNl + 1) : cut;
  return $t('app.api.agentteams.wen-tian.logs.route.tailText.1', aligned);
}

/** Compact one-line docker inspect facts for the prompt. */
function containerFactLine(name: string, image: string, restartCount: number | null, state: unknown): string {
  const s = typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
  const bits = [
    `image=${image || 'unknown'}`,
    `state=${asString(s['Status']) ?? 'unknown'}`,
    `running=${s['Running'] === true}`,
  ];
  const exitCode = asNumber(s['ExitCode']);
  if (exitCode !== undefined && exitCode !== 0) bits.push(`exitCode=${exitCode}`);
  if (s['OOMKilled'] === true) bits.push('OOMKilled=true');
  const error = asString(s['Error']);
  if (error) bits.push(`error=${error.slice(0, 120)}`);
  if (restartCount !== null && restartCount > 0) bits.push(`restarts=${restartCount}`);
  return `- ${name}: ${bits.join(' ')}`;
}

interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}
function getLlmConfig(modelOverride?: string): LlmConfig {
  return {
    baseUrl: process.env.AGENTTEAMS_OPENAI_BASE_URL || process.env.AGENTTEAMS_AI_GATEWAY_URL || 'https://api.openai.com/v1',
    apiKey: process.env.AGENTTEAMS_LLM_API_KEY || '',
    model: modelOverride || process.env.AGENTTEAMS_DEFAULT_MODEL || 'gpt-4',
  };
}

function buildPrompt(args: {
  symptom: string;
  snapshot: string;
  summary: string;
  containerFacts: string[];
  containerLogExcerpts: string[];
  sessionExcerpts: string[];
}): string {
  const { symptom, snapshot, summary, containerFacts, containerLogExcerpts, sessionExcerpts } = args;
  return [
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.1'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.2'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.3'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.4'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.5'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.6'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.7'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.8'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.9'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.10'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.11'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.12'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.13'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.14'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.15'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.16'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.17'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.18'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.19'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.20'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.21'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.22'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.23'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.24'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.25'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.26'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.27'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.28'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.29'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.30'),
    '| --- | --- |',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.31'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.32'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.33'),
    '| --- | --- | --- | --- | --- |',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.34'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.35'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.36'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.37'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.38'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.39'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.40'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.41'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.42'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.43'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.44'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.45'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.46'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.47'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.48'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.49'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.50'),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.51'),
    '',
    '---',
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.52'),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.53'),
    symptom || $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.54'),
    '',
    ...(snapshot ? [$t('app.api.agentteams.wen-tian.logs.route.buildPrompt.55'), snapshot, ''] : []),
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.56'),
    summary,
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.57'),
    ...(containerFacts.length > 0 ? containerFacts : [$t('app.api.agentteams.wen-tian.logs.route.buildPrompt.58')]),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.59'),
    ...(containerLogExcerpts.length > 0 ? containerLogExcerpts : [$t('app.api.agentteams.wen-tian.logs.route.buildPrompt.60')]),
    '',
    $t('app.api.agentteams.wen-tian.logs.route.buildPrompt.61'),
    ...(sessionExcerpts.length > 0 ? sessionExcerpts : [$t('app.api.agentteams.wen-tian.logs.route.buildPrompt.62')]),
  ].join('\n');
}

export async function POST(request: NextRequest) {
  const denied = await enforceLevelOnlyRbac(request, 'manage', 'wen-tian', 'logs');
  if (denied) return denied;
  let rawBody: unknown;
  try { rawBody = await request.json(); } catch {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.1') }, { status: 400 });
  }
  if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.2') }, { status: 400 });
  }
  const body = rawBody as Record<string, unknown>;
  if (body['range'] !== undefined && typeof body['range'] !== 'string') {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.3') }, { status: 400 });
  }
  if (body['redact'] !== undefined && typeof body['redact'] !== 'boolean') {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.4') }, { status: 400 });
  }
  // Debug logs are always redacted (SEC): requests that turn redaction off are rejected outright.
  if (body['redact'] === false) {
    return Response.json(
      { error: $t('app.api.agentteams.wen-tian.logs.route.POST.5') },
      { status: 400 }
    );
  }
  if (body['symptom'] !== undefined && typeof body['symptom'] !== 'string') {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.6') }, { status: 400 });
  }
  if (body['model'] !== undefined && typeof body['model'] !== 'string') {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.7') }, { status: 400 });
  }
  if (body['snapshot'] !== undefined && typeof body['snapshot'] !== 'string') {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.8') }, { status: 400 });
  }

  const rangeStr = (body['range'] as string) || '1h';
  let rangeSeconds: number;
  try { rangeSeconds = parseRange(rangeStr); } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : $t('app.api.agentteams.wen-tian.logs.route.POST.9') }, { status: 400 });
  }
  // Output always goes through redactPii (redact:false is already rejected in validation); body.redact is no longer consumed.
  const redact: boolean = true;
  const containerFilter = String(body['container'] ?? '').trim();
  const roomFilter = String(body['room'] ?? '').trim();
  const sinceEpochSec = Date.now() / 1000 - rangeSeconds;
  const matrixToken = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  const homeserver = String(body['homeserver'] ?? request.nextUrl.searchParams.get('homeserver') ?? '');
  const symptom = String(body['symptom'] ?? request.nextUrl.searchParams.get('symptom') ?? '')
    .trim()
    .slice(0, MAX_SYMPTOM_CHARS);
  const modelOverride = String(body['model'] ?? '').trim();
  if (modelOverride && !/^[\w:.\-/]{1,128}$/.test(modelOverride)) {
    return Response.json({ error: $t('app.api.agentteams.wen-tian.logs.route.POST.10') }, { status: 400 });
  }
  const snapshot = redactPii(String(body['snapshot'] ?? '').slice(0, MAX_SNAPSHOT_CHARS));
  const controllerUrl = getControllerUrl(request);
  const token = await getAuthToken();
  const ctx: DockerContext = { controllerUrl, token };
  const budget = createBudget();
  const notes: string[] = [];

  const encoder = new TextEncoder();
  const transform = new TransformStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        // Phase 1: list containers
        send('progress', { phase: 'listing', pct: 5, message: $t('app.api.agentteams.wen-tian.logs.route.start.1') });
        let containers: string[] = [];
        try {
          containers = await listAgentTeamsContainers(ctx);
          if (containerFilter) containers = containers.filter((n) => n.includes(containerFilter));
          containers = containers.slice(0, MAX_CONTAINERS);
          if (containers.length === MAX_CONTAINERS) notes.push($t('app.api.agentteams.wen-tian.logs.route.POST.11', MAX_CONTAINERS));
        } catch (err) { notes.push(noteFor($t('app.api.agentteams.wen-tian.logs.route.POST.12'), err)); }

        // Phase 2: inspect + logs (keep bounded excerpts for the prompt)
        const containerFacts: string[] = [];
        const containerLogExcerpts: string[] = [];
        let containerLogPromptBytes = 0;
        let containersWithLogs = 0;
        for (const name of containers) {
          if (budgetExhausted(budget)) break;
          try {
            const diag = await inspectContainer(ctx, name);
            containerFacts.push(containerFactLine(name, diag.image, diag.restart_count, diag.state));
          } catch (err) { notes.push(noteFor($t('app.api.agentteams.wen-tian.logs.route.POST.13', name), err)); }
          if (budgetExhausted(budget)) break;
          try {
            const logs = await getContainerLogs(ctx, name, sinceEpochSec);
            const redacted = redact ? redactPii(logs) : logs;
            budget.totalBytes += redacted.length;
            containersWithLogs += 1;
            if (redacted.trim() && containerLogPromptBytes < MAX_CONTAINER_LOG_PROMPT_BYTES) {
              const tail = tailText(redacted, MAX_CONTAINER_TAIL_BYTES);
              containerLogPromptBytes += tail.length;
              containerLogExcerpts.push(`### ${name}\n\`\`\`\n${tail}\n\`\`\``);
            }
            send('progress', {
              phase: 'collecting',
              pct: 15 + Math.round((containersWithLogs / Math.max(containers.length, 1)) * 40),
              message: $t('app.api.agentteams.wen-tian.logs.route.start.2', name),
            });
          } catch (err) { notes.push(noteFor($t('app.api.agentteams.wen-tian.logs.route.POST.14', name), err)); }
        }

        // Phase 3: sessions
        const sessionExcerpts: string[] = [];
        let sessionPromptBytes = 0;
        let sessionStats = { sessions: 0, events: 0 };
        if (containers.length > 0 && !budgetExhausted(budget)) {
          send('progress', { phase: 'sessions', pct: 60, message: $t('app.api.agentteams.wen-tian.logs.route.start.3') });
          try {
            const stop = () => budgetExhausted(budget);
            const sessions = await exportAgentSessions(ctx, containers, sinceEpochSec, redact, stop);
            sessionStats = { sessions: sessions.sessions, events: sessions.events };
            notes.push(...sessions.errors);
            for (const [path, content] of Object.entries(sessions.files)) {
              if (sessionExcerpts.length >= MAX_SESSION_FILES_IN_PROMPT) break;
              if (sessionPromptBytes >= MAX_SESSION_PROMPT_BYTES) break;
              const tailLines = content.split('\n').slice(-MAX_SESSION_FILE_TAIL_LINES).join('\n');
              if (!tailLines.trim()) continue;
              const snippet = tailText(tailLines, 8 * 1024);
              sessionPromptBytes += snippet.length;
              sessionExcerpts.push(`### ${path}\n\`\`\`\n${snippet}\n\`\`\``);
            }
            if (Object.keys(sessions.files).length > sessionExcerpts.length) {
              notes.push($t('app.api.agentteams.wen-tian.logs.route.POST.15', sessionExcerpts.length));
            }
          } catch (err) { notes.push(noteFor($t('app.api.agentteams.wen-tian.logs.route.POST.16'), err)); }
        }

        // Phase 4: Matrix
        let matrixStats = { rooms: 0, messages: 0 };
        if (matrixToken && homeserver) {
          send('progress', { phase: 'matrix', pct: 75, message: $t('app.api.agentteams.wen-tian.logs.route.start.4') });
          try {
            const stop = () => budgetExhausted(budget);
            const matrix = await exportMatrixMessages({
              homeserver, token: matrixToken, sinceEpochSec, redact,
              roomFilter: roomFilter || undefined, messagesOnly: false, stop,
            });
            matrixStats = { rooms: matrix.rooms, messages: matrix.messages };
            if (matrix.error) notes.push(redactPii(matrix.error).slice(0, 500));
          } catch (err) { notes.push(noteFor($t('app.api.agentteams.wen-tian.logs.route.POST.17'), err)); }
        }

        if (budget.exhausted) notes.push($t('app.api.agentteams.wen-tian.logs.route.POST.18', budget.reason));

        const summary = [
          $t('app.api.agentteams.wen-tian.logs.route.POST.19'),
          $t('app.api.agentteams.wen-tian.logs.route.POST.20', new Date().toISOString()),
          $t('app.api.agentteams.wen-tian.logs.route.POST.21', rangeStr, new Date(sinceEpochSec * 1000).toISOString()),
          $t('app.api.agentteams.wen-tian.logs.route.POST.22', redact ? 'on' : 'off'),
          '',
          $t('app.api.agentteams.wen-tian.logs.route.POST.23', matrixStats.messages, matrixStats.rooms),
          $t('app.api.agentteams.wen-tian.logs.route.POST.24', sessionStats.events, sessionStats.sessions),
          $t('app.api.agentteams.wen-tian.logs.route.POST.25', containersWithLogs),
          ...(notes.length > 0 ? ['', 'Notes:', ...notes.map((n) => `  - ${n}`)] : []),
          '',
        ].join('\n');

        send('progress', { phase: 'bundling', pct: 90, message: $t('app.api.agentteams.wen-tian.logs.route.start.5') });
        send('summary', { summary, fileCount: containerLogExcerpts.length + sessionExcerpts.length, totalBytes: budget.totalBytes });

        // Phase 5: LLM analysis (streaming)
        const cfg = getLlmConfig(modelOverride);
        if (!cfg.apiKey) {
          send('error', { error: $t('app.api.agentteams.wen-tian.logs.route.POST.26') });
          controller.terminate();
          return;
        }

        const prompt = buildPrompt({ symptom, snapshot, summary, containerFacts, containerLogExcerpts, sessionExcerpts });

        send('progress', { phase: 'analyzing', pct: 95, message: $t('app.api.agentteams.wen-tian.logs.route.start.6', cfg.model) });

        const chatUrl = `${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
        let answer = '';
        try {
          const res = await fetch(chatUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
            body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: prompt }], stream: true }),
          });
          if (!res.ok) {
            const text = await res.text().catch(() => '');
            send('error', { error: $t('app.api.agentteams.wen-tian.logs.route.POST.27', res.status, text) });
            controller.terminate();
            return;
          }
          const reader = res.body!.getReader();
          try {
            // Buffer before splitting lines: a `data:` JSON payload can be split
            // across network chunks and would otherwise be dropped.
            let sseBuffer = '';
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              sseBuffer += new TextDecoder().decode(value, { stream: true });
              let nl: number;
              while ((nl = sseBuffer.indexOf('\n')) >= 0) {
                const line = sseBuffer.slice(0, nl);
                sseBuffer = sseBuffer.slice(nl + 1);
                const m = /^data: (.*)$/.exec(line);
                if (!m) continue;
                if (m[1].trim() === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(m[1]);
                  const content = parsed.choices?.[0]?.delta?.content;
                  if (content) {
                    answer += content;
                    send('chunk', { content });
                  }
                } catch { /* ignore SSE parse errors */ }
              }
            }
          } finally { reader.releaseLock(); }
        } catch (err) {
          send('error', { error: err instanceof Error ? err.message : $t('app.api.agentteams.wen-tian.logs.route.POST.28') });
          controller.terminate();
          return;
        }

        send('progress', { phase: 'done', pct: 100, message: $t('app.api.agentteams.wen-tian.logs.route.start.7') });
        send('result', { answer });
        controller.terminate();
      } catch (err) {
        send('error', { error: err instanceof Error ? err.message : $t('app.api.agentteams.wen-tian.logs.route.POST.29') });
        controller.terminate();
      }
    },
  });

  return new Response(transform.readable, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
  });
}
