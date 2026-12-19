# AgentTeams Dashboard 架构

## 概述

AgentTeams Dashboard 是用于管理 AgentTeams 集群资源的 Next.js Web 控制台。它管理 Worker、Team、Human、Manager、技能中心、基础设施状态与 Matrix 聊天，并通过服务端路由代理访问外部系统。

浏览器主要调用 Dashboard 自身的 API；Next.js 路由再访问 AgentTeams Controller、Matrix Homeserver、Higress Console、Nacos 注册中心或 MinIO 对象存储，集中处理代理认证、超时和目标地址校验。默认会话的下游凭据由服务端持有；无状态浏览器 Bearer、Matrix 聊天凭据与旧 Console Cookie 是不同路径，不能一概称为令牌不进入浏览器。

技能中心支持三种来源的技能管理：用户自定义上传（`custom`）、从 Nacos 注册中心同步（`nacos`）和内置全局技能（`builtin`）。Nacos 来源的技能在 Worker 创建时自动从注册中心拉取内容并安装。

## 技术栈

- Next.js 16、React 19、TypeScript 5
- Tailwind CSS 4 和 shadcn/ui
- TanStack Query 与 Zustand
- Vitest 和 Testing Library
- AgentTeams Controller、Matrix、Higress Console、MinIO 为可选外部依赖

## 结构

```text
src/
  app/                 Next.js 页面、布局和 API 路由
    api/
      agentteams/
        skills/        技能 CRUD、上传下载与分发
          nacos/        Nacos 技能下载、配置管理与同步
        debug-log/     一键调试日志收集（容器诊断、会话、Matrix 消息打包 ZIP）
  components/          Dashboard、认证、设置与 UI 组件
    dashboard/
      sections/
        skills/        技能中心页面组件
  hooks/               TanStack Query 数据读取与 mutation 封装
  lib/                 API 客户端、代理认证、状态与纯工具
    skill-center-*.ts  技能中心存储、配置与类型定义
install/               独立安装脚本与 AgentTeams 集成补丁
```

## 子系统

### Dashboard UI

位置：`src/components/dashboard/`

负责导航、资源管理界面、基础设施状态和模型管理。各 section 通过 hooks 获取数据。

Dashboard 导航分两层：侧栏一级入口由 `workspace-navigation.tsx` 的 `workspaceMenus` 定义（首页 / 助手 / 我的团队 / 工作台 / 资产中心 / 成员与团队 / 观测与治理，共七项），各入口的二级项来自 `nav-items.ts`（含 `area`、`group`、`minLevel`、`hiddenByFlag`）或插件贡献。深链接唯一映射层是 `src/lib/nav-hash.ts`：section id 保持扁平，`hashForSection` 输出分层哈希（如 `#workbench/space`、`#console/resources/workers`）；旧扁平哈希首次解析时经 `history.replaceState` 归一化，带 roomId/params 的分层哈希不归一化，保留房间与查询参数。`use-active-section.ts` 把当前节写入 localStorage，无有效哈希时默认进入首页。首页不再收在设置中；自动化与内置问天诊断入口位于「设置 → 实验性」（`settings/experimental-tab.tsx`），连接、聊天、后端、外观、插件与更新各有独立页签，默认打开连接页，客户端页签仅在无状态部署中显示。详见 [Dashboard 模块](模块/Dashboard.md)。

### AgentTeams 代理

位置：`src/app/api/agentteams/`、`src/lib/agentteams-api.ts`

负责将 Dashboard 请求转发到 Controller，处理授权令牌、超时和错误响应。有状态部署使用签名 HttpOnly Cookie 引用进程内会话，Controller 代理优先携带该会话的 Matrix Human 令牌或显式运维令牌；无状态部署（`DASHBOARD_STATELESS=1`）则原样使用浏览器提交的 Bearer，不让服务端旧凭据覆盖调用者。Console-only、旧 Controller 和本地兼容路径才使用服务端配置凭据（环境变量、逐请求读取的令牌文件或已保存后端凭据），不应把全部请求统称为 projected ServiceAccount 认证。

会话签名密钥在单机模式可自动生成并持久化至 `DASHBOARD_CONFIG_FILE` 同目录的 `.session-secret`；共享模式（`DASHBOARD_SHARED_MODE=1`）必须显式配置。密钥只能稳定 Cookie 签名，不能共享进程内会话：重启会丢失会话，多副本也不会自动同步。认证与代理边界见 [服务端 API](模块/服务端API.md) 和 [安全说明](../SECURITY.md)。

### Matrix 代理

位置：`src/app/api/matrix/`、`src/lib/matrix-api.ts`

负责 Matrix 登录、房间、消息与同步请求。代理层实施 homeserver 允许列表。

### Higress 集成

位置：`src/app/api/higress/`、`src/lib/higress-api.ts`

负责 Provider 与 AI Route 管理。默认优先访问 Controller 网关接口，由 Controller 持有下游凭据；仅在能力缺失（404/405/501）时兼容回退到 Higress Console，401/403 和除 501 外的 5xx 不触发 Console 回退。`AGENTTEAMS_HIGRESS_ADAPTER_MODE=external` 是明确的 Console-only 直连路径。Provider 响应在返回浏览器前移除 Token 值；详见 [接口文档](INTERFACES.md)。

### A2UI 聊天渲染

位置：`src/components/dashboard/sections/chat/`、`src/hooks/use-matrix.ts`、`src/lib/a2ui/`

`formatMatrixEvents` 按时间排序 Matrix 事件，将 `m.replace` 修订合并回根事件，保留根事件 ID 和时间戳以保证流式响应在时间线中的位置稳定。`m.thread` 回复只计入根事件的回复数；线程面板通过 relations API 按需获取完整回复，主时间线保持根消息视图。

`MessageBubble` 使用 `parseA2uiContent` 将正文和 `formatted_body` 解析为 A2UI 协议消息、AgentScope runtime `Message` repr、`agentteams.workflow`、Tool Guard 确认、legacy thinking/卡片块与纯文本。repr 解析器按消息边界保留正文、推理和函数调用信息，并映射为 Markdown、可折叠思考和工具调用卡片。`agentteams.workflow` 映射到专用工作流卡片。`org.agentteams.run` 是供 runtime adapter 使用的可选兼容载荷，并非 Dashboard 依赖的唯一消息协议。

聊天时间线由 `ScrollPanel` 的 `react-virtuoso` 容器承载，可测量动态高度消息、在顶部加载更早页并通过稳定消息键保持可视锚点。列表仅在用户停留于底部时跟随新增消息；跳转至指定消息会居中滚动、短暂高亮，并通过屏幕阅读器状态文本反馈定位结果。文本气泡使用 `min(92%, 72ch)` 宽度上限，结构化卡片使用 `min(100%, 56rem)`，在窄面板中保持可用宽度。

### 技能中心

位置：`src/app/api/agentteams/skills/`、`src/lib/skill-center-*.ts`、`src/components/dashboard/sections/skills/`

负责技能的存储、上传、下载与分发。自定义与 Nacos 技能的解包文件存储在 MinIO 专用 `skills` bucket 的 `{name}/` 前缀，元数据为 `skills/{name}.json`；下载时再打包为 ZIP。支持三种来源：

- `custom`：用户通过 Dashboard 上传的自定义技能，可覆盖更新。
- `nacos`：从 Nacos 注册中心同步元数据，内容按需拉取并缓存到 MinIO。Dashboard 上传接口禁止覆盖 Nacos 技能（403）；元数据重新同步不等于缓存内容已刷新。
- `builtin`：全局内置技能，从主 bucket 的 `agents/global/skills/` 前缀读取，仅可安装到 Worker。

技能分发流程：Worker 创建/编辑或分发时指定技能名称列表，Dashboard 下载 ZIP 并通过 `POST /workers/{name}/skills` 推送。通用下载已支持 Nacos；当前 UI 在通用下载失败时尝试 Nacos 专用端点，不仅限于 403。文件先以 `restart: false` 上传，再合并最新 `spec.skills`；文件上传成功但声明更新失败属于部分成功。分发对话框按 `skillHotReload` 选择等待运行时同步或重启；创建/编辑的 `syncWorkerSkills` 在声明更新后尝试一次重启。不能把上传成功直接等同于运行时已安装。契约见 [接口文档](INTERFACES.md)。

### Nacos 集成

位置：`src/app/api/agentteams/skills/nacos/`、`src/lib/skill-center-config.ts`

负责与 Nacos 注册中心的技能元数据同步。配置通过 `PUT /api/agentteams/skills/nacos/config` 管理，以 `nacos://host:port/namespace` 格式的 URL 标识注册中心，持久化到 MinIO 主 bucket（`getMinioBucket()`）的 `skills/config/nacos.json`，不是本地配置文件。读取时密码返回占位符，写入该占位符保留已存密码。技能元数据使用另一专用 `skills` bucket，备份与权限需分别核对。

支持两种同步模式：
- `services`：通过 Nacos 服务发现 API (`/v1/ns/catalog/services`) 列出服务，以服务元数据中的 `homePageUrl` 字段作为技能包下载地址。
- `skills`：通过 `/v3/console/ai/skills/list` 查找技能，优先按版本从 Console 下载；失败时尝试元数据源仓库归档并抽取目标技能，详见 [接口文档](INTERFACES.md)。

同步流程 (`POST /skills/nacos/sync`)：从 Nacos 拉取技能列表，为每个技能写入元数据 JSON（不含实际文件内容），后续 Worker 安装时通过下载端点按需拉取实际文件并缓存在 MinIO 中。

### 部署集成

位置：`install/`

负责 Dashboard 容器启动与 AgentTeams 安装器集成。公开的 [安装器接口边界](../install/AGENTTEAMS_PATCH.md) 记录外部源码绑定与历史 PR；工作副本的后续变更不能据此一概宣称已并入上游，当前交付边界见 [部署与交付](模块/部署与交付.md)。

```mermaid
flowchart LR
  Browser["浏览器"] --> UI["React Dashboard"]
  UI --> API["Next.js API Routes"]
  API --> Controller["AgentTeams Controller"]
  API --> Matrix["Matrix Homeserver"]
  API --> Console["Higress Console"]
  API --> Storage["MinIO"]
  API --> Nacos["Nacos 注册中心"]
  API --> AuditLog["审计日志 (JSONL)"]
```

## 服务端治理

`src/middleware.ts` 在 Dashboard 会话或无状态身份验证后覆盖 `x-agentteams-user` / `x-agentteams-user-level`，代理再透传给 Controller 关联审计；不是统一验证 Higress session。`src/lib/server-auth.ts` 与 `src/lib/rbac-engine.ts` 提供三档等级和资源权限检查（显式规则 deny 优先），Controller 原生授权仍是每次调用的边界。UI 等级门控不能代替服务端检查。

Controller 写操作由 `proxy-helper.ts` 集中写入本实例 append-only JSONL（`src/lib/audit-log.ts`，10 MB 轮转、保留 30 份归档；`AGENTTEAMS_AUDIT_LOG_PATH` 覆盖默认 `${cwd}/logs/audit.log.jsonl`）。客户端 `auditMutation` 仅保留本地尽力而为轨迹，不再 POST 镜像，避免重复事件。

审计列表 `GET /api/agentteams/audit` 优先查询 Controller `/api/v1/audit`：Dashboard L3 可看全量，L2 为可访问团队范围；回退到本实例日志时 L2 被强制限制为自己的事件。当前审计在 404、502、异常/无法解析响应或无法解析 L2 团队时带 `source: local` 与 `note` 回退；其他错误（含 401/403 和除 502 外的 5xx）保留 Controller 来源与 `upstreamStatus`，外层返回 502，不伪装为本地成功。Controller 404 也可能是团队越权隐藏，不能一概视为缺少能力。L1/无身份查询返回 403，独立 POST 写入端点仅 L3 可用。来源、范围和部署持久化边界见 [服务端 API](模块/服务端API.md) 与 [运维指南](OPERATIONS.md)。

## 运行时消息协议（`org.agentteams.run`）

Dashboard 解析 Matrix 消息时优先识别 `content['org.agentteams.run']` 结构化载荷（`src/lib/a2ui/protocol.ts` 定义 discriminated union：text / thinking / tool_call / confirmation / error），按 `version` 字段分流：

- `version: "1"` 走 `parseAgentRunBlocks` 的规范化路径，补齐 `tool_call_id` / `status` / `started_at` / `finished_at` 等字段，confirmation 块强制 `confirmation_id`
- `version: "0"` / 缺省走原有透传语义
- 未知版本一律降级到 13 级文本启发式规则而不丢消息

上游 runtime 接入此协议后即可替代现有文本启发式路径。`recordToolCalls` 接受可选 `structuredKeys`，v1 块含 `tool_call_id` 时按 id 为权威去重键，跨设备/跨修订一致。

## 任务看板、产物与循环

位置：`src/app/api/agentteams/projects/`、`src/lib/agentteams-projects-api.ts`、`src/components/dashboard/sections/tasks-section.tsx`、`artifacts-section.tsx`、`loops-section.tsx`

项目（Project）由 Manager 通过 `TeamHarness.projectflow` 落到 `shared/projects/{id}/meta.json`，Dashboard 只读 + 干预：列表/卡片/拓扑三视图、attention 待决策聚合、pause/resume/replan、事件流游标翻页、历史快照与 spawns 会话消息。`loop` 类型项目带 `pause_sources`（`user` / `project`），恢复只清理一个来源。

产物（Artifacts）复用项目端点，把「项目 → 任务 → 产物文件树」呈现为左右分栏，支持类型筛选、Markdown/图片/文本预览与下载；上游 404（未部署）或 5xx 分别降级为不同横幅。编码执行记录（Coding runs）是独立只读数据面，透传上游 `coding-runs` 列表与原始日志，`?format=json` 返回结构化信封。

循环（Loops）的定义/发布/回滚由 Dashboard 承载：`loop-definition.ts` 做校验，画布组件按需分包（`@xyflow/react` 不进主 bundle），草稿存 localStorage，执行仍在上游 runtime。

## HITL 与干预

位置：`src/lib/hitl-inbox.ts`、`src/components/dashboard/sections/hitl-inbox-card.tsx`

HITL 收件箱从 Matrix 时间线提取 Tool Guard、v1 `org.agentteams.run` 确认请求与 `org.agentteams.approval` 运行时审批，按时间顺序摄入并处理 `m.replace`；历史加载与全局实时 sync 共用摄入逻辑。提交 Matrix 决策后仍等待运行时回执，房间、发送 Agent、请求与上下文必须匹配，发送成功不等于审批完成或工具执行成功。团队删除、退出房间以及团队房间被标记删除时，会使对应待处理请求失效。store 暴露 `takePendingChatRoomId` 等原子消费方法，供组件消费深链；新旧协议见 [运行时审批](runtime-approval.md)。

上游 runtime 只回纯文本时，`intervention-heuristic.ts` 把「问句/引导行 + 连续编号选项」升格为 InterventionCard；代码块、无疑问语义、流式与自己的消息不参与升格，提交走 `composeAnswerText` 回房间。

## 知识库与文件

位置：`src/app/api/agentteams/workers/[name]/workspace-files/`、`humans/[name]/files/`、`teams/[name]/files/`、`src/components/dashboard/sections/knowledge-section.tsx`、`files-section.tsx`

知识库读取 QwenPaw 工作区布局（MEMORY.md / memory/** / digest/**），按团队聚合各 Worker 的 Markdown 建图；图谱默认 3D（`knowledge-graph3d.tsx`，按需分包，WebGL 失败降级 2D），预览与图谱双卡并存。写入与 Controller 的知识库 allowlist 对齐：仅 MEMORY.md、memory/**、digest/** 可在 Dashboard 编辑，其余工作区文件只读 + 下载；策略镜像在 `src/lib/workspace-files-policy.ts`，面板与 PUT 路由共用。

文件区覆盖 Human 私有空间（列表/树/网格、上传、编辑、回收站、配额）与 Team 共享空间（上传/下载），聊天侧的文件引用（`com.agentteams.file_refs`）与之共用选择器。

## Worker 链路追踪

位置：`src/app/api/agentteams/observability/`、`traces/`、`src/lib/observability-controller.ts`、`agentloop-server.ts`、`tracing-server.ts`

可观测配置由 Controller 持有（`agentteams-observability` Secret 的 `data["config.json"]`），Dashboard 用调用方原有凭据代理读写，剥除客户端 `controllerUrl`，不再读取本地 `observability.json` 或 `LANGFUSE_*` 环境变量。查询后端双轨：`langfuse`（v3 写入、v1 查询）与 `agentloop`（阿里云 SLS 原始 Span，`@alicloud/credentials` 服务端凭证链，`AGENTLOOP_SLS_ENDPOINT` 可覆盖接入点）。采集开关按 Worker 下发，Langfuse 项目查询密钥只留在服务端。字段契约见 [接口文档](INTERFACES.md)，升级与凭据配置见 [运维指南](OPERATIONS.md)。

## 语音输入

位置：`scripts/prepare-speech-assets.mjs`、`src/lib/speech-config.ts`、`src/app/api/agentteams/speech/`

默认本地识别：构建期把固定版本 Whisper tiny 模型与 WASM 备到 `public/speech/ff41770/`，浏览器在 Web Worker 内识别，音频不上传。付费百炼识别由服务端代理，配置保存在 `DASHBOARD_CONFIG_FILE` 同目录的 `speech.json`（0600），页面保存优先于环境变量，密钥不回显。

## 插件系统

位置：`src/lib/plugins/`、`src/components/plugins/`、`tools/create-dashboard-plugin/`

运行时通过动态 `import()` 加载 `plugin.json` 声明的 ES 模块，提供侧栏菜单、独立路由、仪表盘组件、详情面板区块、工具栏按钮五类扩展点；每插件错误隔离、独立状态、事件总线，开发态支持热更新。插件贡献的入口按等级门控（`minLevel`）隐藏，避免出现死链接。

## 热更新与版本

位置：`src/app/api/dashboard-build/`、`src/app/api/self-update/`、`scripts/build-hotfix-bundle.sh`

`/api/dashboard-build` 只读返回 buildId + version + builtAt（免认证、`no-store`），页面「设置 → 更新」比较内嵌版本、服务器版本与上游 release tag；一致版本不同构建号视为「已是最新」。热更新要求有状态 Dashboard 管理员会话（等级 3）：下载 Release 资产 → 可取得校验值时比较 sha256 → 解包检查构建标记 → 替换应用目录（旧版留 `<appDir>.prev`）→ 终止进程由容器监管方拉起。校验资产缺失、读取失败或为空时不保证中止，不能宣称强制完整性校验或签名验证。多副本以匹配布局的版本镜像滚动更新为准，热补丁不负责 root/unified 切换。运行前提与回滚见 [部署与交付](模块/部署与交付.md)，发版口径见 [发版规范](RELEASE.md)。

## Higress 外部适配

外部模式使用 Gateway 数据平面地址供 Manager 与 Worker 发起模型请求；需要 Dashboard 管理时另配置 Console 地址与会话。Gateway 与 Console 是独立配置，Console 管理不可用不代表模型数据面不可达。`AGENTTEAMS_HIGRESS_ADAPTER_MODE=external` 是显式 Console-only 适配，不等同于部署环境 `k8s`、访问布局 `unified` 或认证 `stateless`。接口与别名契约见 [接口文档](INTERFACES.md) 和 [模型别名绑定](专有概念/模型别名绑定.md)。

## 部署与运行边界

root 与 unified 镜像分别以空 basePath 和 `/dashboard` 构建，前端资源与 API 路径已绑定，不能仅改运行时环境变量切换。Dashboard 配置目录、Nacos 对象配置、Controller 审计与本实例日志有不同持久化归属；默认进程内会话不会随配置卷备份。部署组合见 [部署模式](专有概念/部署模式.md)，交付见 [部署与交付](模块/部署与交付.md)，恢复和诊断见 [运维指南](OPERATIONS.md)、[故障排查](TROUBLESHOOTING.md)。
