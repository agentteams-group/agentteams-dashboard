import type { ComponentType } from 'react';
import {
  ApplyPatchToolCall,
  ExecuteCommandToolCall,
  FallbackToolCall,
  ListDirectoryToolCall,
  ReadFileToolCall,
  TaskToolCall,
  WebSearchToolCall,
  WriteFileToolCall,
  type ToolRendererProps,
} from './tool-call-card';
import { isTaskTool } from './task-tool';

export interface ToolCallPayload {
  tool_name?: string;
  arguments?: Record<string, unknown> | string;
  args?: Record<string, unknown> | string;
  result?: unknown;
  status?: string;
  isStreaming?: boolean;
  /** 'low' = heuristically recognized from a plain notice (no structured protocol). */
  confidence?: string;
  /** Original notice text for heuristic recognitions. */
  note?: string;
  [key: string]: unknown;
}

export type ToolCallRenderer = ComponentType<ToolRendererProps>;

const RENDERERS: Record<string, ToolCallRenderer> = {
  read_file: ReadFileToolCall,
  read: ReadFileToolCall,
  write_file: WriteFileToolCall,
  write: WriteFileToolCall,
  apply_patch: ApplyPatchToolCall,
  applypatch: ApplyPatchToolCall,
  web_search: WebSearchToolCall,
  websearch: WebSearchToolCall,
  execute_command: ExecuteCommandToolCall,
  executecommand: ExecuteCommandToolCall,
  execute_shell_command: ExecuteCommandToolCall,
  bash: ExecuteCommandToolCall,
  terminal: ExecuteCommandToolCall,
  exec: ExecuteCommandToolCall,
  exec_command: ExecuteCommandToolCall,
  shell: ExecuteCommandToolCall,
  list_directory: ListDirectoryToolCall,
  listdirectory: ListDirectoryToolCall,
};

function normalizeToolName(toolName?: string) {
  return toolName?.replace(/[\s-]/g, '_').toLowerCase();
}

export function resolveToolCallRenderer(payload: ToolCallPayload): ToolCallRenderer {
  if (isTaskTool(normalizeToolName(payload.tool_name))) return TaskToolCall;
  return RENDERERS[normalizeToolName(payload.tool_name) || ''] || FallbackToolCall;
}

export function ToolCallView(props: ToolRendererProps) {
  const renderer = resolveToolCallRenderer(props.payload);
  if (renderer === ReadFileToolCall) return <ReadFileToolCall {...props} />;
  if (renderer === WriteFileToolCall) return <WriteFileToolCall {...props} />;
  if (renderer === ApplyPatchToolCall) return <ApplyPatchToolCall {...props} />;
  if (renderer === WebSearchToolCall) return <WebSearchToolCall {...props} />;
  if (renderer === ExecuteCommandToolCall) return <ExecuteCommandToolCall {...props} />;
  if (renderer === ListDirectoryToolCall) return <ListDirectoryToolCall {...props} />;
  if (renderer === TaskToolCall) return <TaskToolCall {...props} />;
  return <FallbackToolCall {...props} />;
}
