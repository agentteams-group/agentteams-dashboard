import type { ToolCallPayload } from './toolcalls';

type Row = { key: string; indices: number[]; name: string; task: string; status: string; avatar: number };

const labels = new Map([
  ['creating', '创建中'], ['running', '工作中'], ['completed', '已完成'], ['failed', '失败'],
  ['stopped', '已停止'], ['interrupted', '已停止'], ['shutdown', '已关闭'], ['errored', '失败'],
  ['pendingInit', '创建中'], ['created', '已创建'],
]);

function text(value: unknown) {
  return typeof value === 'string' ? value.split('\n', 1)[0].trim() : '';
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

// Older messages carried just a display target, or a list on the wait result.
function children(tool: ToolCallPayload) {
  if (Array.isArray(tool.subagents)) return tool.subagents.map(record);
  const action = text(tool.subagent_action) || tool.tool_name;
  if (!['spawn_agent', 'wait_agent', 'send_input', 'resume_agent', 'close_agent'].includes(action ?? '')) return [];
  const agents = record(tool.result).agents;
  if (Array.isArray(agents) && agents.length) return agents.map(record);
  const target = text(tool.subagent_target ?? record(tool.arguments).target);
  if (!target) return [];
  const split = target.indexOf(' · ');
  return [{ name: split < 0 ? '' : target.slice(0, split), task: target.slice(split < 0 ? 0 : split + 3) }];
}

export function subagentRows(tools: (ToolCallPayload | null)[]) {
  const rows: Row[] = [];
  const groups = new Map<string, Row>();
  const avatars = new Map<string, number>();
  tools.forEach((tool, index) => {
    const entries = tool ? children(tool) : [];
    if (!entries.length) rows.push({ key: 'step-' + index, indices: [index], name: '', task: '', status: '', avatar: 0 });
    entries.forEach((child: Record<string, unknown>, offset) => {
      const key = text(child.id) || text(child.name) || 'anonymous-' + index + '-' + offset;
      let row = groups.get(key);
      if (!row) {
        const name = text(child.name) || '子智能体 ' + (groups.size + 1);
        let avatar = avatars.get(name) ?? Array.from(new TextEncoder().encode(name)).reduce((n, b) => (31 * n + b) % 6, 0);
        if (!avatars.has(name) && avatars.size < 6) {
          while ([...avatars.values()].includes(avatar)) avatar = (avatar + 1) % 6;
        }
        avatars.set(name, avatar);
        row = { key: 'child-' + key, indices: [], name, task: '', status: '', avatar: avatar + 1 };
        groups.set(key, row);
        rows.push(row);
      }
      if (!row.indices.includes(index)) row.indices.push(index);
      row.task ||= text(child.task);
      const fallback = tool?.status === 'failed' ? 'failed' : tool?.status === 'running' ? 'creating' : 'created';
      row.status = labels.get(text(child.status) || fallback) ?? '结果未确认';
    });
  });
  return rows;
}
