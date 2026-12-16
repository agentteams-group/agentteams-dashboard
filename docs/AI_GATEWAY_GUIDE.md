# AI 网关与多服务商路由指南

本指南说明当前 Dashboard 的配置与验证边界，不记录某个环境的账号、地址或部署快照。界面操作见[模型配置教程](../MODEL_SETUP_GUIDE.md)。

## 1. 管理面与数据面是不同链路

```text
浏览器 → Dashboard → Controller 模型资产/网关管理 API
                          │
                          └→ Higress Console（按部署与能力选择）

Worker / Manager Harness → Gateway 数据面 → Provider 上游模型服务
```

| 层 | 职责 | 凭据边界 |
| --- | --- | --- |
| Dashboard | 登录、权限检查、管理界面与 API 代理 | Dashboard 会话或部署所用身份认证 |
| Controller | 配置保存/同步、运行时生成、Consumer 管理与 Harness 探测协调 | Controller 用户/服务凭据，不等于 Consumer key |
| Higress Console | Provider、AI Route 等管理资源 | 独立管理会话；不向 Worker 下发管理登录凭据 |
| Gateway 数据面 | 匹配模型路由、认证 Consumer、代理 LLM/MCP | Consumer key-auth，通常以 Bearer 传递 |
| Provider | 实际上游模型服务 | 服务商 API Key，由管理端保存，不放入公共文档或示例请求日志 |

端口、域名、管理认证方式由部署决定。不要使用文档中的示例主机作为真实部署，也不要保留默认管理密码或公开 Console 管理端口。密钥配置、轮换和披露边界见[安全说明](../SECURITY.md)。

### Controller 优先与兼容降级

非 external 模式下，Dashboard 优先使用 Controller 管理模型资产和网关配置。支持该能力的 Controller 可负责连接保存与受管路由同步；旧版能力缺失时才走 Console 兼容路径。

`src/app/api/higress/controller-helper.ts` 只在能力未实现（404/405/501）且允许降级时切换路径；认证失败（401/403）、校验错误与真实上游故障不能靠降级掩盖。Console 会话不可用时，模型页还可在支持的 Controller 上显示 L1 只读路由目录，**只读目录可见不等于具有写入权限**。

### external 模式

`AGENTTEAMS_HIGRESS_ADAPTER_MODE=external` 使用外部 Console 管理链路，要求有效的 Console 会话；Gateway 数据面由 `AGENTTEAMS_AI_GATEWAY_URL` 指向，管理地址可通过 `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` 独立配置。不要把 Console URL 填成 Worker 的模型访问地址。

external 按请求 `model` 别名和 AI Route 解析上游，Dashboard 拒绝非空 `modelProvider` 覆盖。相关请求别名不可解析返回 `409`，读取 Console 配置失败返回 `503`。创建 Worker 界面会将多上游显示为连接组而不发送覆盖字段；其他通用编辑入口仍可能带入该字段，不能据此认定 external 支持直接指定 Provider。

嵌入模式可能不启用 Gateway 数据面，此时 Controller 可直连 Provider。请先查看「资产中心 → 模型」顶部的运行时访问方式，再判断实际链路。

## 2. 两种 URL 与一种应用路径

| 配置 | 含义 | 示例（非部署数据） |
| --- | --- | --- |
| Provider API 地址 / `rawConfigs.openaiCustomUrl` | Gateway 或探测端访问上游服务的 Base URL | `https://models.example.test/compatible-mode/v1` |
| 网关路径前缀 / AI Route `pathPredicate.matchValue` | 客户端请求在 Gateway 上的入口匹配路径 | 常规默认 `/v1` |
| Dashboard `NEXT_PUBLIC_BASE_PATH` | Dashboard 自己的页面/API 子路径，构建时确定 | root 为空，unified 为 `/dashboard` |

这三个值不能互相代替。

常规兼容模型请求通常访问 Gateway 的 `/v1/chat/completions`，上游则可能是 `/compatible-mode/v1/chat/completions`。**上游使用特殊路径不要求修改网关入口**。连接表单的「网关路径前缀」可配置，自动创建路由时采用此值；路由仍须匹配 Controller/Harness 实际生成的请求 URL。

当前 Dashboard 的网关参考、健康检测和首次 Manager 接入流程都以 `/v1` 为常规默认。除非已同步验证运行时生成配置与网关路由，否则保持该默认。不能断言所有 Harness、未来版本和所有部署都永远硬编码 `/v1`，也不能仅修改路由前缀就认为 Worker 会自动改用新入口。

## 3. 多服务商路由与模型映射

推荐用同一客户端入口下的**不同调用别名**区分连接：

```text
请求 model=team-chat
  → 路径匹配客户端入口
  → 精确模型谓词 EQUAL team-chat
  → 上游连接 provider-a
  → modelMapping: team-chat → upstream-model-a

请求 model=team-reason
  → 同一客户端入口
  → 精确模型谓词 EQUAL team-reason
  → 上游连接 provider-b
  → modelMapping: team-reason → upstream-model-b
```

规则与限制：

- UI 精确匹配 `EXACT` 序列化为 `EQUAL`，模型前缀规则为 `PRE`，例如 `team-`，不追加 `*`。路径类型强制为 `PRE`。
- 空模型谓词匹配所有已知别名，容易产生通配符噪声与重叠，通常应避免。
- Route upstream 的非空 `modelMapping` 整体覆盖 Provider 级映射；不是两次串联映射。精确键优先于通配符键。
- 无映射可透传模型名；有映射但无匹配键则不可解析。接口读取到的空目标也可表示透传，当前编辑表单要求填写目标。
- 多上游权重总和为 100，同一路由不能重复选择同一 Provider。切换连接会调整权重，不能假定新连接已有兼容映射。
- 多路由/多上游对同一别名的绑定可能被 Dashboard 标记为冲突；这是配置提示，不是对实际 Gateway 优先级或健康状态的保证。

解析实现见 `src/lib/model-bindings.ts`；详细语义见[模型别名绑定](专有概念/模型别名绑定.md)。

## 4. 接入与授权流程

1. 进入 **资产中心 → 模型 → 模型连接 → 添加连接**，配置厂商、上游 Base URL、API Key 和模型 ID。Base URL 对所有平台显示；候选模型只是配置建议，不是账号权限清单。
2. 可在模型旁用临时密钥测试草稿，再保存连接。**测试不是保存的自动步骤**。
3. 检查「AI 路由」：Controller 受管路由或界面尝试自动创建的 `agentteams-{连接标识}` 是否已成功同步。自动接入失败时按提示手工补齐。
4. 启用路由认证与 `key-auth`，为真正使用该路由的运行时 Consumer 配置最小授权范围。
5. 在「访问凭证」核对 Consumer。新建 Consumer 后界面会尝试自动绑定，也可点击绑定；须审查实际授权范围，不能把一次绑定请求当成所有旧/新路由永久授权的承诺。
6. Worker/Manager 先选连接再选模型，保存后进行相应 Harness/网关验证与低成本任务验收。

新增路由不会自动授权所有已有 Worker。Consumer 名称、GatewayKey 和运行时配置以 Controller 已保存数据为准；随意创建一个 Consumer 不会自动成为某个 Worker 的身份。不要通过关闭 `authConfig.enabled`、使用上游 API Key 冒充 Consumer 或把所有消费者加入所有路由来排查授权问题。

Consumer 明文 key 如果在创建结果中返回，只在该次结果中显示，立即保存到安全凭据管理位置；不要截图、提交仓库或贴入支持工单。

## 5. API 参考：结构示例，不包含凭据

优先通过 Dashboard 管理入口操作，保留当前身份认证、权限检查与 Controller 同步语义。直接操作 Console 只适用于有明确管理授权、熟悉该部署 API 契约的运维人员；直接写入还可能与 Controller 的受管配置不同步或被后续同步覆盖。

| 接口层 | 路径示例 | 说明 |
| --- | --- | --- |
| Dashboard Provider 代理 | `/api/higress/ai-providers`、`/api/higress/ai-providers/{name}` | 当前管理身份下的连接查询/写入 |
| Dashboard 路由代理 | `/api/higress/ai-routes`、`/api/higress/ai-routes/{name}` | 路由管理，优先交由 Controller |
| Dashboard Consumer 代理 | `/api/agentteams/gateway/consumers` | Consumer 管理由 Controller 提供，受权限检查 |
| Console Provider API | `/v1/ai/providers`、`/v1/ai/providers/{name}` | 独立管理认证，不使用 Consumer key |
| Console AI Route API | `/v1/ai/routes`、`/v1/ai/routes/{name}` | 管理面路由资源 |
| Gateway 常规模型入口 | `/v1/chat/completions`、`/v1/embeddings` | 数据面，按实际生成配置核对 |

以下为一条**假想路由**的 JSON 结构，Provider、模型 ID 和 Consumer 必须替换为已确认的配置，不能原样用于生产：

```json
{
  "name": "example-model-route",
  "pathPredicate": { "matchType": "PRE", "matchValue": "/v1" },
  "modelPredicates": [{ "matchType": "EQUAL", "matchValue": "team-chat" }],
  "upstreams": [{
    "provider": "example-provider",
    "weight": 100,
    "modelMapping": { "team-chat": "example-upstream-model" }
  }],
  "authConfig": {
    "enabled": true,
    "allowedCredentialTypes": ["key-auth"],
    "allowedConsumers": ["example-authorized-consumer"]
  }
}
```

Provider API 的 `tokens` 是顶层密钥数组；上游 URL 与模型映射在 `rawConfigs` 中。不要把 Consumer key 放入 `tokens`。管理认证随部署提供，不使用公开的默认账号密码；示例不应嵌入真实 key、Cookie 或登录命令。更新资源前读取当前完整结构，保留现有授权、上游和映射，避免将更新误当成安全的字段追加。

## 6. 探测结果的正确解读

| 检查 | 当前执行方式 | 能证明 / 不能证明 |
| --- | --- | --- |
| 静态模型绑定 | Dashboard 从 Provider 与路由计算 | 可解析别名；不检查 token 数量、路径可达、Consumer 授权或真实调用 |
| 草稿模型连接测试 | Controller 优先；能力缺失且允许时 Dashboard 直连降级；使用临时第一个密钥 | 探测来源到上游的短调用；不证明 Worker 网络或授权 |
| 已保存连接测试 | 由服务端按连接名称读取保存地址/密钥 | 当前保存连接短调用；配置/凭据无法读取不等于上游拒绝 |
| Gateway 健康状态 | 当前参考使用 `POST /v1/chat/completions` | 检测数据面服务状态；401/403 可表示服务存在，不能写成认证或生成成功 |
| 已保存 Agent 模型验证 | 经 Controller 的 `gateway-probe` 协调 Harness，旧版可能同步返回 | 本次已保存配置的实际探测；不验证业务任务端到端成功 |

草稿和已保存连接测试输出预算最多 256 Token，可能产生少量费用。改过地址/协议但未输入临时 key 时，界面不会把旧保存 key 用在新草稿地址上。Controller 探测采用 Controller 的网络策略；旧版 Dashboard 直连降级采用自己的 URL 策略。内网白名单应只包含已批准的目标，不为测试全面放开内网或跳过 TLS。

当前 Harness 验证可能返回 202 排队状态，页面随后等待同一请求 ID 的健康报告；旧结果、排队成功或任意 HTTP 200 都不能替代本次验证通过。旧 Controller 的 404/405 表示能力不支持，应升级或采用有记录的人工验收，不能伪报成功。

## 7. 故障定位顺序

1. **管理接口 401/403**：先检查 Dashboard 身份、Controller 权限或 external Console 会话，不能直接判定 Provider key 无效。
2. **连接测试不支持已保存配置**：核对地址，进入编辑页临时输入 key 测试；确认是否已真正请求上游。
3. **模型候选缺失**：检查配置加载错误、明确别名映射和精确谓词。前缀路由不能自动发现账号的完整模型清单。
4. **Agent 401/403**：确认运行时 Consumer、认证类型和 `allowedConsumers`，再用已保存配置验证。
5. **404/模型不可解析**：区分管理能力缺失、网关入口不匹配、上游模型 ID 不存在；检查两种 URL，而不是一律修改 `/v1`。
6. **连接成功但任务失败**：查看 Harness 所在网络、额度、超时、协议、工具调用适配和 MCP 权限。单次 probe 不等于持续服务承诺。
7. **external 409/503**：分别检查覆盖字段/别名与 Console 配置读取失败，不关闭认证。

运行维护见[运维指南](OPERATIONS.md)，更多问题见[故障排查](TROUBLESHOOTING.md)，提交问题时遵循[支持指南](../SUPPORT.md)的脱敏要求。
