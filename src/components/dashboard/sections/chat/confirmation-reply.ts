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
 * 卡片答复的结构化回写字段（方案 v3 C-3）。
 *
 * 与 `file_refs` 走同一条 Matrix 自定义 content 字段通道（`sendOutbound` 的
 * `extra`），运行时消费端可以按 `confirmation_id` 精确关联回那张卡片，
 * 不再依赖「答案被压成一句自然语言」这种无法追踪的形式。
 */
export const ANSWER_CONTENT_KEY = 'com.agentteams.answer';

export interface ConfirmationAnswerField {
  kind?: 'ask_user' | 'tool_approval';
  context_id?: string;
  agent_id?: string;
  /** 卡片自身的确认 id；启发式卡（`heuristic:` 前缀）不是运行时请求，不带此字段。 */
  confirmation_id: string;
  /** 与房间正文一致的所见答案，便于消费端不必再解析自然语言。 */
  answer: string;
  /** 提交人的 Matrix 用户 id。 */
  actor?: string;
  tool_name?: string;
  /** Lossless answers for native multi-question and multi-select waiters. */
  responses?: Array<{ id: string; selected: string[]; custom?: string }>;
}

/**
 * 组装回写字段；返回的是可以直接并进 `sendOutbound` 的 `extra` 的对象。
 * 空 confirmation_id 时返回 `undefined`：宁可不带字段，也不要写一个对不上号的 id。
 */
export function buildAnswerContent(
  answer: ConfirmationAnswerField | undefined,
): Record<string, ConfirmationAnswerField> | undefined {
  if (!answer || !answer.confirmation_id.trim()) return undefined;
  return { [ANSWER_CONTENT_KEY]: answer };
}

/**
 * 卡片答复的发送结果。`true` 才等于「这条答复进了房间」；`false`/`undefined`
 * 都是未写入，卡片不得据此翻成已答复（方案 v3 C-3 的诚实性要求）。
 * 保留 `void` 分支是因为既有调用点（话题面板、测试桩）本来就不回报结果。
 */
export type AnswerSendResult = boolean | void | Promise<boolean> | Promise<void>;

/**
 * 卡片选择提交后的回写内容。
 *
 * Worker / team 房间里的 Agent 只响应带 @ 的消息；Manager 房间不要求 @。
 * 房间是否非 Manager 由 workerMatrixUserIds 决定（Manager/Human 房间为空）。
 * 优先 @ 发起卡片的 Agent，拿不到发送者时退回房间的第一个 Worker。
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
