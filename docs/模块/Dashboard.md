# Dashboard 模块

## 入口和编排

`src/app/page.tsx` 先通过 `/api/agentteams/mode` 区分有状态与无状态认证，再检查 `/api/auth/session`。有状态部署在未登录时还检查 `/api/agentteams/setup/backends`，必要时先呈现后端配置页；登录后通过 `/api/agentteams/setup/status/` 决定是否呈现初始化向导。无状态部署使用独立登录页，后端不可达时显示可重试错误，而不是直接要求重新登录。Dashboard 的 Provider 顺序为 Theme、TanStack Query、搜索 Context 和 `AgentTeamsDashboard`。

`src/components/dashboard/agent-teams-dashboard.tsx` 是布局编排层。它组合侧栏、移动侧栏、Header、连接横幅、页面区块、设置对话框和页脚；常规页面带错误边界、面包屑和动画，聊天使用独立的全高布局。

## 页面和导航

一级入口在 `src/components/dashboard/workspace-navigation.tsx` 的 `workspaceMenus`：首页、助手、我的团队、工作台、资产中心、成员与团队、观测与治理，共七项。首页直接打开总览，助手与我的团队可展开会话列表，其余分组承载二级页面。`nav-items.ts` 定义二级项、图标、功能开关与等级门控（Dashboard 等级 1/2/3），插件贡献入口使用 `plugin-route:*`；`workspaceMenuFor()` 负责页面归属，并把自动化（`loops`）归入设置。界面隐藏不是授权边界，Controller 与服务端路由仍校验实际调用者。

深链统一由 `src/lib/nav-hash.ts` 生成与解析，路径空间为 `#workbench/*` 和 `#console/*`，不等同于侧栏一级/二级结构。例如助手是 `#workbench/space`，首页是 `#console/system/overview`，自动化仍为 `#workbench/loop`。业务代码不要手写哈希字符串，统一调用该模块；`use-active-section.ts` 消费深链、兼容旧式扁平 hash，并将当前区块写入 localStorage。首次选择由有效 hash 决定，无有效 hash 时回退首页 `overview`，不是读取 localStorage 恢复聊天。

已注册区块见 `agent-teams-dashboard.tsx` 的 `sectionMap`：首页（总览）、任务看板、产物、编码执行、自动化（loops）、资源（Agents）、Worker、团队、Humans、平台助手设置、模型、工具（MCP）、技能、知识库、文件、审计、Tracing、聊天、我的团队，以及插件运行时通过 `usePluginRoutes()` 贡献的区块（如运行时监控面板、问天诊断）。

聊天区块位于 `src/components/dashboard/sections/chat/`。`ChatRoom` 组合房间侧栏、成员面板、`MessageList`、`ThreadPanel` 与输入框；`MessageBubble` 通过 `parseA2uiContent` 分发 A2UI、AgentScope runtime repr、`agentteams.workflow`、确认、思考、工具调用和 Markdown 块。`src/lib/a2ui/agent-repr.ts` 将 runtime `Message` repr 中的 reasoning、function call 和 function call output 映射为可折叠思考与工具调用卡片。`formatMatrixEvents` 合并 `m.replace` 修订，并将 `m.thread` 回复从主时间线收纳到由 `ThreadPanel` 按 relations API 加载的线程中。`org.agentteams.run` 是 runtime adapter 的可选兼容载荷（v1 字段见 [接口文档](../INTERFACES.md#运行时块协议orgagentteamsrun-v1)，审批与回执见 [运行时审批](../runtime-approval.md)）。

设置对话框（`settings-dialog.tsx`）页签为连接、聊天、后端、外观、插件、更新、实验性，默认打开连接；**客户端仅在无状态部署时出现**，不再有管理或 Beta 页签。实验性页（`settings/experimental-tab.tsx`）提供自动化和内置插件入口（如问天诊断），排除已归入「观测与治理」的监控插件；URL 插件入口保留在侧栏，首页已是一级项。聊天页承载输入与语音偏好及管理员百炼语音服务配置，后端页承载服务地址配置，外观页管理主题，更新页负责版本检查与热更新。可观测配置在 Tracing 页面通过 Controller Secret 管理，不应误写为所有配置都在后端页。

## 状态和数据流

TanStack Query 保存服务端资源缓存。Worker、Team、Human 等资源查询默认每 15 秒轮询，基础设施与模型查询默认每 30 秒，另有 5 秒 / 60 秒 / 300 秒等按场景配置。`use-agentteams-mutations.ts` 负责缓存失效、部分 Worker 乐观更新、Toast、通知和审计事件分发。

Zustand 状态包括 Controller 连接、Matrix 客户端会话、通知、策略和本地审计轨迹；`SearchContext` 保存 Header 传入的全局搜索词。浏览器策略/通知/审计 store 不属于 Controller 资源，Matrix 客户端状态也不等于服务端 Dashboard 会话。操作审计页查询 `/api/agentteams/audit`，优先 Controller，兼容时回退本实例 JSONL，并展示来源与范围；不能把本地 store 当作完整审计记录。详见 [服务端 API](服务端API.md)。

```text
页面区块 -> React Query Hook -> src/lib API 客户端 -> Next.js API Route -> 外部服务
mutation 成功 -> 缓存失效或乐观更新 -> Toast / 通知 / 审计
```

## 内置插件

`src/plugins/` 下的插件与普通业务代码共享渲染层，但通过插件运行时注册：运行时监控面板（`monitor-panel`）贡献「观测与治理」中的运行时监控区块，问天诊断（`wen-tian`）贡献设置 → 实验性中的诊断页。问天页面顶部为集群健康概览，核心是「AI 日志分析诊断」卡片——症状描述、日志收集参数（时间范围/容器过滤/房间过滤/PII 脱敏）、诊断模型选择，点击后经 `POST /api/agentteams/wen-tian/logs`（SSE）实时采集容器日志、Agent 会话与 Matrix 消息并流式输出结构化诊断报告；「仅收集日志 ZIP」复用 `POST /api/agentteams/debug-log/` 离线打包下载（详见 [debug-log-collection.md](../debug-log-collection.md)）。

## 测试

测试与源码同目录。导航测试覆盖一级菜单、二级项、等级门控、hash 与 localStorage；资源 selector 测试覆盖筛选、排序和分页；模型、聊天、A2UI、API 客户端和路由守卫均有专项测试。
