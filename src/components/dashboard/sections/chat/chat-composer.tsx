'use client';

import { WorkbenchReviewContext, WorkbenchTaskContext } from '../workbench/shared/review-context';
import { ContinuousVoice, type CommandHandler } from './components/ContinuousVoice';
import { useSectionStore } from '@/lib/section-store';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useContext, type ReactNode, useRef, useState, useCallback, useMemo, useEffect } from 'react';
import { RefreshCw, Send, Plus, Paperclip, FolderOpen, HelpCircle, Trash2, Users, Hash, Pencil, X, Drama, PersonStanding, ListPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { getAvatarColor } from './format';
import { CHAT_COLUMN_CLASS } from './layout';
import { filterEmoji } from './composer-commands';
import { draftContent } from './components/quick-navigation';
import { FileRefPickerDialog } from './components/FileRefPickerDialog';
import type { FileRef } from '@/lib/file-refs';
import { VoiceInput, type VoiceState } from './voice-input';
import { useImeGuard } from './use-ime-guard';
import type { DirectExecution } from '@/lib/direct-execution';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { ComposerReply } from './views/ReplyQuote';
import { MessageQueuePanel } from './components/MessageQueuePanel';
import type { ChatMessageQueue } from '@/lib/chat-message-queue';
import type { ReplyEnterAction } from '@/lib/agentteams-store';
import { DraftAttachmentCard, type DraftAttachment } from './draft-attachment';

/** A single @mention that was inserted into the input */
export interface MentionEntry {
  userId: string;       // e.g. @worker:matrix.server
  displayName: string;  // e.g. worker
  placeholder: string;  // e.g. @worker  (what appears in the textarea)
}

interface Member {
  isManager?: boolean;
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
  { id: 'help', label: '/help', description: '显示帮助信息', icon: <HelpCircle className="w-3.5 h-3.5" /> },
  { id: 'clear', label: '/clear', description: '清空当前输入', icon: <Trash2 className="w-3.5 h-3.5" /> },
  { id: 'members', label: '/members', description: '切换成员列表', icon: <Users className="w-3.5 h-3.5" /> },
  { id: 'me', label: '/me', description: '以动作形式发送 (如 /me 正在重启)', icon: <Drama className="w-3.5 h-3.5" /> },
  { id: 'shrug', label: '/shrug', description: '追加 ¯\\_(ツ)_/¯ 发送', icon: <PersonStanding className="w-3.5 h-3.5" /> },
  { id: 'topic', label: '/topic', description: '设置房间主题 (需参数)', icon: <Hash className="w-3.5 h-3.5" /> },
];

interface ChatComposerProps {
  voiceToken?: string | null;
  voiceChat?: { kind: 'task'; title: string } | { kind: 'assistant'; title: string; run?: string; command: CommandHandler };
  voiceFocus?: string;
  voiceHistory?: () => string[];
  aboveInput?: ReactNode;
  contextUsage?: ReactNode;
  replyTo?: DisplayMessage | null;
  mentionReplyRecipient?: boolean;
  onCancelReply?: () => void;
  execution?: DirectExecution | null;
  onStop?: () => void;
  groupStops?: { id: string; name: string; stop: () => void }[];
  roomId?: string;
  value: string;
  onChange: (_value: string) => void;
  /** Sends the message; receives the currently attached file references (#87). */
  onSend: (_refs?: FileRef[], _text?: string) => void | Promise<boolean>;
  onQueue?: (_refs?: FileRef[]) => void | Promise<boolean>;
  replyEnterAction?: ReplyEnterAction;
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
  attachments?: DraftAttachment[];
  onAttachFiles?: (_files: File[]) => void;
  onRemoveAttachment?: (_id: number) => void;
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
  voiceToken,
  voiceChat,
  voiceFocus,
  voiceHistory,
  aboveInput,
  contextUsage,
  replyTo,
  mentionReplyRecipient,
  onCancelReply,
  execution,
  onStop,
  groupStops = [],
  roomId,
  value,
  onChange,
  onSend,
  onQueue,
  replyEnterAction = 'send',
  queue,
  onSendQueued,
  onRemoveQueued,
  isSending,
  sendError,
  placeholder,
  disabled,
  members = [],
  fileRefTarget,
  attachments = [],
  onAttachFiles,
  onRemoveAttachment,
  isUploading = false,
  onSlashCommand,
  onMentionsChange,
  editSession = null,
  onSubmitEdit,
  onCancelEdit,
  onRequestEditLast,
}: ChatComposerProps) {
  const working = execution?.status === 'running' || execution?.status === 'stopping';
  const executionStatus = execution?.status;
  const stopOptions = working ? [] : groupStops;
  const stop = working ? onStop : stopOptions.length === 1 ? stopOptions[0].stop : undefined;
  const stopButton = (
    <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 rounded-full p-0"
      aria-label="停止执行" onClick={stop} disabled={disabled || isSending || executionStatus === 'stopping'}
      title={executionStatus === 'stopping' ? '正在停止执行' : stopOptions.length === 1
        ? `停止 ${stopOptions[0].name} 的本轮执行` : stopOptions.length ? '选择要停止的 Agent' : '停止执行'}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <rect x="9" y="9" width="6" height="6" rx="0.5" fill="currentColor" stroke="none" />
      </svg>
    </Button>
  );
  const showExecutionNotice = executionStatus && executionStatus !== 'completed' && executionStatus !== 'running';
  const enterQueues = working && Boolean(onQueue) && replyEnterAction === 'queue';
  const [voice, setVoice] = useState<VoiceState>({ busy: false });
  const voiceBusy = voice.busy;
  // Track @mentions that were inserted
  const [mentions, setMentions] = useState<MentionEntry[]>([]);
  // Expose mentions to parent whenever they change
  useEffect(() => {
    onMentionsChange?.(mentions);
  }, [mentions, onMentionsChange]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const review = useContext(WorkbenchReviewContext);
  const mark = !editSession && review?.mark;
  const position = mark && mark.position;
  useEffect(() => {
    if (position) inputRef.current?.focus({ preventScroll: true });
  }, [position]);
  useEffect(() => {
    if (replyTo) inputRef.current?.focus({ preventScroll: true });
  }, [replyTo]);
  const ime = useImeGuard();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Workspace file references attached to the next message (#87)
  const [fileRefs, setFileRefs] = useState<FileRef[]>([]);
  const task = useContext(WorkbenchTaskContext);
  const compactToolbar = Boolean(task && !review);
  const shortcutHint = `Enter ${editSession ? '保存' : enterQueues ? '排队' : '发送'} · Shift+Enter 换行`;
  const session = useSectionStore(state => state.voiceSession);
  const section = useSectionStore(state => state.activeSection);
  const covered = useAgentTeamsStore(state => state.settingsOpen);
  const room = JSON.stringify([roomId, task?.id, voiceChat?.kind]);
  const listening = session?.room === room && session.section === section && session.token === voiceToken;
  const assistant = !task && voiceChat?.kind === 'assistant' ? voiceChat : undefined;
  const available = Boolean((task || voiceChat) && roomId && voiceToken && !disabled && !editSession);
  const hasDraft = !!(value || replyTo || attachments.length || fileRefs.length || mentions.length || isUploading);
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    function openPicker(event: Event) {
      const {room, destination} = (event as CustomEvent).detail;
      if (!roomId || room !== roomId || disabled || editSession) return;
      if (destination.scope === 'mention' && destination.target) {
        const matches = members.filter(m => [m.displayName, m.userId].some(name => name.toLowerCase() === destination.target.toLowerCase()));
        if (matches.length !== 1) return;
        const {userId, displayName} = matches[0];
        const placeholder = '@' + displayName;
        event.preventDefault();
        onChange(value + (value && !/\s$/.test(value) ? ' ' : '') + placeholder + ' ');
        setMentions(prev => [...prev, {userId, displayName, placeholder}]);
        return;
      }
      if (destination.scope !== 'attach') return;
      event.preventDefault();
      setPickerOpen(true);
    }
    window.addEventListener('agentteams:voice-room', openPicker);
    return () => window.removeEventListener('agentteams:voice-room', openPicker);
  }, [roomId, disabled, editSession, members, onChange, value]);

  // Menu state
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [selectedIndex, setMenuSelectedIdx] = useState(0);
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
    if (!q) return members;
    return members.filter(
      (m) => m.displayName.toLowerCase().includes(q) || m.userId.toLowerCase().includes(q)
    );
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

  // A roster update can remove the selected member while the menu is open.
  const menuSelectedIdx = selectedIndex < menuItems ? selectedIndex : 0;

  // Keep keyboard navigation inside the popup without scrolling the room.
  useEffect(() => {
    const menu = dropdownRef.current;
    const row = menu?.children[menuSelectedIdx];
    if (menuType !== 'mention' || !menu || !(row instanceof HTMLElement)) return;
    const bottom = row.offsetTop + row.offsetHeight;
    if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, [menuType, menuSelectedIdx, mentionTrigger?.query]);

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

  const handleSend = (mode: 'send' | 'queue' = 'send', transcript?: string) => {
    if (disabled || isSending || isUploading) return;
    if (voiceBusy && transcript === undefined) {
      if (mode === 'send') voice.finishAndSend?.();
      return;
    }
    if (!(transcript ?? value).trim() && fileRefs.length === 0 && attachments.length === 0) return;
    const send = mode === 'queue' ? onQueue : onSend;
    if (!send) return;
    const sent = transcript === undefined ? send(fileRefs) : onSend(fileRefs, transcript);
    if (sent) void sent.then(accepted => {
      if (!accepted) return;
      setFileRefs(prev => prev.filter(ref => !fileRefs.includes(ref)));
      if (window.matchMedia?.('(pointer: coarse)').matches) {
        requestAnimationFrame(() => {
          const input = inputRef.current;
          if (input && !input.value && document.activeElement === input) input.blur();
        });
      }
    });
    else setFileRefs([]);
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
        setMenuSelectedIdx((menuSelectedIdx + 1) % menuItems);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMenuSelectedIdx((menuSelectedIdx - 1 + menuItems) % menuItems);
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
      handleSend(enterQueues ? 'queue' : 'send');
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length > 0 && onAttachFiles && !disabled && !editSession) {
      e.preventDefault();
      onAttachFiles(files);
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
    const style = getComputedStyle(target);
    const lines = window.matchMedia?.('(max-width: 639px)').matches ? 5 : 8;
    const maxHeight = Math.ceil((parseFloat(style.lineHeight) || 20) * lines
      + (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0));
    target.style.height = Math.min(target.scrollHeight, maxHeight) + 'px';
    target.style.overflowY = target.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [value]);

  const handleFileClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0 && !editSession) onAttachFiles?.(files);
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
          <span className="shrink-0 font-medium">编辑消息:</span>
          <span className="truncate flex-1">{editSession.initialText.slice(0, 60)}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-5 w-5 p-0 shrink-0 text-amber-600 hover:text-amber-700"
            onClick={onCancelEdit}
            title="取消编辑 (Esc)"
          >
            <X className="w-3 h-3" />
          </Button>
        </div>
      )}

      {/* Autocomplete dropdown */}
      {menuType && (
        <div
          ref={dropdownRef}
          className="absolute bottom-full left-1/2 z-50 mb-1 w-[min(calc(100%-1.5rem),780px)] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover shadow-lg max-h-48 custom-scrollbar"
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

                >
                  <Avatar className="w-5 h-5 shrink-0">
                    <AvatarFallback className={`text-xs ${color}`}>
                      {member.displayName.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">{member.displayName}</p>
                    <p className="text-xs text-muted-foreground font-mono truncate">{member.isManager ? 'AgentTeams 平台助手' : member.userId}</p>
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
                aria-label={`移除 ${ref.name}`}
                className="hover:text-foreground"
                onClick={() => setFileRefs(prev => prev.filter(r => r.key !== ref.key))}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {!editSession && (showExecutionNotice || Boolean(queue?.messages.length)) && (
        <div className="mb-2 flex min-w-0 items-center justify-between gap-2 px-1">
        {showExecutionNotice && <p role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${working ? 'bg-amber-500' : 'bg-muted-foreground/50'}`} />
          <span className="truncate">{executionStatus === 'stopping' ? '正在停止执行，等待当前工具清理完成…'
              : executionStatus === 'stopped' ? '已停止。对话和已完成的结果会保留，可以继续补充。'
                : executionStatus === 'unavailable' ? '目标执行已结束或不可用，可以继续对话。'
                  : '本轮执行已结束，请查看对话中的处理结果。'}</span>
        </p>}
        {queue && onSendQueued && onRemoveQueued && <MessageQueuePanel roomId={roomId} messages={queue.messages} sendingId={queue.sendingId}
          disabled={disabled || isSending || !execution} onSend={onSendQueued} onRemove={onRemoveQueued} />}
        </div>
      )}

      {aboveInput}
      {/* Input area: bordered rounded container with an inline toolbar, as in
          the workbench prototype (text area on top, actions on the row below). */}
      <div data-chat-composer-frame className="chat-composer-frame rounded-xl bg-background">
        {mark && review && <div className="flex items-center justify-between gap-2 px-3.5 pt-3 text-xs text-muted-foreground">
          <button type="button" title="取消批注，切回普通消息" onClick={review.clear}
            className="flex shrink-0 items-center gap-1 rounded-md bg-muted px-2 py-1 tabular-nums">
            {mark.caption}<X className="size-3" />
          </button>
          <span className="truncate">{mark.file}</span>
        </div>}
        {replyTo && onCancelReply && !editSession && <ComposerReply target={replyTo} mentionRecipient={mentionReplyRecipient}
          memberMap={Object.fromEntries(members.map(member => [member.userId, member.displayName]))} onCancel={onCancelReply} />}
        {!editSession && attachments.length > 0 && (
          <div aria-label="待发送附件" className="flex gap-2 overflow-x-auto px-3.5 pt-2.5">
            {attachments.map(({ file, id }) => (
              <DraftAttachmentCard key={id} file={file} onRemove={() => onRemoveAttachment?.(id)} />
            ))}
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileChange}
          multiple
          accept="image/*,.pdf,.ppt,.pptx,.doc,.docx,.txt,.md,.zip,.json,.csv,.tsv,.log"
        />
        <textarea
          ref={inputRef}
          value={voice.preview ? [value, voice.preview].filter(Boolean).join(' ') : value}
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
          placeholder={editSession ? '编辑消息... (Enter 保存, Esc 取消)' : mark ? '描述这个位置需要怎么改…' : placeholder}
          aria-label="消息"
          disabled={disabled || voiceBusy}
          className="block w-full min-w-0 resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-sm focus:outline-none min-h-[40px] placeholder:text-muted-foreground"
          rows={1}
          style={{ height: 'auto', overflow: 'hidden' }}
        />
        <div className={`flex flex-wrap items-center gap-y-1 px-2 pb-2 pt-0.5 ${compactToolbar ? "@container/toolbar" : ""}`}>
          {compactToolbar ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="sm" aria-label="添加附件" title="添加附件"
                  className="size-8 shrink-0 rounded-full p-0 text-muted-foreground" disabled={disabled || isUploading}>
                  {isUploading ? <RefreshCw className="size-4 animate-spin" /> : <Plus className="size-4" />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" sideOffset={6}>
                <DropdownMenuItem onSelect={handleFileClick}>
                  <Paperclip className="size-4" />上传文件
                </DropdownMenuItem>
                {(fileRefTarget || onAttachFiles) && (
                  <DropdownMenuItem disabled={isSending} onSelect={() => setPickerOpen(true)}>
                    <FolderOpen className="size-4" />选择文件
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
                onClick={handleFileClick}
                disabled={disabled || isUploading}
                title="上传文件（也可直接粘贴或拖拽）"
              >
                {isUploading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Paperclip className="w-4 h-4" />
                )}
              </Button>

              {!review && (fileRefTarget || onAttachFiles) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
                  onClick={() => setPickerOpen(true)}
                  disabled={disabled || isUploading || isSending}
                  title="选择文件（我的文件或工作空间）"
                >
                  <FolderOpen className="w-4 h-4" />
                </Button>
              )}
            </>
          )}

          {contextUsage}
          {mark && review?.recipient && !mentions.length && members.some(m => m.userId === review.recipient) &&
            <span className="max-w-[48%] truncate px-1.5 text-sm text-status-done">{review.recipient.split(':')[0]}</span>}
          {!review && !compactToolbar && <p className="ml-1 hidden min-w-0 truncate text-xs text-muted-foreground sm:block" title="↑ 编辑上一条 · @ 提及 · : 表情 · / 命令">
            {shortcutHint}
          </p>}

          <div className={`ml-auto flex min-w-0 items-center ${compactToolbar ? "gap-0 @[20rem]/toolbar:gap-2" : "gap-1 sm:gap-3"}`}>
            {available && listening && !covered && voiceToken ? <ContinuousVoice composer={assistant ? 'assistant' : 'task'}
              key={room} initiallyPaused={session.paused}
              onPause={paused => useSectionStore.setState({ voiceSession: { ...session, paused } })}
              token={voiceToken} run={assistant?.run}
              route={JSON.stringify([task?.id, roomId, assistant?.kind, mark && mark.request, review?.recipient])}
              context={voiceHistory ? () => ({
                task: Array.from(task?.title || voiceChat?.title || '').slice(0, 160).join(''),
                focus: Array.from(mark ? mark.caption : task?.focus || '').slice(0, 80).join(''),
                recent: voiceHistory(),
              }) : undefined}
              close={() => useSectionStore.setState({ voiceSession: null })}
              navigate={() => {}}
              fill={text => { onChange(value ? value + ' ' + text : text); return true; }}
              command={(text, action) => {
                if (hasDraft || isSending || text.trimStart().startsWith('/')) return false;
                if (assistant) return assistant.command(text, action);
                if (action !== 'send') return false;
                void onSend([], text);
                return true;
              }}
            /> : <VoiceInput
              dictation={voiceHistory && voiceToken ? {
                token: voiceToken, task: task?.title || voiceChat?.title || '',
                focus: voiceFocus || task?.focus || '', recent: voiceHistory(),
              } : undefined}
              shortcutHint={compactToolbar ? shortcutHint : undefined}
              onContinuous={available && voiceToken ? () => useSectionStore.setState({
                voiceSession: { section, room, token: voiceToken, paused: false },
              }) : undefined}
              key={`${roomId ?? ''}:${editSession?.eventId ?? 'draft'}`}
              disabled={disabled || isSending || Boolean(editSession)}
              onStateChange={setVoice}
              onTranscript={(text, send) => {
                const content = draftContent(text);
                if (content === '') return;
                const draft = `${value}${value && !/\s$/.test(value) ? ' ' : ''}${content ?? text}`;
                onChange(draft);
                if (send && content === undefined) {
                  handleSend('send', draft);
                  return;
                }
                requestAnimationFrame(() => {
                  const input = inputRef.current;
                  input?.focus();
                  input?.setSelectionRange(input.value.length, input.value.length);
                });
              }}
            />}

            {!editSession && (stopOptions.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>{stopButton}</DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="end">
                  {stopOptions.map(option => (
                    <DropdownMenuItem key={option.id} title={option.id} onSelect={option.stop}>
                      停止 {option.name} 的本轮执行
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : stop && stopButton)}
            {editSession ? (
              <Button
                size="sm"
                className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                onClick={() => value.trim() && onSubmitEdit?.(value)}
                disabled={!value.trim() || isSending}
                title="保存编辑 (Enter)"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">保存</span>
              </Button>
            ) : (
              <div className={compactToolbar ? "flex items-center gap-1 @max-[20rem]/toolbar:[&>button]:size-8 @max-[20rem]/toolbar:[&>button]:p-0 @max-[20rem]/toolbar:[&>button>span]:sr-only" : "flex items-center gap-1.5"}>
              {working && onQueue && <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground"
                aria-label="加入消息队列" title="排队，当前回复结束后发送" onClick={() => handleSend('queue')}
                disabled={disabled || (!value.trim() && fileRefs.length === 0 && attachments.length === 0) || isSending || isUploading || voiceBusy}>
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" /><span>排队</span>
              </Button>}
              <Button
                size="sm"
                data-chat-send
                aria-label={mark ? '提交返工' : '发送消息'}
                className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                onClick={() => handleSend()}
                disabled={disabled || isSending || isUploading || (voiceBusy ? !voice.finishAndSend
                  : !value.trim() && fileRefs.length === 0 && attachments.length === 0)}
                title={voice.finishAndSend ? '结束录音并发送' : enterQueues ? '立即发送' : '发送 (Enter)'}
              >
                {isSending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{mark ? '提交返工' : '发送'}</span>
              </Button>
              </div>
            )}
          </div>
        </div>
      </div>
      {sendError && (
        <p className="mt-1 px-1 text-xs text-red-500 truncate">发送失败: {sendError}</p>
      )}
      </div>

      {pickerOpen && (fileRefTarget || onAttachFiles) && (
        <FileRefPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          kind={fileRefTarget?.kind ?? 'worker'}
          ownerName={fileRefTarget?.ownerName ?? ''}
          onSendPersonalFile={onAttachFiles ? file => onAttachFiles([file]) : undefined}
          onConfirm={(refs) => setFileRefs(prev => [...prev, ...refs.filter(r => !prev.some(p => p.key === r.key))])}
        />
      )}
    </div>
  );
}
