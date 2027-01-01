/** Matrix transport contract shared by the six Harness adapters. */
export const RUNTIME_APPROVAL_KEY = 'org.agentteams.approval';
export interface RuntimeApproval {
  version: 1;
  runtime: string;
  request_id: string;
  context_id?: string;
  reply_format?: 'com.agentteams.answer' | 'task_review';
  task_id?: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired';
  tool_name?: string;
  parameters?: string;
  severity?: string;
  risk_details?: string;
  expires_at?: number;
}

export function parseRuntimeApproval(value: unknown): RuntimeApproval | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const data = value as RuntimeApproval;
  if (data.version !== 1 || typeof data.runtime !== 'string' || !data.runtime
    || (data.runtime !== 'task' && data.reply_format !== 'com.agentteams.answer' && !['openclaw', 'qwenpaw', 'hermes', 'deepseek-harness', 'openhuman', 'codex'].includes(data.runtime))
    || typeof data.request_id !== 'string' || !/^[\w.:-]+$/.test(data.request_id)
    || !['pending', 'approved', 'rejected', 'cancelled', 'expired'].includes(data.status)) return;
  if (data.status === 'pending' && (typeof data.tool_name !== 'string' || !data.tool_name)) return;
  if (data.runtime === 'task') {
    if (data.reply_format !== 'task_review' || !data.request_id.startsWith('task-review-v1:')
      || typeof data.task_id !== 'string' || !/^[\w.-]+$/.test(data.task_id) || ['.', '..'].includes(data.task_id)
      || typeof data.context_id !== 'string' || !/^[\w.-]+$/.test(data.context_id)) return;
    return data;
  }
  if (data.request_id.startsWith('task-review-v1:') || data.reply_format === 'task_review') return;
  if (data.reply_format === 'com.agentteams.answer') {
    if (typeof data.context_id !== 'string' || !/^[\w.:-]+$/.test(data.context_id)) return;
    return data;
  }
  if (data.runtime === 'codex' && (typeof data.context_id !== 'string' || !/^[\w.:-]+$/.test(data.context_id))) return;
  if (['hermes', 'deepseek-harness', 'openhuman'].includes(data.runtime)
    && (typeof data.context_id !== 'string' || !/^[\w.-]+$/.test(data.context_id))) return;
  return data;
}

// Card recipients are a snapshot for display. Controller checks eligibility at decision time.
export function reviewRecipients(mentions: unknown): string[] {
  const ids = (mentions as { user_ids?: unknown } | undefined)?.user_ids;
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && /^@[^:\s]+:\S+$/.test(id)))];
}

export function runtimeApprovalPayload(data: RuntimeApproval, mentions?: unknown): Record<string, unknown> {
  const id = data.request_id;
  const replies = data.runtime === 'task'
    ? ['approved', 'rejected']
    : data.reply_format === 'com.agentteams.answer'
    ? [`批准请求 ${id}`, `拒绝请求 ${id}`]
    : data.runtime === 'codex'
    ? [`/approve ${id} ${data.context_id}`, `/reject ${id} ${data.context_id}`]
    : data.runtime === 'openclaw'
      ? [`/approve ${id} allow-once`, `/approve ${id} deny`]
      : data.runtime === 'qwenpaw'
        ? [`/approval approve ${id}`, `/approval deny ${id}`]
        : [`/agentteams-approval approve ${id} ${data.context_id}`, `/agentteams-approval deny ${id} ${data.context_id}`];
  return {
    toolName: data.tool_name,
    requestId: id,
    runtimeApproval: true,
    contextId: data.context_id,
    ...(data.runtime === 'task' ? { reviewTaskId: data.task_id, reviewRecipients: reviewRecipients(mentions) } : {}),
    structuredReply: data.reply_format === 'com.agentteams.answer',
    parameters: typeof data.parameters === 'string' ? data.parameters : undefined,
    severity: typeof data.severity === 'string' ? data.severity : undefined,
    riskDetails: typeof data.risk_details === 'string' ? data.risk_details : undefined,
    expiresAt: typeof data.expires_at === 'number' ? data.expires_at : undefined,
    approveReply: replies[0],
    rejectReply: replies[1],
  };
}
