'use client';

import { useEffect, useState } from 'react';
import { Shield, Check, X, Ban, AlertTriangle, Clock, Terminal, Loader2, Send, GitBranch, GitPullRequest, GitCommitHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { apiUrl } from '@/lib/api-base';
import { buildApprovalFeedback } from '@/lib/approval-feedback';
import { ApprovalSeverityBadge } from '@/components/dashboard/approval-severity-badge';
import { useMatrixStore } from '@/lib/matrix-store';
import { useHitlInboxStore, type HitlResolution } from '@/lib/hitl-inbox';
import type { AnswerSendResult, ConfirmationAnswerField } from './confirmation-reply';
import { GitHubMark } from './github-mark';

export interface ConfirmationCardPayload {
  toolName: string;
  triggeredBy?: string;
  parameters?: string;
  approveReply: string;
  rejectReply: string;
  /** #235：运行时风险等级（CRITICAL/HIGH/MEDIUM/LOW/INFO），按词归色展示。 */
  severity?: string;
  /** #235：风险明细（findings 摘要行）。 */
  riskDetails?: string;
  /** #235：命中规则数（运行时提供时展示）。 */
  findings?: number;
  /**
   * #235：运行时请求 ID。有它才能把按钮精确绑定到本次请求
   * （`/approval approve <id>` + `com.agentteams.answer` 回写）；
   * 缺失时发送上下文意见，不发送会命中队首的无 ID 命令。
   */
  requestId?: string;
  runtimeApproval?: boolean;
  reviewTaskId?: string;
  reviewRecipients?: string[];
  structuredReply?: boolean;
  contextId?: string;
  resolutionKey?: string;
  sourceEventId?: string;
  /** #235：取消命令（`/approval cancel <id>`），运行时提供时才出现。 */
  cancelReply?: string;
  /** #235：过期时间戳（毫秒）；过期后只读并标「已超时」。 */
  expiresAt?: number;
}

interface ConfirmationCardProps {
  // Only trusted UI callers can supply this action. A chat payload cannot
  // enable persistent authorization or choose its transport.
  onAlways?: () => Promise<boolean>;
  receipt?: HitlResolution;
  payload: ConfirmationCardPayload;
  onApprove: (_reply: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
  onReject: (_reply: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
  onCancel?: (_reply: string, _answer?: ConfirmationAnswerField) => AnswerSendResult;
}

/**
 * 解析块 payload → 卡片 payload 的归一适配。
 *
 * 文本启发式路径（Tool Guard / QwenPaw 审批模板）产出驼峰字段
 * （`toolName` / `approveReply`）；`org.agentteams.run` v1 结构化路径是
 * 蛇形字段（`tool_name` / `confirmation_id` / `risk_details`）。两种形状在
 * 这里合成卡片唯一认得的契约，渲染侧不再各自猜测。
 */
export function toConfirmationCardPayload(payload: Record<string, unknown>): ConfirmationCardPayload {
  const str = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value : undefined;
  const confirmationId = str(payload.confirmation_id) ?? str(payload.requestId);
  return {
    toolName: str(payload.toolName) ?? str(payload.tool_name) ?? '未知工具',
    triggeredBy: str(payload.triggeredBy),
    parameters: str(payload.parameters),
    // v1 结构化路径没有文本命令约定，沿用收件箱抽取的同一套缺省。
    approveReply: str(payload.approveReply) ?? '/approve',
    rejectReply: str(payload.rejectReply) ?? '拒绝',
    severity: str(payload.severity),
    riskDetails: str(payload.riskDetails) ?? str(payload.risk_details),
    findings: typeof payload.findings === 'number' ? payload.findings : undefined,
    requestId: confirmationId,
    ...(payload.runtimeApproval === true ? { runtimeApproval: true } : {}),
    ...(payload.runtimeApproval === true && str(payload.reviewTaskId)
      ? {
        reviewTaskId: str(payload.reviewTaskId),
        contextId: str(payload.contextId),
        reviewRecipients: Array.isArray(payload.reviewRecipients)
          ? payload.reviewRecipients.filter((id): id is string => typeof id === 'string') : [],
      } : {}),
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
  approve: '已批准',
  reject: '已拒绝',
  cancel: '已取消',
};

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function mcpSummary(parameters: Record<string, unknown>) {
  const meta = (parameters._meta ?? parameters) as Record<string, unknown>;
  const description = text(meta.tool_description);
  const server = text(parameters.serverName);
  const message = text(parameters.message);
  const tool = text(meta.tool_name) || message.match(/\brun tool "([^"]+)"/)?.[1];
  const source = [server, tool].filter(Boolean).join(' · ');
  const args = meta.tool_params && typeof meta.tool_params === 'object' && !Array.isArray(meta.tool_params)
    ? meta.tool_params as Record<string, unknown> : undefined;
  if (!description && !message && !args) return;

  const owner = text(args?.owner);
  const repo = text(args?.repo);
  const branch = text(args?.branch);
  if (args && owner && repo && /\bgithub\b/i.test(`${server} ${description}`)) {
    const fields: [string, string][] = [['仓库', `${owner}/${repo}`]];
    if (tool === 'create_branch' && branch) {
      fields.push(['来源分支', text(args.from_branch)], ['新分支', branch]);
      return { title: '创建 GitHub 分支', Icon: GitBranch, source, description, fields };
    }
    if (tool === 'push_files' && branch && Array.isArray(args.files)) {
      const paths = args.files.map(file => text(file?.path)).filter(Boolean);
      fields.push(['分支', branch], ['提交说明', text(args.message)], ['文件', paths.join('\n')]);
      return { title: '推送文件到 GitHub', Icon: GitCommitHorizontal, source, description, fields };
    }
    if (tool === 'create_pull_request' && text(args.head) && text(args.base)) {
      const title = args.draft === true ? '创建 GitHub 草稿 PR' : '创建 GitHub PR';
      fields.push(['标题', text(args.title)], ['来源分支', text(args.head)], ['目标分支', text(args.base)]);
      return { title, Icon: GitPullRequest, source, description, fields };
    }
  }
  const fields = Object.entries(args ?? {}).map(([key, value]) =>
    [key, typeof value === 'string' ? value : JSON.stringify(value)] as const);
  return { title: description || message || 'MCP 工具调用', Icon: Shield, source, description: '', fields };
}

export function ConfirmationCard({ payload, receipt, onApprove, onReject, onCancel, onAlways }: ConfirmationCardProps) {
  const currentUserId = useMatrixStore((s) => s.userId);
  const chatToken = useMatrixStore((s) => s.accessToken);
  const resolutionKey = payload.resolutionKey ?? payload.requestId;
  const feedbackOnly = !payload.requestId;
  const awaitsReceipt = !feedbackOnly && (payload.runtimeApproval === true || /^\/approval\s/.test(payload.approveReply));
  // 带请求 ID 时与收件箱互通：别处（或别的客户端）处理掉，本卡同步只读。
  const resolution = useHitlInboxStore((s) =>
    receipt ?? (resolutionKey ? s.resolutions[resolutionKey] : undefined),
  );

  const [decision, setDecision] = useState<Decision | null>(null);
  // 发送中 / 未写入房间：撑起「点了不等于已答复」的诚实反馈，失败可重试。
  const [submitting, setSubmitting] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [comment, setComment] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const settled = decision !== null || resolution?.status === 'answered' || resolution?.status === 'submitted';
  const expired = resolution?.status === 'expired'
    || (resolution?.status !== 'answered' && typeof payload.expiresAt === 'number' && now >= payload.expiresAt);

  // 过期把收件箱条目一起收掉（与 InterventionCard 同一口径），只做一次。
  useEffect(() => {
    if (onAlways || awaitsReceipt || !expired || resolution?.status === 'expired' || resolution?.status === 'answered' || !resolutionKey) return;
    useHitlInboxStore.getState().expireConfirmation(resolutionKey, currentUserId ?? undefined);
  }, [onAlways, awaitsReceipt, expired, resolution, resolutionKey, currentUserId]);

  // 过期置灰只需要分钟级节拍，不做高频 tick。
  useEffect(() => {
    if (typeof payload.expiresAt !== 'number' || resolution?.status === 'answered') return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [payload.expiresAt, resolution?.status]);

  const submit = async (kind: Decision, remember = false) => {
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
    setReviewError('');
    // `=== true` 而不是「没报错」：未登录 / 发送失败 / 调用方不回报结果
    // 都算未写入房间，卡片必须留在可重交状态。
    let delivered = false;
    try {
      if (remember && onAlways) {
        delivered = await onAlways();
      } else if (payload.reviewTaskId || payload.requestId?.startsWith('task-review-v1:')) {
        const task = payload.reviewTaskId;
        if (task && /^[\w.-]+$/.test(task) && !['.', '..'].includes(task) && payload.requestId?.startsWith('task-review-v1:')
          && payload.contextId && payload.sourceEventId && kind !== 'cancel') {
          const result = await fetch(apiUrl(`/api/agentteams/tasks/${encodeURIComponent(task)}/review-decision`), {
            method: 'POST', redirect: 'error',
            headers: { 'Content-Type': 'application/json', ...(chatToken ? { Authorization: `Bearer ${chatToken}` } : {}) },
            body: JSON.stringify({
              submissionId: payload.contextId, requestId: payload.requestId, eventId: payload.sourceEventId,
              decision: kind === 'approve' ? 'approved' : 'rejected',
            }),
          });
          if (result.status === 403) setReviewError('当前账号无权审批，请核对登录账号和本队当前角色。');
          if (result.status === 409) setReviewError('已有决定或提交已失效，请刷新任务查看最新结果。');
          delivered = result.ok && (await result.json()).status === 'submitted';
        }
      } else {
        const result = kind === 'approve'
          ? onApprove(reply, answer)
          : kind === 'reject'
            ? onReject(reply, answer)
            : onCancel?.(reply, answer);
        delivered = (await Promise.resolve(result)) === true;
      }
    } catch {
      delivered = false;
    }
    setSubmitting(false);
    if (!delivered) {
      setSendFailed(true);
      return;
    }
    setDecision(kind);
    if (resolutionKey && !onAlways) {
      const settle = awaitsReceipt && !payload.reviewTaskId
        ? useHitlInboxStore.getState().submitConfirmation
        : useHitlInboxStore.getState().resolveConfirmation;
      settle(
        resolutionKey,
        currentUserId ?? undefined,
        payload.reviewTaskId ? (kind === 'approve' ? 'approved' : 'rejected') : reply,
      );
    }
  };

  const settledLabel = expired ? '已超时'
    : feedbackOnly ? '审批意见已发送'
    : resolution?.status === 'answered' && awaitsReceipt
      ? ({ approved: '已批准', rejected: '已拒绝', cancelled: '已取消' }[resolution.answer ?? ''] ?? '已处理')
    : awaitsReceipt && (decision || resolution?.status === 'submitted')
      ? '已提交，等待运行时确认'
    : decision ? DECISION_LABEL[decision]
    : resolution?.status === 'expired'
      ? '已超时'
      : resolution?.actor
        ? `已处理 - ${resolution.actor}`
        : '已处理';

  let command = payload.parameters;
  let directory: string | undefined;
  let mcp: ReturnType<typeof mcpSummary>;
  try {
    const parameters = JSON.parse(payload.parameters ?? '{}');
    if (payload.toolName === 'mcp') mcp = mcpSummary(parameters);
    command = typeof parameters.command === 'string' ? parameters.command : payload.parameters;
    directory = typeof parameters.cwd === 'string' ? parameters.cwd : undefined;
  } catch { /* Plain-text tool parameters remain readable. */ }
  const outcome = feedbackOnly ? undefined : resolution?.status === 'answered' && awaitsReceipt
    ? resolution.answer
    : decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'cancel' ? 'cancelled' : undefined;
  const waiting = !feedbackOnly && !expired && settled && (resolution?.status === 'submitted' || (awaitsReceipt && resolution?.status !== 'answered'));
  const Icon = expired ? Clock : feedbackOnly ? Send : waiting ? Loader2 : outcome === 'approved' ? Check : outcome === 'rejected' ? X : Ban;

  const complete = settled || expired;
  const review = Boolean(payload.reviewTaskId);
  const summary = review && payload.riskDetails?.match(/^是否批准「(.+)」这份提交？([\s\S]+)$/);
  const impact = summary ? summary[2] : payload.riskDetails;
  const ActionIcon = mcp?.Icon ?? Shield;
  const statusSurface = outcome === 'approved' && !waiting && !expired
    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
    : outcome === 'rejected' && !waiting && !expired ? 'bg-red-500/10 text-red-700 dark:text-red-400' : 'bg-muted text-muted-foreground';

  return (
    <section aria-label={`操作审批：${mcp?.title ?? payload.toolName}`} className="my-1 w-full max-w-2xl overflow-hidden rounded-xl border border-border/60 bg-card">
      <div className="flex flex-wrap items-center gap-2 px-3.5 pt-3">
        <ActionIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h3 className={`min-w-0 flex-1 text-sm [overflow-wrap:anywhere] ${review ? 'font-normal' : 'font-medium'}`}>{review ? payload.toolName : mcp?.title ?? <>{payload.toolName} <span className="font-normal text-muted-foreground">· 操作审批</span></>}</h3>
        {complete
          ? <span role="status" className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${statusSurface}`}><Icon className={`size-3.5 ${waiting ? 'animate-spin' : ''}`} aria-hidden="true" />{settledLabel}</span>
          : <>{(review || mcp) && <span className="text-xs text-amber-700 dark:text-amber-400">待审批</span>}<ApprovalSeverityBadge severity={payload.severity} /></>}
      </div>
      <div className="space-y-2 px-3.5 pb-2.5 pt-2">
        {review && <div className="space-y-1 break-all text-xs leading-5 text-muted-foreground">
          {!!payload.reviewRecipients?.length && <p>发卡时可审批人 {payload.reviewRecipients.join('、')}（以当前权限为准）</p>}
          <p>协调用户在本队团队房间发起的任务，由仍具资格的发起人或本队现任管理员审批。首个成功提交的决定生效，另一方不能覆盖。</p>
        </div>}
        {review ? (summary && <p className="text-sm leading-6 [overflow-wrap:anywhere]">{summary[1]}</p>) : mcp ? <>
          {mcp.description && !complete && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{mcp.description}</p>}
          <dl className="grid grid-cols-[fit-content(35%)_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs leading-5 [overflow-wrap:anywhere]">
            {mcp.fields.map(([label, value]) => value && (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="max-h-24 overflow-auto whitespace-pre-wrap font-mono">
                  {mcp.Icon === GitBranch && label === '仓库' && <GitHubMark />}{value}
                </dd>
              </div>
            ))}
          </dl>
          {!complete && mcp.source && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{mcp.source}</p>}
        </> : command && <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted/60 p-3 font-mono text-xs leading-relaxed">{command}</pre>}
        {directory && <p className="flex items-start gap-2 break-all text-xs text-muted-foreground"><Terminal className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span>{directory}</span></p>}
        {impact && <div className={review ? "flex items-start gap-2" : "flex items-start gap-2 rounded-lg bg-muted/35 p-3"}><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /><p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{impact}</p></div>}
        {payload.triggeredBy && <p className="text-xs text-muted-foreground">触发来源：{payload.triggeredBy}</p>}
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer hover:text-foreground">{review ? '提交详情' : '请求详情'}</summary>
          <div className="mt-2 space-y-2 [overflow-wrap:anywhere]">
            {complete && mcp?.description && <p>{mcp.description}</p>}
            {complete && mcp?.source && <p>{mcp.source}</p>}
            <div>请求 ID：{payload.requestId ?? '未提供'}</div>
            {payload.parameters && <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{payload.parameters}</pre>}
          </div>
        </details>
        {feedbackOnly && !complete && <div className="space-y-2"><p className="text-xs text-muted-foreground">审批意见将连同原请求内容发送给 Agent。</p><Textarea aria-label="补充审批意见（可选）" placeholder="补充审批意见（可选）" value={comment} onChange={event => setComment(event.target.value)} disabled={submitting} className="min-h-16 text-sm" /></div>}
        {sendFailed && <p role="alert" className="text-xs text-red-600">{reviewError || '发送失败，请重试'}</p>}
      </div>
      {!complete && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-3.5 py-2">
          <span className="text-xs text-muted-foreground">{onAlways ? '长期授权覆盖此域名的全部路径' : feedbackOnly ? '意见仅针对当前操作' : review ? '仅对本次提交生效' : '授权仅对本次操作生效'}</span>
          <div className="flex flex-wrap items-center gap-2">
            {payload.cancelReply && onCancel && <Button size="sm" variant="ghost" disabled={submitting} onClick={() => void submit('cancel')}>{feedbackOnly ? '取消并发送' : '取消'}</Button>}
            <Button size="sm" variant="outline" className={review ? 'min-w-24 font-normal' : 'min-w-24'} disabled={submitting} onClick={() => void submit('reject')}><X className="mr-1.5 size-3.5" />{feedbackOnly ? '拒绝并发送' : review ? '拒绝交付' : '拒绝本次'}</Button>
            {onAlways && <Button size="sm" variant="outline" disabled={submitting} onClick={() => void submit('approve', true)}>始终允许此域名</Button>}
            <Button size="sm" className={review ? 'min-w-24 font-normal' : 'min-w-24'} disabled={submitting} onClick={() => void submit('approve')}><Check className="mr-1.5 size-3.5" />{submitting ? '提交中…' : feedbackOnly ? '同意并发送' : review ? '批准交付' : onAlways ? '仅允许本次' : '批准本次'}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
