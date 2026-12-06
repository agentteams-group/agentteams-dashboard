import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { MAX_SPEECH_BYTES, validateSpeechWav } from '@/lib/speech-audio';
import { readSpeechConfig, type SpeechConfig } from '@/lib/speech-config';
import { $t } from '@/lib/i18n';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  if (!readServerIdentity(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const config = await readSpeechConfig();
    return NextResponse.json({ dashscopeAvailable: Boolean(config.apiKey) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.route.GET.1') }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  // Middleware authenticates this route and overwrites the identity headers.
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (identity.level < 2) return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.1') }, { status: 403 });
  let config: SpeechConfig;
  try { config = await readSpeechConfig(); } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.2') }, { status: 503 });
  }
  const { apiKey, baseUrl, model } = config;
  if (!apiKey) return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.3') }, { status: 503 });
  const language = request.nextUrl.searchParams.get('language') || 'zh';
  if (!['zh', 'en', 'auto'].includes(language)) return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.4') }, { status: 400 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'audio/wav') {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.5') }, { status: 415 });
  }
  if (Number(request.headers.get('content-length')) > MAX_SPEECH_BYTES) {
    return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.6') }, { status: 413 });
  }
  // Bound chunked requests too; do not buffer an unbounded body before checking.
  const reader = request.body?.getReader();
  if (!reader) return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.7') }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SPEECH_BYTES) {
        await reader.cancel();
        return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.8') }, { status: 413 });
      }
      chunks.push(value);
    }
    const audio = Buffer.concat(chunks);
    try {
      validateSpeechWav(audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer);
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: `data:audio/wav;base64,${audio.toString('base64')}` } }] }],
        stream: false,
        ...(language === 'auto' ? {} : { asr_options: { language } }),
      }),
    });
    if (!response.ok) {
      return NextResponse.json({ error: response.status === 429 ? $t('app.api.agentteams.speech.route.POST.9') : $t('app.api.agentteams.speech.route.POST.10') }, { status: response.status === 429 ? 429 : 502 });
    }
    const result = await response.json();
    const text = result.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) return NextResponse.json({ error: $t('app.api.agentteams.speech.route.POST.11') }, { status: 422 });
    return NextResponse.json({ text: text.trim() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return NextResponse.json({ error: timeout ? $t('app.api.agentteams.speech.route.POST.12') : $t('app.api.agentteams.speech.route.POST.13') }, { status: timeout ? 504 : 502 });
  } finally {
    reader.releaseLock();
  }
}
