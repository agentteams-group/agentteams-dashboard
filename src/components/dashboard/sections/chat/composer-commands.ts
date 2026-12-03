import { $t } from '@/lib/i18n';
// Pure helpers for the chat composer: outbound slash-command parsing and the
// built-in emoji catalog for `:short_code:` autocomplete. Element-web style.

export interface EmojiEntry {
  char: string;
  /** matrix/element conventional short code, typed after ':' */
  name: string;
  /** extra keywords (Chinese included) matched by the autocomplete filter */
  keywords: string;
}

export const EMOJI_ENTRIES: EmojiEntry[] = [
  { char: '👍', name: '+1', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.1'); } },
  { char: '👎', name: '-1', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.2'); } },
  { char: '😄', name: 'smile', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.3'); } },
  { char: '😂', name: 'joy', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.4'); } },
  { char: '😅', name: 'sweat_smile', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.5'); } },
  { char: '🤔', name: 'thinking', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.6'); } },
  { char: '😭', name: 'sob', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.7'); } },
  { char: '😎', name: 'sunglasses', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.8'); } },
  { char: '🥳', name: 'partying', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.9'); } },
  { char: '🫡', name: 'salute', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.10'); } },
  { char: '👋', name: 'wave', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.11'); } },
  { char: '🙏', name: 'pray', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.12'); } },
  { char: '🤝', name: 'handshake', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.13'); } },
  { char: '💪', name: 'muscle', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.14'); } },
  { char: '❤️', name: 'heart', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.15'); } },
  { char: '🔥', name: 'fire', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.16'); } },
  { char: '🚀', name: 'rocket', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.17'); } },
  { char: '⚡', name: 'zap', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.18'); } },
  { char: '✅', name: 'white_check_mark', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.19'); } },
  { char: '❌', name: 'x', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.20'); } },
  { char: '⚠️', name: 'warning', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.21'); } },
  { char: '👀', name: 'eyes', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.22'); } },
  { char: '💯', name: '100', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.23'); } },
  { char: '🎉', name: 'tada', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.24'); } },
  { char: '🐛', name: 'bug', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.25'); } },
  { char: '🔨', name: 'hammer', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.26'); } },
  { char: '🧠', name: 'brain', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.27'); } },
  { char: '🤖', name: 'robot', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.28'); } },
  { char: '📋', name: 'clipboard', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.29'); } },
  { char: '📌', name: 'pushpin', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.30'); } },
  { char: '🔒', name: 'lock', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.31'); } },
  { char: '🎯', name: 'dart', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.32'); } },
  { char: '⏱️', name: 'stopwatch', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.33'); } },
  { char: '🔍', name: 'mag', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.34'); } },
  { char: '📦', name: 'package', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.35'); } },
  { char: '🧪', name: 'test_tube', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.36'); } },
  { char: '🔄', name: 'arrows_counterclockwise', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.37'); } },
  { char: '⛔', name: 'no_entry', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.38'); } },
  { char: '🛑', name: 'octagonal_sign', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.39'); } },
  { char: '💤', name: 'zzz', get keywords() { return $t('components.dashboard.sections.chat.composer-commands.EMOJI_ENTRIES.40'); } },
];

/**
 * Filter the emoji catalog by the text typed after ':'. Matches short code
 * prefixes and Chinese/English keywords; empty query returns the head of the
 * catalog (Element behavior).
 */
export function filterEmoji(query: string, limit = 8): EmojiEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return EMOJI_ENTRIES.slice(0, limit);
  return EMOJI_ENTRIES.filter(
    (e) => e.name.includes(q) || e.keywords.toLowerCase().includes(q) || e.char === q
  ).slice(0, limit);
}

export interface ParsedOutbound {
  body: string;
  /** Matrix msgtype override (m.emote for /me); undefined keeps m.text */
  msgtype?: 'm.emote';
}

/**
 * Parse element-style outbound slash commands from the raw input text.
 * - `/me <action>`   → m.emote message without the prefix
 * - `/shrug [text]`  → `<text> ¯\_(ツ)_/¯`
 * Returns null when the text is not a recognized command (send as-is).
 */
export function parseOutboundCommand(text: string): ParsedOutbound | null {
  const trimmed = text.trim();
  if (trimmed === '/shrug' || trimmed.startsWith('/shrug ')) {
    const rest = trimmed.slice('/shrug'.length).trim();
    return { body: rest ? `${rest} ¯\\_(ツ)_/¯` : '¯\\_(ツ)_/¯' };
  }
  if (trimmed.startsWith('/me ')) {
    const action = trimmed.slice(4).trim();
    if (!action) return null;
    return { body: action, msgtype: 'm.emote' };
  }
  return null;
}
