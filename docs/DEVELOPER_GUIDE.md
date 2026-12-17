# AgentTeams Dashboard 开发指南

## 环境

- Node.js 22.13 或更高版本（CI 与生产 Dockerfile 使用 Node.js 22）
- npm
- 可选：运行中的 AgentTeams Controller、Matrix 与 Higress 服务

```bash
npm ci --no-audit --no-fund --legacy-peer-deps
npm run dev
```

开发服务器默认监听 3000 端口，输出同步写入 `dev.log`（生产 `npm start` 同理写 `server.log`）。`npm run dev` 会先执行 `prepare:speech`，把固定版本的 Whisper tiny 模型与 WASM 备到 `public/speech/`（约 65 MB，首次较慢，可用 `SPEECH_MODEL_DOWNLOAD_BASE_URL` 指向镜像）。使用 `.env.example` 作为本地配置起点；凭据保持在本地环境配置中。

## 常用命令

| 命令 | 用途 |
|---|---|
| `npm run dev` | 准备语音资源并启动开发服务器 |
| `npm run prepare:speech` | 单独下载语音模型资产 |
| `npm run build` | 构建 standalone 产物（含语音资产） |
| `npm start` | 启动生产构建 |
| `npm run lint` | ESLint + 排版扫描 |
| `npm run lint:tone` | AI 味文案扫描（可见文案硬词门禁） |
| `npm run lint:typography` | 仅排版扫描 |
| `npm run typecheck` | TypeScript 类型检查（覆盖 `**/*.ts`，含 `next.config.ts`） |
| `npm test` | 运行无需外部服务的 Vitest 单元与组件测试 |
| `npm run test:watch` | Vitest watch 模式 |
| `npm run test:coverage` | Vitest 覆盖率 |
| `npm run test:integration` | 现有脚本未指定集成配置，默认 Vitest 配置排除该目录，不能用它代表集成验收 |
| `npx vitest run --config vitest.integration.config.ts` | 显式运行存储集成回归，需真实 S3 兼容存储与环境开关，见下节 |
| `bash scripts/check-docs-consistency.sh` | 文档一致性门禁（陈旧字符串 / 安装器版本 / 链接） |
| `bash install/agentteams-dashboard-tests.sh` | 历史安装器断言，存在陈旧版本和文件假设，不能直接代表当前安装验收 |

> 验证顺序建议：`npm run typecheck` → `npm run lint` → `npm test`，交付前另执行 `npm run build`。tsconfig 的 include 覆盖 `**/*.ts`，改配置文件后同样需要 typecheck。测试数量和通过情况以对应提交的 CI 或本次运行记录为准，不把历史数字当作当前验收结果。

历史安装器套件目前仍硬编码 `v1.4.1`，并读取本检出不存在的 `install/agentteams-install.ps1`；这些失败不是当前版本安装失败的证明。先修复套件的版本/拓扑假设，再在对应环境完整运行；超时或部分断言通过不能算验收成功。

## 集成测试边界

`vitest.config.ts` 明确排除 `src/__tests__/integration/**`；`npm run test:integration` 虽指定了目录，但不会取消该排除规则。应直接使用独立配置：

```bash
STORAGE_REGRESSION=1 \
AGENTTEAMS_FS_ENDPOINT=http://127.0.0.1:9000 \
AGENTTEAMS_FS_ACCESS_KEY="$TEST_STORAGE_ACCESS_KEY" \
AGENTTEAMS_FS_SECRET_KEY="$TEST_STORAGE_SECRET_KEY" \
AGENTTEAMS_FS_BUCKET=dashboard-regression \
npx vitest run --config vitest.integration.config.ts
```

独立配置当前**只包含** `src/__tests__/integration/storage-regression.test.ts`。该套件直接调用路由处理函数，访问真实 MinIO / RustFS 等 S3 兼容后端，不要求启动 3000 端口开发服务器，也不覆盖完整登录、Controller、Matrix、模型或技能分发链路。未设置 `STORAGE_REGRESSION=1` 或缺少 endpoint / access key / secret key 时会跳过；跳过不等于验收通过。

使用隔离测试存储和有 bucket 管理权限的测试账号：套件会创建、上传、删除对象和临时 bucket，包含技能/MCP 目录操作，异常中断可能留下测试数据。不得直接对生产存储运行。外部依赖检查与部署验收参见 [运维指南](OPERATIONS.md) 和 [故障排查](TROUBLESHOOTING.md)。

## 代码约定

- API 路由位于 `src/app/api/`，目标服务访问通过服务端代理完成；代理工具集中在 `src/app/api/agentteams/proxy-helper.ts`。
- 前端请求客户端位于 `src/lib/`，TanStack Query hooks 位于 `src/hooks/`。
- 测试与源码同目录，使用 `.test.ts` 或 `.test.tsx` 后缀；需要真实后端的用例放 `src/__tests__/integration/`。
- 新增外部地址时，先定义服务端校验和超时边界，再连接 UI。
- 导航与深链：一级入口在 `workspace-navigation.tsx`，二级项与等级门控在 `nav-items.ts`，分层哈希唯一映射层是 `src/lib/nav-hash.ts`（不要在业务代码里手写哈希字符串）。

## 模块导览

| 模块 | 位置 | 说明 |
|---|---|---|
| 工作区外壳与导航 | `src/components/dashboard/agent-teams-dashboard.tsx`、`workspace-navigation.tsx`、`nav-items.ts` | section 注册、菜单、创建动作、通知计数 |
| 设置弹窗 | `src/components/dashboard/settings/` | 连接（默认）、聊天、后端、外观、插件、更新、实验性；实验性页提供自动化与内置诊断/插件入口，客户端页仅无状态部署出现；语音偏好与管理员语音服务配置在聊天页 |
| 任务看板 / 产物 / 编码执行 / 循环 | `src/components/dashboard/sections/{tasks,artifacts,coding-runs,loops}-section.tsx` | 项目干预、产物树、只读执行记录、循环定义 |
| 聊天与运行时渲染 | `src/components/dashboard/sections/chat/`、`src/lib/a2ui/` | Matrix 事件归一化、A2UI/运行时块渲染、HITL 卡片 |
| 资产中心 | `sections/{models,mcps,skills,knowledge,files}-section.tsx` | 模型别名与可用性、MCP 治理、技能中心、知识库、文件区 |
| 观测与治理 | `sections/{tracing,audit}-section.tsx`、`src/lib/observability-*`、`agentloop-server.ts` | 可观测配置、双轨查询后端、审计列表 |
| 插件运行时 | `src/lib/plugins/`、`src/components/plugins/`、`tools/create-dashboard-plugin/` | 插件加载、扩展点、错误隔离、脚手架 |

## Matrix 聊天开发

- `src/hooks/use-matrix.ts` 是 Matrix 展示事件的归一化入口：它合并 `m.replace`，统计 `m.thread` 回复，并将线程详情交由 `useMatrixThreadMessages` 通过 relations API 加载。
- `src/lib/a2ui/parser.ts` 处理 A2UI、确认、工作流、legacy 内容和嵌入式 AgentScope runtime repr；`src/lib/a2ui/agent-repr.ts` 专门映射 reasoning 与工具调用消息。
- `org.agentteams.run` 只用于已部署 runtime adapter 的兼容载荷。新运行时接入前应先提供真实 Matrix 事件样例，并扩展对应解析器与测试。
- 修改消息关系或解析逻辑时，运行 `npm test -- --run src/hooks/use-matrix.test.ts src/lib/a2ui/agent-repr.test.ts`，再运行 `npm run typecheck` 和 `npm run lint`。

## Nacos 技能集成

技能中心支持从 Nacos 注册中心自动同步和下载技能包。配置 Nacos 连接的步骤：

1. 在 Dashboard 的技能中心页面点击「Nacos 配置」，填入注册中心 URL（格式 `nacos://host:port/namespace`）。
2. 选择同步模式：`services`（服务发现）或 `skills`（Nacos 3.2+ 技能 API）。
3. 如有认证需求，填入用户名和密码。
4. 点击「同步」按钮，Dashboard 从 Nacos 拉取技能元数据到 MinIO。
5. 创建 Worker 时选择 Nacos 技能，Dashboard 自动按需从注册中心拉取内容并安装。

调试 Nacos 集成时，检查 `src/app/api/agentteams/skills/nacos/` 下的路由日志和 MinIO `skills` bucket 中 `skills/{name}.json` 元数据。Nacos 连接配置由 `src/lib/skill-center-config.ts` 保存到**主 bucket**（`getMinioBucket()`）的 `skills/config/nacos.json` 对象中，不在本地文件系统，也不要与技能专用 `skills` bucket 混淆。读取配置时密码以占位符返回，保存该占位符表示保留已存密码；凭据所在对象需要纳入存储访问控制与备份。操作契约见 [接口文档](INTERFACES.md#技能中心与-nacos-集成契约)。

## 技能中心开发

新增技能相关功能时涉及的文件层次：

1. `src/lib/skill-center-types.ts` — 类型与常量定义
2. `src/lib/skill-center-storage.ts` — MinIO 存储操作（元数据 CRUD、全局技能扫描）
3. `src/lib/skill-package.ts` — ZIP 解析（`parseSkillPackage`、`isValidNameSegment`）
4. `src/app/api/agentteams/skills/` — API 路由端点
5. `src/hooks/use-skill-center.ts` — 前端数据 hooks
6. `src/components/dashboard/sections/skills/` — UI 组件

技能包大小上限为 64 MB（`SKILL_PACKAGE_MAX_BYTES`），名称仅允许字母数字、点、下划线和中划线。

## Higress 改造流程

1. 先阅读 [接口文档](INTERFACES.md)、[服务端 API](模块/服务端API.md) 与 [模型别名绑定](专有概念/模型别名绑定.md)，再按实现和部署能力核对，不把内部 specs 当作唯一用户说明。
2. Provider 与 Route 变更通过 `/api/higress/*`。默认优先 Controller 网关接口，仅在 404/405/501 能力缺失时兼容回退 Console；401/403 和除 501 外的 5xx 不能用 Console 成功掩盖。Controller 资产接口明确禁止回退的资源错误也必须保留。
3. Gateway 数据平面地址与 Console 管理地址分别建模。`external` 是明确直连 Console 的适配路径，不等同于 Kubernetes、共享模式或无状态认证。
4. Manager 和 Worker 的 `model` 是发送至 Gateway 的请求模型别名；现有非空值保持原样回显和提交。模型管理页根据 AI Route 的 `modelMapping`、`modelPredicates` 与 Provider Token 状态展示路由、目标提供商、目标模型和可用性。
5. 外部模式提供 `AGENTTEAMS_AI_GATEWAY_URL`；需要 Console 管理时提供 `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` 与精确主机允许列表 `AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS`，或通过受保护的后端设置保存可信 Console 地址。不能把 Gateway URL 当作 Console URL。安装与入口布局见 [部署与交付](模块/部署与交付.md)。
6. 运行时合同变更参考 [安装器接口边界](../install/AGENTTEAMS_PATCH.md)，在实际 AgentTeams 检出中复核对应测试和当前上游支持情况；后续上游变更通过 PR 提交，不在本文承诺工作副本已全部合入。
7. 修改后运行相关定向测试、typecheck 与 lint，发布前按 [发版规范](RELEASE.md) 验证构建与版本。真实外部链路另做部署环境验收，单元测试不替代外部验收。

## 公开文档入口

部署、持久化与恢复见 [运维指南](OPERATIONS.md)，错误定位见 [故障排查](TROUBLESHOOTING.md)，安全报告与凭据边界见 [安全说明](../SECURITY.md)，支持请求见 [支持说明](../SUPPORT.md)。文档总索引为 [INDEX](INDEX.md)。
