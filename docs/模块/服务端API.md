# 服务端 API 模块

## 边界与认证

`src/app/api/` 是浏览器与外部服务之间的服务端边界。应用 API 通过 Dashboard 访问 Controller、Matrix、Higress 或对象存储；对象存储预签名 URL 等下载/上传通道可能由客户端直接访问目标服务，不能据此把服务端凭据暴露给浏览器。

### 会话与身份

默认有状态部署由 `src/lib/dashboard-session.ts` 维护**进程内会话**，浏览器使用签名的 `at_dash_sess` HttpOnly Cookie 引用会话。Cookie 含会话 ID、显示名和时间信息，不含 Controller/Matrix 令牌；代理所需凭据留在会话中。聊天登录所需的 Matrix 客户端数据是另一条通道，不能将「Cookie 不含令牌」理解为浏览器永远不持有 Matrix 令牌。

会话的 `credential.kind` 区分三条路径：

- `matrix`：Human 使用自己的 Matrix 令牌，由现代 Controller `/api/v1/me` 解析身份并在每次操作时授权；管理员 Human 也不是统一改用服务凭据。
- `controller-token`：显式运维令牌登录，后续代理保留该会话自己的令牌。
- `sa`：旧 Console 管理员登录、旧 Controller 兼容等路径，Controller 代理使用服务端配置凭据；外部 Console-only 安装保留 Console 会话路径。

Controller Human CR 等级（1=管理员）与 Dashboard 等级（3=管理员）相反，映射为 1→3、2→2、3→1。本节的 L1/L2/L3 指内部 RBAC 等级；登录页与 README 使用产品称谓「L1 管理员」，对应内部等级 3，不能按同一编号理解。

单机模式首次需要签名密钥时可自动生成，并以 0600 权限写入 `DASHBOARD_CONFIG_FILE` 同目录的 `.session-secret`；写盘失败时仅当前进程有效。`DASHBOARD_SHARED_MODE=1` 必须显式提供 `DASHBOARD_SESSION_SECRET`（至少 64 字符，建议 32 字节随机数的十六进制值），缺失/过短时拒绝创建会话。密钥持久化或跨副本相同**不等于共享会话**：会话 Map 不落盘、不跨进程同步，重启后需重新登录。

`src/middleware.ts` 验证 Dashboard 会话或无状态身份后，覆盖 `x-agentteams-user` / `x-agentteams-user-level`，不采信浏览器自报身份。matcher 覆盖 `/dashboard`、`/dashboard/*` 与 `/api/agentteams/*`；根路径镜像兼容重定向旧 `/dashboard` URL（默认重定向状态为 307）。四个公开路径前缀为 `setup/ensure-ai`、`setup/backends`、`mode`、`healthz`，其中后端配置写入仍由路由检查引导令牌或管理员会话；`setup/status` 需要认证。`/api/higress/*` 等其他路由族使用各自访问检查，不能把 middleware matcher 当作所有 API 的统一授权门。

`AGENTTEAMS_AUTH_DISABLED=true` 合成默认 `local-admin`、Dashboard 等级 3 的身份，是可信本地开发逃生门，不应在公开或多人部署中开启。更多边界见 [安全说明](../../SECURITY.md)。

### 无状态模式

`DASHBOARD_STATELESS=1` 使用浏览器提交的 Bearer token，不创建 Dashboard 服务端会话。`src/lib/static-identity.ts` 优先探测 Controller `/api/v1/me`，再兼容探测 humans / teams / workers，缓存身份 5 分钟；Controller 仍对每次数据请求原生授权。受保护的数据请求缺少/无效凭据返回 401，无法解析身份且后端不可达返回 503；`/api/auth/session` 则以 200 响应中的 `reason` 区分这些状态。

零服务端凭据时，`src/lib/static-mode.ts` 为需要额外服务凭据的路由族提供 `501 STATIC_MODE_UNAVAILABLE` 降级，包括 storage、Nacos、组件日志、调试日志、模型探测和基础设施查询。Higress 路由在 middleware matcher 之外，有独立管理员/Console 会话检查，不能承诺所有受限路由都会返回同一种 501。无状态不是完整功能的等价替代，也不是纯静态站点导出；仍需要运行 Next.js 服务端代理。无状态 Matrix 登录与设备吊销要求显式 `MATRIX_HOMESERVER_ALLOWLIST`，未配置时返回 `403 allowlist-not-configured`。

### Controller 代理凭据优先级

`src/app/api/agentteams/proxy-helper.ts` 区分认证模式：

1. **有状态**：优先会话 Matrix / 运维令牌；特定私有助手请求可使用调用者聊天令牌；无调用者绑定凭据时才使用 `AGENTTEAMS_AUTH_TOKEN`，再读取 `AGENTTEAMS_AUTH_TOKEN_FILE`，最后兼容浏览器 Authorization。令牌文件逐请求读取，适用于轮转文件，但并不意味着所有文件都是 Kubernetes projected SA token。
2. **无状态**：直接保留浏览器 Bearer，服务端环境令牌不能替换它，避免把团队用户提升为管理员。
3. 已保存的 Controller 地址凭据只覆盖旧服务凭据路径，不替换 Matrix、运维令牌、无状态或聊天调用者绑定凭据。

地址解析优先部署保存配置和可用候选，再使用环境与内置地址。有状态非管理员会话不能通过 `?controllerUrl=` 覆盖部署地址；允许的覆盖仍校验协议与主机。默认每次请求超时 10 秒，传输错误可同地址重试一次并尝试下一候选；收到 HTTP 4xx/5xx 不做地址重试。部分长任务路由显式扩大超时。

## RBAC 与审计

`src/lib/rbac-engine.ts` 的 Dashboard 等级为：

| 等级 | 权限 |
|---|---|
| L1 | `view`（观察者） |
| L2 | `view` + `wake` / `sleep` / `ensure-ready`（操作者） |
| L3 | 全量 + `create` / `update` / `delete` / `manage`（管理员） |

`src/lib/server-auth.ts` 为资源写操作提供细粒度或纯等级检查；显式规则 deny 优先。Controller 原生授权与 Dashboard 检查并行生效，直连 MinIO 的路由也不能只依赖界面隐藏。拒绝操作可写入 warning 审计。

`GET /api/agentteams/audit` **优先 Controller** `/api/v1/audit`，响应明确标记 `source: controller|local` 与范围：Dashboard L3 可看全量，L2 在 Controller 路径看可访问团队（`scope: team`，未指定时尝试解析首个团队），在本实例 JSONL 回退中强制只看自己的事件（`scope: self`）；L1/无身份返回 403。

审计回退与 Higress 回退条件不同：当前审计实现会在 Controller 404、502、异常/无法解析响应，或 L2 无法解析团队时，返回带 `source: local` 和 `note` 的本实例日志。这不是跨入口、跨副本完整审计，也不能把 404 一律解释为版本缺失（Controller 也可能隐藏越权团队）。其他 Controller 错误（含 401/403 和除 502 外的 5xx）保留 `source: controller`、`upstreamStatus` 与错误，外层响应为 502，不伪装成本地成功。

常规 Controller 写操作由 `proxy-helper.ts` 集中记录服务端 JSONL；浏览器 `auditMutation` 仅保留尽力而为的本地轨迹，**不再 POST 镜像**，避免重复记录。`POST /api/agentteams/audit` 是独立 L3 写入端点。日志默认 `${cwd}/logs/audit.log.jsonl`，可用 `AGENTTEAMS_AUDIT_LOG_PATH` 覆盖，轮转/持久化与恢复见 [运维指南](../OPERATIONS.md)。

## 路由分组

| 路径 | 目标 | 职责 |
|---|---|---|
| `/api/auth/{login,logout,session}` | Dashboard 会话 + Controller / Matrix / Console | 登录、登出与会话/无状态身份探测 |
| `/api/agentteams/{workers,teams,humans,managers}` | Controller | 资源 CRUD |
| `/api/agentteams/workers/{name}/*` | Controller | 状态、唤醒、休眠、就绪、运行时配置、日志、技能、checkpoint |
| `/api/agentteams/{healthz,status,version,cluster-status,setup}` | Controller / Dashboard 配置 | 健康、版本、集群和初始化 |
| `/api/agentteams/mode`、`infrastructure`、`monitoring`、`monitoring/[kind]/[name]/logs`、`logs/[component]` | 部署环境 / Controller / 外部服务 | 部署模式、组件健康、容器监控与日志 |
| `/api/agentteams/observability` | Controller Secret | 可观测配置读写（L3）；转发 `/api/v1/observability/config` 与 `/{action}` |
| `/api/agentteams/traces`、`traces/[traceId]` | Controller / AgentLoop | Langfuse 查询由 Controller 授权与执行；AgentLoop 保留服务端 SLS 兼容查询 |
| `/api/agentteams/audit`、`hitl/audit` | Controller / 本地 JSONL | 审计事件查询与独立写入 |
| `/api/agentteams/projects/*` | Controller | 项目列表、meta、workflow、事件、历史、pause/resume/replan、attention、spawns、产物与任务取消 |
| `/api/agentteams/tasks*`、`team-tasks` | Controller | 任务查询与操作 |
| `/api/agentteams/coding-runs*` | Controller | 编码执行只读记录与原始日志 |
| `/api/agentteams/storage/*` | MinIO SDK | bucket、对象、上传下载与预签名 |
| `/api/agentteams/skills`、`[name]`、`[name]/download` | MinIO SDK | 技能列表、搜索、分页、上传（含覆盖）与 ZIP 下载 |
| `/api/agentteams/skills/nacos/*` | Nacos + MinIO | 配置读写、同步、全量同步、SSE 事件、状态、按需下载；配置位于主 bucket 的 `skills/config/nacos.json` |
| `/api/agentteams/mcps`、`mcps/[name]`、`mcps/manage`、`mcp-catalog` | MinIO + Higress + Controller | MCP 目录、受管接入、工具发现与调用 |
| `/api/agentteams/models*`、`models/probe`、`model-access-tables`、`sglang-models` | Controller / Higress / SGLang | 模型别名、可用性探测与访问表 |
| `/api/agentteams/speech`、`speech/config` | DashScope / 本地配置 | 语音识别与配置 |
| `/api/agentteams/wen-tian/logs` | 容器 + Matrix + LLM | 问天诊断 SSE 流 |
| `/api/agentteams/debug-log`、`replay/export` | Controller + Matrix | 脱敏日志 ZIP 与会话回放导出 |
| `/api/agentteams/humans/[name]/files`、`teams/[name]/files`、`workers/[name]/workspace-files` | Controller / 对象存储 / 工作区 | Human 私有文件、团队共享文件、Worker 工作区文件 |
| `/api/dashboard/plugins*` | 本地 `public/plugins/` | 插件包上传、列表、卸载 |
| `/api/dashboard-build` | 本地构建 | buildId + version + builtAt（免认证、`no-store`） |
| `/api/self-update` | GitHub Release / 本地应用目录 | 管理员热更新；校验和是条件校验，见部署文档 |
| `/api/dashboard/theme` | 本地文件 | 企业主题配置注入 |
| `/api/matrix/*` | Matrix Client-Server API | 登录、同步、房间、消息、媒体、检索和输入状态 |
| `/api/higress/*` | Controller 网关 API / Console | 默认 Controller 优先；能力缺失兼容回退；external 模式直连 Console |

Matrix 路由校验 homeserver 允许列表；Console 路径校验地址和会话。Provider 响应剥除 Token 值。字段和错误契约见 [接口文档](../INTERFACES.md)。

## 外部 Higress 模式

`AGENTTEAMS_HIGRESS_ADAPTER_MODE=external` 表示显式 Console-only 适配。Worker 与 Manager 的创建、更新，以及 Worker 唤醒和就绪操作会检查请求模型别名与 Provider / AI Route / 目标模型的可用绑定；遗留 `modelProvider` 请求返回迁移错误。

默认模式的 Higress 管理只在 Controller 返回 404/405/501 能力缺失时回退 Console，401/403 和除 501 外的 5xx 原样作为错误返回；Controller 资产请求声明 `fallbackAllowed: false` 时不允许再降级。外部直连路径需有效 Console 会话，不能把「已登录 Dashboard」等同于「已有 Console 会话」。

## 错误语义

Controller 代理最终网络/超时失败返回 502，业务 HTTP 状态通常原样透传；误路由返回 HTML 的情况转换为带 `upstream_status` 的 502。Higress 输入、认证/权限、部署配置与代理错误分别按 400、401/403、503、502 返回，上游 HTTP 错误保留状态。审计聚合端点有前述独立映射与回退语义。

MinIO 常见参数、bucket 已存在与不存在分别为 400、409、404。无状态功能缺失不应解释为鉴权成功或后端正常；排查流程见 [故障排查](../TROUBLESHOOTING.md)。
