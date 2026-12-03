import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { readSpeechConfig, writeSpeechConfig, type SpeechConfig } from '@/lib/speech-config';
import { $t } from '@/lib/i18n';

export const runtime = 'nodejs';

function requireAdmin(request: NextRequest): NextResponse | null {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (identity.level < 3) return NextResponse.json({ error: $t('app.api.agentteams.speech.config.route.requireAdmin.1') }, { status: 403 });
  return null;
}

function response(config: SpeechConfig): NextResponse {
  return NextResponse.json({ baseUrl: config.baseUrl, model: config.model, apiKeyConfigured: Boolean(config.apiKey) }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    return response(await readSpeechConfig());
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.config.route.GET.1') }, { status: 503 });
  }
}

export async function PUT(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.baseUrl !== 'string' || typeof body.model !== 'string'
    || (body.apiKey !== undefined && (typeof body.apiKey !== 'string' || body.apiKey.length > 4096))
    || (body.clearApiKey !== undefined && typeof body.clearApiKey !== 'boolean')
    || !body.model.trim() || body.model.length > 128) {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.config.route.PUT.1') }, { status: 400 });
  }
  let url: URL;
  try {
    url = new URL(body.baseUrl.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error($t('app.api.agentteams.speech.config.route.PUT.5'));
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.config.route.PUT.2') }, { status: 400 });
  }
  try {
    const current = await readSpeechConfig();
    const apiKey = body.apiKey?.trim();
    if (current.apiKey && new URL(current.baseUrl).origin !== url.origin && !apiKey && !body.clearApiKey) {
      return NextResponse.json({ error: $t('app.api.agentteams.speech.config.route.PUT.3') }, { status: 400 });
    }
    const config = {
      baseUrl: url.href.replace(/\/$/, ''),
      model: body.model.trim(),
      apiKey: body.clearApiKey ? '' : apiKey || current.apiKey,
    };
    await writeSpeechConfig(config);
    return response(config);
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.config.route.PUT.4') }, { status: 503 });
  }
}
