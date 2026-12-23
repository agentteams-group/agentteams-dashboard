'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { ArrowUpRight, BellRing, ChevronDown, ExternalLink } from 'lucide-react';
import { formatMessageTime } from '../format';

export const ReminderDraft = createContext<((_text: string) => void) | null>(null);

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(value: unknown, limit: number) {
  return typeof value === 'string' && [...value].length <= limit ? value.trim() : '';
}

export function reminderFor(value: unknown, user?: string | null) {
  const marker = record(value);
  if (!user || marker?.recipient !== user || !text(marker.requestId, 256) || typeof marker.title !== 'string') return null;
  const card = record(marker.card);
  return card?.version === 1 ? card : {};
}

export function AssistantReminderCard({ card, body, timestamp, children }: {
  card: Record<string, unknown>; body: string; timestamp: number; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const fill = useContext(ReminderDraft);
  const title = text(card.headline, 80);
  const context = text(card.contextSummary, 400);
  const action = Array.isArray(card.actions) && record(card.actions[0]);
  const label = action && text(action.label, 24);
  const draft = action && text(action.draft, 500);
  const sources = (Array.isArray(card.sources) ? card.sources.slice(0, 5) : []).flatMap(value => {
    const source = record(value);
    const name = text(source?.label, 80);
    try {
      const url = new URL(text(source?.url, 2048));
      if (name && url.protocol === 'https:' && !url.username && !url.password) return [{ name, url: url.href }];
    } catch { return []; }
    return [];
  });
  const ink = 'text-[#285e9f] dark:text-[#90c4ff]';
  return <section aria-label="主动提醒" className="w-full max-w-lg space-y-2 rounded-[18px] bg-[#eff5fd] px-4 pt-4 pb-2 text-sm leading-relaxed [overflow-wrap:anywhere] dark:bg-[#17293d]"
    onClick={event => event.stopPropagation()}>
    <header className="flex items-center justify-between gap-3">
      <strong className={`flex items-center gap-1.5 font-medium ${ink}`}><BellRing size={15} />主动提醒</strong>
      <span className="text-xs text-muted-foreground">{formatMessageTime(timestamp)}</span>
    </header>
    {title && <h3 className="text-base font-semibold">{title}</h3>}
    {open ? <>
      {children}
      {context && <div><strong>为什么提醒你</strong><p>{context}</p></div>}
      {sources.length > 0 && <div><strong>信息来源</strong>
        {sources.map(({ name, url }, index) => <a key={index} href={url} target="_blank" rel="noopener noreferrer"
          className={`block hover:underline ${ink}`}>{name} <ExternalLink className="inline size-3" /></a>)}
      </div>}
    </> : <p className="line-clamp-3">{text(card.preview, 240) || body}</p>}
    <div className={`flex flex-wrap items-center justify-between gap-x-4 font-medium ${ink}`}>
      <button type="button" className="flex min-h-9 items-center gap-1" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '收起详情' : '查看详情'}<ChevronDown size={15} className={open ? 'rotate-180' : ''} />
      </button>
      {label && draft && <button type="button" className="flex min-h-9 items-center gap-1 disabled:opacity-50"
        disabled={!fill} title={fill ? '填入输入框，不自动发送' : '请先处理当前草稿或确认可发送消息'}
        onClick={() => fill?.(draft)}>{label}<ArrowUpRight size={15} /></button>}
    </div>
  </section>;
}
