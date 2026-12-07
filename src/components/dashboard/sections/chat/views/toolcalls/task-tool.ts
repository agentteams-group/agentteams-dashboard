import { tr } from '@/lib/tr';
import type { ToolCallPayload } from './index';

const TASK_ACTIONS: Record<string, { title: string; success?: string }> = {
  get: { title: '获取任务上下文', success: '已获取上下文' },
  create: { title: '创建任务', success: '已创建' },
  plan: { title: '制定执行计划', success: '计划已保存' },
  amend: { title: '更新执行要求', success: '要求已更新' },
  begin: { title: '开始执行任务', success: '已开始执行' },
  submit: { title: '提交任务结果' },
  accept: { title: '验收任务结果' },
  reject: { title: '退回任务结果' },
  complete: { title: '完结主任务' },
  cancel: { title: '取消任务' },
  files_list: { title: '查看产物列表', success: '已获取列表' },
  files_read: { title: '读取产物内容', success: '已读取' },
  files_get: { title: '下载产物到工作区', success: '已下载' },
  files_put: { title: '发布任务产物', success: '已发布' },
};

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
}

export function isTaskTool(name: string | undefined): boolean {
  const normalized = name?.toLowerCase();
  return normalized === 'teamharness.task' || normalized === 'mcp__teamharness__task';
}

function readReceipt(result: unknown) {
  const outer = record(result);
  const envelope = outer?.truncated === false ? record(outer.preview) ?? outer : outer;
  const text = Array.isArray(envelope?.content)
    ? envelope.content.map(record).find(block => block?.type === 'text')?.text
    : undefined;
  const receipt = record(envelope?.structuredContent) ?? record(text) ?? envelope;
  return { receipt, failed: outer?.isError === true || envelope?.isError === true || receipt?.ok === false };
}

export function taskToolFailed(payload: ToolCallPayload): boolean {
  return isTaskTool(payload.tool_name) && readReceipt(payload.result).failed;
}

export function taskToolPresentation(payload: ToolCallPayload) {
  const action = record(payload.arguments ?? payload.args)?.action;
  const labels = typeof action === 'string' && Object.hasOwn(TASK_ACTIONS, action) ? TASK_ACTIONS[action] : undefined;
  const { receipt, failed } = readReceipt(payload.result);
  const task = record(receipt?.task);
  const review = record(receipt?.review) ?? record(task?.review);
  let success = labels?.success ?? '调用成功';
  if (action === 'submit') {
    if (task?.status === 'submitted') success = '已提交，待验收';
    if (task?.status === 'completed' && record(task.handoff)) success = '已提交并交接';
  } else if (action === 'accept' && review?.accepted === true) {
    success = '验收通过';
  } else if (action === 'reject' && review?.accepted === false) {
    success = receipt?.mainProjection === 'applied' && receipt.replacementTaskId ? '待返工' : '已退回提交';
  } else if (action === 'complete' && task?.status === 'completed') {
    success = '主任务已完结';
  } else if (action === 'cancel' && task?.status === 'cancelled') {
    success = '任务已取消';
  }

  const error = record(receipt?.error);
  const reason = [receipt?.message, error?.message, receipt?.error, receipt?.reason, error?.code]
    .find(value => typeof value === 'string' && value.trim());
  return {
    title: tr(labels?.title ?? '调用任务工具'),
    success: tr(success),
    failed,
    failureReason: typeof reason === 'string' ? reason : undefined,
  };
}
