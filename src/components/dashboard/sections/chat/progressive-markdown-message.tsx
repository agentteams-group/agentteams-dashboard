'use client';

import type { ComponentProps } from 'react';
import { MarkdownMessage } from './markdown-message';
import { useProgressiveChatText } from './use-progressive-chat-text';

export function ProgressiveMarkdownMessage({ animate, live = false, ...props }: ComponentProps<typeof MarkdownMessage> & { animate: boolean; live?: boolean }) {
  const progressive = animate && !props.formattedContent;
  const text = useProgressiveChatText(props.content, progressive, live);
  if (!live && text !== props.content) {
    return <p className="whitespace-pre-wrap break-words" data-chat-revealing>{text || '\u00a0'}</p>;
  }
  // Keep the rendered prefix formatted across edits, with only one typing effect.
  return <MarkdownMessage {...props} content={text} isStreaming={props.isStreaming && !progressive} />;
}
