'use client';

import { useEffect, useState } from 'react';
import { Shield, Check, X, Ban, AlertTriangle, Clock, Terminal, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { buildApprovalFeedback } from '@/lib/approval-feedback';
import { ApprovalSeverityBadge } from '@/components/dashboard/approval-severity-badge';
import { useMatrixStore } from '@/lib/matrix-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import type { AnswerSendResult, ConfirmationAnswerField } from './confirmation-reply';
import { $t } from '@/lib/i18n';

export interface ConfirmationCardPayload {
  toolName: string;
  triggeredBy?: string;
  parameters?: string;
  approveReply: string;
  rejectReply: string;
  /** #235: runtime risk level (CRITICAL/HIGH/MEDIUM/LOW/INFO), colored by word. */
  severity?: string;
  /** #235: risk details (findings summary lines). */
  riskDetails?: string;
  /** #235: number of rules hit (shown when the runtime provides it). */
  findings?: number;
  /**
   * #235: runtime request ID. Only with it can the buttons be bound exactly to this request
   * (`/approval approve <id>` + `com.agentteams.answer` write-back);
   * when missing, send a context opinion and do not send an ID-less command that would hit the head of the queue.
   */
  requestId?: string;
  runtimeApproval?: boolean;
  structuredReply?: boolean;
  contextId?: string;
  resolutionKey?: string;
  sourceEventId?: string;
  /** #235: cancel command (`/approval cancel <id>`), present only when the runtime provides it. */
  cancelReply?: string;
  /** #235: expiry timestamp (ms); after expiry read-only and marked "timed out". */
  expiresAt?: number;
}

interface ConfirmationCardProps {
  payload: ConfirmationCardPayload;
  onApprove: (_reply: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
  onReject: (_reply: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
  onCancel?: (_reply: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
}

/**
 * Normalizing adapter: parsed block payload → card payload.
 *
 * The text heuristic path (Tool Guard / QwenPaw approval template) produces camelCase fields
 * (`toolName` / `approveReply`); the `org.agentteams.run` v1 structured path uses
 * snake_case fields (`tool_name` / `confirmation_id` / `risk_details`). Both shapes are
 * merged here into the only contract the card recognizes, so rendering no longer guesses separately.
 */
export function toConfirmationCardPayload(payload: Record<string, unknown>): ConfirmationCardPayload {
  const str = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value : undefined;
  const confirmationId = str(payload.confirmation_id) ?? str(payload.requestId);
  return {
    toolName: str(payload.toolName) ?? str(payload.tool_name) ?? $t('components.dashboard.sections.chat.confirmation-card.toConfirmationCardPayload.1'),
    triggeredBy: str(payload.triggeredBy),
    parameters: str(payload.parameters),
    // The v1 structured path has no text command convention; reuse the same defaults as inbox extraction.
    approveReply: str(payload.approveReply) ?? '/approve',
    rejectReply: str(payload.rejectReply) ?? '拒绝',
    severity: str(payload.severity),
    riskDetails: str(payload.riskDetails) ?? str(payload.risk_details),
    findings: typeof payload.findings === 'number' ? payload.findings : undefined,
    requestId: confirmationId,
    ...(payload.runtimeApproval === true ? { runtimeApproval: true } : {}),
    ...(payload.structuredReply === true ? { structuredReply: true, contextId: str(payload.contextId) } : {}),
    cancelReply: str(payload.cancelReply),
    expiresAt: typeof payload.expiresAt === 'number'
      ? payload.expiresAt
      : typeof payload.expires_at === 'number'
        ? payload.expires_at
        : undefined,
  };
}

type Decision = 'approve' | 'reject' | 'cancel';

const DECISION_LABEL: Record<Decision, string> = {
  get approve() { return $t('components.dashboard.sections.chat.confirmation-card.DECISION_LABEL.1'); },
  get reject() { return $t('components.dashboard.sections.chat.confirmation-card.DECISION_LABEL.2'); },
  get cancel() { return $t('components.dashboard.sections.chat.confirmation-card.DECISION_LABEL.3'); },
};

export function ConfirmationCard({ payload, onApprove, onReject, onCancel }: ConfirmationCardProps) {
  const currentUserId = useMatrixStore((s) => s.userId);
  const resolutionKey = payload.resolutionKey ?? payload.requestId;
  const feedbackOnly = !payload.requestId;
  const awaitsReceipt = !feedbackOnly && (payload.runtimeApproval === true || /^\/approval\s/.test(payload.approveReply));
  // With a request ID it interoperates with the inbox: handled elsewhere (or by another client), this card syncs to read-only.
  const resolution = useHitlInboxStore((s) =>
    resolutionKey ? s.resolutions[resolutionKey] : undefined,
  );

  const [decision, setDecision] = useState<Decision | null>(null);
  // Sending / not written to the room: supports honest "clicking is not the same as answered" feedback, retry on failure.
  const [submitting, setSubmitting] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [comment, setComment] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const settled = decision !== null || resolution?.status === 'answered' || resolution?.status === 'submitted';
  const expired = resolution?.status === 'expired'
    || (resolution?.status !== 'answered' && typeof payload.expiresAt === 'number' && now >= payload.expiresAt);

  // Expiry removes the inbox entry too (same basis as InterventionCard), only once.
  useEffect(() => {
    if (awaitsReceipt || !expired || resolution?.status === 'expired' || resolution?.status === 'answered' || !resolutionKey) return;
    useHitlInboxStore.getState().expireConfirmation(resolutionKey, currentUserId ?? undefined);
  }, [awaitsReceipt, expired, resolution, resolutionKey, currentUserId]);

  // Graying out on expiry only needs a minute-level tick, not high frequency.
  useEffect(() => {
    if (typeof payload.expiresAt !== 'number' || resolution?.status === 'answered') return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [payload.expiresAt, resolution?.status]);

  const submit = async (kind: Decision) => {
    const reply = feedbackOnly ? buildApprovalFeedback(payload, kind, comment) : kind === 'approve'
      ? payload.approveReply
      : kind === 'reject'
        ? payload.rejectReply
        : payload.cancelReply;
    if (!reply || submitting || settled || expired || (typeof payload.expiresAt === 'number' && Date.now() >= payload.expiresAt)) return;
    const answer: ConfirmationAnswerField | undefined = payload.requestId
      ? {
        confirmation_id: payload.requestId,
        answer: kind === 'approve' ? 'approved' : kind === 'reject' ? 'rejected' : 'cancelled',
        tool_name: payload.toolName,
        ...(payload.structuredReply ? { kind: 'tool_approval' as const, context_id: payload.contextId } : {}),
        ...(currentUserId ? { actor: currentUserId } : {}),
      }
      : undefined;
    setSubmitting(true);
    setSendFailed(false);
    // `=== true` rather than "no error": not logged in / send failure / caller reporting no result
    // all count as not written to the room, and the card must stay resubmittable.
    let delivered = false;
    try {
      const result = kind === 'approve'
        ? onApprove(reply, answer)
        : kind === 'reject'
          ? onReject(reply, answer)
          : onCancel?.(reply, answer);
      delivered = (await Promise.resolve(result)) === true;
    } catch {
      delivered = false;
    }
    setSubmitting(false);
    if (!delivered) {
      setSendFailed(true);
      return;
    }
    setDecision(kind);
    if (resolutionKey) {
      const settle = awaitsReceipt
        ? useHitlInboxStore.getState().submitConfirmation
        : useHitlInboxStore.getState().resolveConfirmation;
      settle(
        resolutionKey,
        currentUserId ?? undefined,
        reply,
      );
    }
  };

  const settledLabel = expired ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.1')
    : feedbackOnly ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.2')
    : resolution?.status === 'answered' && awaitsReceipt
      ? ({ approved: $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.3'), rejected: $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.4'), cancelled: $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.5') }[resolution.answer ?? ''] ?? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.6'))
    : awaitsReceipt && (decision || resolution?.status === 'submitted')
      ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.7')
    : decision ? DECISION_LABEL[decision]
    : resolution?.status === 'expired'
      ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.8')
      : resolution?.actor
        ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.9', resolution.actor)
        : $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.10');

  let command = payload.parameters;
  let directory: string | undefined;
  try {
    const parameters = JSON.parse(payload.parameters ?? '{}');
    command = typeof parameters.command === 'string' ? parameters.command : payload.parameters;
    directory = typeof parameters.cwd === 'string' ? parameters.cwd : undefined;
  } catch { /* Plain-text tool parameters remain readable. */ }
  const outcome = feedbackOnly ? undefined : resolution?.status === 'answered' && awaitsReceipt
    ? resolution.answer
    : decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'cancel' ? 'cancelled' : undefined;
  const waiting = !feedbackOnly && !expired && settled && (resolution?.status === 'submitted' || (awaitsReceipt && resolution?.status !== 'answered'));
  const Icon = expired ? Clock : feedbackOnly ? Send : waiting ? Loader2 : outcome === 'approved' ? Check : outcome === 'rejected' ? X : Ban;
  const outcomeTone = expired ? 'text-amber-600' : waiting ? 'text-muted-foreground' : outcome === 'approved' ? 'text-emerald-600 dark:text-emerald-400' : outcome === 'rejected' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground';

  const complete = settled || expired;
  const surface = outcome === 'approved' && !waiting && !expired
    ? 'border-emerald-500/25'
    : outcome === 'rejected' && !waiting && !expired ? 'border-red-500/25' : 'border-border';
  const statusSurface = outcome === 'approved' && !waiting && !expired
    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
    : outcome === 'rejected' && !waiting && !expired ? 'bg-red-500/10 text-red-700 dark:text-red-400' : 'bg-muted text-muted-foreground';

  return (
    <section aria-label={$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.11', payload.toolName)} className={`my-2 w-full max-w-2xl overflow-hidden rounded-xl border bg-card shadow-sm ${surface}`}>
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${complete ? statusSurface : 'bg-amber-500/10 text-amber-600'}`}>
          {complete ? <Icon className={`size-4 ${waiting ? 'animate-spin' : ''}`} aria-hidden="true" /> : <Shield className="size-4" aria-hidden="true" />}
        </span>
        <h3 className="min-w-0 flex-1 text-sm font-medium">{payload.toolName} <span className="font-normal text-muted-foreground">{$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.12')}</span></h3>
        {complete
          ? <span role="status" className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${statusSurface}`}>{settledLabel}</span>
          : <ApprovalSeverityBadge severity={payload.severity} />}
      </div>
      <div className="space-y-3 px-4 pb-4 pt-3">
        {command && <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted/60 p-3 font-mono text-xs leading-relaxed">{command}</pre>}
        {directory && <p className="flex items-start gap-2 break-all text-xs text-muted-foreground"><Terminal className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span>{directory}</span></p>}
        {payload.riskDetails && <div className="flex items-start gap-2 rounded-lg bg-muted/35 p-3"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /><p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{payload.riskDetails}</p></div>}
        {payload.triggeredBy && <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.13', payload.triggeredBy)}</p>}
        <details className="text-xs text-muted-foreground"><summary className="cursor-pointer hover:text-foreground">{$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.14')}</summary><div className="mt-2 space-y-2 break-all"><div>{$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.16', payload.requestId ?? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.15'))}</div>{payload.parameters && <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{payload.parameters}</pre>}</div></details>
        {feedbackOnly && !complete && <div className="space-y-2"><p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.17')}</p><Textarea aria-label={$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.18')} placeholder={$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.19')} value={comment} onChange={event => setComment(event.target.value)} disabled={submitting} className="min-h-16 text-sm" /></div>}
        {sendFailed && <p role="alert" className="text-xs text-red-600">{$t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.20')}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/15 px-4 py-3">
        {complete
          ? <p className={`flex items-center gap-1.5 text-xs ${outcomeTone}`}><Icon className={`size-3.5 ${waiting ? 'animate-spin' : ''}`} aria-hidden="true" />{expired ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.21') : feedbackOnly ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.22') : waiting ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.23') : outcome === 'approved' ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.24') : outcome === 'rejected' ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.25') : $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.26')}</p>
          : <><span className="text-xs text-muted-foreground">{feedbackOnly ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.27') : $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.28')}</span><div className="flex flex-wrap items-center gap-3">
            {payload.cancelReply && onCancel && <Button size="sm" variant="ghost" disabled={submitting} onClick={() => void submit('cancel')}>{feedbackOnly ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.29') : $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.30')}</Button>}
            <Button size="sm" variant="outline" className="min-w-24" disabled={submitting} onClick={() => void submit('reject')}><X className="mr-1.5 size-3.5" />{feedbackOnly ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.31') : $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.32')}</Button>
            <Button size="sm" className="min-w-24" disabled={submitting} onClick={() => void submit('approve')}><Check className="mr-1.5 size-3.5" />{submitting ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.33') : feedbackOnly ? $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.34') : $t('components.dashboard.sections.chat.confirmation-card.ConfirmationCard.35')}</Button>
          </div></>}
      </div>
    </section>
  );
}
