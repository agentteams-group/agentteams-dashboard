import type { MentionEntry } from './chat-composer';
import { parseRuntimeApproval, RUNTIME_APPROVAL_KEY } from '@/lib/runtime-approval';
import { APPROVAL_FEEDBACK_MARKER } from '@/lib/approval-feedback';
import { $t } from '@/lib/i18n';

/** Keep transport commands in Matrix; show the interaction, not its wire syntax. */
export function interactionActivity(body: string, content?: Record<string, unknown>, isHuman = false): string | undefined {
  const approval = parseRuntimeApproval(content?.[RUNTIME_APPROVAL_KEY]);
  if (approval && approval.status !== 'pending') {
    return { approved: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.1'), rejected: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.2'), cancelled: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.3'), expired: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.4') }[approval.status];
  }
  const answer = content?.[ANSWER_CONTENT_KEY] as ConfirmationAnswerField | undefined;
  if (answer && typeof answer.confirmation_id === 'string' && typeof answer.answer === 'string') {
    const label = { approved: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.5'), rejected: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.6'), cancelled: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.7') }[answer.answer];
    return label ?? $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.9', answer.answer.replace(/^【干预答复】\s*/, '').replace(/A\d+：/g, '').replace(/\n/g, $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.8')));
  }
  if (isHuman) {
    const native = body.trim().replace(/^(?:@\S+\s+)+/, '');
    if (/^\/agentteams-approval (approve|deny) [\w.-]+ [\w.-]+$/.test(native)) {
      return native.startsWith('/agentteams-approval approve ') ? $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.10') : $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.11');
    }
    if (/^\/approve [\w.:-]+ (allow-once|deny)$/.test(native)) {
      return native.endsWith(' deny') ? $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.12') : $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.13');
    }
    const match = body.trim().match(/^(?:@\S+\s+)?\/(?:approval\s+(approve|deny|cancel)|(approve|reject))\s+[A-Za-z0-9_-]+(?:\s+[A-Za-z0-9_:-]+)?$/);
    if (match) return ({ approve: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.14'), deny: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.15'), reject: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.16'), cancel: $t('components.dashboard.sections.chat.confirmation-reply.interactionActivity.17') })[match[1] ?? match[2]];
  }
  return undefined;
}

export interface ConfirmationReply {
  content: string;
  mentions?: MentionEntry[];
}

/**
 * Structured write-back fields of a card reply (proposal v3 C-3).
 *
 * Uses the same Matrix custom content field channel as `file_refs` (`sendOutbound`'s
 * `extra`), so the runtime consumer can link exactly back to the card by `confirmation_id`,
 * no longer relying on the untraceable form of "answer squashed into a natural-language sentence".
 */
export const ANSWER_CONTENT_KEY = 'com.agentteams.answer';

export interface ConfirmationAnswerField {
  kind?: 'ask_user' | 'tool_approval';
  context_id?: string;
  agent_id?: string;
  /** The card's own confirmation id; heuristic cards (`heuristic:` prefix) are not runtime requests and omit it. */
  confirmation_id: string;
  /** The visible answer, identical to the room body, so consumers need not parse natural language. */
  answer: string;
  /** Matrix user id of the submitter. */
  actor?: string;
  tool_name?: string;
  /** Lossless answers for native multi-question and multi-select waiters. */
  responses?: Array<{ id: string; selected: string[]; custom?: string }>;
}

/**
 * Assemble write-back fields; returns an object that can be merged straight into `sendOutbound`'s `extra`.
 * Returns `undefined` for an empty confirmation_id: better to send no field than a mismatched id.
 */
export function buildAnswerContent(
  answer: ConfirmationAnswerField | undefined,
): Record<string, ConfirmationAnswerField> | undefined {
  if (!answer || !answer.confirmation_id.trim()) return undefined;
  return { [ANSWER_CONTENT_KEY]: answer };
}

/**
 * Send result of a card reply. Only `true` means "this reply got into the room"; `false`/`undefined`
 * are both not written, and the card must not flip to answered on them (proposal v3 C-3 honesty requirement).
 * The `void` branch is kept because existing call sites (topic panel, test stubs) never report a result.
 */
export type AnswerSendResult = boolean | void | Promise<boolean> | Promise<void>;

/**
 * Content written back after a card selection is submitted.
 *
 * Agents in Worker / team rooms only respond to messages with @; Manager rooms need no @.
 * Whether the room is non-Manager is decided by workerMatrixUserIds (empty for Manager/Human rooms).
 * Prefer @-ing the Agent that issued the card; without a sender, fall back to the room's first Worker.
 */
export function buildConfirmationReply(
  content: string,
  sender: string | undefined,
  workerMatrixUserIds: string[] | undefined,
  structured = false,
): ConfirmationReply {
  const workerIds = workerMatrixUserIds ?? [];
  // Task rooms can lack a Worker projection. Native decisions still belong
  // to the exact Agent that published the approval, including in group rooms.
  const nativeDecision = content.startsWith(APPROVAL_FEEDBACK_MARKER) || /^\/(?:approval\s+(?:approve|deny|cancel)|agentteams-approval\s+(?:approve|deny)|approve|reject)\b/.test(content);
  const targetId = sender && (workerIds.includes(sender) || nativeDecision || structured)
    ? sender
    : workerIds[0];
  if (!targetId) return { content };
  const name = targetId.startsWith('@')
    ? targetId.slice(1).split(':')[0]
    : targetId.split(':')[0];
  const mention: MentionEntry = {
    userId: targetId,
    displayName: name,
    placeholder: `@${name}`,
  };

  return {
    content: `${mention.placeholder} ${content}`,
    mentions: [mention],
  };
}
