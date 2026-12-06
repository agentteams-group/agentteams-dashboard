'use client';

import type { ComponentProps } from 'react';
import { MarkdownMessage } from './markdown-message';
import { useProgressiveChatText } from './use-progressive-chat-text';

export function ProgressiveMarkdownMessage({ animate, ...props }: ComponentProps<typeof MarkdownMessage> & { animate: boolean }) {
  const text = useProgressiveChatText(props.content, animate && !props.formattedContent);
  if (text !== props.content) {
    return <p className="whitespace-pre-wrap break-words" data-chat-revealing>{text || '\u00a0'}</p>;
  }
  return <MarkdownMessage {...props} />;
}
