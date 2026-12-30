'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Clock, AlertTriangle, MessageSquare, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  type RuntimeConfirmationBlock,
  type RuntimeConfirmationQuestion,
} from '@/lib/a2ui/protocol';
import { useMatrixStore } from '@/lib/matrix-store';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useNotificationStore } from '@/lib/notification-store';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { recordHitlAudit } from '@/lib/hitl-audit';
import {
  type AnswerSendResult,
  type ConfirmationAnswerField,
} from './confirmation-reply';
import { formatInterventionTimeout, useInterventionTimeoutMs } from '@/lib/intervention-timeout';

interface InterventionCardProps {
  sourceRoomId?: string;
  payload: RuntimeConfirmationBlock['payload'];
  /**
   * 回写通道（方案 v3 C-3）：正文仍是一条房间消息，同时带上
   * `com.agentteams.answer`（confirmation_id + answer + actor），不再只留自然语言。
   * 启发式卡的 id 是本机造出来的，不传字段。
   * 返回值 = 这条答复是否真的进了房间；未进房间不得显示成已答复。
   */
  onAnswer: (_text: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
}

interface AnswerState {
  /** 每个问题的选中选项 id（单选一值，多选数组）。 */
  selections: Record<number, string[]>;
  /** 自由输入（与选项互斥）。 */
  freeText: Record<number, string>;
}

/** 块 payload → 问题列表（单问题形态包装为单元素数组）。 */
function questionsFromPayload(payload: RuntimeConfirmationBlock['payload']): RuntimeConfirmationQuestion[] {
  if (payload.questions && payload.questions.length > 0) return payload.questions;
  return [
    {
      question: payload.question ?? payload.tool_name,
      options: payload.options,
      multi_select: payload.multi_select,
    },
  ];
}

/** 初始答案：推荐项（每题至多一个）默认选中（PRD F2.1）。 */
function initialAnswers(questions: RuntimeConfirmationQuestion[]): AnswerState {
  const selections: Record<number, string[]> = {};
  questions.forEach((q, i) => {
    const recommended = q.options?.find((o) => o.recommended);
    if (recommended) selections[i] = [recommended.id];
  });
  return { selections, freeText: {} };
}

function effectiveExpiry(expiresAt: number | undefined): number | undefined {
  if (typeof expiresAt === 'number' && expiresAt > 0) return expiresAt;
  return undefined;
}

/** 把答案集合压成一条自然语言消息（降级回写形态，PRD F2.1 降级路径）。 */
export function composeAnswerText(
  questions: RuntimeConfirmationQuestion[],
  answers: AnswerState
): string {
  const lines = questions.map((q, i) => {
    const picked = (answers.selections[i] ?? [])
      .map((id) => q.options?.find((o) => o.id === id)?.label ?? id)
      .join('、');
    const free = (answers.freeText[i] ?? '').trim();
    const answer = [picked, free].filter(Boolean).join('；') || '（未作答）';
    return `A${i + 1}：${answer}`;
  });
  return `【干预答复】\n${lines.join('\n')}`;
}

/** 序号快捷键目标：推荐项置顶后的展示顺序（1-9 指向展示序）。 */
function orderedOptions(question: RuntimeConfirmationQuestion) {
  const options = question.options ?? [];
  return [...options].sort((a, b) => Number(b.recommended ?? false) - Number(a.recommended ?? false));
}

/** Compact display only; the original label remains the answer and full detail. */
function optionTitle(label: string) {
  if (label.length <= 36) return label;
  const lead = label.split(/[：:。；;\n]/, 1)[0].trim();
  return lead.length >= 2 && lead.length <= 24 ? lead : label;
}

/**
 * 选项式干预卡（PRD F2.1，M2 降级路径）。
 *
 * 上游 `org.agentteams.run` v2 answer 契约就绪前，提交动作把答案转成一条
 * 自然语言消息发回房间（复用工具确认的发送通道），并在卡上以能力徽标
 * 常显「未回写运行时状态」（PRD §7.4 降级可见）。
 *
 * 交互规格：推荐项置顶 + 默认选中；序号快捷键 1-9（展示序）；自由输入
 * 与选项互斥；多问题分页逐题作答、末页提交；提交后卡片只读并显示提交人
 * 与时间；超时（expires_at 或可配置等待窗口，默认 30 分钟）置灰禁答并升级通知。
 */
export function InterventionCard({ payload, onAnswer, sourceRoomId }: InterventionCardProps) {
  const currentUserId = useMatrixStore((s) => s.userId);
  const userLevel = useAgentTeamsStore((s) => s.userLevel);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const requestTimestamp = useHitlInboxStore(
    (s) => s.confirmations[payload.confirmation_id]?.timestamp
  );
  const resolution = useHitlInboxStore((s) => s.resolutions[payload.confirmation_id]);

  const questions: RuntimeConfirmationQuestion[] = useMemo(
    () => questionsFromPayload(payload),
    [payload]
  );

  const [answers, setAnswers] = useState<AnswerState>(() => payload.tool_name === 'select_team_admin'
    ? { selections: {}, freeText: {} }
    : initialAnswers(questions));
  const [page, setPage] = useState(0);
  // 发送中 / 未写入房间：两者一起撑起 C-3 的诚实反馈，避免「点了就算已答复」。
  const [submitting, setSubmitting] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const submitted = useMemo(() => resolution?.status === 'answered' || resolution?.status === 'submitted'
    ? { by: resolution.actor ?? '', at: resolution.timestamp }
    : null, [resolution]);
  const [now, setNow] = useState(() => Date.now());
  // 挂载时刻（useState 惰性初始化，渲染期只读快照，符合 refs 规范）。
  const [mountedAt] = useState(() => Date.now());
  const expiredNotifiedRef = useRef(false);
  // 等待窗口是用户可调的偏好（C-4）：与收件箱折叠、倒计时读同一个值。
  const timeoutMs = useInterventionTimeoutMs();

  // 超时判定（F2.2）：块级 expires_at 优先；缺省从共享请求时间起算，
  // 仅在无收件箱条目时回退到卡片挂载时刻。
  const expiresAt =
    effectiveExpiry(payload.expires_at) ?? (requestTimestamp ?? mountedAt) + timeoutMs;
  const expired = resolution?.status === 'expired' || (resolution?.status !== 'answered' && now >= expiresAt);

  // ── 交互动作（先于引用它们的 effects 声明）──

  // 权限门（PRD F2.1）：带 requested_of 时仅被请求人 / 管理员可提交；
  // 缺省保持现状语义（房间成员均可答复）。
  const requestedOf = payload.requested_of;
  const privileged = userLevel >= 3;
  const forbidden = Boolean(requestedOf) && requestedOf !== currentUserId && !privileged;

  const toggleOption = useCallback((questionIndex: number, optionId: string) => {
    if (submitted || expired || forbidden) return;
    setAnswers((prev) => {
      const multi = questions[questionIndex].multi_select === true;
      const current = prev.selections[questionIndex] ?? [];
      const next = multi
        ? current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId]
        : current.includes(optionId)
          ? []
          : [optionId];
      // 自由输入与选项互斥（PRD F2.1）：选选项即清空该题自由输入。
      return {
        ...prev,
        selections: { ...prev.selections, [questionIndex]: next },
        freeText: next.length > 0 ? { ...prev.freeText, [questionIndex]: '' } : prev.freeText,
      };
    });
  }, [submitted, expired, forbidden, questions]);

  const setFreeText = (questionIndex: number, text: string) => {
    setAnswers((prev) => ({
      ...prev,
      freeText: { ...prev.freeText, [questionIndex]: text },
      // 输入即清空该题选项（互斥）。
      selections: text.trim() ? { ...prev.selections, [questionIndex]: [] } : prev.selections,
    }));
  };

  // 15s 节拍：与全局轮询节奏一致，驱动超时置灰，不引入高频 tick。
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // 超时升级：只发一次通知（管理员视角事件；管理员身份由用户侧判定，
  // 观察者/协作者也会收到可见通知 —— 通知中心按现有优先级展示）。
  // 同时落 hitl.expire 审计（F2.4：actor/任务/耗时）。
  useEffect(() => {
    if (!expired || expiredNotifiedRef.current) return;
    expiredNotifiedRef.current = true;
    if (resolution?.status === 'expired') return;
    if (!payload.reply_format) useHitlInboxStore.getState().expireConfirmation(payload.confirmation_id, currentUserId ?? undefined);
    // 房间定位：本卡只在当前打开的房间的消息流里挂载（切房间时卸载），所以
    // activeRoomId 就是发出这条干预的房间；通知点击后能直接回到它。
    const timeoutRoomId = sourceRoomId ?? useRoomMetaStore.getState().activeRoomId;
    addNotification({
      type: 'warning',
      title: '干预请求已超时',
      message: `「${questions[page]?.question ?? payload.tool_name}」在 ${formatInterventionTimeout(timeoutMs)}内未获答复，仍在等待人工处理。`,
      origin: 'system',
      ...(timeoutRoomId ? { roomId: timeoutRoomId } : {}),
    });
    recordHitlAudit({
      action: 'expire',
      confirmationId: payload.confirmation_id,
      toolName: payload.tool_name,
      question: questions[0]?.question,
      ...(typeof requestTimestamp === 'number' ? { elapsedMs: Date.now() - requestTimestamp } : {}),
      actor: currentUserId ?? undefined,
    });
  }, [expired, resolution, questions, page, payload.tool_name, payload.confirmation_id, payload.reply_format, requestTimestamp, addNotification, currentUserId, timeoutMs, sourceRoomId]);

  // 序号快捷键 1-9（自由输入聚焦时让位给文本录入）。
  // 绑定在卡片根节点而非 window：多个干预卡同时可见时，按键只作用于
  // 获得焦点的卡片，避免一次按键改动所有卡片。
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (submitted || expired) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const index = Number(e.key) - 1;
    const question = questions[page];
    const list = orderedOptions(question);
    if (!question || Number.isNaN(index) || index < 0 || index >= list.length) return;
    e.preventDefault();
    toggleOption(page, list[index].id);
  };

  if (submitted && !expired) {
    const cancelled = resolution?.answer === 'cancelled';
    const confirmed = payload.reply_format && resolution?.status === 'answered';
    const answer = !cancelled && resolution?.answer?.replace(/^【干预答复】\s*/, '').replace(/^A\d+：/gm, '').trim();
    return (
      <div role="status" className="my-2 w-full min-w-0 max-w-2xl overflow-hidden rounded-xl border border-foreground/10 bg-card text-sm [overflow-wrap:anywhere]">
        <div className="px-3.5 py-3">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <MessageSquare className="size-3.5" aria-hidden="true" />提问
            </span>
            {cancelled ? <span className="text-muted-foreground">请求已取消</span> : (
              <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                <Check className="size-3.5" aria-hidden="true" />
                {confirmed ? 'Agent 已确认答案' : '已提交选择'}
              </span>
            )}
          </div>
          <h3 className="whitespace-pre-wrap text-sm font-normal leading-relaxed">{questions[0].question}</h3>
        </div>
        {answer && (
          <div className="border-t border-foreground/5 bg-emerald-500/[0.055] px-3.5 py-2.5">
            <div className="mb-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">回复</div>
            <p className="whitespace-pre-wrap leading-relaxed">{answer}</p>
          </div>
        )}
        {!cancelled && !confirmed && (
          <p className="px-3.5 py-2 text-xs text-muted-foreground">答案已发送，等待 Agent 继续处理。</p>
        )}
      </div>
    );
  }

  const locked = expired;
  const question = questions[page];
  const list = orderedOptions(question);
  const selected = answers.selections[page] ?? [];
  const titles = list.map((option) => optionTitle(option.label));
  const displayTitles = titles.map((title, index) => titles.indexOf(title) !== titles.lastIndexOf(title) ? list[index].label : title);
  const detailOptions = list.filter((option, index) => displayTitles[index] !== option.label || option.description);
  const freeText = (answers.freeText[page] ?? '').trim();
  const canSubmitPage = selected.length > 0 || freeText.length > 0;
  const isLastPage = page === questions.length - 1;

  const submit = async () => {
    if (!canSubmitPage || locked || forbidden || submitting) return;
    const text = composeAnswerText(questions, answers);
    // 启发式卡的 confirmation_id 是本机拼的（heuristic:<eventId>:<idx>），运行时并
    // 没有这张卡；写进房间只会造一个对不上号的关联 id，所以不附结构化字段。
    const answer: ConfirmationAnswerField | undefined = payload.confirmation_id.startsWith('heuristic:')
      ? undefined
      : {
          confirmation_id: payload.confirmation_id,
          ...(payload.reply_format ? { kind: 'ask_user' as const } : {}),
          answer: text,
          tool_name: payload.tool_name,
          responses: questions.map((question, index) => ({
            id: question.id ?? String(index),
            selected: answers.selections[index] ?? [],
            ...(answers.freeText[index]?.trim() ? { custom: answers.freeText[index].trim() } : {}),
          })),
          ...(currentUserId ? { actor: currentUserId } : {}),
        };
    setSubmitting(true);
    setSendFailed(false);
    // `=== true` 而不是只看“没报错”：未登录 / 发送失败 / 调用方不回报结果
    // 都算未写入房间，卡片得留在可重交的状态。
    let delivered = false;
    try {
      delivered = (await Promise.resolve(onAnswer(text, answer))) === true;
    } catch {
      delivered = false;
    }
    setSubmitting(false);
    // hitl.answer 审计（F2.4）：actor/问题/所选答案/耗时。发送失败也记一笔：
    // 用户确实做了这个决定，只是它没能送到房间。
    const requestedAt = requestTimestamp;
    recordHitlAudit({
      action: 'answer',
      confirmationId: payload.confirmation_id,
      toolName: payload.tool_name,
      question: questions[0]?.question,
      answer: text,
      ...(typeof requestedAt === 'number' ? { elapsedMs: Date.now() - requestedAt } : {}),
      actor: currentUserId ?? undefined,
    });
    if (!delivered) {
      setSendFailed(true);
      return;
    }
    // 收件箱互通（F2.3）：任一处处理，另一处同步消失并保留已答复状态。
    const resolve = payload.reply_format
      ? useHitlInboxStore.getState().submitConfirmation
      : useHitlInboxStore.getState().resolveConfirmation;
    resolve(
      payload.confirmation_id,
      currentUserId ?? undefined,
      text
    );
  };

  return (
    <div
      role="group"
      aria-label="干预请求"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className={`my-2 w-full min-w-0 max-w-2xl rounded-xl border border-foreground/10 bg-muted/25 p-2.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary ${
        locked ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start gap-2 px-1 pb-1.5">
        <MessageSquare className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h3 className="min-w-0 flex-1 text-sm font-medium leading-5.5 [overflow-wrap:anywhere]">{question.question}</h3>
        <div className="flex shrink-0 items-center gap-2 text-xs leading-5 text-muted-foreground">
          {questions.length > 1 && <span className="tabular-nums">{page + 1} / {questions.length}</span>}
          {expired ? (
            <Badge variant="outline" className="text-xs gap-1 border-red-500/40 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
              已超时
            </Badge>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-status-waiting/65" />待确认
            </span>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        {payload.tool_name === 'select_team_admin' ? (
          <label className="block space-y-1 text-sm">
            <NativeSelect
              aria-label="Team Admin"
              className="w-full rounded-md border bg-background px-2 py-1.5"
              value={selected[0] ?? ''}
              disabled={locked || forbidden}
              onChange={(event) => toggleOption(page, event.target.value)}
            >
              <option value="" disabled>请选择团队管理员</option>
              {list.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </NativeSelect>
            {list.find((option) => option.id === selected[0])?.description && (
              <span className="block text-xs text-muted-foreground">{list.find((option) => option.id === selected[0])?.description}</span>
            )}
          </label>
        ) : <div className="space-y-0.5" role={question.multi_select ? 'group' : 'radiogroup'} aria-label={question.question}>
          {list.map((option, index) => {
            const checked = selected.includes(option.id);
            return (
              <button
                key={option.id}
                type="button"
                role={question.multi_select ? 'checkbox' : 'radio'}
                aria-label={option.label}
                title={displayTitles[index] !== option.label ? option.label : undefined}
                aria-checked={checked}
                disabled={locked || forbidden}
                onClick={() => toggleOption(page, option.id)}
                className={`flex min-h-9 w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-ring sm:min-h-8 ${
                  checked
                    ? 'bg-muted'
                    : 'hover:bg-muted/60'
                } ${locked || forbidden ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                {/* 单选圆钮 / 多选方钮 */}
                <span
                  className={`mt-[3px] flex size-3.5 shrink-0 items-center justify-center ${question.multi_select ? 'rounded' : 'rounded-full'} border transition-colors ${
                    checked ? 'border-foreground bg-foreground text-background' : 'border-muted-foreground/50'
                  }`}
                  aria-hidden="true"
                >
                  {checked && <Check className="size-3" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-normal leading-5 [overflow-wrap:anywhere]">
                    {displayTitles[index]}
                    {option.recommended && (
                      <span className="ml-1.5 inline-block rounded bg-status-done/10 px-1.5 text-xs font-normal text-status-done">推荐</span>
                    )}
                  </span>
                </span>
                {index < 9 && (
                  <kbd className="hidden size-5 shrink-0 items-center justify-center rounded bg-muted font-sans text-xs text-muted-foreground sm:flex" aria-hidden="true">
                    {index + 1}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>}

        {payload.tool_name !== 'select_team_admin' && detailOptions.length > 0 && (
          <details
            key={`${page}:${selected.join(',')}`}
            open={detailOptions.some((option) => selected.includes(option.id))}
            className="px-1 text-sm leading-5 [overflow-wrap:anywhere]"
          >
            <summary className="w-fit cursor-pointer text-xs leading-5 text-muted-foreground hover:text-foreground">选项说明</summary>
            <ol className="mt-1 space-y-1 rounded-lg bg-muted/40 px-2 py-1.5">
              {detailOptions.map((option) => (
                <li key={option.id}>
                  <p>{list.indexOf(option) + 1}. {option.label}</p>
                  {option.description && <p className="text-muted-foreground">{option.description}</p>}
                </li>
              ))}
            </ol>
          </details>
        )}

        {forbidden ? (
          <p className="text-xs text-muted-foreground">该提问指定由 {payload.requested_of} 答复（管理员可代答）。</p>
        ) : null}

        {expired && (
          <p className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400" role="alert">
            <Clock className="h-3 w-3" aria-hidden="true" />
            超过 {formatInterventionTimeout(timeoutMs)}未答复，此请求已超时。请查看 Agent 的后续消息。
          </p>
        )}

        <div className="flex flex-wrap items-end justify-end gap-2 border-t border-foreground/[0.06] pt-2">
          {payload.tool_name !== 'select_team_admin' && (
            <textarea
              aria-label="自由输入"
              value={answers.freeText[page] ?? ''}
              disabled={locked || forbidden}
              onChange={(e) => setFreeText(page, e.target.value)}
              rows={1}
              className="field-sizing-content min-h-8 max-h-32 min-w-0 flex-[1_1_9rem] resize-none rounded-md bg-muted/50 px-2.5 py-1.5 text-sm leading-5 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
              placeholder={list.length ? '或输入其他回答…' : '输入回答…'}
            />
          )}
          {questions.length > 1 && page > 0 && (
            <Button variant="ghost" size="sm" className="h-8 px-3 text-xs" onClick={() => setPage((p) => p - 1)} disabled={locked}>
              上一题
            </Button>
          )}
          {!isLastPage ? (
            <Button
              size="sm"
              className="h-8 px-4 text-xs"
              onClick={() => setPage((p) => p + 1)}
              disabled={locked}
            >
              下一题
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 px-3 text-xs"
              onClick={submit}
              disabled={locked || forbidden || !canSubmitPage || submitting}
              title={canSubmitPage ? '答案将以一条消息发回房间' : '请先选择选项或输入答复'}
            >
              {submitting ? '提交中…' : '提交选择'}
            </Button>
          )}
        </div>

        {sendFailed && (
          <p className="flex items-center gap-1 text-xs text-status-failed" role="alert">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            答复未写入房间，请重试（发送失败详见房间底部提示）
          </p>
        )}
      </div>
    </div>
  );
}
