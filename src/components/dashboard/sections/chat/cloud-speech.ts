import { apiUrl } from '@/lib/api-base';
import { encodeSpeechWav } from '@/lib/speech-audio';

export async function transcribeCloud(audio: Float32Array, language: string, controller: AbortController): Promise<string> {
  const timeout = setTimeout(() => controller.abort(), 65000);
  try {
    const response = await fetch(apiUrl(`/api/agentteams/speech?language=${language}`), {
      method: 'POST', headers: { 'Content-Type': 'audio/wav' },
      body: encodeSpeechWav(audio), signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok || typeof result.text !== 'string') throw new Error(result.error || '语音识别失败，请重试');
    return result.text;
  } finally {
    clearTimeout(timeout);
  }
}
