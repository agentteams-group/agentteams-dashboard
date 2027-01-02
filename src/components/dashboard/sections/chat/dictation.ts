import { apiUrl } from '@/lib/api-base';

export interface DictationOptions {
  token: string;
  task: string;
  focus: string;
  recent: string[];
}

function focusHint(reply: string) {
  const tail = Array.from(reply).slice(-80).join('');
  const terms = /核验|复测|验收|测试|QA|回归/.test(tail) ? '复验、回归、验证、复测'
    : /发布|上线|部署|镜像/.test(tail) ? '部署、构建、回滚、镜像'
    : /提交|合并|分支|评审/.test(tail) ? '提交、合并、分支、评审' : '';
  return terms ? '上文：' + Array.from(tail).slice(-56).join('') + ' 相关术语：' + terms : tail;
}

export function corrector({ token, task, focus, recent }: DictationOptions) {
  const context = {
    language: 'zh', task: Array.from(task).slice(0, 160).join(''), focus: focusHint(focus),
    recent: recent.slice(-2).map(s => Array.from(s).slice(0, 80).join('')),
  };
  return async (text: string, signal: AbortSignal) => {
    const response = await fetch(apiUrl('/api/agentteams/navigation/resolve'), {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ text, page: 'chat', mode: 'dictation', context }),
    });
    if (!response.ok) return text;
    const result = await response.json();
    return result.action === 'draft' && typeof result.correctedText === 'string' && result.correctedText.trim()
      ? result.correctedText as string : text;
  };
}

// Keep raw offsets separate from corrected output. Whisper can revise the
// beginning of a phrase when it sees more audio.
export class LiveDictation {
  private segments: { raw: string; fixed: string }[] = [];
  private pending?: Promise<void>;
  private session = new AbortController();

  private readonly correct: ReturnType<typeof corrector>;

  constructor(correct: ReturnType<typeof corrector>) { this.correct = correct; }

  private split(text: string) {
    let offset = 0, prefix = '', count = 0;
    for (const { raw, fixed } of this.segments) {
      if (!text.startsWith(raw, offset)) break;
      prefix += fixed;
      offset += raw.length;
      count++;
    }
    return { prefix, tail: text.slice(offset), count };
  }

  preview(text: string) {
    const { prefix, tail } = this.split(text);
    return prefix + tail;
  }

  private async process(text: string, signal: AbortSignal) {
    if (signal.aborted) return;
    const { tail, count } = this.split(text);
    this.segments.length = count;
    const chars = Array.from(tail);
    for (let i = 0; i < chars.length; i += 240) {
      const raw = chars.slice(i, i + 240).join('');
      const phrase = raw.trim();
      let fixed = raw;
      if (/MCB|[㐀-鿿][\s\S]*[㐀-鿿]/u.test(phrase)) {
        try {
          const value = await this.correct(phrase, signal);
          fixed = raw.replace(phrase, () => value);
        } catch { /* Keep the original segment on timeout or unavailable service. */ }
      }
      if (signal.aborted) return;
      this.segments.push({ raw, fixed });
    }
  }

  private async bounded(text: string, wait?: Promise<void>) {
    const deadline = new AbortController();
    if (this.session.signal.aborted) return;
    const signal = deadline.signal;
    const cancel = () => deadline.abort();
    this.session.signal.addEventListener('abort', cancel, { once: true });
    const ms = Math.max(1, Math.ceil(Array.from(this.split(text).tail).length / 50)) * 1000;
    const timer = setTimeout(() => deadline.abort(), ms);
    try {
      await Promise.race([
        Promise.resolve(wait).then(() => this.process(text, signal)),
        new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })),
      ]);
    } finally {
      this.session.signal.removeEventListener('abort', cancel);
      clearTimeout(timer);
      deadline.abort();
    }
  }

  async tick(text: string) {
    // A partial recognizer result can stop halfway through a spoken alias.
    const ready = text.replace(/(?:价(?:格)?|里|利|皮|MC?|诺|杰(?:特(?:哈|姆)?|米)?|多|诶(?:金(?:特(?:提(?:姆)?)?)?)?)$/u, '');
    if (!this.pending) this.pending = this.bounded(ready).finally(() => { this.pending = undefined; });
    await this.pending;
    return this.preview(text);
  }

  async finish(text: string) {
    await this.bounded(text, this.pending);
    this.cancel();
    return this.preview(text);
  }

  cancel() { this.session.abort(); }
}
