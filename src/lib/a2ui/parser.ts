/**
 * A2UI Protocol Parser for Matrix Messages
 *
 * Extracts A2UI protocol messages from Matrix message content.
 * Supports two embedding formats:
 *
 * 1. HTML comments in formatted_body:
 *    <!--a2ui:{"version":"v0.9","createSurface":{...}}-->
 *
 * 2. Fenced code blocks in plain text body:
 *    ```a2ui
 *    {"version":"v0.9","createSurface":{...}}
 *    ```
 *
 * Also supports legacy custom block formats for backward compatibility:
 *    ```card\n{JSON}\n```
 *    <details class="thinking">...</details>
 */

import type { A2uiMessage } from '@a2ui/web_core/v0_9';
import { tryParseAgentReprBlocks } from './agent-repr';
import type { FileRef } from '../file-refs';
import {
  normalizeConfirmationPayload,
  normalizeRunEndingPayload,
  normalizeReviewReportPayload,
  normalizeToolCallPayload,
  resolveProtocolVersion,
  RUNTIME_BLOCK_PROTOCOL_VERSION,
} from './protocol';
import type { WorkflowPayload } from './workflow';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ParsedA2uiBlock {
  type: 'a2ui' | 'thinking' | 'tool_call' | 'confirmation' | 'workflow' | 'card' | 'text' | 'attachment' | 'file_refs' | 'end' | 'error' | 'review.report';
  /** Raw A2UI protocol messages (for 'a2ui' type) */
  messages?: A2uiMessage[];
  /** Content for thinking blocks */
  content?: string;
  /** A reasoning activity marker without a public summary. */
  activityOnly?: boolean;
  /** Payload for card/tool_call/error blocks */
  payload?: Record<string, unknown>;
  /** Referenced workspace files for 'file_refs' blocks */
  refs?: FileRef[];
  /** Plain text for text blocks */
  text?: string;
  /** Whether this block is still streaming (incomplete) */
  isStreaming?: boolean;
  /** Server time of an individually recorded chat process step. */
  processTimestamp?: number;
  /** Output produced during the turn before its selected final answer. */
  isIntermediate?: boolean;
  /** Runtime the block was attributed to (drives corner badges in Chat). */
  runtimeHint?: string;
}

/** Payload of an attachment block (upstream F7 long-message fallback). */
export interface AttachmentPayload {
  url: string;
  filename: string;
  mimetype: string;
  size?: number;
  referenceOnly?: boolean;
  taskFile?: { team: string; taskId: string; artifactId: string; version: string };
}

/** Flagged artifacts are task references. Never accept a download URL from the notice. */
export function parseTaskFileWarning(value: unknown): AttachmentPayload | null {
  if (!value || typeof value !== 'object') return null;
  const { sensitive, referenceOnly, kind, sha256, team, taskId, artifactId, version, name, size } = value as Record<string, unknown>;
  const largeFile = referenceOnly === true && sensitive !== true && kind === 'output' && sha256 === version;
  if ((!largeFile && sensitive !== true) || typeof name !== 'string' || !name || typeof team !== 'string' || !team ||
      typeof taskId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(taskId) ||
      typeof artifactId !== 'string' || !/^[a-f0-9]{64}$/.test(artifactId) ||
      typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version)) return null;
  return { ...(largeFile && { referenceOnly: true }), ...(largeFile && typeof size === "number" && Number.isSafeInteger(size) && size > 0 && { size }), url: '', filename: name, mimetype: 'application/octet-stream', taskFile: { team, taskId, artifactId, version } };
}

export interface A2uiParseResult {
  blocks: ParsedA2uiBlock[];
  hasA2ui: boolean;
  hasThinking: boolean;
  hasToolCall: boolean;
}

const AGENT_RUN_BLOCK_TYPES = new Set<ParsedA2uiBlock['type']>([
  'a2ui', 'thinking', 'tool_call', 'confirmation', 'workflow', 'card', 'text', 'attachment', 'error',
  'review.report',
]);

/**
 * Reads an optional structured run payload attached by an AgentTeams runtime
 * adapter. The `version` field on the envelope selects the parsing strategy:
 *
 * - "1" (or future versions): field-normalised shapes produced by
 *   `normalizeToolCallPayload` / `normalizeConfirmationPayload` /
 *   `normalizeRunEndingPayload`. Invalid blocks are dropped (not silently coerced
 *   into text) so consumers can see the gap.
 * - "0" / undefined: pass-through parser that maps every recognised block
 *   type with its declared fields. Kept so existing opt-in producers do not
 *   break.
 * - unknown version: returns undefined so the caller falls back to the legacy
 *   text heuristics — never silently drops a message.
 */
export function parseAgentRunBlocks(value: unknown, isStreaming = false): ParsedA2uiBlock[] | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const version = resolveProtocolVersion(source.version);
  if (version === undefined) return undefined;

  if (version === RUNTIME_BLOCK_PROTOCOL_VERSION) {
    return parseV1RunBlocks(source, isStreaming);
  }
  return parseLegacyRunBlocks(source, isStreaming);
}

function parseV1RunBlocks(source: Record<string, unknown>, isStreaming: boolean): ParsedA2uiBlock[] | undefined {
  const rawBlocks = source.blocks;
  if (!Array.isArray(rawBlocks)) return undefined;

  const blocks: ParsedA2uiBlock[] = [];
  for (const raw of rawBlocks) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const candidate = raw as Record<string, unknown>;
    const type = candidate.type;

    switch (type) {
      case 'text': {
        if (typeof candidate.text !== 'string') continue;
        blocks.push({
          type: 'text',
          text: candidate.text,
          isStreaming: candidate.isStreaming === true || (isStreaming && !('isStreaming' in candidate)),
        });
        break;
      }
      case 'thinking': {
        if (typeof candidate.content !== 'string') continue;
        blocks.push({
          type: 'thinking',
          content: candidate.content,
          ...(candidate.activity_only === true && { activityOnly: true }),
          isStreaming: candidate.isStreaming === true || (isStreaming && !('isStreaming' in candidate)),
        });
        break;
      }
      case 'tool_call': {
        const normalised = normalizeToolCallPayload(candidate);
        if (!normalised) continue;
        blocks.push({
          type: 'tool_call',
          payload: normalised.payload as unknown as Record<string, unknown>,
          isStreaming: isStreaming && normalised.payload.status === 'running' ? true : undefined,
        });
        break;
      }
      case 'confirmation': {
        const normalised = normalizeConfirmationPayload(candidate);
        if (!normalised) continue;
        blocks.push({ type: 'confirmation', payload: normalised.payload as unknown as Record<string, unknown> });
        break;
      }
      case 'end':
      case 'error': {
        const normalised = normalizeRunEndingPayload(candidate);
        if (!normalised) continue;
        blocks.push({ type, payload: normalised.payload as unknown as Record<string, unknown> });
        break;
      }
      case 'review.report': {
        // v2 审查报告块（F3.1）：上游未发时恒缺省，文本启发式照常兜底。
        const normalised = normalizeReviewReportPayload(candidate);
        if (!normalised) continue;
        blocks.push({ type: 'review.report', payload: normalised.payload as unknown as Record<string, unknown> });
        break;
      }
      default:
        continue;
    }
  }
  return blocks.length > 0 ? blocks : undefined;
}

function parseLegacyRunBlocks(source: Record<string, unknown>, isStreaming: boolean): ParsedA2uiBlock[] | undefined {
  const blocks = source.blocks;
  if (!Array.isArray(blocks)) return undefined;

  return blocks.flatMap((block): ParsedA2uiBlock[] => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) return [];
    const candidate = block as Record<string, unknown>;
    const type = candidate.type;
    if (typeof type !== 'string' || !AGENT_RUN_BLOCK_TYPES.has(type as ParsedA2uiBlock['type'])) return [];

    const parsed: ParsedA2uiBlock = { type: type as ParsedA2uiBlock['type'] };
    if (typeof candidate.content === 'string') parsed.content = candidate.content;
    if (typeof candidate.text === 'string') parsed.text = candidate.text;
    if (candidate.payload && typeof candidate.payload === 'object' && !Array.isArray(candidate.payload)) {
      parsed.payload = candidate.payload as Record<string, unknown>;
    }
    if (Array.isArray(candidate.messages)) parsed.messages = candidate.messages as A2uiMessage[];
    if (candidate.isStreaming === true || (isStreaming && type !== 'text')) parsed.isStreaming = true;
    return [parsed];
  });
}

// ─── Parsing ─────────────────────────────────────────────────────────────────

const A2UI_HTML_MARKER = /<!--a2ui:([\s\S]*?)-->/g;
const A2UI_TEXT_MARKER = /```a2ui\n([\s\S]*?)\n```/g;
const AGENT_REPR_START = /(?:sequence_number=\S+\s+)?object='message'\s/g;
const AGENT_REPR_END = 'metadata={}';

/**
 * Parse A2UI protocol messages from Matrix message content.
 * Handles both HTML formatted_body and plain text body.
 *
 * Bodies that contain a dumped agentscope-runtime Message repr (the copaw
 * channel's raw `sequence_number=... object='message' ...` dumps) are parsed
 * first and mapped to text/thinking/tool-call blocks.
 */
export function parseA2uiContent(
  body: string,
  formattedBody?: string,
  workflow?: WorkflowPayload
): A2uiParseResult {
  if (workflow) {
    return {
      blocks: [{ type: 'workflow', payload: workflow }],
      hasA2ui: false,
      hasThinking: false,
      hasToolCall: false,
    };
  }

  // 0. Agent message repr dumps (always in plain body, never formatted_body).
  // Runtime status text and multiple reprs may share a Matrix event body.
  const agentBlocks = parseEmbeddedAgentReprBlocks(body);
  if (agentBlocks) {
    return {
      blocks: agentBlocks.blocks,
      hasA2ui: false,
      hasThinking: agentBlocks.hasThinking,
      hasToolCall: agentBlocks.hasToolCall,
    };
  }

  const teamAdminSelection = parseTeamAdminSelection(body);
  if (teamAdminSelection) return teamAdminSelection;

  const confirmation = parseToolGuardConfirmation(body);
  if (confirmation) {
    return {
      blocks: [{ type: 'confirmation', payload: confirmation }],
      hasA2ui: false,
      hasThinking: false,
      hasToolCall: false,
    };
  }

  // 1. A2UI protocol markers (if any), with surrounding non-A2UI text.
  const markerBlocks = parseA2uiMarkers(body, formattedBody);
  if (markerBlocks) {
    return {
      blocks: markerBlocks,
      hasA2ui: true,
      hasThinking: false,
      hasToolCall: false,
    };
  }
  return parseLegacyContent(body, formattedBody);
}

/** Plain-text runtimes can request a dropdown without custom Matrix content. */
export function parseTeamAdminSelection(body: string): A2uiParseResult | null {
  const selection = body.match(/```team-admin\s*\n([\s\S]*?)\n```/);
  if (selection) {
    try {
      const request = JSON.parse(selection[1]);
      const normalized = normalizeConfirmationPayload({ ...request, tool_name: 'select_team_admin' });
      if (normalized?.payload.options?.length && normalized.payload.question) {
        const before = body.slice(0, selection.index).trim();
        const after = body.slice((selection.index ?? 0) + selection[0].length).trim();
        return {
          blocks: [
            ...(before ? [{ type: 'text' as const, text: before }] : []),
            { type: 'confirmation', payload: normalized.payload },
            ...(after ? [{ type: 'text' as const, text: after }] : []),
          ],
          hasA2ui: false, hasThinking: false, hasToolCall: false,
        };
      }
    } catch { /* Keep malformed requests visible. */ }
  }
  return null;
}

/**
 * Extract A2UI protocol markers from Matrix message content, preserving any
 * surrounding non-A2UI text as text/legacy blocks. Returns null when the
 * body contains no A2UI markers.
 *
 * While streaming (`isStreaming`), an unclosed fence/comment marker produces
 * a placeholder `a2ui` block (rendered as a loading state) instead of falling
 * through to the text fallback, so a half-written payload does not flash as
 * raw text between streaming frames.
 */
export function parseA2uiMarkers(
  body: string,
  formattedBody?: string,
  isStreaming = false
): ParsedA2uiBlock[] | null {
  const content = formattedBody || body;
  const isHtml = !!formattedBody;

  const blocks: ParsedA2uiBlock[] = [];
  let hasA2ui = false;

  const a2uiRegex = isHtml ? A2UI_HTML_MARKER : A2UI_TEXT_MARKER;
  let match: RegExpExecArray | null;
  let lastEnd = 0;

  while ((match = a2uiRegex.exec(content)) !== null) {
    const start = match.index;
    const end = start + match[0].length;

    if (start > lastEnd) {
      const textBefore = content.slice(lastEnd, start).trim();
      if (textBefore) {
        blocks.push(...parseNonA2uiBlocks(textBefore, isHtml));
      }
    }

    try {
      const jsonStr = isHtml ? decodeHtmlEntities(match[1]) : match[1];
      const parsed = JSON.parse(jsonStr);
      const messages = Array.isArray(parsed) ? parsed : [parsed];
      blocks.push({ type: 'a2ui', messages });
      hasA2ui = true;
    } catch {
      blocks.push({ type: 'text', text: match[0] });
    }

    lastEnd = end;
  }

  if (!hasA2ui) {
    // Streaming tolerance: an in-progress A2UI marker renders as a loading
    // placeholder rather than the unclosed JSON as raw text. Once streaming
    // ends the marker either parses normally or degrades to text.
    if (isStreaming && hasUnclosedA2uiMarker(content, isHtml)) {
      return [{ type: 'a2ui', isStreaming: true }];
    }
    return null;
  }

  if (lastEnd < content.length) {
    const textAfter = content.slice(lastEnd).trim();
    if (textAfter) {
      blocks.push(...parseNonA2uiBlocks(textAfter, isHtml));
    }
  }

  if (blocks.length === 0) {
    blocks.push({ type: 'text', text: body });
  }

  return blocks;
}

/**
 * Detect a not-yet-closed A2UI marker: an opening ```a2ui fence without a
 * closing fence, or an opening `<!--a2ui:` comment without `-->`.
 */
function hasUnclosedA2uiMarker(content: string, isHtml: boolean): boolean {
  if (isHtml) {
    const start = content.indexOf('<!--a2ui:');
    return start >= 0 && !content.includes('-->', start);
  }
  const fenceIndex = content.indexOf('```a2ui');
  if (fenceIndex < 0) return false;
  const after = content.slice(fenceIndex + '```a2ui'.length);
  return !/```/.test(after);
}

export function parseEmbeddedAgentReprBlocks(body: string): A2uiParseResult | null {
  if (typeof body !== 'string') return null;
  const blocks: ParsedA2uiBlock[] = [];
  let hasThinking = false;
  let hasToolCall = false;
  let lastEnd = 0;
  let parsedAny = false;

  for (const match of body.matchAll(AGENT_REPR_START)) {
    const start = match.index;
    if (start === undefined) continue;

    const endStart = body.indexOf(AGENT_REPR_END, start);
    if (endStart < 0) continue;

    const end = endStart + AGENT_REPR_END.length;
    const reprBlocks = tryParseAgentReprBlocks(body.slice(start, end));
    if (!reprBlocks) continue;

    const textBefore = body.slice(lastEnd, start).trim();
    if (textBefore) blocks.push({ type: 'text', text: textBefore });
    blocks.push(...reprBlocks.blocks);
    hasThinking ||= reprBlocks.hasThinking;
    hasToolCall ||= reprBlocks.hasToolCall;
    lastEnd = end;
    parsedAny = true;
  }

  if (!parsedAny) return null;

  const textAfter = body.slice(lastEnd).trim();
  if (textAfter) blocks.push({ type: 'text', text: textAfter });

  return { blocks, hasA2ui: false, hasThinking, hasToolCall };
}

/**
 * Recognize the text confirmation prompt emitted by Tool Guard. The runtime
 * consumes `/approve` for approval and treats every other reply as a denial.
 */
export function parseToolGuardConfirmation(body: string): Record<string, unknown> | null {
  if (
    !/Waiting for approval\s*\/\s*等待审批/i.test(body) ||
    !/Type\s+\/approve\s+to approve, or send any message to deny\./i.test(body)
  ) {
    return null;
  }

  const field = (label: string) => {
    const match = body.match(new RegExp(`^${label}:\\s*(.+)$`, 'mi'));
    return match?.[1]?.trim();
  };
  const parameters = body.match(/Parameters\s*\/\s*参数:\s*([\s\S]*?)(?=💡|⚠️|❌|$)/)?.[1]?.trim();
  const externalFiles = body.match(/Files outside workspace:\s*([\s\S]*?)(?=⚠️|❌|$)/)?.[1]?.trim();

  return {
    runtime: 'Tool Guard',
    toolName: field('Tool\\s*\\/\\s*工具') || '未知工具',
    triggeredBy: field('Triggered by\\s*\\/\\s*触发来源'),
    parameters,
    externalFiles,
    approveReply: '/approve',
    rejectReply: '拒绝',
  };
}

/**
 * Recognize the QwenPaw tool-guard channel approval notification
 * (`format_channel_approval_body`). Unlike the Tool Guard prompt above this
 * one is markdown with bullet fields and an explicit action list:
 *
 *   🛡️ **Approval Required**
 *
 *   • **Tool**: `execute_shell_command`
 *   • **Severity**: 🔴 CRITICAL
 *   • **Findings**: 3
 *
 *   **Risk Details:**
 *   - [CRITICAL] ...
 *
 *   **Parameters:**
 *   ```json
 *   { "command": "rm 123" }
 *   ```
 *
 *   💡 **Actions**
 *   - Approve: `/approval approve`
 *   - Deny: `/approval deny`
 *
 * The request id is NOT part of the shipped template (and the Matrix channel
 * does not forward the `tool_guard_approval` event metadata), so callers must
 * treat a missing `requestId` as "cannot target this request precisely" and
 * must not bind the no-id commands to arbitrary queue-head requests.
 */
export function parseRuntimeApprovalConfirmation(body: string): Record<string, unknown> | null {
  if (
    !/(?:🛡️?\s*)?\*{0,2}\s*Approval Required\s*\*{0,2}/i.test(body) ||
    !/\/approval\s+(approve|deny)/i.test(body)
  ) {
    return null;
  }

  const field = (label: string) => {
    const match = body.match(
      new RegExp(`^[ \\t]*[•\\-*]?[ \\t]*\\*{0,2}${label}\\*{0,2}[ \\t]*[:：][ \\t]*(.+?)[ \\t]*$`, 'mi'),
    );
    return match?.[1]?.replace(/^`|`$/g, '').trim();
  };

  const parameters =
    body.match(/\*{0,2}Parameters\*{0,2}\s*[:：]\s*\**\s*\n?```(?:json|JSON)?\s*\n([\s\S]*?)```/)?.[1]?.trim()
    ?? field('Parameters');

  const riskDetails = extractApprovalRiskDetails(body)
    // No-findings variant drops the header and states it inline.
    ?? body.match(/^[ \t]*No specific risk rules matched\.[ \t]*$/mi)?.[0]?.trim();
  // Severity carries a leading emoji (🔴 CRITICAL); match the known level word
  // instead of stripping emoji so any runtime glyph stays harmless.
  const severity = field('Severity')?.match(/CRITICAL|HIGH|MEDIUM|LOW|INFO|WARN(?:ING)?/i)?.[0]?.toUpperCase();
  const findingsRaw = body.match(
    /^[ \t]*[•\-*]?[ \t]*\*{0,2}Findings\*{0,2}[ \t]*[:：][ \t]*(\d+)/mi,
  )?.[1];

  const command = (label: string) => {
    const match = body.replace(/```[\s\S]*?```/g, ' ').match(
      new RegExp(`\\*{0,2}${label}\\*{0,2}\\s*[:：]\\s*\`?(\/approval\\s+[^\`\\n]*)\`?`, 'i'),
    );
    return match?.[1]?.trim();
  };

  // The shipped template documents id-less commands. When a request id is
  // present anywhere in the body (template variant / forwarded metadata) the
  // commands are re-targeted at that id so coexisting requests stay isolated.
  const requestId = extractApprovalRequestId(body);
  const withId = (cmd: string | undefined) => {
    if (!cmd) return undefined;
    if (!requestId) return cmd;
    return /\/approval\s+\w+\s+\S/.test(cmd) ? cmd : `${cmd} ${requestId}`;
  };

  return {
    runtime: 'Tool Guard',
    toolName: field('Tool') || '未知工具',
    ...(severity ? { severity } : {}),
    ...(findingsRaw ? { findings: Number(findingsRaw) } : {}),
    ...(riskDetails ? { riskDetails } : {}),
    ...(parameters ? { parameters } : {}),
    ...(requestId ? { requestId, runtimeApproval: true } : {}),
    approveReply: requestId ? `/approval approve ${requestId}` : '/approval approve',
    rejectReply: requestId ? `/approval deny ${requestId}` : '/approval deny',
    ...(withId(command('Cancel')) ? { cancelReply: withId(command('Cancel')) } : {}),
  };
}

/**
 * Request id from a template variant that carries one: an explicit
 * `request[ _]?id` field, an id argument already present on the documented
 * `/approval approve <id>` action line. Tool arguments and unrelated UUIDs
 * are never treated as approval identifiers.
 */
function extractApprovalRequestId(body: string): string | undefined {
  const withoutFences = body.replace(/```[\s\S]*?```/g, ' ');
  const explicit = withoutFences.match(/^[ \t]*[•*-]?[ \t]*\*{0,2}request[ _]?id\*{0,2}\s*[:：]\s*`?([0-9a-zA-Z][\w.-]*)`?[ \t]*$/im)?.[1];
  if (explicit) return explicit;
  const withArg = withoutFences.match(/^[ \t]*[-•]?[ \t]*(?:Approve|Deny|Cancel):\s*`?\/approval\s+(?:approve|deny|cancel)\s+([0-9a-zA-Z][\w.-]*)`?[ \t]*$/im)?.[1];
  if (withArg) return withArg;
  return undefined;
}

/** Bullet lines between `Risk Details:` and the next section (or the fence). */
function extractApprovalRiskDetails(body: string): string | undefined {
  // 冒号后的 `**` 是 Markdown 加粗收尾，一并吃掉，否则首行残留星号。
  const start = body.match(/\*{0,2}Risk Details\*{0,2}\s*[:：]\s*\**\s*/i);
  if (!start || start.index === undefined) return undefined;
  const rest = body.slice(start.index + start[0].length);
  const stop = rest.search(/\*{0,2}Parameters\*{0,2}\s*[:：]|\*{0,2}Actions\*{0,2}\s*[:：]|💡|\n```/);
  const section = (stop >= 0 ? rest.slice(0, stop) : rest).trim();
  if (!section) return undefined;
  const lines = section
    .split('\n')
    .map((line) => line.replace(/^\s*[•\-*]+\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines.join('\n') : undefined;
}

/**
 * Parse the upstream F7 long-message fallback metadata. When a reply exceeds
 * the 64KB safety threshold the runtime uploads the full text as a Matrix
 * attachment and tags the event with `com.agentteams.long_message`:
 * `{ version, url: 'mxc://...', filename, mimetype }`.
 */
export function parseLongMessage(value: unknown): AttachmentPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const url = source.url;
  const filename = source.filename;
  const mimetype = source.mimetype;
  if (
    typeof url !== 'string' ||
    typeof filename !== 'string' ||
    typeof mimetype !== 'string'
  ) {
    return null;
  }
  return { url, filename, mimetype };
}

/**
 * Runtime run-ending sentinels (copaw / qwenpaw finalize an m.replace edit
 * with one of these exact bodies). Only whole-body exact matches qualify —
 * the same words inside a longer sentence stay plain text (任务书 R10).
 *
 *   已取消   → cancelled (Task cancelled by the operator)
 *   处理异常 → failed    (runtime crashed while handling)
 *   已处理   → quiet     (NO_REPLY: work done, nothing to reply)
 */
export interface RunEndingPayload {
  kind: 'cancelled' | 'failed' | 'quiet';
  title: string;
}

export function parseRunEnding(body: string): RunEndingPayload | null {
  const text = body.trim();
  if (text === '已取消') return { kind: 'cancelled', title: '任务已取消' };
  if (text === '处理异常') return { kind: 'failed', title: '任务异常' };
  if (text === '已处理') return { kind: 'quiet', title: '已处理（无回复）' };
  return null;
}

/**
 * Hermes/openhuman heuristic: these runtimes emit no AgentTeams structured
 * keys, so a process m.notice that mentions tool invocation ("tool: …",
 * "calling …", "invoking …") is surfaced as a low-confidence tool_call card
 * instead of being folded into a thinking card (任务书 §6.2.3 / R11).
 */
const TOOL_KEYWORD_RE = /\b(tool|calling|invoking)\b/i;
const TOOL_NAME_RE = /(?:tool|calling|invoking)\s*[:：]?\s*`?([A-Za-z0-9_\-.]+)`?/i;

export function parseToolKeywordNotice(body: string): ParsedA2uiBlock | null {
  const text = body.trim();
  if (!text || !TOOL_KEYWORD_RE.test(text)) return null;
  const name = text.match(TOOL_NAME_RE)?.[1];
  return {
    type: 'tool_call',
    payload: {
      tool_name: name && name.toLowerCase() !== 'call' ? name : 'tool',
      arguments: {},
      status: 'running',
      confidence: 'low',
      note: text.length > 200 ? `${text.slice(0, 199)}…` : text,
    },
  };
}

/**
 * Parse legacy custom block formats (```card, <details class="thinking">)
 */
export function parseLegacyContent(
  body: string,
  formattedBody?: string
): A2uiParseResult {
  const blocks: ParsedA2uiBlock[] = [];
  let hasThinking = false;
  let hasToolCall = false;

  const content = formattedBody || body;
  const isHtml = !!formattedBody;

  // Regex to match legacy patterns
  const pattern = /(```card\n([\s\S]*?)\n```|(?:&lt;|<)details\s+class="thinking"(?:&gt;|>)([\s\S]*?)(?:&lt;|<\/)details(?:&gt;|>))/g;
  let lastEnd = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(content)) !== null) {
    const start = match.index;
    const end = start + match[0].length;

    // Add text before this match
    if (start > lastEnd) {
      const textBefore = content.slice(lastEnd, start).trim();
      if (textBefore) {
        blocks.push({ type: 'text', text: isHtml ? textBefore : textBefore });
      }
    }

    if (match[2]) {
      // ```card block
      try {
        const payload = JSON.parse(match[2]);
        const isToolCall =
          payload.type === 'tool_call' || payload.tool_name;
        if (isToolCall) {
          blocks.push({ type: 'tool_call', payload });
          hasToolCall = true;
        } else {
          blocks.push({ type: 'card', payload });
        }
      } catch {
        blocks.push({ type: 'text', text: match[2] });
      }
    } else if (match[3]) {
      // <details class="thinking"> block
      const thinkingContent = isHtml
        ? decodeHtmlEntities(match[3])
        : match[3];
      blocks.push({ type: 'thinking', content: thinkingContent });
      hasThinking = true;
    }

    lastEnd = end;
  }

  // Add remaining text
  if (lastEnd < content.length) {
    // With no legacy blocks, use Matrix's readable body for the Markdown
    // renderer rather than displaying formatted_body HTML as literal tags.
    const textAfter = (lastEnd === 0 ? body : content.slice(lastEnd)).trim();
    if (textAfter) {
      blocks.push({ type: 'text', text: textAfter });
    }
  }

  // If no blocks found, treat entire content as text
  if (blocks.length === 0) {
    blocks.push({ type: 'text', text: body });
  }

  return {
    blocks,
    hasA2ui: false,
    hasThinking,
    hasToolCall,
  };
}

/**
 * Hermes tool-call Markdown convention:
 *
 *   🔧 **tool_name**
 *   ```
 *   {"argument": "value"}
 *   ```
 *
 * The agent runtime posts tool invocations as plain Markdown; without this
 * recognition the timeline renders a raw bold line and a wide code fence.
 */
export function parseHermesToolCalls(body: string): ParsedA2uiBlock[] | null {
  if (typeof body !== 'string') return null;
  const pattern = /🔧\s*\*\*([^*\n]+)\*\*\s*\n```[^\n]*\n([\s\S]*?)\n```/g;
  const blocks: ParsedA2uiBlock[] = [];
  let lastEnd = 0;
  let matched = false;

  for (const match of body.matchAll(pattern)) {
    matched = true;
    const start = match.index ?? 0;
    const before = body.slice(lastEnd, start).trim();
    if (before) blocks.push({ type: 'text', text: before });

    const toolName = match[1].trim();
    const rawArguments = (match[2] ?? '').trim();
    let argumentsPayload: Record<string, unknown> | string;
    try {
      const parsed = JSON.parse(rawArguments) as unknown;
      argumentsPayload =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : { value: parsed };
    } catch {
      argumentsPayload = rawArguments ? { value: rawArguments } : {};
    }

    blocks.push({
      type: 'tool_call',
      payload: { tool_name: toolName, arguments: argumentsPayload },
    });
    lastEnd = start + match[0].length;
  }

  if (!matched) return null;

  const after = body.slice(lastEnd).trim();
  if (after) blocks.push({ type: 'text', text: after });
  return blocks;
}

/**
 * Parse non-A2UI blocks (thinking, tool_call, text) from a text segment
 */
function parseNonA2uiBlocks(text: string, isHtml: boolean): ParsedA2uiBlock[] {
  const blocks: ParsedA2uiBlock[] = [];
  const pattern = /(```card\n([\s\S]*?)\n```|(?:&lt;|<)details\s+class="thinking"(?:&gt;|>)([\s\S]*?)(?:&lt;|<\/)details(?:&gt;|>))/g;
  let lastEnd = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;

    if (start > lastEnd) {
      const textBefore = text.slice(lastEnd, start).trim();
      if (textBefore) {
        blocks.push({ type: 'text', text: textBefore });
      }
    }

    if (match[2]) {
      try {
        const payload = JSON.parse(match[2]);
        blocks.push({
          type: payload.type === 'tool_call' || payload.tool_name ? 'tool_call' : 'card',
          payload,
        });
      } catch {
        blocks.push({ type: 'text', text: match[2] });
      }
    } else if (match[3]) {
      blocks.push({
        type: 'thinking',
        content: isHtml ? decodeHtmlEntities(match[3]) : match[3],
      });
    }

    lastEnd = end;
  }

  if (lastEnd < text.length) {
    const remaining = text.slice(lastEnd).trim();
    if (remaining) {
      blocks.push({ type: 'text', text: remaining });
    }
  }

  return blocks;
}

/**
 * Decode HTML entities in A2UI markers
 */
function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

