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
import { $t } from '@/lib/i18n';

interface InterventionCardProps {
  sourceRoomId?: string;
  payload: RuntimeConfirmationBlock['payload'];
  /**
   * Write-back channel (plan v3 C-3): the body is still one room message, which also carries
   * `com.agentteams.answer` (confirmation_id + answer + actor), no longer natural language only.
   * Heuristic cards have locally fabricated ids, so the field is not sent.
   * Return value = whether this answer actually entered the room; if not, it must not be shown as answered.
   */
  onAnswer: (_text: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
}

interface AnswerState {
  /** Selected option ids per question (one value for single choice, array for multiple). */
  selections: Record<number, string[]>;
  /** Free input (mutually exclusive with options). */
  freeText: Record<number, string>;
}

/** Block payload -> question list (single-question form wrapped as a one-element array). */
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

/** Initial answers: the recommended option (at most one per question) is selected by default (PRD F2.1). */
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

/** Compress the answer set into one natural-language message (degraded write-back form, PRD F2.1 degraded path). */
export function composeAnswerText(
  questions: RuntimeConfirmationQuestion[],
  answers: AnswerState
): string {
  const lines = questions.map((q, i) => {
    const picked = (answers.selections[i] ?? [])
      .map((id) => q.options?.find((o) => o.id === id)?.label ?? id)
      .join($t('components.dashboard.sections.chat.intervention-card.composeAnswerText.1'));
    const free = (answers.freeText[i] ?? '').trim();
    const answer = [picked, free].filter(Boolean).join($t('components.dashboard.sections.chat.intervention-card.composeAnswerText.2')) || $t('components.dashboard.sections.chat.intervention-card.composeAnswerText.3');
    return $t('components.dashboard.sections.chat.intervention-card.composeAnswerText.4', i + 1, answer);
  });
  return `【干预答复】\n${lines.join('\n')}`;
}

/** Number shortcut targets: display order with the recommended option first (1-9 follow display order). */
function orderedOptions(question: RuntimeConfirmationQuestion) {
  const options = question.options ?? [];
  return [...options].sort((a, b) => Number(b.recommended ?? false) - Number(a.recommended ?? false));
}

/** Compact display only; the original label remains the answer and full detail. */
function optionTitle(label: string) {
  if (label.length <= 36) return label;
  const lead = label.split(/[：:。；;\n]/, 1)[0].trim();
  return lead.length >= 2 && lead.length <= 24 ? lead : `${label.slice(0, 36)}…`;
}

/**
 * Option-style intervention card (PRD F2.1, M2 degraded path).
 *
 * Until the upstream `org.agentteams.run` v2 answer contract is ready, submitting turns the answers into a
 * natural-language message sent back to the room (reusing the tool confirmation send channel), and the card
 * permanently shows a capability badge "not written back to runtime state" (PRD §7.4 visible degradation).
 *
 * Interaction spec: recommended option first + selected by default; number shortcuts 1-9 (display order); free input
 * exclusive with options; multiple questions paginated one at a time, submit on the last page; after submit the card is read-only and shows submitter
 * and time; on timeout (expires_at or configurable wait window, default 30 minutes) greyed out, answering disabled, escalation notification.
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
  // Sending / not written to room: together they back C-3's honest feedback, avoiding "clicked means answered".
  const [submitting, setSubmitting] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const submitted = useMemo(() => resolution?.status === 'answered' || resolution?.status === 'submitted'
    ? { by: resolution.actor ?? '', at: resolution.timestamp }
    : null, [resolution]);
  const [now, setNow] = useState(() => Date.now());
  // Mount time (lazy useState init; render only reads the snapshot, per refs rules).
  const [mountedAt] = useState(() => Date.now());
  const expiredNotifiedRef = useRef(false);
  // The wait window is a user-adjustable preference (C-4): reads the same value as inbox folding and countdown.
  const timeoutMs = useInterventionTimeoutMs();

  // Timeout check (F2.2): block-level expires_at first; otherwise count from the shared request time,
  // falling back to card mount time only when there is no inbox entry.
  const expiresAt =
    effectiveExpiry(payload.expires_at) ?? (requestTimestamp ?? mountedAt) + timeoutMs;
  const expired = resolution?.status === 'expired' || (resolution?.status !== 'answered' && now >= expiresAt);

  // ── Interaction actions (declared before the effects that reference them) ──

  // Permission gate (PRD F2.1): with requested_of only the requested person / admin may submit;
  // default keeps current semantics (any room member may answer).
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
      // Free input and options are exclusive (PRD F2.1): choosing an option clears that question's free input.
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
      // Typing clears that question's options (exclusive).
      selections: text.trim() ? { ...prev.selections, [questionIndex]: [] } : prev.selections,
    }));
  };

  // 15s tick: matches the global polling rhythm, drives timeout greying without high-frequency ticks.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // Timeout escalation: notify only once (admin-perspective event; admin identity is determined user-side,
  // observers/collaborators also receive a visible notification, shown by the notification center's existing priority).
  // Also record a hitl.expire audit entry (F2.4: actor/task/duration).
  useEffect(() => {
    if (!expired || expiredNotifiedRef.current) return;
    expiredNotifiedRef.current = true;
    if (resolution?.status === 'expired') return;
    if (!payload.reply_format) useHitlInboxStore.getState().expireConfirmation(payload.confirmation_id, currentUserId ?? undefined);
    // Room location: this card only mounts in the message stream of the open room (unmounts on room switch), so
    // activeRoomId is the room that raised this intervention; clicking the notification can go straight back.
    const timeoutRoomId = sourceRoomId ?? useRoomMetaStore.getState().activeRoomId;
    addNotification({
      type: 'warning',
      title: $t('components.dashboard.sections.chat.intervention-card.InterventionCard.1'),
      message: $t('components.dashboard.sections.chat.intervention-card.InterventionCard.2', questions[page]?.question ?? payload.tool_name, formatInterventionTimeout(timeoutMs)),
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

  // Number shortcuts 1-9 (yield to text entry when free input is focused).
  // Bound to the card root rather than window: with several intervention cards visible, keys act only on
  // the focused card, so one key press does not change all cards.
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
    return (
      <div role="status" className="my-2 w-full max-w-2xl rounded-xl border bg-card px-4 py-3 text-sm">
        <h3 className="mb-2 text-sm font-medium">{questions[0].question}</h3>
        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {resolution?.answer === 'cancelled' ? $t('components.dashboard.sections.chat.intervention-card.InterventionCard.3') : payload.reply_format && resolution?.status === 'answered' ? $t('components.dashboard.sections.chat.intervention-card.InterventionCard.4') : $t('components.dashboard.sections.chat.intervention-card.InterventionCard.5')}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {resolution?.answer?.replace(/^【干预答复】\s*/, '').replace(/A\d+：/g, '').replace(/\n/g, $t('components.dashboard.sections.chat.intervention-card.InterventionCard.6'))}
        </p>
        {/* Visible degradation (plan v3 C-3): the answer goes into the room, and the runtime still has no acknowledgment channel,
            so "answered" does not mean "the task continued per the choice": this must be written on the card. */}
        <p className="mt-2 text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.7')}</p>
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
    // Heuristic cards' confirmation_id is assembled locally (heuristic:<eventId>:<idx>); the runtime has
    // no such card; writing it to the room would only create an unmatched correlation id, so no structured field is attached.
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
    // `=== true` rather than just "no error": not logged in / send failed / caller reports no result
    // all count as not written to the room, and the card must stay resubmittable.
    let delivered = false;
    try {
      delivered = (await Promise.resolve(onAnswer(text, answer))) === true;
    } catch {
      delivered = false;
    }
    setSubmitting(false);
    // hitl.answer audit (F2.4): actor/question/chosen answer/duration. Record send failures too:
    // the user did make the decision, it just did not reach the room.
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
    // Inbox interop (F2.3): handled in either place, the other disappears in sync and keeps the answered state.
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
    // Codex style (interactive option card · 2026-10 feedback): large white rounded card + generous whitespace +
    // number key hints + bottom free input and dark submit button; interaction logic (recommended preselect/
    // shortcuts/exclusivity/pagination/permission/timeout/audit) unchanged.
    <div
      role="group"
      aria-label={$t('components.dashboard.sections.chat.intervention-card.InterventionCard.8')}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className={`my-2 w-full max-w-2xl overflow-hidden rounded-xl border bg-card shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary ${
        locked ? 'opacity-60' : ''
      }`}
    >
      <p className="flex items-center gap-2 px-4 pt-4 text-xs text-muted-foreground"><MessageSquare className="size-3.5" aria-hidden="true" />{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.9')}</p>
      <div className="px-4 pt-2 pb-3 flex items-start justify-between gap-3">
        <h3 className="text-sm font-normal leading-6">{question.question}</h3>
        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          {expired && (
            <Badge variant="outline" className="text-xs gap-1 border-red-500/40 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
              {$t('components.dashboard.sections.chat.intervention-card.InterventionCard.10')}
            </Badge>
          )}
        </div>
      </div>

      <div className="px-4 pb-4 space-y-3">
        {payload.tool_name === 'select_team_admin' ? (
          <label className="block space-y-3 text-sm">
            <span>{question.question}</span>
            <NativeSelect
              aria-label={$t('components.dashboard.sections.chat.intervention-card.InterventionCard.28')}
              className="w-full rounded-md border bg-background p-3"
              value={selected[0] ?? ''}
              disabled={locked || forbidden}
              onChange={(event) => toggleOption(page, event.target.value)}
            >
              <option value="" disabled>{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.11')}</option>
              {list.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </NativeSelect>
            {list.find((option) => option.id === selected[0])?.description && (
              <span className="block text-xs text-muted-foreground">{list.find((option) => option.id === selected[0])?.description}</span>
            )}
          </label>
        ) : <div className="space-y-3" role={question.multi_select ? 'group' : 'radiogroup'} aria-label={question.question}>
          {list.map((option, index) => {
            const checked = selected.includes(option.id);
            return (
              <button
                key={option.id}
                type="button"
                role={question.multi_select ? 'checkbox' : 'radio'}
                aria-label={option.label}
                aria-checked={checked}
                disabled={locked || forbidden}
                onClick={() => toggleOption(page, option.id)}
                className={`w-full flex items-center gap-3 rounded-lg border p-3 text-left transition-colors ${
                  checked
                    ? 'border-foreground/60 bg-muted/70'
                    : 'border-border hover:border-foreground/30 hover:bg-accent/40'
                } ${locked || forbidden ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                {/* Single-choice radio / multi-choice checkbox */}
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center ${question.multi_select ? 'rounded' : 'rounded-full'} border transition-colors ${
                    checked ? 'border-foreground bg-foreground text-background' : 'border-zinc-300 dark:border-zinc-600'
                  }`}
                  aria-hidden="true"
                >
                  {checked && <Check className="size-3" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-normal leading-6">
                    {displayTitles[index]}
                    {option.recommended && (
                      <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.12')}</span>
                    )}
                  </span>
                </span>
                {/* Number shortcut hint (right-side square, same as Codex) */}
                <span
                  className="hidden sm:flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border text-xs text-muted-foreground"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
              </button>
            );
          })}
        </div>}

        {payload.tool_name !== 'select_team_admin' && detailOptions.length > 0 && (
          <details
            key={`${page}:${selected.join(',')}`}
            open={detailOptions.some((option) => selected.includes(option.id))}
            className="rounded-lg bg-muted/40 px-3 py-2 text-sm"
          >
            <summary className="cursor-pointer text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.13')}</summary>
            <ol className="mt-3 space-y-3 text-sm font-normal leading-6">
              {detailOptions.map((option) => (
                <li key={option.id}>
                  <p>{list.indexOf(option) + 1}. {option.label}</p>
                  {option.description && <p className="text-muted-foreground">{option.description}</p>}
                </li>
              ))}
            </ol>
          </details>
        )}

        {payload.tool_name !== 'select_team_admin' && <div className="space-y-3 border-t border-border/60 pt-3">
          <label className="block text-xs font-normal" htmlFor={`intervention-free-${payload.confirmation_id}`}>{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.14')}</label>
          <textarea
            id={`intervention-free-${payload.confirmation_id}`}
            aria-label={$t('components.dashboard.sections.chat.intervention-card.InterventionCard.15')}
            value={answers.freeText[page] ?? ''}
            disabled={locked || forbidden}
            onChange={(e) => setFreeText(page, e.target.value)}
            rows={2}
            className="block w-full rounded-lg border border-border/60 bg-background p-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60 resize-none"
            placeholder={$t('components.dashboard.sections.chat.intervention-card.InterventionCard.16')}
          />
        </div>}

        {forbidden ? (
          <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.17')}{payload.requested_of}{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.18')}</p>
        ) : null}

        {expired && (
          <p className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400" role="alert">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {$t('components.dashboard.sections.chat.intervention-card.InterventionCard.19', formatInterventionTimeout(timeoutMs))}
          </p>
        )}

        <div className="flex items-center gap-3">
          {/* Bottom left: page indicator ("1 / 1", same as Codex) */}
          <span className="text-xs text-muted-foreground tabular-nums">
            {page + 1} / {questions.length}
          </span>
          <span className="flex-1" aria-hidden="true" />
          {questions.length > 1 && page > 0 && (
            <Button variant="ghost" size="sm" className="h-8 px-3 text-xs" onClick={() => setPage((p) => p - 1)} disabled={locked}>
              {$t('components.dashboard.sections.chat.intervention-card.InterventionCard.20')}
            </Button>
          )}
          {!isLastPage ? (
            <Button
              size="sm"
              className="h-8 px-4 text-xs"
              onClick={() => setPage((p) => p + 1)}
              disabled={locked}
            >
              {$t('components.dashboard.sections.chat.intervention-card.InterventionCard.21')}
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 px-4 text-xs bg-zinc-900 text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
              onClick={submit}
              disabled={locked || forbidden || !canSubmitPage || submitting}
              title={canSubmitPage ? $t('components.dashboard.sections.chat.intervention-card.InterventionCard.22') : $t('components.dashboard.sections.chat.intervention-card.InterventionCard.23')}
            >
              {submitting ? $t('components.dashboard.sections.chat.intervention-card.InterventionCard.24') : $t('components.dashboard.sections.chat.intervention-card.InterventionCard.25')}
            </Button>
          )}
        </div>

        {/* Capability badge (§7.4 visible degradation): degradation note tucked into footer small print to keep the card clean */}
        {sendFailed && (
          <p className="flex items-center gap-1 text-xs text-status-failed" role="alert">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            {$t('components.dashboard.sections.chat.intervention-card.InterventionCard.26')}
          </p>
        )}
        <p className="text-xs text-muted-foreground/70">{$t('components.dashboard.sections.chat.intervention-card.InterventionCard.27')}</p>
      </div>
    </div>
  );
}
