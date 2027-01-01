# Runtime tool approvals

New requests declare `reply_format: "com.agentteams.answer"` and provide
`context_id`. Dashboard sends one shared decision shape for every Harness:
`com.agentteams.answer: {kind: "tool_approval", confirmation_id, context_id,
agent_id, answer: "approved" | "rejected"}`. The Adapter translates to native
commands/RPCs and retains all native permission checks. `actor` is display
provenance; the Matrix sender is the authority. New Harnesses require no client
command branch. The table below applies only to requests from older adapters.

Ask User is separate: `org.agentteams.run` confirmation cards return
`kind: "ask_user"` and `responses: [{id, selected, custom?}]`. Native questions
and TeamHarness `request_attention` use the same UI. New questions advertise
the same reply format and send owner receipts with `answered`, `cancelled` or
`expired`. Submission remains pending until a receipt; wrong-owner/room
receipts cannot settle it, including across history loading. A pending human
request takes precedence over typing/heartbeat as `waiting_user`; a stopped
Worker remains inactive. Normal questions are not Task blocked states.

QwenPaw and the independent Codex Harness publish `org.agentteams.approval`
in Matrix `m.room.message` content. Dashboard reuses its tool confirmation
card and routes the decision back to the sending Agent as a normal Matrix reply.

```json
{
  "version": 1,
  "runtime": "codex",
  "request_id": "42",
  "context_id": "thread-1:turn-1",
  "status": "pending",
  "tool_name": "commandExecution",
  "parameters": "{\"command\":\"echo probe\"}"
}
```

- `runtime`: one of six adapters — `openclaw`, `qwenpaw`, `hermes`,
  `deepseek-harness`, `openhuman`, `codex`. `codex`, `hermes`,
  `deepseek-harness` and `openhuman` also require `context_id` to prevent reused
  request IDs from matching another turn (`openclaw` / `qwenpaw` do not).
- `request_id`: the runtime's exact ID, never inferred from tool arguments.
- `status`: `pending`, `approved`, `rejected`, `cancelled`, or `expired`.
- Pending requests require `tool_name`. Optional display fields are
  `parameters`, `severity`, `risk_details`, and `expires_at` (Unix milliseconds).
- Receipts carry the same runtime, request and context IDs and come from the
  same Agent in the same room. The Matrix request event ID identifies the card.

Legacy reply commands differ per runtime:

| Runtime | Approve | Deny |
|---|---|---|
| `qwenpaw` | `/approval approve ID` | `/approval deny ID` |
| `codex` | `/approve ID CONTEXT` | `/reject ID CONTEXT` |
| `openclaw` | `/approve ID allow-once` | `/approve ID deny` |
| `hermes` / `deepseek-harness` / `openhuman` | `/agentteams-approval approve ID CONTEXT` | `/agentteams-approval deny ID CONTEXT` |

Codex checks the context before accepting the decision. Delivery to Matrix
displays “已提交，等待运行时确认”; a runtime receipt completes the card. Sending a
decision does not itself mean the tool ran or succeeded. Failed delivery remains
retryable.

QwenPaw needs the matching AgentTeams Matrix channel update. Codex needs the
matching independent Harness update; command/file approvals are supported, while
`requestUserInput` stays on `/answer` and is not converted to tool approval.
Codex must already use an approval policy that requests interactive decisions;
Dashboard does not change sandbox or approval policy.

Old QwenPaw text without an ID stays visible but cannot offer a precise button.
Legacy Tool Guard presentation is preserved. OpenClaw, Hermes, DeepSeek-Harness
and OpenHuman reuse the same `org.agentteams.approval` contract with the reply
commands listed above; receipts are matched on the
`(room, sender, request_id, context_id)` tuple, so all four runtime families
complete the same confirmation card.

## 团队任务的人工审批

管理员在团队成员面板为有效的人类成员选中“协调用户”并保存后，该成员可在本队团队房间请 Leader 建单。只有原始 `spec.humanMembers` 中显式的 `role: coordinator` 授予这项权限。普通成员、跨队用户、旧版姓名字符串、空角色以及仅由 `accessibleTeams` 派生的成员均不因此获权。旧版姓名字符串仍按普通成员保存。成员对象的空角色和缺失角色在面板中显示为普通用户。编辑其他成员或在保存前选回原值时，空串仍提交空串，缺失字段仍省略，以保留 Leader 和 Worker 的原有私聊和群聊资格。显式普通成员不会因此新增通信授权。仅访问成员未选定角色时不写入成员列表。

这类主任务的发起人是人类负责人，可只读跟进本人任务的进度和结果。详情优先显示 `task_origin.requester`，缺失时使用 `requester`，另列现任管理员和负责 Agent（`assigned_to`）。Manager 的转交和私聊权限不变，转交本身不会授予审批权。

发起协调用户和本队现任管理员共用一张任务审批卡，任一方可独立决定。卡片按 Matrix 事件的 `m.mentions.user_ids` 去重显示发卡时的收件人。未提供名单时只说明规则。名单仅用于展示和提醒。

撤权后，任务访问和审批接口会重新核验当前资格，拒绝已无相应权限的请求。另一方仍有资格时可独立决定，双方均无资格则暂停。Controller 在后台同步房间成员，Matrix 任务房间清退可能延迟。清退完成前，原成员仍可能收到新消息，已同步的历史消息无法收回。

任务审批使用 `task_review` 和 `POST /api/agentteams/tasks/{taskId}/review-decision`。首个写入成功的决定生效，同向重试返回原结果，管理员也不能覆盖。收到 403 时核对登录账号及当前角色，收到 409 时刷新任务查看已有决定或最新提交。旧提交的卡片不能审批新提交。
