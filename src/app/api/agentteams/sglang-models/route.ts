// GET /api/agentteams/sglang-models — list the models actually served by a
// local SGLang inference server (OpenAI-compatible /v1/models), if one is
// configured (setup page config file, then AGENTTEAMS_SGLANG_URL). Feeds the
// "SGLang" source layer of the model selector, so locally hosted models
// (e.g. a self-served qwen3.6-27b-fp8) are selectable without guessing the id.
//
// Response: { enabled: boolean, models: string[], error?: string }
//   - unconfigured         -> 200 { enabled: false, models: [] }
//   - server unreachable   -> 503 { enabled: true, models: [], error }
//   - server non-2xx       -> 502 { enabled: true, models: [], error }
// The client treats every non-200 as "hide the layer", so a broken SGLang can
// never break model selection.
import { NextRequest, NextResponse } from 'next/server';
import { backendAuthHeader, pickBackendUrl } from '@/lib/backend-config';
import { $t } from '@/lib/i18n';

const TIMEOUT_MS = 5000;

interface SglangModelsResponse {
  enabled: boolean;
  models: string[];
  error?: string;
}

// Address resolution uses the same chain as other backends: config (internal/external + failover working cache) > env.
// The old implementation read only env, so SGLang addresses saved on the setup page did not affect the model list.
// Read on every request (not fixed at module load), so tests can change env / config files anytime.
function readSglangUrl(): string {
  return (pickBackendUrl('sglang') || '').trim();
}

function normalizeModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? `${trimmed}/models` : `${trimmed}/v1/models`;
}

// /v1/models returns { data: Array<{ id, object, ... }> }; be lenient and
// also accept plain-string entries so a future shape drift does not kill the
// whole layer.
function extractModelIds(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const ids: string[] = [];
  for (const entry of data) {
    if (typeof entry === 'string') {
      ids.push(entry);
    } else if (
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as { id?: unknown }).id === 'string'
    ) {
      ids.push((entry as { id: string }).id);
    }
  }
  return [...new Set(ids.filter((id) => id.length > 0))];
}

export async function GET(_request: NextRequest) {
  const baseUrl = readSglangUrl();
  if (!baseUrl) {
    const body: SglangModelsResponse = { enabled: false, models: [] };
    return NextResponse.json(body);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(normalizeModelsUrl(baseUrl), {
      signal: controller.signal,
      // Per-address override credentials (Basic / Bearer door in front of SGLang): inject only when matching the saved address;
      // mismatched address → empty headers, never send credentials elsewhere.
      headers: backendAuthHeader('sglang', baseUrl),
    });
    if (!res.ok) {
      const body: SglangModelsResponse = {
        enabled: true,
        models: [],
        error: $t('app.api.agentteams.sglang-models.route.GET.1', res.status),
      };
      return NextResponse.json(body, { status: 502 });
    }
    const payload: unknown = await res.json().catch(() => null);
    const body: SglangModelsResponse = { enabled: true, models: extractModelIds(payload) };
    return NextResponse.json(body);
  } catch (err) {
    const body: SglangModelsResponse = {
      enabled: true,
      models: [],
      error: err instanceof Error ? err.message : $t('app.api.agentteams.sglang-models.route.GET.2'),
    };
    return NextResponse.json(body, { status: 503 });
  } finally {
    clearTimeout(timeout);
  }
}
