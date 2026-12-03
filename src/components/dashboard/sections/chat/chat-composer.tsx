'use client';

import { useRef, useState, useCallback, useMemo, useEffect } from 'react';
import { RefreshCw, Send, Paperclip, FolderOpen, HelpCircle, Trash2, Users, Hash, Pencil, X, Drama, PersonStanding, ListPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { getAvatarColor } from './format';
import { CHAT_COLUMN_CLASS } from './layout';
import { filterEmoji } from './composer-commands';
import { FileRefPickerDialog } from './components/FileRefPickerDialog';
import type { FileRef } from '@/lib/file-refs';
import { VoiceInput } from './voice-input';
import { useImeGuard } from './use-ime-guard';
import type { DirectExecution } from '@/lib/direct-execution';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { ComposerReply } from './views/ReplyQuote';
import { MessageQueuePanel } from './components/MessageQueuePanel';
import type { ChatMessageQueue } from '@/lib/chat-message-queue';
import type { ReplyEnterAction } from '@/lib/agentteams-store';
import { $t } from '@/lib/i18n';

/** A single @mention that was inserted into the input */
export interface MentionEntry {
  userId: string;       // e.g. @worker:matrix.server
  displayName: string;  // e.g. worker
  placeholder: string;  // e.g. @worker  (what appears in the textarea)
}

interface Member {
  userId: string;
  displayName: string;
  avatarUrl?: string;
}

/** Composer-level edit session for the "ArrowUp edits my last message" flow */
export interface ComposerEditSession {
  eventId: string;
  initialText: string;
}

interface SlashCommand {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
}

const SLASH_COMMANDS: SlashCommand[] = [
  { id: 'help', label: '/help', get description() { return $t('components.dashboard.sections.chat.chat-composer.SLASH_COMMANDS.1'); }, icon: <HelpCircle className="w-3.5 h-3.5" /> },
  { id: 'clear', label: '/clear', get description() { return $t('components.dashboard.sections.chat.chat-composer.SLASH_COMMANDS.2'); }, icon: <Trash2 className="w-3.5 h-3.5" /> },
  { id: 'members', label: '/members', get description() { return $t('components.dashboard.sections.chat.chat-composer.SLASH_COMMANDS.3'); }, icon: <Users className="w-3.5 h-3.5" /> },
  { id: 'me', label: '/me', get description() { return $t('components.dashboard.sections.chat.chat-composer.SLASH_COMMANDS.4'); }, icon: <Drama className="w-3.5 h-3.5" /> },
  { id: 'shrug', label: '/shrug', get description() { return $t('components.dashboard.sections.chat.chat-composer.SLASH_COMMANDS.5'); }, icon: <PersonStanding className="w-3.5 h-3.5" /> },
  { id: 'topic', label: '/topic', get description() { return $t('components.dashboard.sections.chat.chat-composer.SLASH_COMMANDS.6'); }, icon: <Hash className="w-3.5 h-3.5" /> },
];

interface ChatComposerProps {
  replyTo?: DisplayMessage | null;
  onCancelReply?: () => void;
  execution?: DirectExecution | null;
  onStop?: () => void;
  roomId?: string;
  value: string;
  onChange: (_value: string) => void;
  /** Sends the message; receives the currently attached file references (#87). */
  onSend: (_refs?: FileRef[]) => void;
  onQueue?: (_refs?: FileRef[]) => void;
  replyEnterAction?: ReplyEnterAction;
  interruptsOnSend?: boolean;
  queue?: ChatMessageQueue;
  onSendQueued?: (_id: string) => void;
  onRemoveQueued?: (_id: string) => void;
  isSending: boolean;
  sendError: string | null;
  placeholder: string;
  disabled: boolean;
  members?: Member[];
  /** Optional workspace space for references; personal files remain available through uploads. */
  fileRefTarget?: { kind: 'worker' | 'team'; ownerName: string };
  onFileUpload?: (_file: File) => void | Promise<void>;
  isUploading?: boolean;
  onSlashCommand?: (_command: string, _args: string) => void;
  /** Called when mentions list changes (for the parent to build m.mentions on send) */
  onMentionsChange?: (_mentions: MentionEntry[]) => void;
  /** Active edit session (ArrowUp on an empty composer); Enter submits, Esc cancels */
  editSession?: ComposerEditSession | null;
  onSubmitEdit?: (_text: string) => void;
  onCancelEdit?: () => void;
  /** Called when ArrowUp is pressed on an empty composer (edit my last message) */
  onRequestEditLast?: () => void;
}

export function ChatComposer({
  replyTo,
  onCancelReply,
  execution,
  onStop,
  roomId,
  value,
  onChange,
  onSend,
  onQueue,
  replyEnterAction = 'send',
  interruptsOnSend = false,
  queue,
  onSendQueued,
  onRemoveQueued,
  isSending,
  sendError,
  placeholder,
  disabled,
  members = [],
  fileRefTarget,
  onFileUpload,
  isUploading = false,
  onSlashCommand,
  onMentionsChange,
  editSession = null,
  onSubmitEdit,
  onCancelEdit,
  onRequestEditLast,
}: ChatComposerProps) {
  const working = execution?.status === 'running' || execution?.status === 'stopping';
  const enterQueues = working && Boolean(onQueue) && replyEnterAction === 'queue';
  const [voiceBusy, setVoiceBusy] = useState(false);
  // Track @mentions that were inserted
  const [mentions, setMentions] = useState<MentionEntry[]>([]);
  // Expose mentions to parent whenever they change
  useEffect(() => {
    onMentionsChange?.(mentions);
  }, [mentions, onMentionsChange]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (replyTo) inputRef.current?.focus({ preventScroll: true });
  }, [replyTo]);
  const ime = useImeGuard();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Workspace file references attached to the next message (#87)
  const [fileRefs, setFileRefs] = useState<FileRef[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Menu state
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [menuSelectedIdx, setMenuSelectedIdx] = useState(0);
  // Cursor position tracked via events (inputRef must not be read during render)
  const [cursorPos, setCursorPos] = useState<number | null>(null);

  // @ mention: detect @ trigger
  const mentionTrigger = useMemo(() => {
    const pos = cursorPos ?? value.length;
    const textBefore = value.slice(0, pos);
    // Find last @ that's either at start or after whitespace
    const atIndex = textBefore.lastIndexOf('@');
    if (atIndex === -1) return null;
    // Check that @ is at start or preceded by whitespace
    if (atIndex > 0 && !/\s/.test(textBefore[atIndex - 1])) return null;
    const query = textBefore.slice(atIndex + 1);
    // Don't trigger if there's a space right after @ with no query
    return { atIndex, query };
  }, [value, cursorPos]);

  // / command: detect / trigger at line start
  const commandTrigger = useMemo(() => {
    if (!value.startsWith('/')) return null;
    const query = value.slice(1);
    // Don't trigger if there's already a space-separated command with args
    return { query };
  }, [value]);

  // :emoji: trigger — last ':' preceded by whitespace/line start, short-code-ish query
  const emojiTrigger = useMemo(() => {
    const pos = cursorPos ?? value.length;
    const textBefore = value.slice(0, pos);
    const colonIndex = textBefore.lastIndexOf(':');
    if (colonIndex <= 0) return null;
    if (!/\s/.test(textBefore[colonIndex - 1])) return null;
    const query = textBefore.slice(colonIndex + 1);
    if (!/^[a-z0-9_+-]*$/i.test(query)) return null;
    return { colonIndex, query };
  }, [value, cursorPos]);

  // Filtered emoji for : trigger
  const filteredEmoji = useMemo(() => {
    if (!emojiTrigger) return [];
    return filterEmoji(emojiTrigger.query);
  }, [emojiTrigger]);

  // Filtered members for @ mention
  const filteredMembers = useMemo(() => {
    if (!mentionTrigger) return [];
    const q = mentionTrigger.query.toLowerCase();
    return members
      .filter(
        (m) =>
          m.displayName.toLowerCase().includes(q) ||
          m.userId.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [members, mentionTrigger]);

  // Filtered commands for / trigger
  const filteredCommands = useMemo(() => {
    if (!commandTrigger) return [];
    const q = commandTrigger.query.toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (c) => c.label.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
    );
  }, [commandTrigger]);

  // Derive the active menu from the current triggers; once dismissed it stays
  // hidden until the user types again (see the textarea onChange handler)
  const derivedMenuType: 'mention' | 'command' | 'emoji' | null =
    mentionTrigger && filteredMembers.length > 0
      ? 'mention'
      : emojiTrigger && filteredEmoji.length > 0
        ? 'emoji'
        : commandTrigger && filteredCommands.length > 0 && value.startsWith('/')
          ? 'command'
          : null;
  const menuType = menuDismissed ? null : derivedMenuType;
  const menuItems = menuType === 'mention'
    ? filteredMembers.length
    : menuType === 'emoji'
      ? filteredEmoji.length
      : filteredCommands.length;

  // Close menu on click outside
  useEffect(() => {
    if (!menuType) return;
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuDismissed(true);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuType]);

  const handleSend = (enqueue = false) => {
    if (isSending || voiceBusy) return;
    if (!value.trim() && fileRefs.length === 0) return;
    if (enqueue) onQueue?.(fileRefs);
    else onSend(fileRefs);
    // The parent owns `value` and clears it through onChange; refs are local
    // state so they are cleared here once handed to the parent.
    setFileRefs([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (ime.isImeKey(e)) return;

    if (voiceBusy && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      return;
    }
    // Menu navigation
    if (menuType) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMenuSelectedIdx((prev) => (prev + 1) % menuItems);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMenuSelectedIdx((prev) => (prev - 1 + menuItems) % menuItems);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        if (menuType === 'mention') {
          insertMention(filteredMembers[menuSelectedIdx]);
        } else if (menuType === 'emoji') {
          insertEmoji(filteredEmoji[menuSelectedIdx].char);
        } else {
          selectCommand(filteredCommands[menuSelectedIdx]);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuDismissed(true);
        return;
      }
    }

    // Edit session (element-web ArrowUp flow): Esc cancels, Enter saves
    if (editSession) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelEdit?.();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (value.trim()) onSubmitEdit?.(value);
        return;
      }
    } else if (e.key === 'ArrowUp' && !value && e.currentTarget === e.target) {
      // Empty composer + ArrowUp → start editing my latest message
      e.preventDefault();
      onRequestEditLast?.();
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend(enterQueues);
    }
  };

  // Paste images/files straight to upload (AI-chat convention)
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length > 0 && onFileUpload && !disabled) {
      e.preventDefault();
      for (const file of files) onFileUpload(file);
    }
  };

  // Insert a :short_code: emoji at the detected ':' position
  const insertEmoji = useCallback(
    (char: string) => {
      const pos = inputRef.current?.selectionStart ?? value.length;
      const textBefore = value.slice(0, pos);
      const colonIndex = textBefore.lastIndexOf(':');
      if (colonIndex === -1) return;
      const before = value.slice(0, colonIndex);
      const after = value.slice(pos);
      const newValue = `${before}${char} ${after}`;
      onChange(newValue);
      setMenuDismissed(true);
      requestAnimationFrame(() => {
        if (inputRef.current) {
          const newPos = colonIndex + char.length + 1;
          inputRef.current.focus();
          inputRef.current.setSelectionRange(newPos, newPos);
        }
      });
    },
    [value, onChange]
  );

  const insertMention = useCallback(
    (member: Member) => {
      const cursorPos = inputRef.current?.selectionStart ?? value.length;
      const textBefore = value.slice(0, cursorPos);
      const atIndex = textBefore.lastIndexOf('@');
      if (atIndex === -1) return;
      const before = value.slice(0, atIndex);
      const after = value.slice(cursorPos);
      const placeholder = `@${member.displayName}`;
      const newValue = `${before}${placeholder} ${after}`;
      onChange(newValue);
      // Track this mention for Matrix m.mentions protocol
      setMentions((prev) => [...prev, { userId: member.userId, displayName: member.displayName, placeholder }]);
      setMenuDismissed(true);
      // Focus and set cursor after the mention
      requestAnimationFrame(() => {
        if (inputRef.current) {
          const newPos = atIndex + placeholder.length + 1;
          inputRef.current.focus();
          inputRef.current.setSelectionRange(newPos, newPos);
        }
      });
    },
    [value, onChange]
  );

  const selectCommand = useCallback(
    (command: SlashCommand) => {
      if (command.id === 'clear') {
        onChange('');
        setMenuDismissed(true);
        return;
      }
      if (command.id === 'members' || command.id === 'help') {
        // Execute immediately
        onSlashCommand?.(command.id, '');
        onChange('');
        setMenuDismissed(true);
        return;
      }
      // For commands with args (like /topic), fill in the command prefix
      onChange(command.label + ' ');
      setMenuDismissed(true);
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const pos = (command.label + ' ').length;
          inputRef.current.setSelectionRange(pos, pos);
        }
      });
    },
    [onChange, onSlashCommand]
  );

  useEffect(() => {
    const target = inputRef.current;
    if (!target) return;
    target.style.height = 'auto';
    target.style.height = Math.min(target.scrollHeight, 120) + 'px';
    target.style.overflowY = target.scrollHeight > 120 ? 'auto' : 'hidden';
  }, [value]);

  const handleFileClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0 && onFileUpload) {
      for (const file of files) onFileUpload(file);
    }
    // Reset input so the same files can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div data-chat-composer className="relative shrink-0 border-t border-border bg-card/20 px-3 py-2.5 sm:px-6 sm:py-3">
      <div className={`mx-auto w-full ${CHAT_COLUMN_CLASS}`}>
      {/* Edit session bar (element-web style) */}
      {editSession && (
        <div className="flex items-center gap-2 px-3 py-1.5 mb-1.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-400">
          <Pencil className="w-3 h-3 shrink-0" />
          <span className="shrink-0 font-medium">{$t('components.dashboard.sections.chat.chat-composer.ChatComposer.1')}</span>
          <span className="truncate flex-1">{editSession.initialText.slice(0, 60)}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-5 w-5 p-0 shrink-0 text-amber-600 hover:text-amber-700"
            onClick={onCancelEdit}
            title={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.2')}
          >
            <X className="w-3 h-3" />
          </Button>
        </div>
      )}

      {/* Autocomplete dropdown */}
      {menuType && (
        <div
          ref={dropdownRef}
          className="absolute bottom-full left-1/2 z-50 mb-1 w-[min(calc(100%-1.5rem),780px)] -translate-x-1/2 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg max-h-48 custom-scrollbar"
        >
          {menuType === 'mention' &&
            filteredMembers.map((member, idx) => {
              const color = getAvatarColor(member.userId);
              return (
                <button
                  key={member.userId}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent transition-colors ${
                    idx === menuSelectedIdx ? 'bg-accent' : ''
                  }`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertMention(member);
                  }}
                  onMouseEnter={() => setMenuSelectedIdx(idx)}
                >
                  <Avatar className="w-5 h-5 shrink-0">
                    <AvatarFallback className={`text-xs ${color}`}>
                      {member.displayName.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">{member.displayName}</p>
                    <p className="text-xs text-muted-foreground font-mono truncate">{member.userId}</p>
                  </div>
                </button>
              );
            })}
          {menuType === 'emoji' &&
            filteredEmoji.map((entry, idx) => (
              <button
                key={entry.name}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent transition-colors ${
                  idx === menuSelectedIdx ? 'bg-accent' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertEmoji(entry.char);
                }}
                onMouseEnter={() => setMenuSelectedIdx(idx)}
              >
                <span className="text-base leading-none shrink-0 w-6 text-center">{entry.char}</span>
                <div className="min-w-0">
                  <p className="text-xs font-mono truncate">:{entry.name}:</p>
                  <p className="text-xs text-muted-foreground truncate">{entry.keywords}</p>
                </div>
              </button>
            ))}
          {menuType === 'command' &&
            filteredCommands.map((cmd, idx) => (
              <button
                key={cmd.id}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent transition-colors ${
                  idx === menuSelectedIdx ? 'bg-accent' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectCommand(cmd);
                }}
                onMouseEnter={() => setMenuSelectedIdx(idx)}
              >
                <span className="text-muted-foreground shrink-0">{cmd.icon}</span>
                <div className="min-w-0">
                  <p className="text-xs font-medium">{cmd.label}</p>
                  <p className="text-xs text-muted-foreground">{cmd.description}</p>
                </div>
              </button>
            ))}
        </div>
      )}

      {/* Attached file references (#87) */}
      {fileRefs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 px-1" data-testid="composer-file-refs">
          {fileRefs.map((ref) => (
            <span
              key={ref.key}
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground"
            >
              {ref.name}
              <button
                type="button"
                aria-label={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.3', ref.name)}
                className="hover:text-foreground"
                onClick={() => setFileRefs(prev => prev.filter(r => r.key !== ref.key))}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {!editSession && (execution || queue?.messages.length) && (
        <div className="mb-2 flex min-w-0 items-center justify-between gap-2 px-1">
        {execution && <p role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${working ? 'bg-amber-500' : 'bg-muted-foreground/50'}`} />
          <span className="truncate">{working && interruptsOnSend ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.4')
            : execution.status === 'running' ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.5')
            : execution.status === 'stopping' ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.6')
              : execution.status === 'stopped' ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.7')
                : execution.status === 'unavailable' ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.8')
                  : execution.status === 'failed' ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.9') : $t('components.dashboard.sections.chat.chat-composer.ChatComposer.10')}</span>
        </p>}
        {queue && onSendQueued && onRemoveQueued && <MessageQueuePanel messages={queue.messages} sendingId={queue.sendingId}
          disabled={disabled || isSending || !execution} onSend={onSendQueued} onRemove={onRemoveQueued} />}
        </div>
      )}

      {/* Input area: bordered rounded container with an inline toolbar, as in
          the workbench prototype (text area on top, actions on the row below). */}
      <div data-chat-composer-frame className="rounded-xl border border-border bg-background/60 transition-colors focus-within:border-ring">
        {replyTo && onCancelReply && !editSession && <ComposerReply target={replyTo}
          memberMap={Object.fromEntries(members.map(member => [member.userId, member.displayName]))} onCancel={onCancelReply} />}
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileChange}
          multiple
          accept="image/*,.pdf,.doc,.docx,.txt,.zip,.json,.csv"
        />
        <textarea
          ref={inputRef}
          value={value}
          onChange={(e) => {
            setCursorPos(e.target.selectionStart);
            setMenuDismissed(false);
            setMenuSelectedIdx(0);
            onChange(e.target.value);
          }}
          onSelect={(e) => setCursorPos(e.currentTarget.selectionStart)}
          onKeyDown={handleKeyDown}
          onCompositionStart={ime.onCompositionStart}
          onCompositionEnd={ime.onCompositionEnd}
          onPaste={handlePaste}
          placeholder={editSession ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.11') : placeholder}
          aria-label={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.12')}
          disabled={disabled || voiceBusy}
          className="block w-full min-w-0 resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-sm focus:outline-none min-h-[40px] max-h-[160px] placeholder:text-muted-foreground"
          rows={1}
          style={{ height: 'auto', overflow: 'hidden' }}
        />
        <div className="flex flex-wrap items-center gap-1 px-2 pb-2 pt-0.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={handleFileClick}
            disabled={disabled || isUploading}
            title={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.13')}
          >
            {isUploading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Paperclip className="w-4 h-4" />
            )}
          </Button>

          {(fileRefTarget || onFileUpload) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => setPickerOpen(true)}
              disabled={disabled || isUploading || isSending}
              title={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.14')}
            >
              <FolderOpen className="w-4 h-4" />
            </Button>
          )}

          <p className="ml-2 hidden min-w-0 truncate text-xs text-muted-foreground sm:block" title={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.15')}>
            {$t('components.dashboard.sections.chat.chat-composer.ChatComposer.19', editSession ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.16') : enterQueues ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.17') : $t('components.dashboard.sections.chat.chat-composer.ChatComposer.18'))}
          </p>

          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-3">
            <VoiceInput
              key={`${roomId ?? ''}:${editSession?.eventId ?? 'draft'}`}
              disabled={disabled || isSending || Boolean(editSession)}
              onBusyChange={setVoiceBusy}
              onTranscript={text => {
                onChange(`${value}${value && !/\s$/.test(value) ? ' ' : ''}${text}`);
                requestAnimationFrame(() => {
                  const input = inputRef.current;
                  input?.focus();
                  input?.setSelectionRange(input.value.length, input.value.length);
                });
              }}
            />

            {working && onStop && !editSession && (
              <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 rounded-full p-0"
                aria-label={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.20')} title={execution?.status === 'stopping' ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.21') : $t('components.dashboard.sections.chat.chat-composer.ChatComposer.22')} onClick={onStop}
                disabled={disabled || isSending || execution?.status === 'stopping'}>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="12" cy="12" r="9" />
                  <rect x="9" y="9" width="6" height="6" rx="0.5" fill="currentColor" stroke="none" />
                </svg>
              </Button>
            )}
            {editSession ? (
              <Button
                size="sm"
                className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                onClick={() => value.trim() && onSubmitEdit?.(value)}
                disabled={!value.trim() || isSending}
                title={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.23')}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{$t('components.dashboard.sections.chat.chat-composer.ChatComposer.24')}</span>
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
              {working && onQueue && <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground"
                aria-label={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.25')} title={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.26')} onClick={() => handleSend(true)}
                disabled={disabled || (!value.trim() && fileRefs.length === 0) || isSending || voiceBusy}>
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />{$t('components.dashboard.sections.chat.chat-composer.ChatComposer.27')}
              </Button>}
              <Button
                size="sm"
                data-chat-send
                aria-label={$t('components.dashboard.sections.chat.chat-composer.ChatComposer.28')}
                className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                onClick={() => handleSend()}
                disabled={(!value.trim() && fileRefs.length === 0) || isSending || voiceBusy}
                title={working && interruptsOnSend ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.29') : enterQueues ? $t('components.dashboard.sections.chat.chat-composer.ChatComposer.30') : $t('components.dashboard.sections.chat.chat-composer.ChatComposer.31')}
              >
                {isSending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{$t('components.dashboard.sections.chat.chat-composer.ChatComposer.32')}</span>
              </Button>
              </div>
            )}
          </div>
        </div>
      </div>
      {sendError && (
        <p className="mt-1 px-1 text-xs text-red-500 truncate">{$t('components.dashboard.sections.chat.chat-composer.ChatComposer.33', sendError)}</p>
      )}
      </div>

      {pickerOpen && (fileRefTarget || onFileUpload) && (
        <FileRefPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          kind={fileRefTarget?.kind ?? 'worker'}
          ownerName={fileRefTarget?.ownerName ?? ''}
          onSendPersonalFile={onFileUpload}
          onConfirm={(refs) => setFileRefs(prev => [...prev, ...refs.filter(r => !prev.some(p => p.key === r.key))])}
        />
      )}
    </div>
  );
}
