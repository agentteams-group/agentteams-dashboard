'use client';

import { motion } from 'framer-motion';
import { AccountAvatar } from '@/components/dashboard/account-avatar';

interface TypingUser {
  userId: string;
  displayName: string;
}

interface TypingIndicatorProps {
  users: TypingUser[];
}

export function AgentThinkingIndicator({ name }: { name?: string }) {
  return (
    <div data-chat-thinking role="status" className="flex items-start gap-3 py-2 text-muted-foreground">
      {name && <span aria-hidden="true">
        <AccountAvatar kind="agent" name={name} className="size-[30px] rounded-[9px]" />
      </span>}
      <div className="min-w-0 space-y-1">
        {name && <div className="truncate text-sm font-medium">{name}</div>}
        <ThinkingStatus />
      </div>
    </div>
  );
}

export function ThinkingStatus() {
  return (
    <div className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
      <span>思考中…</span>
      <span className="flex gap-0.5" aria-hidden="true">
        {[0, 150, 300].map(delay => (
          <span key={delay} style={{ animationDelay: `${delay}ms` }}
            className="size-1 rounded-full bg-current motion-safe:animate-bounce" />
        ))}
      </span>
    </div>
  );
}

export function TypingIndicator({ users }: TypingIndicatorProps) {
  if (users.length === 0) return null;
  const names = users.map((u) => u.displayName);
  let nameText = '';
  let statusText = '正在输入';
  if (names.length === 1) {
    nameText = names[0];
  } else if (names.length === 2) {
    nameText = `${names[0]} 和 ${names[1]}`;
  } else if (names.length > 2) {
    nameText = names[0];
    statusText = `等 ${names.length} 人正在输入`;
  }
  const text = `${nameText} ${statusText}`;

  return (
    <motion.div data-chat-typing role="status" aria-live="polite" aria-atomic="true"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="flex min-w-0 items-center gap-2 py-1 pl-[42px] text-sm text-muted-foreground"
    >
      <span className="flex shrink-0 gap-0.5" aria-hidden="true">
        {[0, 0.2, 0.4].map(delay => <motion.span key={delay}
          className="size-1.5 rounded-full bg-muted-foreground/50"
          animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 1.2, repeat: Infinity, delay }}
        />)}
      </span>
      <span className="flex min-w-0 items-center gap-1" title={text}>
        <span data-chat-typing-name className="truncate">{nameText}</span>{' '}
        <span className="shrink-0 whitespace-nowrap">{statusText}</span>
      </span>
    </motion.div>
  );
}
