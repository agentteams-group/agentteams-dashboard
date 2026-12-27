import { describe, expect, it } from 'vitest';
import type { DisplayMessage } from '@/hooks/use-matrix';
import { coalesceWorkerTurns } from './AgentTurnGrouper';

function workerMessage(overrides: Partial<DisplayMessage> & Pick<DisplayMessage, 'id' | 'content' | 'timestamp'>): DisplayMessage {
  return {
    sender: '@ceshi:example.test',
    senderShort: 'ceshi',
    type: 'm.text',
    isMe: false,
    workerName: 'ceshi',
    runtime: 'qwenpaw',
    rawContent: { msgtype: 'm.text' },
    eventId: overrides.id,
    ...overrides,
  };
}

function notice(id: string, content: string, timestamp: number, threadId?: string): DisplayMessage {
  return workerMessage({
    id,
    content,
    timestamp,
    type: 'm.notice',
    rawContent: { msgtype: 'm.notice' },
    threadId,
    isThreadReply: Boolean(threadId),
  });
}

describe('coalesceWorkerTurns', () => {
  it('folds approval submission and receipt into the matching card, retaining jump targets', () => {
    const scope = { version: 1, runtime: 'codex', context_id: 'thread:turn', request_id: '1' };
    const card = workerMessage({ id: '$card', timestamp: 1, content: 'Request',
      rawContent: { 'org.agentteams.approval': { ...scope, status: 'pending', tool_name: 'mcp' } } });
    const answer = workerMessage({ id: '$submit', timestamp: 2, content: '批准请求 1', isMe: true, sender: '@me:test',
      rawContent: { 'com.agentteams.answer': { kind: 'tool_approval', confirmation_id: '1', context_id: scope.context_id, agent_id: card.sender, answer: 'approved' } } });
    const receipt = workerMessage({ id: '$receipt', timestamp: 4, content: 'Accepted',
      rawContent: { 'org.agentteams.approval': { ...scope, status: 'approved' } } });
    const other = { ...receipt, sender: '@other:test', id: '$other', eventId: '$other' };
    const question = { ...answer, id: '$question', rawContent: { 'com.agentteams.answer': { kind: 'ask_user', answer: 'approved', confirmation_id: '1' } } };
    const result = coalesceWorkerTurns([card, answer, question, other, receipt]);
    expect(result.map(m => m.id)).toEqual(['$card', '$question', '$other']);
    expect(result[0].sourceEventIds).toEqual(expect.arrayContaining(['$submit', '$receipt']));
    expect(card.sourceEventIds).toBeUndefined();
    expect(result[0].approvalReceipt).toMatchObject({ status: 'answered', answer: 'approved', actor: card.sender });
    expect(coalesceWorkerTurns([card, answer, other])[0].approvalReceipt).toBeUndefined();
    const wrong = { ...receipt, rawContent: { 'org.agentteams.approval': { ...scope, runtime: 'qwenpaw', status: 'approved' } } };
    expect(coalesceWorkerTurns([card, wrong])).toEqual([card, wrong]);
    expect(coalesceWorkerTurns([answer, receipt])).toEqual([answer, receipt]);
    expect(coalesceWorkerTurns([card, { ...answer, status: 'error' }])).toHaveLength(2);
  });

  it('leaves workflow notifications outside the ordinary answer', () => {
    const result = coalesceWorkerTurns([
      workerMessage({ id: 'answer', content: '项目已启动', timestamp: 1 }),
      workerMessage({ id: 'flow', content: '[ProjectFlow] plan_dag: 计划已创建', timestamp: 2 }),
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].content).toBe('项目已启动');
    expect(result[1].id).toBe('flow');
  });
  it('folds a QwenPaw step stream into one message with a single process run', () => {
    const messages: DisplayMessage[] = [
      notice('root', '处理中...', 1_000),
      notice('thinking', 'Let me check the renderer.', 2_000, 'root'),
      workerMessage({
        id: 'tool',
        content: '🔧 **execute_shell_command**\n```\n{"command":"ls"}\n```',
        timestamp: 3_000,
        threadId: 'root',
        isThreadReply: true,
      }),
      workerMessage({ id: 'answer', content: '全部对上了。', timestamp: 4_000, threadId: 'root', isThreadReply: true }),
      workerMessage({
        id: 'file',
        content: '[File: file:///tmp/musk_plane.html]',
        timestamp: 5_000,
        threadId: 'root',
        isThreadReply: true,
      }),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({
      id: 'root',
      workerName: 'ceshi',
      timestamp: 5_000,
      content: '全部对上了。\n\n[File: file:///tmp/musk_plane.html]',
    });
    expect(turns[0].sourceEventIds).toEqual(['root', 'thinking', 'tool', 'answer', 'file']);
    expect(turns[0].precomputedBlocks?.map((block) => block.type)).toEqual([
      'thinking',
      'tool_call',
      'text',
    ]);
    // All streamed output collapses into one continuous answer bubble.
    expect(turns[0].precomputedBlocks?.[2].text).toBe(
      '全部对上了。\n\n[File: file:///tmp/musk_plane.html]',
    );
    // The run placeholder never becomes an output bubble.
    expect(turns[0].precomputedBlocks?.some((block) => block.text === '处理中...')).toBe(false);
  });

  it('folds a placeholder whose final edit sorts after its thread steps', () => {
    // QwenPaw edits the root placeholder with the finished answer, so the root
    // lands after the thread replies it opened. The turn must still be one run
    // anchored on the root event.
    const messages: DisplayMessage[] = [
      notice('thinking', '先看渲染入口', 2_000, 'root'),
      workerMessage({
        id: 'tool',
        content: '🔧 **execute_shell_command**\n```\n{"command":"ls"}\n```',
        timestamp: 3_000,
        threadId: 'root',
        isThreadReply: true,
      }),
      workerMessage({
        id: 'root',
        content: '最终答案',
        timestamp: 4_000,
        revisionCount: 1,
      }),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({ id: 'root', eventId: 'root', content: '最终答案' });
    expect(turns[0].sourceEventIds).toEqual(['thinking', 'tool', 'root']);
    expect(turns[0].precomputedBlocks?.map((block) => block.type)).toEqual([
      'thinking',
      'tool_call',
      'text',
    ]);
  });

  it('keeps a non-worker message between turns as its own tile', () => {
    const human: DisplayMessage = {
      id: 'human',
      sender: '@admin:example.test',
      senderShort: 'admin',
      content: '继续',
      timestamp: 3_500,
      type: 'm.text',
      isMe: false,
      rawContent: { msgtype: 'm.text' },
      eventId: 'human',
    };
    const messages: DisplayMessage[] = [
      notice('root-1', '处理中...', 1_000),
      notice('thinking-1', '第一步', 2_000, 'root-1'),
      human,
      notice('root-2', '处理中...', 4_000),
      notice('thinking-2', '第二步', 5_000, 'root-2'),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns.map((turn) => turn.id)).toEqual(['root-1', 'human', 'root-2']);
    expect(turns[0].sourceEventIds).toEqual(['root-1', 'thinking-1']);
    expect(turns[2].sourceEventIds).toEqual(['root-2', 'thinking-2']);
  });

  it('does not fold interactive confirmations into the turn', () => {
    const confirmation = workerMessage({
      id: 'confirm',
      content: 'Waiting for approval / 等待审批\nTool / 工具: run_shell\nType /approve to approve, or send any message to deny.',
      timestamp: 2_500,
    });
    const messages: DisplayMessage[] = [
      notice('root', '处理中...', 1_000),
      notice('thinking', '准备执行', 2_000, 'root'),
      confirmation,
      notice('thinking-2', '继续执行', 3_000, 'root'),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns.map((turn) => turn.id)).toEqual(['root', 'confirm', 'thinking-2']);
  });

  it('leaves a text-only agent sequence as individual bubbles', () => {
    const messages: DisplayMessage[] = [
      workerMessage({ id: 'first', content: '第一段', timestamp: 1_000 }),
      workerMessage({ id: 'second', content: '第二段', timestamp: 2_000 }),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns.map((turn) => turn.id)).toEqual(['first', 'second']);
  });

  it('does not absorb the next run placeholder into the previous answer', () => {
    // QwenPaw opens every run with a top-level "处理中..." root and later edits
    // it into the answer. The next run's placeholder is a different top-level
    // event; appending it as output glued adjacent turns together.
    const messages: DisplayMessage[] = [
      workerMessage({ id: 'root-1', content: '第一轮答案', timestamp: 1_000, revisionCount: 1 }),
      notice('root-2', '处理中...', 2_000),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns.map((turn) => turn.id)).toEqual(['root-1', 'root-2']);
    expect(turns[0].content).toBe('第一轮答案');
    expect(turns[1].content).toBe('处理中...');
  });

  it('does not merge two unedited placeholders from adjacent runs', () => {
    const messages: DisplayMessage[] = [
      notice('root-1', '处理中...', 1_000),
      notice('root-2', '处理中...', 2_000),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns.map((turn) => turn.id)).toEqual(['root-1', 'root-2']);
  });

  it('splits a turn when the next step arrives after a long quiet period', () => {
    const messages: DisplayMessage[] = [
      notice('root-1', '处理中...', 1_000),
      notice('thinking-1', '第一步', 2_000, 'root-1'),
      notice('root-2', '处理中...', 11 * 60 * 1000),
      notice('thinking-2', '第二步', 11 * 60 * 1000 + 1_000, 'root-2'),
    ];

    const turns = coalesceWorkerTurns(messages);

    expect(turns.map((turn) => turn.id)).toEqual(['root-1', 'root-2']);
  });
});
