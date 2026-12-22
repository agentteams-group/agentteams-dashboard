import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  ApplyPatchToolCall,
  FallbackToolCall,
  ReadFileToolCall,
} from './tool-call-card';
import { resolveToolCallRenderer, ToolCallView } from './index';

afterEach(cleanup);

describe('resolveToolCallRenderer', () => {
  it('selects the read file renderer for supported name variants', () => {
    expect(resolveToolCallRenderer({ tool_name: 'read_file' })).toBe(ReadFileToolCall);
    expect(resolveToolCallRenderer({ tool_name: 'Read' })).toBe(ReadFileToolCall);
  });

  it('selects the patch renderer for camel-case tool names', () => {
    expect(resolveToolCallRenderer({ tool_name: 'ApplyPatch' })).toBe(ApplyPatchToolCall);
  });

  it('uses the fallback renderer for unknown tools', () => {
    expect(resolveToolCallRenderer({ tool_name: 'unknown_tool' })).toBe(FallbackToolCall);
  });
});

it.each([
  ['execute_command', 'square-terminal'],
  ['terminal', 'square-terminal'],
  ['exec_command', 'square-terminal'],
  ['execute_shell_command', 'square-terminal'],
  ['Bash', 'square-terminal'],
  ['spawn_agent', 'bot'],
  ['teamharness.task', 'wrench'],
])('shows the %s execution icon in the embedded timeline', (tool_name, icon) => {
  render(<ToolCallView embedded payload={{ tool_name, status: 'completed' }} />);
  expect(screen.getByRole('button').querySelector(`svg.lucide-${icon}`)).toBeInTheDocument();
});

it.each([
  ['github-dev-team.issue_read', 'github'],
  ['mcp__github_agentteams_team__search_code', 'github'],
  ['mcp__github-mcp-server__get_issue', 'github'],
  ['mcp__notgithub__get', 'mcp'],
  ['mcp__teamharness__a2a', 'a2a'],
  ['a2a_invoke', 'a2a'],
  ['release-github.find_case_pr', 'github'],
  ['mcp__release_github__find_case_pr', 'github'],
  ['mcp__github__get_issue', 'github'],
  ['mcp__docs__search', 'mcp'],
  ['a2a.invoke', 'a2a'],
])('identifies %s by product', (tool_name, product) => {
  render(<ToolCallView embedded payload={{ tool_name, status: 'completed' }} />);
  expect(screen.getByRole('button').querySelector('img')).toHaveAttribute('data-product', product);
});

it('shows the shell command with a screen-reader-only label', () => {
  render(<ToolCallView embedded payload={{ tool_name: 'execute_command', arguments: { command: 'pwd' }, status: 'completed' }} />);
  const button = screen.getByRole('button', { name: /执行命令\s*pwd/ });
  expect(button.querySelector('.truncate')).toHaveTextContent(/^pwd$/);
  expect(screen.getByText('执行命令')).toHaveClass('sr-only');
  expect(button).toHaveClass('min-h-0');
  const terminalIcon = button.querySelector('svg.lucide-square-terminal');
  expect(terminalIcon).toHaveAttribute('fill', 'none');
  expect(terminalIcon).not.toHaveClass('[&>rect]:fill-foreground');
});

it('keeps the MCP server and operation readable and names the child agent', () => {
  const { rerender } = render(<ToolCallView embedded payload={{
    tool_name: 'mcp__docs__search', arguments: { query: 'README' }, status: 'completed',
  }} />);
  expect(screen.getByRole('button')).toHaveTextContent(/MCP.*docs \/ search README/);
  rerender(<ToolCallView embedded payload={{
    tool_name: 'spawn_agent', arguments: { name: 'reviewer' }, status: 'completed',
  }} />);
  expect(screen.getByRole('button')).toHaveTextContent(/创建子智能体.*reviewer/);
});

it('shows the GitHub issue number or the A2A recipient without opening the row', () => {
  const { rerender } = render(<ToolCallView embedded payload={{
    tool_name: 'github-dev-team.issue_read', arguments: { issue_number: 12 }, status: 'completed',
  }} />);
  expect(screen.getByRole('button')).toHaveTextContent(/GitHub.*issue_read #12/);
  rerender(<ToolCallView embedded payload={{
    tool_name: 'mcp__teamharness__a2a', arguments: { action: 'invoke', target: 'reviewer' }, status: 'completed',
  }} />);
  expect(screen.getByRole('button')).toHaveTextContent(/A2A.*调用 Agent reviewer/);
});

describe('task tool presentation', () => {
  it('uses the title for the requested action even when the receipt was truncated', () => {
    render(<ToolCallView payload={{
      tool_name: 'teamharness.task', status: 'completed', args: '{"action":"submit"}',
      result: { preview: '{"task":{"status":"submitted"', truncated: true },
    }} />);
    expect(screen.getByRole('button', { name: /^提交任务结果\s*调用成功$/ })).toBeVisible();
    expect(screen.queryByText('已提交，待验收')).toBeNull();
  });

  it.each([
    ['submit', { task: { status: 'submitted' } }, '提交任务结果', '已提交，待验收'],
    ['submit', { task: { status: 'completed', handoff: { submissionId: 's1' } } }, '提交任务结果', '已提交并交接'],
    ['accept', { review: { accepted: true } }, '验收任务结果', '验收通过'],
    ['reject', { review: { accepted: false, status: 'revision' } }, '退回任务结果', '已退回提交'],
    ['reject', { review: { accepted: false }, replacementTaskId: 'e1', mainProjection: 'applied' }, '退回任务结果', '待返工'],
    ['complete', { task: { status: 'completed', completionId: 'c1' } }, '完结主任务', '主任务已完结'],
  ])('labels %s using its structured receipt', (action, result, title, status) => {
    render(<ToolCallView payload={{ tool_name: 'teamharness.task', status: 'completed', arguments: { action }, result }} />);
    expect(screen.getByRole('button', { name: new RegExp(`^${title}\\s*${status}$`) })).toBeVisible();
  });

  it('shows failed Task receipts as failures and retains the raw result on expansion', () => {
    const payload = {
      tool_name: 'mcp__teamharness__task', status: 'completed', arguments: '{"action":"complete"}',
      result: { isError: true, content: [{ type: 'text', text: '{"ok":false,"error":"仍有依赖未验收"}' }] },
    };
    render(<ToolCallView payload={payload} />);
    expect(screen.getByTestId('tool-error-summary')).toHaveTextContent('仍有依赖未验收');
    fireEvent.click(screen.getByRole('button', { name: /^完结主任务\s*失败$/ }));
    expect(screen.getByText('参数')).toBeVisible();
    expect(screen.getByText('结果')).toBeVisible();
    expect(screen.queryByText('主任务已完结')).toBeNull();
  });
});
