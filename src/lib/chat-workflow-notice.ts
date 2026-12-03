import { $t } from '@/lib/i18n';
/** Presentation of the fixed TeamHarness notification formats, not prose. */
export interface WorkflowNotice {
  kind: 'project' | 'assigned' | 'submitted' | 'revision' | 'blocked' | 'interrupted' | 'requested' | 'artifact' | 'progress';
  title: string;
  subject?: string;
  taskId?: string;
  description?: string;
  attention?: boolean;
  body: string;
}

export function parseWorkflowNotice(body: string | null | undefined, runtime?: string | null): WorkflowNotice | null {
  if (!body) return null;
  const codexProgress = runtime === 'codex' && /^Codex is working: (commandExecution|mcpToolCall|fileChange)\.$/.exec(body.trim());
  if (codexProgress) {
    const labels: Record<string, string> = { commandExecution: $t('lib.chat-workflow-notice.parseWorkflowNotice.1'), mcpToolCall: $t('lib.chat-workflow-notice.parseWorkflowNotice.2'), fileChange: $t('lib.chat-workflow-notice.parseWorkflowNotice.3') };
    return { kind: 'progress', title: labels[codexProgress[1]], body };
  }
  const text = body.trim().replace(/^(?:@\S+\s+)+/, '');
  const flow = /^\[ProjectFlow\]\s+([a-z_]+(?:\s*\+\s*[a-z_]+)*):\s*([\s\S]*)$/.exec(text);
  if (flow) {
    const action = flow[1].trim();
    const subject = /项目[「“"]([^」”"]+)[」”"]/.exec(flow[2])?.[1];
    let title = $t('lib.chat-workflow-notice.parseWorkflowNotice.4');
    let description: string | undefined;
    if (/\bcreate_(?:quick_)?project\b/.test(action)) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.5');
    if (/\bplan_(?:dag|loop)\b/.test(action)) {
      if (title === $t('lib.chat-workflow-notice.parseWorkflowNotice.6')) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.7');
      description = $t('lib.chat-workflow-notice.parseWorkflowNotice.8');
    }
    if (/\bdelegate_task\b/.test(action)) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.9');
    if (/\baccept_task_result\b/.test(action)) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.10');
    if (/\bpause(?:_project)?\b/.test(action)) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.11');
    if (/\bresume(?:_project)?\b/.test(action)) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.12');
    if (/\bcomplete(?:_project)?\b/.test(action)) title = $t('lib.chat-workflow-notice.parseWorkflowNotice.13');
    return { kind: 'project', title, subject, description, body };
  }

  const assignment = /^You are assigned task \*\*([^*]+)\*\*:\s*([^\n]+)/.exec(text);
  if (assignment) {
    const assignee = /^@([^:\s]+):/.exec(body.trim())?.[1];
    return { kind: 'assigned', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.14'), taskId: assignment[1].trim(), subject: assignment[2].trim(), description: assignee ? $t('lib.chat-workflow-notice.parseWorkflowNotice.15') + assignee : undefined, body };
  }

  const request = /^PROJECT_REQUESTED:\s*([^\n]+)/.exec(text);
  if (request) return { kind: 'requested', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.16'), subject: request[1].trim(), body };

  const task = /^TASK_(COMPLETED|ASSIGNED|REVISION_NEEDED|BLOCKED|INTERRUPTED):\s*\S+(?:\s+-\s+([\s\S]*))?$/.exec(text);
  if (task) {
    const states = {
      COMPLETED: { kind: 'submitted', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.17'), description: $t('lib.chat-workflow-notice.parseWorkflowNotice.18') },
      ASSIGNED: { kind: 'assigned', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.19') },
      REVISION_NEEDED: { kind: 'revision', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.20'), attention: true },
      BLOCKED: { kind: 'blocked', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.21'), attention: true },
      INTERRUPTED: { kind: 'interrupted', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.22'), attention: true },
    } as const;
    const state = states[task[1] as keyof typeof states];
    return { ...state, taskId: /^TASK_\w+:\s*(\S+)/.exec(text)?.[1], ...(!['COMPLETED', 'ASSIGNED'].includes(task[1]) && task[2] ? { description: task[2].trim().slice(0, 180) } : {}), body };
  }

  const artifact = /^📎 已发布 (.+?)（([^）]+)）\s*[—-]/.exec(text);
  if (artifact) return { kind: 'artifact', title: $t('lib.chat-workflow-notice.parseWorkflowNotice.23'), subject: artifact[1], description: artifact[2], body };
  return null;
}
