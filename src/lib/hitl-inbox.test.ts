import { beforeEach, describe, expect, it } from 'vitest';
import type { MatrixEvent } from '@/lib/matrix-api';
import {
  expireRoomConfirmations,
  extractConfirmationFromEvent,
  hitlResolutionKind,
  ingestHitlTimelineEvents,
  isHitlResolutionReply,
  selectConfirmationList,
  setTaskReviewAudience,
  useHitlInboxStore,
  type HitlConfirmation,
} from '@/lib/hitl-inbox';

const TOOL_GUARD_BODY = `⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{ "command": "ls" }

💡 Triggered by tool guardrails
Type /approve to approve, or send any message to deny.`;

// #235：QwenPaw 工具护栏通道审批模板（format_channel_approval_body）。
const RUNTIME_APPROVAL_BODY = `\u{1F6E1}\u{FE0F} **Approval Required**

\u2022 **Tool**: \`execute_shell_command\`
\u2022 **Severity**: \u{1F534} CRITICAL
\u2022 **Findings**: 2

**Risk Details:**
- [CRITICAL] 递归删除高危命令

**Parameters:**
\`\`\`json
{ "command": "rm -rf /tmp/build" }
\`\`\`

\u{1F4A1} **Actions**
- Approve: \`/approval approve\`
- Deny: \`/approval deny\`
- Cancel: \`/approval cancel\`
- List: \`/approval list\``;

function msg(
  eventId: string,
  sender: string,
  ts: number,
  extra: Record<string, unknown> = {},
): MatrixEvent {
  return {
    event_id: eventId,
    sender,
    type: 'm.room.message',
    origin_server_ts: ts,
    content: { msgtype: 'm.text', body: '', ...extra },
  };
}

function interventionMsg(
  eventId: string,
  sender: string,
  ts: number,
  confirmationId: string,
  question = '请选择页面类型',
): MatrixEvent {
  return msg(eventId, sender, ts, {
    body: question,
    'org.agentteams.run': {
      version: '1',
      blocks: [
        {
          type: 'confirmation',
          tool_name: 'ask_human',
          confirmation_id: confirmationId,
          question,
          options: [{ id: 'landing', label: '落地页' }],
        },
      ],
    },
  });
}

describe('isHitlResolutionReply', () => {
  it('uses the original message relation for id-less feedback without resolving another request', () => {
    const store = useHitlInboxStore.getState();
    store.clearConfirmations();
    ingestHitlTimelineEvents('!feedback', [msg('$first', '@worker:test', 1, { body: RUNTIME_APPROVAL_BODY }), msg('$second', '@worker:test', 2, { body: RUNTIME_APPROVAL_BODY })], '@me:test');
    const body = '【审批意见】\n审批意见：同意本次操作';
    store.resolveRoomReply('!feedback', '@me:test', body, '@me:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(2);
    store.resolveRoomReply('!feedback', '@me:test', body, '@me:test', '$second');
    expect(Object.values(useHitlInboxStore.getState().confirmations).map(item => item.eventId)).toEqual(['$first']);
    expect(useHitlInboxStore.getState().resolutions['$second'].answer).toBe(body);
    store.clearConfirmations();
  });

  it('does not turn feedback into an authoritative result for a native request id', () => {
    const store = useHitlInboxStore.getState();
    store.clearConfirmations();
    ingestHitlTimelineEvents('!feedback', [msg('$bound', '@worker:test', 1, { body: RUNTIME_APPROVAL_BODY + '\nRequest ID: req-bound' })], '@me:test');
    store.resolveRoomReply('!feedback', '@me:test', '【审批意见】\n审批意见：同意本次操作', '@me:test', '$bound');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(1);
    expect(useHitlInboxStore.getState().resolutions['$bound']).toBeUndefined();
    store.clearConfirmations();
  });
  it('recognises /approve and 拒绝', () => {
    expect(isHitlResolutionReply('/approve')).toBe(true);
    expect(isHitlResolutionReply('  拒绝  ')).toBe(true);
    expect(isHitlResolutionReply('ok')).toBe(false);
  });

  it('recognises multilingual approve/deny keywords case-insensitively (FUNC-07)', () => {
    expect(isHitlResolutionReply('Approve')).toBe(true);
    expect(isHitlResolutionReply('DENY')).toBe(true);
    expect(isHitlResolutionReply(' reject ')).toBe(true);
    expect(isHitlResolutionReply('同意')).toBe(true);
    expect(isHitlResolutionReply('批准')).toBe(true);
    expect(isHitlResolutionReply('驳回')).toBe(true);
    expect(isHitlResolutionReply('/reject')).toBe(true);
    // Non-exact phrases must not resolve.
    expect(isHitlResolutionReply('I approve this')).toBe(false);
    expect(isHitlResolutionReply('拒绝执行')).toBe(false);
    expect(isHitlResolutionReply('')).toBe(false);
  });

  it('recognises intervention answers beginning with the reply marker', () => {
    expect(isHitlResolutionReply('【干预答复】\nA1：按模块')).toBe(true);
    expect(isHitlResolutionReply('  【干预答复】\nA1：自定义')).toBe(true);
    expect(isHitlResolutionReply('答复：【干预答复】\nA1：按模块')).toBe(false);
  });

  it('ignores the @mention prefix added in worker/team rooms', () => {
    expect(isHitlResolutionReply('@worker:matrix-local.agentteams.io:18080 【干预答复】\nA1：按模块')).toBe(true);
    expect(isHitlResolutionReply('@worker /approve')).toBe(true);
    expect(isHitlResolutionReply('@质检员:test 拒绝')).toBe(true);
    expect(isHitlResolutionReply('@worker 请批准这个方案')).toBe(false);
  });

  it('recognises the /approval command family as a verdict (#235)', () => {
    expect(hitlResolutionKind('/approval approve')).toBe('verdict');
    expect(hitlResolutionKind('/approval deny 证据不足')).toBe('verdict');
    expect(hitlResolutionKind('/approval cancel req-1')).toBe('verdict');
    expect(isHitlResolutionReply('/approval approve req-abc-123')).toBe(true);
    expect(isHitlResolutionReply('@worker /approval deny req-abc-123')).toBe(true);
    expect(isHitlResolutionReply('/APPROVAL Approve')).toBe(true);
    // 查询类命令不是裁决：list 不得收掉待办。
    expect(hitlResolutionKind('/approval list')).toBeNull();
    expect(isHitlResolutionReply('/approval list')).toBe(false);
  });
});

describe('extractConfirmationFromEvent', () => {
  it('extracts a Tool Guard confirmation prompt', () => {
    const event = msg('$c1', '@agent:test', 1000, { body: TOOL_GUARD_BODY });
    const item = extractConfirmationFromEvent(event, '!room:test');
    expect(item).toEqual(
      expect.objectContaining({
        id: '!room:test:$c1',
        roomId: '!room:test',
        eventId: '$c1',
        toolName: 'execute_shell_command',
        triggeredBy: 'Tool Guard / 工具护栏',
        approveReply: '/approve',
        rejectReply: '拒绝',
      }),
    );
  });

  it('extracts a v1 org.agentteams.run confirmation by confirmation_id', () => {
    const event = msg('$c2', '@agent:test', 2000, {
      body: 'irrelevant',
      'org.agentteams.run': {
        version: '1',
        blocks: [
          {
            type: 'confirmation',
            tool_name: 'write_file',
            confirmation_id: 'conf-9',
            parameters: '{ "path": "/tmp/a" }',
          },
        ],
      },
    });
    const item = extractConfirmationFromEvent(event, '!room:test');
    expect(item).toEqual(
      expect.objectContaining({
        id: 'conf-9',
        toolName: 'write_file',
        parameters: '{ "path": "/tmp/a" }',
      }),
    );
  });

  it('reads confirmation content from m.replace new_content', () => {
    const event = msg('$edit', '@agent:test', 3000, {
      body: '* fallback',
      'm.relates_to': { rel_type: 'm.replace', event_id: '$root' },
      'm.new_content': { msgtype: 'm.text', body: TOOL_GUARD_BODY },
    });
    const item = extractConfirmationFromEvent(event, '!room:test');
    expect(item?.eventId).toBe('$root');
    expect(item?.id).toBe('!room:test:$root');
    expect(item?.toolName).toBe('execute_shell_command');
  });

  it('returns null for ordinary messages', () => {
    const event = msg('$n', '@agent:test', 1000, { body: 'hello' });
    expect(extractConfirmationFromEvent(event, '!room:test')).toBeNull();
  });

  it('extracts the QwenPaw runtime approval template with severity and risk details (#235)', () => {
    const event = msg('$a1', '@agent:test', 4000, { body: RUNTIME_APPROVAL_BODY });
    const item = extractConfirmationFromEvent(event, '!room:test');
    expect(item).toEqual(
      expect.objectContaining({
        // 模板不带请求 ID：id 回落 room:event，requestId 为空。
        id: '!room:test:$a1',
        toolName: 'execute_shell_command',
        severity: 'CRITICAL',
        riskDetails: '[CRITICAL] 递归删除高危命令',
        approveReply: '/approval approve',
        rejectReply: '/approval deny',
      }),
    );
    expect(item?.requestId).toBeUndefined();
    expect(item?.parameters).toContain('rm -rf /tmp/build');
  });

  it('keeps the request id of a runtime approval variant for precise binding (#235)', () => {
    const event = msg('$a2', '@agent:test', 4100, {
      body: RUNTIME_APPROVAL_BODY
        .replace('\u2022 **Findings**: 2', '\u2022 **Findings**: 2\n\u2022 **Request ID**: `req-abc-123`'),
    });
    const item = extractConfirmationFromEvent(event, '!room:test');
    expect(item?.requestId).toBe('req-abc-123');
    expect(item?.id).toBe('$a2');
    expect(item?.approveReply).toBe('/approval approve req-abc-123');
    expect(item?.rejectReply).toBe('/approval deny req-abc-123');
  });

  it('passes v1 severity / risk_details through to the inbox item (#235)', () => {
    const event = msg('$a3', '@agent:test', 4200, {
      body: 'irrelevant',
      'org.agentteams.run': {
        version: '1',
        blocks: [
          {
            type: 'confirmation',
            tool_name: 'bash',
            confirmation_id: 'conf-sev',
            severity: 'HIGH',
            risk_details: '- [HIGH] 写系统路径',
          },
        ],
      },
    });
    const item = extractConfirmationFromEvent(event, '!room:test');
    expect(item).toEqual(
      expect.objectContaining({
        id: 'conf-sev',
        requestId: 'conf-sev',
        severity: 'HIGH',
        riskDetails: '- [HIGH] 写系统路径',
      }),
    );
  });
});

describe('useHitlInboxStore', () => {
  beforeEach(() => {
    useHitlInboxStore.setState({
      confirmations: {},
      resolutions: {},
      pendingChatRoomId: null,
      pendingProjectKey: null,
    });
  });

  it('expires only the deleted room and ignores a replayed approval', () => {
    const store = useHitlInboxStore.getState();
    const old = extractConfirmationFromEvent(msg('$a', '@agent:test', 1000, { body: TOOL_GUARD_BODY }), '!gone')!;
    const live = { ...old, id: '$b', eventId: '$b', roomId: '!live' };
    store.upsertConfirmation(old);
    store.upsertConfirmation(live);
    expireRoomConfirmations(new Set(['!gone']));
    store.upsertConfirmation(old);
    expect(useHitlInboxStore.getState().resolutions[old.id]?.status).toBe('expired');
    expect(Object.values(useHitlInboxStore.getState().confirmations)).toEqual([live]);
  });

  it('upserts, lists newest first, and drops by event id', () => {
    const older = extractConfirmationFromEvent(
      msg('$a', '@agent:test', 1000, { body: TOOL_GUARD_BODY }),
      '!r1',
    )!;
    const newer = extractConfirmationFromEvent(
      msg('$b', '@agent:test', 2000, {
        body: TOOL_GUARD_BODY.replace('execute_shell_command', 'write_file'),
      }),
      '!r1',
    )!;
    useHitlInboxStore.getState().upsertConfirmation(older);
    useHitlInboxStore.getState().upsertConfirmation(newer);
    expect(selectConfirmationList(useHitlInboxStore.getState().confirmations).map((c) => c.eventId)).toEqual([
      '$b',
      '$a',
    ]);
    useHitlInboxStore.getState().dropByEventId('!r1', '$a');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(1);
  });

  it('resolves the oldest pending confirmation in a room on /approve', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$c1', '@agent:test', 1000, { body: TOOL_GUARD_BODY }),
        msg('$c2', '@agent:test', 2000, {
          body: TOOL_GUARD_BODY.replace('execute_shell_command', 'write_file'),
        }),
      ],
      '@user:test',
    );
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(2);
    ingestHitlTimelineEvents(
      '!r1',
      [msg('$reply', '@user:test', 3000, { body: '/approve' })],
      '@user:test',
    );
    const remaining = selectConfirmationList(useHitlInboxStore.getState().confirmations);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].eventId).toBe('$c2');
  });

  it('does not guess which request an ID-less QwenPaw command resolves', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$c1', '@agent:test', 1000, { body: TOOL_GUARD_BODY }),
        msg('$a1', '@agent:test', 2000, { body: RUNTIME_APPROVAL_BODY }),
      ],
      '@user:test',
    );
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(2);
    ingestHitlTimelineEvents(
      '!r1',
      [msg('$reply', '@user:test', 3000, { body: '@agent:test /approval approve' })],
      '@user:test',
    );
    const remaining = selectConfirmationList(useHitlInboxStore.getState().confirmations);
    expect(remaining).toHaveLength(2);
  });

  it('does not let /approval list consume a pending approval', () => {
    ingestHitlTimelineEvents('!r1', [msg('$a1', '@agent:test', 1000, { body: RUNTIME_APPROVAL_BODY })], '@user:test');
    ingestHitlTimelineEvents('!r1', [msg('$q', '@user:test', 2000, { body: '/approval list' })], '@user:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(1);
  });

  it('resolves a pending confirmation from a cross-client intervention reply', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [interventionMsg('$q1', '@agent:test', 1000, 'conf-1')],
      '@user:test',
    );
    const answer = '@agent:test 【干预答复】\nA1：按模块';
    ingestHitlTimelineEvents(
      '!r1',
      [msg('$reply', '@user:test', 2000, { body: answer })],
      '@user:test',
    );

    const state = useHitlInboxStore.getState();
    expect(state.confirmations).toEqual({});
    expect(state.resolutions['conf-1']).toEqual(
      expect.objectContaining({
        status: 'answered',
        actor: '@user:test',
        answer,
        timestamp: expect.any(Number),
      }),
    );
  });

  it('does not let an intervention answer resolve an older unrelated tool approval', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$guard', '@agent:test', 1000, { body: TOOL_GUARD_BODY }),
        interventionMsg('$q1', '@agent:test', 2000, 'conf-1'),
      ],
      '@user:test',
    );
    ingestHitlTimelineEvents(
      '!r1',
      [msg('$reply', '@user:test', 3000, { body: '@agent:test 【干预答复】\nA1：落地页' })],
      '@user:test',
    );

    const state = useHitlInboxStore.getState();
    expect(Object.keys(state.confirmations)).toEqual(['!r1:$guard']);
    expect(state.resolutions['conf-1']?.status).toBe('answered');
    expect(state.resolutions['!r1:$guard']).toBeUndefined();
  });

  it('uses the m.reference relation to resolve the exact card among several pending', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        interventionMsg('$q1', '@agent:test', 1000, 'conf-1', '第一问'),
        interventionMsg('$q2', '@agent:test', 2000, 'conf-2', '第二问'),
      ],
      '@user:test',
    );
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$reply', '@user:test', 3000, {
          body: '【干预答复】\nA1：落地页',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$q2' },
        }),
      ],
      '@user:test',
    );

    const state = useHitlInboxStore.getState();
    expect(Object.keys(state.confirmations)).toEqual(['conf-1']);
    expect(state.resolutions['conf-2']?.status).toBe('answered');
    expect(state.resolutions['conf-1']).toBeUndefined();
  });

  it('does not fall through to another card when the referenced card was already resolved locally', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        interventionMsg('$q1', '@agent:test', 1000, 'conf-1', '第一问'),
        interventionMsg('$q2', '@agent:test', 2000, 'conf-2', '第二问'),
      ],
      '@user:test',
    );
    useHitlInboxStore.getState().resolveConfirmation('conf-2', '@user:test', '本地已答');
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$reply', '@user:test', 3000, {
          body: '【干预答复】\nA1：落地页',
          'm.relates_to': { rel_type: 'm.reference', event_id: '$q2' },
        }),
      ],
      '@user:test',
    );

    const state = useHitlInboxStore.getState();
    expect(Object.keys(state.confirmations)).toEqual(['conf-1']);
    expect(state.resolutions['conf-1']).toBeUndefined();
  });

  it('uses the m.in_reply_to relation for a manual reply to a specific card', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$c1', '@agent:test', 1000, { body: TOOL_GUARD_BODY }),
        msg('$c2', '@agent:test', 2000, {
          body: TOOL_GUARD_BODY.replace('execute_shell_command', 'write_file'),
        }),
      ],
      '@user:test',
    );
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$reply', '@user:test', 3000, {
          body: '/approve',
          'm.relates_to': { 'm.in_reply_to': { event_id: '$c2' } },
        }),
      ],
      '@user:test',
    );

    const remaining = Object.keys(useHitlInboxStore.getState().confirmations);
    expect(remaining).toEqual(['!r1:$c1']);
  });

  it('does not resurrect a resolved request when its old event is reingested', () => {
    const request = msg('$c1', '@agent:test', 1000, { body: TOOL_GUARD_BODY });
    ingestHitlTimelineEvents('!r1', [request], '@user:test');
    ingestHitlTimelineEvents(
      '!r1',
      [msg('$reply', '@user:test', 2000, { body: '/approve' })],
      '@user:test',
    );
    ingestHitlTimelineEvents('!r1', [request], '@user:test');

    const state = useHitlInboxStore.getState();
    expect(state.confirmations).toEqual({});
    expect(state.resolutions['!r1:$c1']?.status).toBe('answered');
  });

  it('drops a confirmation when m.replace replaces it with non-confirmation content', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [msg('$root', '@agent:test', 1000, { body: TOOL_GUARD_BODY })],
      '@user:test',
    );
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toHaveLength(1);
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$edit', '@agent:test', 2000, {
          body: '* done',
          'm.relates_to': { rel_type: 'm.replace', event_id: '$root' },
          'm.new_content': { msgtype: 'm.text', body: '已完成' },
        }),
      ],
      '@user:test',
    );
    expect(useHitlInboxStore.getState().confirmations).toEqual({});
  });

  it('removes a persisted false choice when the original report is reingested', () => {
    ingestHitlTimelineEvents('!r1', [msg('$other', '@agent:test', 1000, { body: TOOL_GUARD_BODY })], '@user:test');
    useHitlInboxStore.getState().upsertConfirmation({
      id: 'heuristic:$report:0', roomId: '!r1', eventId: '$report', sender: '@agent:test',
      toolName: 'ask_human', approveReply: '', rejectReply: '', timestamp: 2000,
    });
    ingestHitlTimelineEvents('!r1', [msg('$report', '@agent:test', 2000, {
      body: '收到，确认任务 -02 验收闭环，我转入待命：\n1. 任务已完结。\n2. 交付物已冻结。',
    })], '@user:test');
    expect(Object.keys(useHitlInboxStore.getState().confirmations)).toEqual(['!r1:$other']);
  });

  it('ingests historical chunks newest-first without missing a later /approve', () => {
    ingestHitlTimelineEvents(
      '!r1',
      [
        msg('$reply', '@user:test', 2000, { body: '/approve' }),
        msg('$c1', '@agent:test', 1000, { body: TOOL_GUARD_BODY }),
      ],
      '@user:test',
    );
    expect(useHitlInboxStore.getState().confirmations).toEqual({});
  });
});

/**
 * 方案 v3 C-4：待办既不能在刷新后丢，也不能被列表上限静默吃掉 ——
 * 一条被删掉的干预等于任务永远卡在 blocked 且没人知道。
 */
describe('待办不截断与持久化（C-4）', () => {
  beforeEach(() => {
    useHitlInboxStore.setState({
      confirmations: {},
      resolutions: {},
      pendingChatRoomId: null,
      pendingProjectKey: null,
    });
  });

  function pendingAt(index: number): HitlConfirmation {
    return {
      id: `$card${index}`,
      roomId: '!r1',
      eventId: `$e${index}`,
      sender: '@agent:test',
      toolName: 'execute_shell_command',
      approveReply: '/approve',
      rejectReply: '拒绝',
      timestamp: 1000 + index * 1000,
    };
  }

  it('超出旧上限的待办全部保留，最旧的那条不再被静默丢弃', () => {
    for (let i = 0; i < 60; i += 1) {
      useHitlInboxStore.getState().upsertConfirmation(pendingAt(i));
    }
    const list = selectConfirmationList(useHitlInboxStore.getState().confirmations);
    expect(list).toHaveLength(60);
    expect(list.map((c) => c.id)).toContain('$card0');
  });

  it('已裁决记录仍按上限收敛（它只用于去重，掉出去不丢待办）', () => {
    for (let i = 0; i < 60; i += 1) {
      useHitlInboxStore.getState().upsertConfirmation(pendingAt(i));
      useHitlInboxStore.getState().resolveConfirmation(`$card${i}`, '@user:test');
    }
    expect(Object.keys(useHitlInboxStore.getState().resolutions)).toHaveLength(50);
    expect(useHitlInboxStore.getState().confirmations).toEqual({});
  });

  it('持久化只存待办与已裁决，一次性深链指针不落盘', () => {
    useHitlInboxStore.getState().setPendingChatRoomId('!r1');
    useHitlInboxStore.getState().setPendingProjectKey({ id: 'p1', team: 't1' });
    useHitlInboxStore.getState().upsertConfirmation(pendingAt(0));

    const options = useHitlInboxStore.persist.getOptions();
    expect(options.name).toBe('agentteams-hitl-inbox');
    const partial = options.partialize?.(useHitlInboxStore.getState()) as Record<string, unknown>;
    expect(Object.keys(partial).sort()).toEqual(['confirmations', 'resolutions']);
    expect(Object.keys(partial.confirmations as Record<string, unknown>)).toEqual(['$card0']);
  });
});

describe('task review pagination', () => {
  it.each(['split', 'same', 'all receipts first', 'oldest first'])('keeps decisions final across refreshes: %s', order => {
    const room = '!history:test';
    const viewer = '@new:test';
    const store = useHitlInboxStore.getState();
    store.clearConfirmations();
    const ingest = (...events: MatrixEvent[]) => ingestHitlTimelineEvents(room, events, viewer);
    const card = (i: number, status: string, context = 'sub-' + i) =>
      msg('$' + status + context, '@lead:test', i * 2 + Number(status !== 'pending'), {
        'm.mentions': { user_ids: ['@former:test'] },
        'org.agentteams.approval': {
          version: 1, runtime: 'task', request_id: 'task-review-v1:' + i, task_id: 'exec-' + i,
          context_id: context, status, reply_format: 'task_review', tool_name: 'Review',
        },
      });
    const pending = Array.from({ length: 60 }, (_, i) => card(60 - i, 'pending'));
    const decided = pending.map((_, i) => card(60 - i, 'approved'));
    setTaskReviewAudience(room, viewer, true);
    if (order === 'all receipts first') decided.forEach(event => ingest(event));
    pending.forEach((event, i) => {
      if (order === 'same') ingest(decided[i], event);
      else {
        if (order === 'split') ingest(decided[i]);
        ingest(event);
        if (order === 'oldest first') ingest(decided[i]);
      }
    });
    const ids = () => Object.keys(useHitlInboxStore.getState().confirmations);
    expect(ids()).toEqual([]);
    setTaskReviewAudience(room, viewer, true);
    expect(ids()).toEqual([]);
    setTaskReviewAudience(room, viewer, false);
    ingest(card(1, 'pending', 'new-context'), pending[0]);
    expect(ids()).toEqual([]);
    for (let refresh = 0; refresh < 2; refresh++) {
      setTaskReviewAudience(room, viewer, true);
      expect(ids()).toEqual(['$pendingnew-context']);
    }
    store.clearConfirmations();
  });
});
