# AgentTeams Dashboard 接口

本页按当前 Dashboard 实现描述接口；上游版本表保留带日期的演进记录，不代表任意 Controller 版本均支持全部端点。部署与恢复见 [运维指南](OPERATIONS.md)，认证细节见 [服务端 API](模块/服务端API.md)，文档入口见 [INDEX](INDEX.md)。

## 认证与代理契约

- 默认有状态认证以 `at_dash_sess` 签名 HttpOnly Cookie 引用进程内会话，Cookie 不含下游令牌；会话中的 Matrix Human / 显式运维令牌优先用于 Controller 代理。现代 Controller 对 Human 的每次请求授权，管理员 Human 不统一改用服务凭据。
- `DASHBOARD_STATELESS=1` 使用浏览器 Bearer，不创建 Dashboard 会话；代理不得用环境或已保存服务凭据替换调用者令牌。Controller 身份不可达与凭据无效分别处理，不把网络错误当成错误密码。
- 旧 Console-only、旧 Controller 和本地兼容路径可能使用 `AGENTTEAMS_AUTH_TOKEN`、逐请求读取的 `AGENTTEAMS_AUTH_TOKEN_FILE` 或部署保存凭据。令牌文件不必是 Kubernetes projected ServiceAccount token，不应将所有代理请求统称为 SA 认证。
- 单机可自动生成并保存 `.session-secret`；共享模式必须显式提供 `DASHBOARD_SESSION_SECRET`。共享密钥不共享会话，重启或跨进程请求不能自动恢复内存 Map。安全边界见 [安全说明](../SECURITY.md)。

## Manager 创建团队时选择管理员

Manager 可在普通消息正文中输出 `team-admin` 围栏 JSON，使用已有确认卡回写通道，不要求运行时支持自定义 Matrix 消息字段。JSON 必须包含唯一 `confirmation_id`、`question` 和非空 `options`（每项有 `id`、`label`，可带 `description`）。`id` 为 Human 资源名，`label` 也应包含资源名，便于 Manager 从自然语言答复中准确识别。

Dashboard 将其规范化为 `tool_name: select_team_admin` 的确认卡，以单选下拉框展示，初始不选择任何用户，不提供自由输入。用户选择并点击提交后，沿用 `com.agentteams.answer` 和房间正文回传答案；发送失败时仍可重试。Manager 必须等待答案并重新校验 Human 后，使用 `agt create team --admin <Human资源名>` 创建团队。无效 JSON 或空候选列表保留为普通可见文本。

## 前端数据层

`src/lib/agentteams-api.ts` 定义 Worker、Team、Human、Manager、基础设施和存储相关类型，并通过 `/api/agentteams/*` 调用 Controller。

Worker 的 `identity` 支持通过 `- Name: 月见·研究助手` 或 `- **Name:** 月见·研究助手` 配置显示名。Agent 列表、详情和私聊使用该名称，搜索仍支持资源名。未配置时，列表和详情显示资源名，私聊沿用 Matrix 房间标题或资源名。路由、资源操作和 Matrix 身份继续使用各自的标识。

`src/lib/higress-api.ts` 定义 `LlmProvider`、`LlmProviderResponse`、`AiRoute` 及对应的创建和更新请求。Provider 响应使用 `tokenCount` 表示凭据数量。

## Team workerMembers 契约

Controller 的 Team 创建/更新接收 `workerMembers: [{name, role}]`，必须恰好包含一个 `role=team_leader`，且每个被引用的 Worker 都必须是已存在的 Worker 资源（否则返回 `referenced Worker X does not exist`）。`buildWorkerMembers` 将 UI 的 `leader + workerNames` 映射为该数组：leader 以 `team_leader` 角色进入，名称去重。Controller 在创建团队时不会自动创建成员，因此 `ensureWorkersExist` 先列出已有 Worker，对缺失成员以 `{name, runtime}` 最小载荷创建后再提交团队（创建与编辑均适用）。

## Higress 数据面端点（对外接口）

以下是 Higress Gateway 暴露给 Manager/Worker/外部客户端的数据面端点，Dashboard 的健康检查、MCP 调试与资源绑定逻辑以其口径为准：

| 端点 | 方法 | 说明 |
|---|---|---|
| `/v1/chat/completions` | POST | 对话补全（支持流式），Controller 的就绪探测端点（`IsManagerLLMAuthReady`） |
| `/v1/embeddings` | POST | 向量化（配置 memorySearch 时使用） |
| `/v1/models` | GET | **不是**完整的 OpenAI 模型列表端点；ai-proxy 仅匹配 chat/completions 与 embeddings。`/v1/models` 仅作为认证/连通性探测（401/403=key 或 allowedConsumers 有误，404=非 ai-proxy 路由） |
| `/mcp-servers/{name}/mcp` | POST | MCP Server 端点（Streamable HTTP），name 为 MCP Server 名（内置 GitHub 为 `mcp-github`），按 `consumerAuthInfo` 做 per-consumer 授权 |
| `/mcp-servers/{name}` | GET/POST | Dashboard 受管 MCP 的入口；代理模式按选定的 Streamable HTTP 或 SSE 协议接入，HTTP API 和数据库模式由网关提供 MCP 工具，按 Consumer 授权 |
| `worker-{name}-{port}-local.agentteams.io` | * | 暴露的 Worker 端口（服务发布），**无认证**（公开访问），域名绑定在网关端口 |

AI 路由默认 `default-ai-route`，路径前缀 `/v1`，上游由 `AGENTTEAMS_LLM_PROVIDER` 决定。嵌入模式下容器内网关地址为 `http://aigw-local.agentteams.io:8080`（宿主机 `:18080`），Console 容器内 `http://agentteams-controller:8001`（宿主机 `:18001`）。

## Higress 认证方式汇总

| 接口 | 机制 | 凭据 |
|---|---|---|
| LLM AI 路由（`/v1/*`） | key-auth WASM（Bearer） | Consumer `GatewayKey`（`Authorization: Bearer <key>`），按 `authConfig.allowedConsumers` 隔离 |
| MCP 端点（`/mcp-servers/*`） | key-auth（Bearer），经 `consumerAuthInfo` | Consumer `GatewayKey` |
| 暴露的 Worker 端口 | 无（公开） | — |
| OpenClaw Console 路由 | basic-auth | `AGENTTEAMS_ADMIN_USER` / `AGENTTEAMS_ADMIN_PASSWORD` |
| Higress Console API | session cookie | `POST /session/login` |

## Higress 控制面 Console API（参照）

默认模型管理优先调用 Controller 的 `/api/v1/gateway/ai/{providers,routes}`；Provider 保存还会先尝试 Controller 资产管理能力，由其同步受管路由。仅在 Controller 返回能力缺失状态 404/405/501 时，才兼容调用下表的 Console API；401/403 与除 501 外的 5xx 不触发成功回退。Controller 资产接口若返回 `fallbackAllowed: false`，即使状态相同也保留该资源错误。`external` 适配模式则明确直连 Console，不代表所有部署都绕过 Controller。

以下是 Console 侧参照契约（路径前缀 `/v1`，session-cookie 认证，`POST /system/init` 初始化 admin、`POST /session/login` 获取 cookie）；默认 Controller 路径检查当前调用者的管理员权限。Console 兼容代理可携带浏览器/服务端绑定 Cookie 和受保护配置的逐地址凭据；external 直连入口则要求有效浏览器 Console 会话。受管 MCP 接入见 [MCP 接入设计](design/mcp-onboarding.md)。

| 端点 | 方法 | 用途 | Dashboard 是否代理 |
|---|---|---|---|
| `/v1/ai/providers` + `/{name}` | GET/POST/PUT/DELETE | LLM Provider 管理 | 是（`/api/higress/ai-providers`） |
| `/v1/ai/routes` + `/{name}` | GET/POST/PUT/DELETE | AI 路由管理（含 `authConfig.allowedConsumers`） | 是（`/api/higress/ai-routes`） |
| `/v1/consumers` + `/{name}` | GET/POST/DELETE | key-auth Consumer 管理 | 受管 MCP 诊断身份；Worker Consumer 经 Controller 管理 |
| `/v1/domains`、`/v1/service-sources`、`/v1/routes` | GET/POST/PUT/DELETE | 域名、服务源、经典路由 | 受管 MCP 使用服务源，其他接口不开放通用代理 |
| `/v1/routes/{name}/plugin-instances/{plugin}` | PUT | 路由插件配置（如 basic-auth） | 否 |
| `/v1/mcpServer`、`/v1/mcpServer/consumers` | GET/PUT/DELETE | MCP Server 与 Consumer 授权 | 是（受管 MCP 流程） |
| `/system/higress-config` | GET/PUT | 网关配置（如 stream idleTimeout） | 否 |

## 技能中心与 Nacos 集成契约

### 技能来源与元数据

`SkillEntry` 定义技能的核心属性：`name`、`description`、`source`（`custom`/`nacos`/`builtin`）、`sourceAlias`、`version`、可选 `nacosVersion`、`createdAt`、`updatedAt`、`fileCount`。MinIO 专用 `skills` bucket 中元数据结构为 `skills/{name}.json`，解包后的文件内容存储在 `{name}/` 前缀下；上传/下载使用 ZIP，不代表存储层保存原始 ZIP。内置技能从主 bucket 的 `agents/global/skills/` 读取。

### 技能上传与覆盖

`POST /api/agentteams/skills` 接受 multipart/form-data，包含 `file`（ZIP 包）和可选的 `overwrite=true` 字段：

- 技能不存在：直接创建，`source` 设为 `custom`，返回 201。
- 技能已存在（`overwrite=false`）：返回 409 与 `conflict: true`，附带现有技能元数据。
- 技能已存在（`overwrite=true`）：删除旧文件后覆盖。Nacos 来源技能不可覆盖（返回 403）。
- 覆盖时 `createdAt` 保留原始时间，`updatedAt` 更新为当前时间。

### Nacos 配置存储

`GET/PUT /api/agentteams/skills/nacos/config` 通过 `src/lib/skill-center-config.ts` 读写 MinIO **主 bucket**（`getMinioBucket()`）的 `skills/config/nacos.json`，不是本地文件，也不是专用技能 bucket。配置读取会把密码替换为占位符 `__nacos-saved__`；PUT 收到该占位符时保留原密码，不能将占位符作为新密码写入。存储访问控制与备份见 [运维指南](OPERATIONS.md)。

### Nacos 技能下载

通用 `GET /api/agentteams/skills/{name}/download` 已支持 Nacos 来源；`GET /api/agentteams/skills/nacos/{name}/download` 是专用路径，要求已配置 Nacos 且技能来源为 `nacos`：

1. 检查 MinIO 的 `{name}/` 文件缓存，命中后打包返回；通用端点还会识别旧 monorepo 缓存并尝试重新拉取。
2. 缓存未命中时，由 `src/lib/nacos-fetcher.ts` 按模式拉取：
   - `skills` 模式：从 `/v3/console/ai/skills/list` 查找元数据，优先按最新版本调用 `/v3/console/ai/skills/version/download`；不能取得时尝试元数据 `from` 指向的仓库归档并抽取目标技能，不依赖 detail 的 base64 内容接口。
   - `services` 模式：通过配置前缀下的 `/v1/ns/catalog/services` 查找匹配服务，从 `homePageUrl` 下载 ZIP。
3. 拉取内容解包后尽力缓存到 MinIO。元数据同步只更新登记信息，不保证已有文件缓存立即失效。

### Worker 技能安装

Worker 创建或编辑时指定的 `skills` 数组为技能名称列表。`syncWorkerSkills` 和分发对话框先调用通用 `downloadSkill`，失败时尝试 `downloadNacosSkill`（并非只在 403 时），再通过 `POST /api/agentteams/workers/{name}/skills` 上传 ZIP，先传 `restart: false`。上传完成后合并 Worker 最新 `spec.skills`；分发对话框按 `skillHotReload` 选择等待运行时同步或重启，创建/编辑的 `syncWorkerSkills` 则尝试一次重启。文件成功但 spec 更新失败属于部分成功，UI 会区分；单个技能/Worker 失败不等于其他项失败，上传完成也不保证运行时已生效。

## Higress matchType 契约

Higress SDK `RoutePredicateTypeEnum` 线上枚举值为 `EQUAL`/`PRE`/`REGULAR`；swagger 注释中的 `EXACT`/`PRE`/`REGEX` 是注解前缀而非线上值。序列化时 UI 的精确匹配 `EXACT` 映射为 `EQUAL`（`normalizeMatchTypeForApi`）；读取时 `EQUAL` 还原为 `EXACT`，并兼容旧版以 `^...$` 锚定的 `REGEX` 数据（`restoreMatchTypeFromApi`）。AI 路由强制 `pathPredicate.matchType === "PRE"`（否则返回 `pathPredicate must be of type PRE`），表单锁定为前缀；`modelPredicates` 仅允许 `EQUAL`/`PRE`（`AiModelPredicate` 拒绝正则）。`validateAiRoutePayload` 在提交前强制执行以上约束。

## MinIO Worker 名称约束

嵌入式模式下 Worker 名用作 MinIO 访问密钥，长度必须为 3-20 字符，否则 provisioning 报 `access key length should be between 3 and 20`。`src/lib/resource-name.ts` 的 `workerNameError` 在 Worker 创建、团队创建与团队编辑对话框执行该校验并阻止提交。

## Dashboard API 路由

| 路径前缀 | 目标系统 | 主要职责 |
|---|---|---|
| `/api/agentteams/*` | AgentTeams Controller | 集群资源、状态、安装、存储、日志和消费者管理 |
| `/api/agentteams/monitoring?page=&limit=&search=` | Controller `/api/v1/monitoring` | 管理员容器监控：按页读取 Worker、Manager、Controller、Dashboard 的 CPU、内存、运行状态、启动时间、重启/OOM；未知用量为 null，无独立内存限额为 null。当前 Docker embedded 可用，其他数据源显示暂不支持 |
| `/api/agentteams/monitoring/{kind}/{name}/logs?tail=&since=` | Controller 同名路径 | 管理员按资源读取容器 stdout/stderr；tail 默认 300、最大 1000，since 为 RFC3339。最多 1 MiB，返回截断标志；常见凭据字段遮盖。资源来自 Controller，不能传任意宿主机容器名；无缓存 |
| `/api/matrix/*` | Matrix Homeserver | 登录、房间、消息、成员、上传和同步 |
| `/api/higress/ai-providers` | Controller 优先 / Console 兼容或 external 直连 | Provider 列表和创建 |
| `/api/higress/ai-providers/[name]` | Controller 优先 / Console 兼容或 external 直连 | 单个 Provider 读取、更新和删除 |
| `/api/higress/ai-routes` | Controller 优先 / Console 兼容或 external 直连 | AI Route 列表和创建 |
| `/api/higress/ai-routes/[name]` | Controller 优先 / Console 兼容或 external 直连 | 单个 AI Route 读取、更新和删除 |
| `/api/agentteams/skills` | MinIO | 技能列表（支持 source、search、分页）与上传（支持 overwrite 覆盖） |
| `/api/agentteams/mcps`、`/api/agentteams/mcps/[name]` | MinIO | MCP 目录与旧版端点元数据；低权限会话仅返回受管服务概要 |
| `/api/agentteams/mcps/manage` | Higress + MinIO + Controller | 管理员专用：能力查询、接入保存、工具发现和调用、Agent 授权、导入与删除；详见 [MCP 接入设计](design/mcp-onboarding.md) |
| `/api/agentteams/skills/[name]` | MinIO | 单个技能元数据读取、更新与删除 |
| `/api/agentteams/skills/[name]/download` | MinIO | 下载技能 ZIP 包 |
| `/api/agentteams/skills/nacos/config` | MinIO 主 bucket | `skills/config/nacos.json` 中 Nacos 注册中心配置的读取与写入 |
| `/api/agentteams/skills/nacos/sync` | Nacos + MinIO | 触发从 Nacos 同步技能元数据 |
| `/api/agentteams/skills/nacos/[name]/download` | Nacos + MinIO | 从 Nacos 拉取技能内容（支持 MinIO 缓存） |
| `/api/agentteams/workers/[name]/skills` | Controller | 向 Worker 推送技能包 |
| `/api/agentteams/debug-log` | Controller + Matrix | 一键收集调试日志：容器诊断/日志、Agent 会话、Matrix 消息，脱敏后打包 ZIP 下载 |
| `/api/agentteams/audit` | Controller 优先 / 本实例 JSONL 回退 | 审计来源与范围显式返回；独立 POST 写入仅管理员可用 |
| `/api/auth/*` | Dashboard 内存会话 / 无状态身份 / 旧 Console 路径 | 登录、登出与会话状态 |

## 外部配置契约

| 变量 | 作用 |
|---|---|
| `AGENTTEAMS_CONTROLLER_URL` | Dashboard 服务端 Controller 地址；已保存配置及可用候选优先 |
| `NEXT_PUBLIC_MATRIX_API_URL` | Matrix Homeserver 地址 |
| `AGENTTEAMS_AI_GATEWAY_URL` | Higress Gateway 数据平面地址 |
| `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` | Higress Console 管理地址 |
| `AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS` | Console 允许主机集合 |
| `AGENTTEAMS_HIGRESS_ADAPTER_MODE` | 当前适配模式：默认 `direct`（Controller 优先），或 `external`（Console-only 直连） |
| `DASHBOARD_CONFIG_FILE` | Dashboard 本地后端配置文件，默认 `/data/agentteams-dashboard/config.json`；Nacos 配置不在其中 |
| `DASHBOARD_STATELESS` | `1` 使用浏览器 Bearer，不创建 Dashboard 会话 |
| `DASHBOARD_SHARED_MODE` | `1` 要求显式会话签名密钥，不提供共享会话存储 |
| `DASHBOARD_SESSION_SECRET` | 会话签名密钥；单机可自动持久化，共享模式必须显式提供 |
| `NEXT_PUBLIC_BASE_PATH` | 构建期访问前缀；root 为空，unified 为 `/dashboard` |

`GET /api/agentteams/infrastructure` 的 `higress` 字段包含 `mode`、`gateway` 与 `console`。服务状态通过 `configured`、`endpoint`、`state`、可选的 `httpStatus` 和 `error` 表示；`state` 为 `unconfigured`、`reachable` 或 `unreachable`。Console 使用 5 秒 `GET /` 探测，任何 HTTP 响应均标记为 `reachable`。Gateway 探测 `POST /v1/chat/completions`：仅 HTTP 404 判为 `unreachable`，其他 HTTP 状态（包括 401/403 和 5xx）均为 `reachable`；网络错误/超时为 `unreachable`。这是可达性口径，不是认证有效、模型调用成功或服务健康证明，必须同时查看 `httpStatus` 并做真实调用验收。

`AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS` 是逗号分隔的精确 Console 主机名集合。通过环境配置 external Console 时，需同时提供该允许列表和 `AGENTTEAMS_AI_GATEWAY_ADMIN_URL`；通过受保护后端设置保存的 Console 地址优先于环境，其主机作为部署可信配置使用，但仍校验 HTTP/HTTPS 与地址形状。地址、协议或主机校验失败阻止 Console 代理并返回部署配置错误。

外部模式的首次页面加载仅请求基础设施状态，`POST /api/agentteams/setup/ensure-ai` 返回 `409` 且不创建 Consumer 或 AI Route。Manager、Worker 的创建和模型更新，以及 Worker 的唤醒和就绪操作，都会检查请求模型别名是否已绑定到具备 Token 的 Provider 和目标模型；不可用绑定返回 `409`。

默认模式的 `/api/higress/ai-providers/*` 与 `/api/higress/ai-routes/*` 检查 Dashboard / 无状态调用者的管理员权限，再优先 Controller；不要求每个 Human 管理员都有 Console Cookie。external 直连要求有效 Console 会话；能力缺失回退 Console 时需满足下游认证与部署配置。有状态未登录和 external Console 会话无效为 401；默认模式非管理员、无状态身份未解析成功或非管理员为 403；Console 代理配置错误为 503。Controller 401/403 与除 501 外的 5xx 不改走成功回退。

Higress Console API 固定使用 `v1` 路径。`fallbackConfig` 接受 JSON 对象；`enabled`、`maxRetries`、`retryOn`、`retryStatusCodes` 和 `fallbacks` 执行受限类型校验，Console 返回的未知字段会保留并以摘要形式展示。

验证应以对应提交的 CI 或当次运行记录为准，不使用旧测试数量代表当前通过。常规质量门禁与独立存储集成回归的运行边界见 [开发指南](DEVELOPER_GUIDE.md)。

### 审计查询的来源与错误

`GET /api/agentteams/audit` 优先 Controller `/api/v1/audit`：Dashboard 等级 3 为全量，等级 2 为可访问团队；本地回退时等级 2 强制只看本人。响应含 `source: controller|local`、`scope`，回退还含 `note`。当前实现的本地回退条件包括 Controller 404、502、异常/无法解析响应或无法解析等级 2 团队；404 也可能是 Controller 隐藏越权团队，不能一概解释为能力缺失。

其他错误（含 401/403 和除 502 外的 5xx）返回 `source: controller` 与 `upstreamStatus`，外层 HTTP 为 502，而不是成功的本地数据。因此审计与 Higress 的 404/405/501 能力回退规则不同。本实例 JSONL 不等于 Controller 跨入口持久审计；详情见 [服务端 API](模块/服务端API.md)。

## 运行时块协议（`org.agentteams.run` v1）

> 契约源码：`src/lib/a2ui/protocol.ts`（union 与归一化）；解析分流：`src/lib/a2ui/parser.ts` `parseAgentRunBlocks`；背景见 [架构说明](ARCHITECTURE.md)，当前审批与回执见 [运行时审批](runtime-approval.md)。本节说明块协议字段。

**信封**：Matrix 消息 `content['org.agentteams.run']`（opt-in 通道；无该键时 Dashboard 走 body 文本启发式）。

| 信封字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `version` | `"1"` \| `"0"` \| 缺省 | 否 | `"0"`/缺省 = 旧宽松形状；`"1"` = 归一化形状。其他值 = 未知版本 → 解析器返回 `undefined`，调用方回退文本启发式（**永不丢消息**） |
| `run_id` | string | 否 | 关联同一次执行的多条消息（v1 预留） |
| `step_id` | string | 否 | run 内当前步骤（v1 预留） |
| `blocks` | Block[] | 是 | 块数组，见下 |

**块 union**（`type` 判别）：

| type | 字段 | 说明 |
|---|---|---|
| `text` | `text: string`；`isStreaming?` | 正文片段 |
| `thinking` | `content: string`；`isStreaming?` | 思考片段（折叠卡片） |
| `tool_call` | `payload.tool_name: string`、`payload.arguments: object`、`payload.status: 'pending'\|'running'\|'succeeded'\|'failed'`；可选 `result`、`tool_call_id`（跨修订/重放去重的稳定 id）、`started_at`/`finished_at`（epoch ms） | 工具调用卡 |
| `confirmation` | `payload.tool_name: string`、`payload.confirmation_id: string`（必填）；可选 `question/questions`、`options`、`multi_select`、`requested_of`、`reply_format`、`status`、`parameters`、`external_files`、`expires_at` | Ask User 卡片与回执；兼容历史 Tool Guard 卡片 |
| `end` | `payload.kind` 为 `completed`、`quiet`、`cancelled` 或 `failed`，`payload.title: string` | 执行结束。发送时将 `kind` 和 `title` 放在块顶层 |
| `error` | 旧版 `quiet`、`cancelled`、`failed` | 兼容历史消息，包括 Codex 的 `payload.kind` 和 `message` |

**版本协商与回退语义**：

1. `resolveProtocolVersion`：`"1"` → v1；缺省/`null`/`"0"` → legacy；其余 → 未知（解析器整体返回 `undefined`）。
2. v1 归一化（`normalizeToolCallPayload` 等）：缺省可选字段补安全默认（如 `status` 缺省 `running`），未知字段剥除保证可序列化；`confirmation` 缺 `confirmation_id`、`end` 或旧版 `error` 的 `kind` 非法 → 该块被拒，调用方回退 legacy 文本启发式（审批卡仍可见）。
3. 未知块类型静默跳过；未知**信封版本**整体回退——前向兼容承诺：新版本字段对旧 Dashboard 表现为纯文本启发式渲染，不炸、不丢。
4. 回退链路有测试钉住：`parser-agent-run.test.ts`（解析层返回 `undefined`）+ `normalize.test.ts`「falls back to the body-text heuristics when the protocol version is unknown」（normalize 链路落到 legacy 块）。

## 上游版本对照记录

> 以下保留自 2026-09-29 起的版本/PR 对照，记录「Dashboard 依赖 → 上游落点 → 版本/PR」，不代表当前部署具备所有能力或本次验收通过。当前通用语义以本文认证、管理、审计各节及对应实现为准。上游 minor 发布后按 [贡献指南](../CONTRIBUTING.md) 复核代理端点；安装器漂移由 weekly cron（`.github/workflows/upstream-drift.yml`）告警。

### v1.2.4 口径（2026-09-29 落定）

| 契约点 | Dashboard 依赖 | 上游落点 | 复核方式 |
|---|---|---|---|
| 项目事件流分页 | `GET /api/agentteams/projects/{id}/events` 透传 `limit`（1..200，控制器默认 50）与不透明 `cursor`，翻页直到 `next_cursor` 耗尽（单次打开封顶 10 页 × 200 = 2000 条） | `GET /api/v1/projects/{id}/events`，上游 PR #1233（任务状态转换引擎：table + history + events + progress） | `src/app/api/agentteams/projects/[id]/events/route.ts` 注释 + `project-events-panel.tsx` 游标循环 |
| Worker env 编辑 | `PUT /api/v1/workers/{name}` 请求体可含 `env`（字面量 key/value，未变更整体省略）；响应含 `env` / `envEditable`，非管理员读响应被 Dashboard 剥除，携带 env 的写入也被拒绝 | Controller Worker 配置接口，与 Dashboard PR #135 同期引入；部署需核对实际 Controller 支持 | `src/app/api/agentteams/workers/environment-access.ts` + Worker 更新路由 |
| gateway 身份探测 | `POST /api/agentteams/workers/{name}/gateway-probe` 纯透传至 `POST /api/v1/workers/{name}/gateway-probe`（RBAC `update` × `gateway.consumer`），错误语义原样返回 | 同上 | `workers/[name]/gateway-probe/route.ts` + route.test.ts |
| Harness 模型探测 | Manager/Worker 的 `gateway-probe` 返回 `202 pending` 时，仅下发一次请求，读取对应 `GET /api/agentteams/{managers,workers}/{name}/health`，按 `request_id` 等待本次结果；过期、unknown、非本次成功均不能判为通过。兼容旧 Controller 同步结果；MCP 保留同步探测 | Core 的 `docs/design/harness-health.md` | `probe-harness-model.ts` + Manager 引导、Worker 验证及 health 代理测试 |
| 审计字段 | 当时记录本实例 JSONL 的 `AuditEventRecord` 字段；当前查询已优先 Controller，不能继续解释为不依赖 Controller | 当前为 `/api/v1/audit`，本地日志仅兼容回退；来源、范围与错误条件见本文「审计查询」 | `src/app/api/agentteams/audit/route.ts` + `src/lib/audit-log.ts` |
| 请求模型别名 | Manager/Worker 的 `model` 字段语义 = 请求模型别名（经 AI 网关路由），非 Higress Provider 名；存量非空值原样重提交 | `install/AGENTTEAMS_PATCH.md`「Request Model Alias Migration」 | `external-model-binding-guard` 路由守卫 |
| 安装器 dashboard 集成 | 本仓 `install/agentteams-install.sh` 为上游 `install/agentteams-install.sh` 的工作副本（PR #1075 已并入上游，后续 #1081/#1118/#1162/#1195） | `agentscope-ai/AgentTeams` main | weekly drift cron + `install/AGENTTEAMS_PATCH.md` |

### 项目 attention / signal-events / pause_sources（2026-11-01 后上游合入）

| 契约点 | Dashboard 依赖 | 上游落点 | 复核方式 |
|---|---|---|---|
| 项目待决策聚合（只读） | `GET /api/agentteams/projects/{id}/attention` 透传 `include_resolved`（`1`=含已处理）、`limit`（1..500，默认 200）、`team`；响应 `{project_id, items[], count}`，项为任务 meta `attention` 列表投影（`task_id/task_title/task_status/room_id/kind/question/attempt/requested_at/resolved/event_id/options/suggested/expires_at`）。写端（回答问题）仍走任务 Matrix 房间 | `GET /api/v1/projects/{id}/attention`，上游 #1434（`internal/server/attention_read.go`）；读端只读，无写路径 | `src/app/api/agentteams/projects/[id]/attention/route.ts` + `project-attention-panel.tsx` |
| 协议信号流（只读） | `GET /api/agentteams/projects/{id}/signal-events` 透传 `type`（可重复/逗号分隔）、`task`（别名 `taskId`）、`since`（RFC3339）、`limit`（1..200，默认 50）、`cursor`、`team`；响应 `{project_id, events[], count, next_cursor?}`，事件 11 字段无 `project_id`，由服务端按 `ref` / 任务 meta 归属项目 | `GET /api/v1/projects/{id}/signal-events`，上游 #1433（`internal/server/signal_events_read.go`）；cursor = base64url(`<occurred_at>\0<event_id>`)，无权限返回 404 | `src/app/api/agentteams/projects/[id]/signal-events/route.ts` + `project-signal-events-panel.tsx` |
| Loop 暂停来源 | workflow 响应 `loop.pause_sources: string[]`（`user` / `project`）；非空即执行派发仍暂停，恢复只清一个来源（其余保留） | 上游 #1402/#1431（`project_handler.go` loopMeta；`loop_handler.go` 写端；Loop CRD 不再被 patch） | `WorkflowLoop.pause_sources` + `workflow-detail.tsx` Loop 卡片 |
| 团队待决策收件箱（只读） | `GET /api/agentteams/teams/{name}/attention` 透传 `status`（`open` 默认 / `overdue` / `resolved` / `all`，其余 400）、`limit`（1..1000，默认 200，越界 400 而非截断）；响应 `{team_id, items[], count, truncated}`，行为任务 meta `attention` 的 camelCase 投影（含 `overdue/resolvedVia/resolvedBy/resolvedAt/resolution/freeform/notified/roomId/url`）；`X-Attention-Skipped` / `X-Attention-Truncated` 原样透传。写端（回答问题）仍走任务 Matrix 房间 | `GET /api/v1/teams/{name}/attention`，上游 #1503（`internal/server/attention_team.go`）；读端只读，无权限返回 404，`limit` 只限制返回行数、读取范围仍是整队 | `src/app/api/agentteams/teams/[name]/attention/route.ts` + `teams/team-attention-panel.tsx` |

### Coding CLI（Dashboard 消费上游 #1360）

| 契约点 | Dashboard 依赖 | 上游落点 | 复核方式 |
|---|---|---|---|
| CLI 探测 | `GET /api/agentteams/workers/{name}/coding-cli` | `GET /api/v1/workers/{name}/coding-cli`；未合入时 404 占位 | `workers/[name]/coding-cli/route.ts` + `worker-coding-cli-panel.tsx` |
| settings | `GET/PUT /api/agentteams/workers/{name}/coding-cli/{cli}/settings`（`{cli}` ∈ qwen-code, opencode, qoder） | 同构；PUT 深度合并，脱敏键留空发哨兵 `***` | `[...rest]/route.ts` 白名单 + 面板 settings 表单 |
| 异步安装 | `POST .../{cli}/install` → 202 `{task_id}`；`GET .../{cli}/install/{task_id}` | 同构；kube 一律 503，仅 embedded docker 可 exec | 面板 1.5s 轮询，满 5 分钟提示稍后刷新 |

### 编码执行记录与 LLM 调优（#146，上游 @ `d84e839`）

| 契约点 | Dashboard 依赖 | 上游落点 | 复核方式 |
|---|---|---|---|
| 编码执行记录列表 | `GET /api/agentteams/coding-runs` → `[{task_id, run, team?, cli?, worker?, status?, exit_code?, started_at?, ended_at?, log_bytes?}]`（上限 200，按调用方可读前缀过滤；v2 元数据来自 `runs.jsonl`，未记录时省略） | `internal/server/coding_runs.go`；注册见 `internal/server/http.go:157-159`；数据在对象存储 `shared/tasks/{taskID}/workspace/coding-cli-logs/` | `coding-runs/route.ts` + route.test.ts |
| 编码执行记录详情 | `GET /api/agentteams/coding-runs/{taskID}/runs/{run}?team=` → `text/plain` 原始日志字节透传；`?format=json` → 结构化信封 `{task_id, run, team?, meta, input, output}` | 同上；`run` = `run-YYYYMMDD-HHMMSS.log` 文件 | `coding-runs/[taskID]/runs/[run]/route.ts`：taskID / run 本地白名单校验；`format` / `team` 原样转发 |
| 编码执行记录时间语义 | `started_at` 仅取上游 UTC 值（`runs.jsonl`，`date -u` 写入）；上游明确**不**从 run 文件名推导（容器本地时间，时区不可知），缺省即未知 | 上游 v2 契约 @ `agentscope-ai/AgentTeams#1381`（2026-10-15 合并，merge `f02ac5b2`） | `src/lib/coding-runs.ts`（`parseCodingRunTime` 仅作 v1 降级展示，`formatCodingRunInstant` 转本地） |
| Worker LLM 调优 | `PUT /api/v1/workers/{name}` 请求体可含 10 个 `Llm*` 字段（8 启动期 + 2 流超时） | `api/v1beta1/types.go` WorkerSpec（~195-224）；registry 默认 3/1/10/10/600/5/1/300 | `src/lib/llm-tuning.ts` + `worker-llm-tuning-panel.tsx` |
| 团队 LLM 默认 | `PUT /api/v1/teams/{name}` 请求体可含同 10 字段（团队默认，被 Worker 覆盖） | `api/v1beta1/types.go` TeamSpec（~511-531）；流超时需 QwenPaw >= 2.2.1 | `team-edit-dialog.tsx` + `llm-tuning-fields.tsx` |

### Worker 链路追踪（#1531；2026-11-11 Controller 配置与查询改造）

配置统一保存在 Controller 命名空间的 `agentteams-observability` Secret（`data["config.json"]`）。Dashboard 使用调用方原有凭据代理到固定部署 Controller，剥除 `controllerUrl`；不再读取本地 `observability.json` 或 Langfuse 环境变量。升级前已有私有文件的部署需要管理员将配置重新保存到 Controller，旧文件不自动读取或删除。字段与错误契约见下表，操作与迁移见 [运维指南](OPERATIONS.md)，代理实现为 `src/lib/observability-controller.ts`。

| 契约点 | Dashboard 依赖 | Controller 行为 / 复核方式 |
|---|---|---|
| 配置读写 | `GET/PUT /api/agentteams/observability` → `/api/v1/observability/config`；表单字段与 `revision` 原样传递 | 管理员写入；返回脱敏投影，`secretKeyConfigured` / `collectorHeadersConfigured` 表示已保存凭据。空密钥保留旧值，陈旧 revision 返回 409；`observability-controller.ts`、配置路由回归 |
| 测试与应用 | `POST {action:'test', settings}` → `/api/v1/observability/test`；`{action:'apply', workers, revision}` → `/api/v1/observability/apply` | 管理员操作。测试使用草稿与已存密钥合并，验证查询后端和 Collector；应用更新选定托管 QwenPaw/Hermes Worker env，保留无关 env，并返回逐 Worker 结果 |
| Worker env | 由 Controller 在创建容器时读取同一配置，已有容器显式 apply | 注入采集开关、内容开关、Collector endpoint/headers、HTTP protobuf 协议和 revision；关闭时清除旧 Collector 覆盖值。Langfuse 查询密钥不进入 Worker |
| Langfuse 列表 | `GET /api/agentteams/traces` → `GET /api/v1/traces`；保留列表形状与筛选，`options=resources` 仍使用当前账号资源范围 | Controller 验证当前 Worker/Team 归属并读取后端全部页，再返回授权的分页列表；session 查询无默认 24h 截断 |
| Langfuse 详情 | `GET /api/agentteams/traces/{traceId}` → `GET /api/v1/traces/{traceId}` | Controller 先验证归属，再读取 observations 全部页；详情形状不变，外部 Langfuse 链接仅管理员返回 |
| AgentLoop 兼容 | Controller 保存后端选择和四个源字段；`agentloop-server.ts` 接收显式配置 | 保留 Dashboard 的 `@alicloud/credentials` 服务端默认链和已有 SLS 完整分页/预算；配置与 Langfuse 凭据不再由 Dashboard 自持。测试先验证 AgentLoop 查询，再由 Controller 检查 Collector |
| Agent 任务诊断 | Dashboard 不代理 Manager/Leader 身份 | Agent 用自己的 Controller token 调用 `agt get tasks`、`agt tracing task`；团队任务、完整任务 Trace、错误证据及缺口由 Controller 返回 |

采集仍是 Worker → OTLP Collector → 后端。Collector 写入密钥与查询凭据分离；仅切换查询后端不会修改 Collector exporter。QwenPaw 本地真实模型、Langfuse 入库和 Manager/Leader 诊断验收记录在配套 AgentTeams 方案中，不能替代部署环境验收。

### 上游 2026-11-06/07 批次（#1481 / #1522 / #1539）

| 契约点 | Dashboard 依赖 | 上游落点 | 复核方式 |
|---|---|---|---|
| teams/humans 列表投影 | `GET /api/v1/teams`、`/humans` 列表响应**不再携带** `initialPassword`（详情 GET 保留）；新增 `fields=summary|all` 查询参数（缺省 = 旧全量形状，Dashboard 未用投影）；聊天侧 `HumanPanel` 原按列表渲染初始密码徽章，已移除（初始密码只在 Humans 区详情弹窗经单个 GET 展示） | 上游 #1481（`resource_handler.go` `humanListToResponse`/`projectTeamListRow`；`fields` 解析 fail-closed，非法值 400） | `src/components/dashboard/sections/chat/human-panel.tsx` + `humans/human-detail-dialog.tsx`（走 `getHuman`） |
| runtime-config 乐观锁 | Dashboard B5 代理 `GET/PUT /api/agentteams/workers/{name}/runtime-config` 双向透传 `If-Match`/`ETag`；面板保存带 `If-Match`（`worker-runtime-config-panel.tsx`），无需改动 | 上游 #1522：PUT 缺 `If-Match` → 428；过期 → 409 `{code:'conflict', message, etag, current}`；per-Worker 串行锁 | `workers/[name]/runtime-config/route.ts` + `worker-runtime-config-panel.tsx` |
| OSS 目录列举 | 无 API 变化；human 文件区列表的 mtime 从此有真实值 | 上游 #1539（`internal/oss/minio.go` 改走 SDK） | 无需 Dashboard 改动 |

## 安全边界

- Controller 代理优先使用调用者会话令牌或无状态浏览器 Bearer；旧服务凭据不应覆盖调用者身份。
- Matrix 代理限制可访问的 homeserver 主机；Matrix 聊天客户端可能另持聊天令牌，不等于 Dashboard Cookie 内含令牌。
- Higress Provider 响应移除 Token 值；默认管理优先 Controller，不能用 Console 成功掩盖认证/权限/上游错误。
- Console-only 登录可使用浏览器 Console Cookie，兼容会话也可由服务端绑定 Console Cookie；二者不是 Dashboard 签名 Cookie。完整边界见 [安全说明](../SECURITY.md)。

#### 通用 Trace 列表

- `GET /api/agentteams/traces?view=summary&team=…&worker=…&page=1&hours=24`：按团队、Worker 和开始时间分页。自选起止时间用 RFC 3339 `since`（含）、`until`（不含）。返回当前页 Trace、起止时间（可判断时）、调用及失败次数、已上报 Token。用 `meta.hasMore` 翻页，`meta.totalExact=false` 时记录数只是下界。
- 点击列表行才在弹窗请求 `GET /api/agentteams/traces/{traceId}?view=timeline&page=1`。后续页沿用返回的 `as_of`，点击某步才请求 `view=span&span_id=…`。
- 任务视图、全量会话导出、AgentLoop 后端接口保持原样。
