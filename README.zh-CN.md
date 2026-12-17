<div align="center">
  <img src="public/agentteams-logo.svg" alt="AgentTeams Logo" width="110" />

  # AgentTeams Dashboard

  **多智能体团队的 Mission Control —— 在一个控制台里督导 Workers、Teams、Humans 与 Managers：工作区首页、助手会话、带人工干预的任务看板、产物与编码执行、资产中心、成员与团队、观测与治理，以及具备运行时感知渲染的 Matrix 聊天与 AI 诊断。**

  [English](./README.md) | [简体中文](./README.zh-CN.md)

  [官网 Dashboard 介绍](https://agentteams.cloud/#dashboard) · [快速开始](https://agentteams.cloud/quickstart/) · [AgentTeams 主仓](https://github.com/agentscope-ai/AgentTeams)

  [![Build Dashboard Image](https://github.com/agentteams-group/agentteams-dashboard/actions/workflows/build.yml/badge.svg)](https://github.com/agentteams-group/agentteams-dashboard/actions/workflows/build.yml)
  [![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
  [![React](https://img.shields.io/badge/React-19-149eca?logo=react)](https://react.dev/)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
  [![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38bdf8?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
  [![Docker](https://img.shields.io/badge/Docker-ready-2496ed?logo=docker&logoColor=white)](./Dockerfile)
</div>

---

<p align="center">
  <a href="https://agentteams.cloud/#dashboard">
    <img alt="工作区首页：任务进展、协作团队与工作区资产" width="85%" src="https://agentteams.cloud/images/dashboard-tour/overview-two-lines-hd.webp" />
  </a>
</p>

## ✨ 简介

AgentTeams Dashboard 是 [AgentTeams](https://github.com/agentscope-ai/AgentTeams) 的 **Mission Control**——基于 **Next.js** 的操作台，让操作者实时督导多智能体团队。侧栏共七个一级入口（`workspace-navigation.tsx`）：**首页 / 助手 / 我的团队 / 工作台 / 资产中心 / 成员与团队 / 观测与治理**，每个入口下再展开二级页面。所有协作与治理都收敛在同一个控制台：运行时感知渲染的 Matrix 聊天、HITL 人工干预、RBAC/审计治理、Tracing 链路追踪与 AI 诊断助手。既可以独立部署，也可以通过一行脚本嵌入到已有的 AgentTeams 安装中。

## 🖼 界面速览

以下为当前界面的真实截图，与[官网](https://agentteams.cloud/#dashboard)同步。

| | |
|---|---|
| ![工作区首页](https://agentteams.cloud/images/dashboard-tour/overview-two-lines-hd.webp) | ![任务看板](https://agentteams.cloud/images/dashboard-tour/tasks-hd.webp) |
| **首页** —— 顶部 hero 与 AT 助手对话入口、焦点任务卡、四项指标、今日推荐、正在推进与工作区资产 | **任务看板** —— 待办 / 已派发 / 进行中 / 待验收 / 已完成任务流程列，以及阻塞 / 需修订 / 失败的「需要关注」区 |
| ![助手](https://agentteams.cloud/images/dashboard-tour/assistant-hd.webp) | ![成员与团队](https://agentteams.cloud/images/dashboard-tour/teams-hd.webp) |
| **助手** —— AT 助手或团队助手私聊，右侧任务 / 文件 / 话题面板，支持附件与语音输入 | **成员与团队** —— 团队卡片与拓扑视图、Agent 成员与角色、人类成员、团队助手与团队文件 |
| ![技能](https://agentteams.cloud/images/dashboard-tour/skills-hd.webp) | |
| **技能** —— 技能清单、来源筛选、Nacos 配置、上传与分发 | |

## 🚀 功能模块

标注 L1/L2 的入口在 UI 层受仪表盘等级门控（L1 = 管理员）；真实边界由 Controller 强制。

| 侧栏入口 | 二级页面 | 覆盖内容 |
|------|------|------|
| **首页** | — | 工作区首页：hero（一站式 AI 工作台 + 时钟 + 直达 AT 助手会话的指令框）、焦点任务卡、四项指标（协作团队 / Agent / 任务 / 模型、技能和工具）、今日推荐与快捷指令、正在推进、工作区资产（模型管理 / 技能管理 / MCP 工具） |
| **助手** | AT 助手会话、平台助手设置（L1） | 平台 Manager 或团队 Leader 私聊：团队跳转、草稿持久化、`@` 提及、文件引用、消息操作、线程、附件、语音输入，以及任务 / 文件 / 话题侧栏面板 |
| **我的团队** | — | 当前账号已加入的团队工作群，标注 **管理员** / **成员**，Team Admin 可返回自己的 Leader 助手 |
| **工作台** | 任务看板、产物、编码执行 | 任务看板（看板 / 项目视图、任务流程列、需要关注区、搜索、归档任务；任务详情含事件时间线、Trace 面板、节点产物，以及取消任务与协作房间操作）、产物（项目 → 任务 → 产物文件树 + 预览/下载）、编码执行（只读的编码 CLI 执行记录与原始日志） |
| **资产中心** | 模型、工具、技能、知识库、文件 | 模型（别名路由、可用性、连接描述、LLM 调优、内部白名单与探测）、工具（MCP 注册表、连接测试、受管接入）、技能（内置 / 自定义 / Nacos、上传、分发）、知识库（Worker 工作区文件 + wikilink 图谱）、文件（Human 文件区：上传、编辑、回收站、配额，L2+） |
| **成员与团队** | 团队总览、Agent、用户（L1）、团队 | Agent（Worker）生命周期与详情面板（唤醒/休眠/确保就绪/删除、运行时配置、coding CLI、技能、遥测、环境变量编辑与网关验证）、团队（卡片 / 拓扑视图、成员、团队助手、团队文件、Leader 提示词委派开关）、用户（L1） |
| **观测与治理** | 监控面板（插件）、Tracing、操作审计（L2+） | 运行时监控插件、Tracing（Langfuse 或阿里云 AgentLoop 查询后端）、操作审计（可搜索、过滤、分页的事件列表 + 详情面板） |

设置弹窗页签：**连接**（默认）· **聊天**（聊天输入、语音输入偏好与管理员百炼语音配置）· **客户端**（仅无状态模式）· **后端** · **外观**（主题编辑器）· **插件** · **更新**（自更新）· **实验性**（自动化与内置插件入口，含问天诊断）。

顶栏另有 **AgentCore 商业版** 入口，管理员可在用户菜单中 **修改管理员密码**。

内置两个插件，与 URL 插件走同一套 manifest / 激活流程：**监控面板**（集群运行状态监控）与 **问天诊断**（WenTian —— 设置 → 实验性入口、独立诊断页含健康快照与 AI 日志分析、概览组件、日志收集配置与离线 ZIP 导出）。

其他能力：

| 区域 | 覆盖内容 |
|------|------|
| **语音输入** | 点击麦克风录音，转写填入草稿后可编辑再发送。默认本地 Whisper 免费识别；可选百炼付费识别（服务端 API Key）。详见 [docs/voice-input.md](docs/voice-input.md) |
| **主题** | 内置亮色 / 暗色 / 高对比度主题，自定义主题编辑器（30+ 参数）支持 JSON 导入/导出，企业 `theme.config.json` 注入 |
| **插件** | 运行时插件系统：5 类扩展点、动态加载、插件级错误隔离、开发热更新、`create-dashboard-plugin` 脚手架 CLI |
| **Debug Log** | 一键收集调试日志：容器诊断、Agent 会话、Matrix 消息打包成 ZIP 下载，默认 PII 脱敏。入口在「问天诊断」插件，收集 API 位于 `src/app/api/agentteams/debug-log/` |

## 🛠 技术栈

- **框架**：Next.js 16 + React 19 + TypeScript 5
- **样式**：Tailwind CSS v4 + shadcn/ui
- **状态管理**：Zustand + TanStack Query
- **运行时**：Node.js 22（CI 与 `node:22-alpine` 镜像）
- **部署**：Docker，Next.js standalone 输出

## 💬 Matrix 聊天

聊天工作区提供 Matrix 房间的虚拟化历史消息、未读感知滚动、消息操作、已读回执与按需加载的线程面板。根消息保留在主时间线；`m.thread` 回复会计入根消息，并在对应线程面板中加载。

运行时消息支持 A2UI 标记、AgentScope runtime `Message` repr 正文、`agentteams.workflow`、Tool Guard 确认消息、HITL 收件箱协议和 legacy 卡片格式。界面可呈现 Markdown、可折叠思考、工具调用、工作流、确认和 A2UI 块。`org.agentteams.run` 作为 runtime adapter 的可选兼容载荷；Dashboard 同时通过标准 Matrix `m.replace` 修订事件处理流式更新。Tool Guard / HITL 确认以可操作卡片呈现，决定以普通 Matrix 回复回写；所有「等我」事项（待处理干预、审批与 `@` 提醒）汇总在顶栏通知面板，移动端快捷栏对应「待处理」入口。

本控制台不实现也不承诺端到端加密：聊天正文经服务端代理明文转发，开启加密的房间在这里会显示为没有新消息。哪几跳是明文、凭据在谁手里、运营者需要确认什么，见 [docs/trust-boundary.md](docs/trust-boundary.md)。

## 🎨 主题自定义

Dashboard 内置三套主题（亮色、暗色、高对比度），支持跟随系统偏好，并在刷新后保留选择。「设置 → 外观」中的主题编辑器提供 30+ 项视觉参数（颜色、圆角、字号、间距、字体风格）实时预览，并支持 JSON 导入/导出。运维可通过 `theme.config.json` 或环境变量下发企业主题。详见 [docs/theme-customization.zh-CN.md](docs/theme-customization.zh-CN.md)（中文）与 [docs/theme-customization.md](docs/theme-customization.md)（英文）。

## 🧩 插件开发

第三方可在不 fork 的前提下扩展 Dashboard。插件系统提供五类扩展点（侧边栏菜单、独立页面、仪表盘组件、详情面板区块、工具栏按钮）、运行时动态加载、插件级错误隔离、独立状态、事件总线与开发热更新。脚手架 CLI 可一键生成可运行的插件项目：

```bash
node tools/create-dashboard-plugin/bin/cli.js my-plugin
cd my-plugin && npm install && npm run dev
# 然后在「设置 → 插件」安装 http://localhost:5173/plugin.json
```

详见 [docs/plugin-development.zh-CN.md](docs/plugin-development.zh-CN.md)（中文）、[docs/plugin-development.md](docs/plugin-development.md)（英文）与设计文档 [docs/plugin-system-design.md](docs/plugin-system-design.md)。

## 🕸 MCP 治理

MCP 服务器在 Dashboard 里是治理面，不只是清单：

- **注册表 CRUD** —— MCP 配置存于存储面注册表（名字校验、重复拒绝），在资源中心与技能并列呈现。
- **部署目录** —— Controller 侧 catalog（`GET /api/v1/mcp-servers`，上游 #1250）回报每个 server 接线了哪些 Worker；旧版 Controller 自动降级隐藏该列。
- **受信默认接线** —— catalog 中标记 `trusted` 的 server 在新建 Worker 时默认勾选，新智能体开箱即得获批工具集（可逐 Worker 手动取消）。
- **审计线索** —— MCP 配置变更流入 Dashboard 审计日志（actor、级别、时间戳，追加式 JSONL）。
- **凭据卫生** —— 上游密钥（如 `Authorization` 头）永不回传浏览器；选择器只展示传输类型。

技能/MCP 目录一键安装 + 上述治理语义，让 Dashboard 成为「每个智能体能触达什么」的控制点。线协议见 [docs/INTERFACES.md](docs/INTERFACES.md)。

Worker 轮询支持精简列表投影与私有 ETag 复验，编辑前读取完整详情，并为旧版 Controller 提供降级路径。支持的组合与缓存边界见 [Worker 列表兼容性](docs/worker-list-compatibility.md)。

## 📦 快速开始

### 随 AgentTeams 一起安装（推荐）

```bash
# macOS / Linux
curl -fsSL https://agentteams.cloud/install.sh | bash

# Windows · PowerShell
iwr -UseBasicParsing https://agentteams.cloud/install.ps1 | iex
```

[AgentTeams](https://github.com/agentscope-ai/AgentTeams) 安装器默认随 Controller/Manager 一起启动 Dashboard。本地默认流程会打开 Dashboard 并把登录密码复制到剪贴板，在登录页粘贴即可（用户名已预填 `admin`）。安装时的模型 API Key 可留空：未配置时 Manager 会话会给出模型管理入口。安装器改动已贡献到 AgentTeams 仓库，`install/patches/` 下的补丁流程已退役。

- **Dashboard 目标发布标签**：`v1.4.4`（应用版本以 `package.json` 的 `version` 为准：`1.4.4`）
- **安装器默认版本**：`v1.4.4`；设置 `AGENTTEAMS_DASHBOARD_VERSION` 可覆盖
- **访问入口**：Core 1.2.8+ 新建嵌入部署默认网关 `/dashboard/`（`AGENTTEAMS_UNIFIED_ENTRY=1`）；升级保留已保存/显式选择。根入口默认端口 `13000`，绑定 `127.0.0.1`；对外开放前阅读[运维指南](docs/OPERATIONS.md)。
- **可用版本**：https://github.com/agentteams-group/agentteams-dashboard/tags
- **集成 PR**：https://github.com/agentscope-ai/AgentTeams/pull/1075
- **平台支持**：Linux/macOS（Bash 安装器）与 Windows（PowerShell 安装器，经 CI 验证）。

### 只安装 Dashboard

适用于本机已运行 AgentTeams、尚未安装 Dashboard 的环境。需要 Docker 或 Podman 可用，且已存在 `agentteams-net` 网络；脚本会自动检测 Controller 与 Matrix 配置。

```bash
# macOS / Linux —— 官网入口
curl -fsSL https://agentteams.cloud/agentteams-dashboard.sh | bash

# 或直接运行仓库内脚本
bash install/agentteams-dashboard.sh

# Windows —— PowerShell 安装
install/agentteams-dashboard.ps1

# 卸载
bash install/agentteams-dashboard.sh uninstall
```

以安装器打印的访问地址为准：根入口使用 `http://127.0.0.1:13000/`，统一入口使用
网关的 `/dashboard/`。远程入口脚本可能独立于本次检出演进，请检查下载脚本与实际
镜像 tag，不假定官网脚本版本始终与本仓一致。

#### 集成环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `AGENTTEAMS_DASHBOARD` | 是否安装 Dashboard（`1`=安装，`0`=跳过） | `1` |
| `AGENTTEAMS_PORT_DASHBOARD` | Dashboard 主机端口 | `13000` |
| `AGENTTEAMS_DASHBOARD_VERSION` | Dashboard 镜像版本（独立发布） | `v1.4.4` |
| `AGENTTEAMS_DASHBOARD_IMAGE` | Dashboard 完整镜像名 | `${AGENTTEAMS_REGISTRY}/agentteams/agentteams-dashboard:${AGENTTEAMS_DASHBOARD_VERSION}` |
| `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` | Higress Console URL（共享登录，显式配置优先） | 自动探测 |

**主要集成特性**：
- 独立版本号 — AgentTeams 和 Dashboard 可各自独立发布
- 完整配置持久化 — keep-all 升级时保留所有 Dashboard 设置
- 显式 URL 优先 — 显式配置的 `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` 优先级高于自动探测
- URL 自动规范化 — 缺少协议时自动补 `http://`
- CLI Token 轮询 — 30 秒重试，超时后优雅降级
- 旧版 HiClaw 兼容 — 同时读取 `/var/run/hiclaw/cli-token`

非交互安装示例：

```bash
AGENTTEAMS_DASHBOARD=1 AGENTTEAMS_PORT_DASHBOARD=13000 AGENTTEAMS_DASHBOARD_VERSION=v1.4.4 \
  AGENTTEAMS_NON_INTERACTIVE=1 bash agentteams-install.sh
```

详细集成说明见 [`install/AGENTTEAMS_PATCH.md`](install/AGENTTEAMS_PATCH.md)（含验证方法与路线图）。

### 独立运行

```bash
# 安装依赖（可复现安装；首次克隆与每次拉取后执行）
npm ci --no-audit --no-fund --legacy-peer-deps

# 配置环境变量
cp .env.example .env.local
# 编辑 .env.local 设置后端地址；根入口将 NEXT_PUBLIC_BASE_PATH 留空

# 开发模式
npm run dev

# 生产构建
npm run build
npm start
```

### Docker

按访问入口选择镜像：根路径镜像服务 `/`，`-unified` 镜像在构建时配置
`/dashboard/`。`NEXT_PUBLIC_BASE_PATH` 是构建期参数，不能通过修改容器运行时
环境把两种镜像互相转换。前置条件、部署验证、备份与回滚见[部署与运维指南](docs/OPERATIONS.md)。

**单机单用户（默认）**：`docker run` 后打开 URL → 首启页填后端地址
（Controller / Matrix / MinIO / Higress / SGLang，各内网+外网）→ 保存 →
进入登录页。团队成员（L2）用**自己的 Matrix 账号+密码**登录即可——零
token、零管理凭据。

```bash
docker run -d -p 127.0.0.1:13000:3000 \
  --name agentteams-dashboard \
  --restart unless-stopped \
  -v agentteams-dashboard-data:/data/agentteams-dashboard \
  higress-registry.cn-hangzhou.cr.aliyuncs.com/agentteams/agentteams-dashboard:v1.4.4
```

- 单机启动未提供密钥时，会在后端配置旁生成并持久化会话密钥，请保留数据卷。
  共享模式**必须显式设置** `DASHBOARD_SESSION_SECRET`（至少 64 字符，可用
  `openssl rand -hex 32` 生成）。会话记录本身在进程内存，重启后需重新登录；
  相同密钥不代表副本之间共享会话。
- 示例仅绑定回环地址并保留 setup token 门禁。在本机通过
  `docker logs agentteams-dashboard` 查看 setup token，日志不可直接公开。
- `DASHBOARD_SETUP_TOKEN_ENFORCE=0` = 安装者免 pre-login setup token（限
  可信 LAN；启动日志记录开放状态）；不设置则保留登录前 token 门——同一
  token 可重复用于 `?setup=1` 重配，直到数据卷重置（首启保存不会消费
  它）。
- 现代 Controller 通过 `/api/v1/me` 授权 Human 账号，管理员（L1）也使用自己的
  Matrix 凭据。旧 Controller 可能要求额外的 Console 管理员验证；显式
  Controller token 登录是独立的管理员路径。
- 旧版或 external 模式的 Console 管理与登录另需
  `-e AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS=<console-host>`
  （Console 主机名白名单，防 SSRF）。**安装脚本会自动把交互输入的
  自定义 Console 地址主机名并入该白名单**（保留已有项，不覆盖）;
  直接 `docker run` 手配自定义 Console URL 时需自行追加该主机名，
  否则依赖 Console 的登录/管理可能被拒绝并提示部署配置错误。
  现代 Controller 的 Human 登录不要求 Console 会话。

**共享多用户（一台容器多人用）**，追加：

```bash
  -e DASHBOARD_SHARED_MODE=1 \
  -e DASHBOARD_SESSION_SECRET="${DASHBOARD_SESSION_SECRET:?请先设置持久密钥}" \
  -e DASHBOARD_SETUP_TOKEN="${DASHBOARD_SETUP_TOKEN:?请先设置持久setup-token}"
```

效果：仅 L1 会话可保存后端配置（L2 保存返回 403）；setup token 只从 env
读取、永不落卷——缺 env token 时登录前配置路径关闭（fail-closed，
`?setup=1` 逃生口不可用；需要逃生口就设它）；每次配置写审计
actor+级别+变更字段。`AGENTTEAMS_AUTH_TOKEN` 用于旧版管理员密码验证；
现代 Controller 的 Human 登录使用调用者自己的 Matrix 身份，显式
Controller token 登录不要求部署级管理员令牌。

**嵌入部署**（`install/agentteams-install.sh` 安装）：地址来自 AgentTeams
拓扑 env；未配置时才出现首启页。

任何时刻重配置：登录页 →「无法登录？后端配置」（`?setup=1`）。

```bash
# 或从源码构建
docker build -t agentteams-dashboard:local .
```

## ⚙️ 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `AGENTTEAMS_CONTROLLER_URL` | AgentTeams Controller 地址（服务端代理用） | `http://agentteams-controller:8090` |
| `AGENTTEAMS_RESOURCE_PREFIX` | 访问 Worker 工作区文件时的 Docker 资源前缀；需与 Controller 配置一致（含结尾连字符） | `agentteams-` |
| `NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL` | 浏览器端 Controller URL（可选） | — |
| `NEXT_PUBLIC_MATRIX_API_URL` | Matrix Homeserver 地址 | — |
| `MATRIX_HOMESERVER_ALLOWLIST` | 逗号分隔的精确主机名，自定义 LAN 主机请显式列出。无状态登录/设备吊销必填（缺失返回 `403 allowlist-not-configured`）。Token 转发路由通常排他校验，但 `MATRIX_ALLOW_PRIVATE_NETWORK=1` 会跳过主机名限制，服务端账号登录也使用私网许可；不能将名单视为无例外的网络边界，见[安全说明](SECURITY.md) | 有状态代理使用内置主机列表 |
| `DASHBOARD_STATELESS` | `1` = 无状态部署模式：服务端不保存用户会话，浏览器自行持有 Matrix/Controller bearer token（localStorage）并按请求携带。安全模型见下文「无状态部署模式」 | 未设（有状态） |
| `AGENTTEAMS_AUTH_TOKEN` | 部署服务令牌，用于旧版管理员密码验证与服务凭据代理路径；现代 Human 会话使用调用者自己的凭据 | — |
| `AGENTTEAMS_AUTH_TOKEN_FILE` | Token 文件路径（支持轮转） | — |
| `DASHBOARD_SESSION_SECRET` | Cookie HMAC 密钥（至少 64 字符）；共享模式必须显式提供，单机启动时自动生成/持久化 | 单机自动初始化 |
| `DASHBOARD_CONFIG_FILE` | 首启 setup 页写入的后端配置文件（文件优先于 `AGENTTEAMS_*_URL` env） | `/data/agentteams-dashboard/config.json` |
| `DASHBOARD_SETUP_TOKEN` | Pre-login setup token。未设=自动生成并打一次日志（单机）；共享模式下 env 是唯一来源（缺=登录前路径关闭，fail-closed） | — |
| `DASHBOARD_SETUP_TOKEN_ENFORCE` | `0` = pre-login 保存配置免 token（限可信 LAN） | 未设（门生效） |
| `DASHBOARD_SHARED_MODE` | `1` = 多用户共享本实例（配置保存仅 L1、写操作审计） | 未设（一人一实例） |
| `DASHBOARD_ALLOWED_HOSTS` | setup「测试连接」探针的严格白名单（探针已 token/会话门控；metadata 哨兵 169.254.169.254 全模式拒绝） | 未设（对 session/token 持有者放行） |
| `NEXT_PUBLIC_BASE_PATH` | 构建期 URL 基础路径；根镜像为空，unified 镜像为 `/dashboard` | 代码默认空 |

网关、存储、语音与 Tracing 等其余变量见 [`.env.example`](.env.example)。

### 可选的 Worker 链路追踪

AT 与 Dashboard 不依赖 Langfuse 也能启动。管理员在「观测与治理 → Tracing」打开「可观测配置」，填写 Langfuse 项目查询凭据与已有的 OTLP/HTTP Collector 地址，测试连接、保存并应用到选定的托管 Worker。Collector 需已把数据导出到同一个 Langfuse 项目，且 Worker 能访问它。Collector 侧请使用仅具备写入权限的凭据，项目查询凭据只保存在 Controller 管理的服务端配置中。

「观测与治理」还包含已启用的运行时监控插件与操作审计。运行时监控回报资源计数、Worker 状态与 Controller 版本；审计展示最近 200 条事件，支持搜索、资源过滤、分页与详情面板，覆盖范围取决于 Controller 的事件生产者。问天诊断以内置插件形式提供，拥有独立的侧边栏入口与页面；其健康检查与日志 ZIP 导出不依赖 AI 分析，AI 分析需要服务端模型凭据。

保存后无需重启 Dashboard。自 Worker 链路追踪改造起，可观测配置由 **Controller** 持有：保存在 Controller 命名空间的 `agentteams-observability` Secret（`data["config.json"]`），通过 `PUT /api/agentteams/observability` → `/api/v1/observability/config` 使用调用方自身凭据写入。Dashboard 会剥除客户端提交的 `controllerUrl`，不再读取本地 `observability.json`，也不再读取 `LANGFUSE_*` 环境变量。升级前保存过配置的部署需要管理员在页面重新保存一次；旧文件既不迁移也不删除。密钥字段在 API 投影中只写不读（`secretKeyConfigured` / `collectorHeadersConfigured`），留空表示保留已存值，`revision` 过期返回 `409`。

采集默认关闭。应用时只通过 Controller 既有的 Worker API 合并遥测相关环境变量；运行中的托管 Worker 会重建，休眠中的 Worker 在下次启动时生效。这要求 QwenPaw 或 Hermes 镜像已支持遥测，且 Controller 允许编辑 Worker 环境变量。关闭采集同样需要执行一次「应用」，已入库的 Trace 仍可查询。连接测试或配置写入成功都不代表 Worker 已就绪或已开始上报：请实际运行一个任务并查看对应的 Trace。

Team/Worker 过滤、Trace 列表/详情/会话导出都按当前账号在 Controller 的权限执行。选中 Worker 会同时锁定其运行时。每个 Controller 部署或组织应使用独立的 Langfuse 项目；跨组织复用 Worker 名称不构成租户隔离。Trace 详情包含瀑布图、会话跳转/导出、耗时、Token 总量与用量分布。实现面向 Langfuse v3 写入与 v1 查询 API。

#### 阿里云 AgentLoop

在 Tracing 的「可观测配置」中，将查询后端选为「阿里云 AgentLoop」，填写地域、CMS Workspace，以及通过该 Workspace 的 CMS EntityStore（`apm.trace_set.storage`）定位的原始 Trace SLS Project / Logstore。此处不是 AgentSpace 的 `agent-trajectory` 数据源；绑定关系由管理员显式提供，Dashboard 不自动发现或核实 CMS 绑定。

查询使用官方 `@alicloud/credentials` 服务端默认凭证链，支持 STS、RAM/OIDC 角色等，只授予目标 Trace 数据源的读取权限。浏览器和 Worker 不持有查询密钥。查询后端与四个源字段（地域、CMS Workspace、SLS Project、Logstore）在页面填写，与 Langfuse 配置一样存入 Controller Secret；`AGENTLOOP_SLS_ENDPOINT` 是唯一保留的服务端覆盖项，用于内网或协议测试时替换完整 Project 接入点。

Collector 需配置目标 Workspace 的 OTLP/HTTP 地址和采集鉴权头，也可同时上报 Langfuse。切换查询后端不修改 Collector 的出口。Worker 输出标准入口、Session/Turn、模型用量和模型/工具内容，并保留 Langfuse 兼容字段。查询按官方 raw Span 的纳秒 `startTime` / `duration` 读取；本轮不创建审计事件、轨迹 Pipeline、Dataset 或评估器。

查询逐页确认完整性，不完整页重试但不前进，超出 100000 行、32 MiB 或约 60 秒预算时明确报错，不返回伪完整会话。Session 查询不套最近 24 小时限制，仅覆盖实际保留的数据。列表不返回内容，详情/导出继续校验当前账号的 Worker/Team 权限；未知费用显示未计价。

实现依据[官方 AgentLoop 查询契约](https://help.aliyun.com/zh/agentloop/use-cases/agentloop-data-query-api-usage-guide)和[原始 Trace 格式](https://help.aliyun.com/zh/sls/raw-source-data-format-association-and-minimum-requirements)。已完成本机签名查询、OTLP 和页面夹具验收，云上入库及 AgentLoop 控制台识别留待提供测试端点后验证。

### 无状态部署模式（`DASHBOARD_STATELESS=1`）

适用于不希望服务端保存用户状态的现场/LAN 部署。浏览器自行持有凭据——Matrix
access token（或 L1 视图可选的 Controller admin token）保存在 `localStorage`——
并在每次请求中以 bearer token 提交；服务端据此解析身份，由 Controller 执行
原生的按 token RBAC。登录走 `POST /api/matrix/static-login`（把
m.login.password 代理到运维批准的 homeserver）。

安全模型——启用前请先读：

- **XSS = 账号接管。** access token 存放在 `localStorage`，任何注入到
  dashboard 源的脚本都能把它带走。这与 AgentTeams workbench 插件（浏览器
  持有凭据）是同一套信任模型；只在可控的网络与镜像上启用无状态模式，并保持
  镜像更新。
- **`MATRIX_HOMESERVER_ALLOWLIST` 必填。** 未配置时静态登录与设备吊销返回
  403（`allowlist-not-configured`）——在运维固定受信任 homeserver 主机之前
  无法登录。这些路由通常执行排他校验，但 `MATRIX_ALLOW_PRIVATE_NETWORK=1`
  会跳过主机名限制（IPv4 metadata 范围仍拒绝）；共享部署请保持未设置，
  并独立限制服务端出站网络。
- 公开端点 `GET /api/agentteams/mode` 返回 `authMode` 与服务端 homeserver
  候选列表（部署常量，不含密钥）。
- 有状态模式的会话/审计语义（服务端会话 cookie、服务端对代理写操作的审计）
  对 L1 admin 密码路径依然生效；无状态 L2 流量由 Controller 自身鉴权。

## 🏗 核心设计

前端不直接访问 AgentTeams Controller 或 Matrix Homeserver，所有请求都经过 Next.js API 路由代理层：

```
┌──────────────┐      ┌───────────────────────────┐      ┌────────────────────────┐
│   Browser    │─────▶│  Next.js API Routes       │─────▶│ AgentTeams Controller  │
│  (React UI)  │◀─────│  /api/agentteams/*        │◀─────│ (Workers/Teams/...)    │
└──────────────┘      │  /api/matrix/*            │      └────────────────────────┘
                      └────────────┬──────────────┘
                                   │
                                   ▼
                      ┌───────────────────────────┐
                      │   Matrix Homeserver       │
                      └───────────────────────────┘
```

- `proxy-helper.ts` 负责请求转发、认证头注入、超时与错误处理。
- **认证**：Controller 代理优先使用登录用户的服务端会话凭据，无状态请求携带
  浏览器 bearer token；仅旧版服务账号路径使用服务端 Token/文件并按请求重读以支持
  轮转。UI 的 L1 对应内部 RBAC 等级 3。
- **安全**：即使 Controller 使用有状态会话，Matrix 聊天 Token 仍由浏览器持有。
  Homeserver 校验有私网许可例外，详见[信任边界](docs/trust-boundary.md)，不能理解为完整 SSRF 隔离。

## 📁 项目结构

```
├── src/
│   ├── app/
│   │   ├── api/              # 代理 API：agentteams、matrix、higress、auth、dashboard、self-update
│   │   ├── replay/           # 会话回放页
│   │   ├── tracing-demo/     # 隔离的 tracing 演示页（显式开启，无 Controller）
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── dashboard/        # 外壳、导航与业务组件
│   │   │   ├── sections/     # 各功能区（chat、tasks、artifacts、loops、files、knowledge 等）
│   │   │   └── settings/     # 设置页签（连接、聊天、客户端、后端、外观、插件、更新、实验性）
│   │   ├── plugins/          # 插件宿主组件
│   │   ├── ui/               # shadcn/ui 基础组件
│   │   ├── auth/             # 登录组件
│   │   ├── setup/            # 首启配置向导
│   │   └── theme/            # 主题系统
│   ├── plugins/              # 内置插件（monitor-panel、wen-tian）
│   ├── hooks/                # TanStack Query Hooks
│   ├── lib/                  # API 客户端、Store、协议解析、RBAC/审计、插件运行时
│   ├── middleware.ts         # 会话门控、身份/等级请求头注入
│   └── __tests__/integration/  # 集成测试（需要真实后端）
├── scripts/                  # dev/start 服务、语音资源、standalone 拷贝、文档一致性、热补丁打包
├── tools/
│   └── create-dashboard-plugin/  # 插件脚手架 CLI
├── install/                  # AgentTeams 集成安装脚本
├── deploy/                   # Docker Compose 部署示例
├── docs/                     # 文档
├── public/                   # 静态资源（含构建期生成的语音模型）
├── Dockerfile
├── Makefile                  # 多架构 Docker 构建/推送
├── next.config.ts
├── vitest.config.ts
└── package.json
```

## 📜 可用脚本

| 脚本 | 说明 |
|------|------|
| `npm run dev` | 拷贝文档预览资源、准备语音资源后启动开发服务器（端口 3000，日志镜像到 `dev.log`） |
| `npm run prepare:speech` | 下载固定版本 Whisper tiny 模型 + WASM 到 `public/speech/` |
| `npm run build` | 准备语音资源、构建 standalone 产物、拷贝 standalone 资源 |
| `npm start` | 启动生产服务器（日志镜像到 `server.log`） |
| `npm run lint` | ESLint + 排版扫描（`scripts/typography-scan.mjs`） |
| `npm run lint:tone` | AI 味文案扫描（可见文案硬词门禁） |
| `npm run lint:typography` | 仅排版扫描 |
| `npm run typecheck` | TypeScript 类型检查（`tsc --noEmit`） |
| `npm test` | 运行 vitest 单元/组件测试 |
| `npm run test:watch` | Vitest watch 模式 |
| `npm run test:coverage` | Vitest 覆盖率 |
| `npx vitest run --config vitest.integration.config.ts` | 显式选择存储集成测试配置，需先配置真实依赖（见开发指南） |

文档门禁不在 `package.json` 中：`bash scripts/check-docs-consistency.sh`（README/docs 陈旧字符串、安装器版本、链接检查）与 `bash install/agentteams-dashboard-tests.sh`（安装器断言）。

## 🧪 质量保障

- **单元与组件测试**：Vitest + Testing Library（`npm test`，用例数量以当前检出为准）
- **代码规范**：ESLint 零问题（`npm run lint`）
- **类型安全**：strict TypeScript（`npm run typecheck`）
- **可复现构建**：`npm ci` + lockfile，多架构 Docker 镜像（`make help`）

## 文档与社区

- [文档导航](docs/INDEX.md)：按读者与任务组织的入口
- [部署与运维](docs/OPERATIONS.md) · [故障排查](docs/TROUBLESHOOTING.md)
- [模型配置](MODEL_SETUP_GUIDE.md) · [开发指南](docs/DEVELOPER_GUIDE.md)
- [参与贡献](CONTRIBUTING.md) · [支持与缺陷反馈](SUPPORT.md)
- [安全与私密披露](SECURITY.md) · [信任边界](docs/trust-boundary.md)
- [发布流程](docs/RELEASE.md) · [历史变更记录](CHANGELOG.md)

## 🤝 相关仓库

- [AgentTeams](https://github.com/agentscope-ai/AgentTeams) — 多智能体协作运行时（Controller 位于 [`agentteams-controller/`](https://github.com/agentscope-ai/AgentTeams/tree/main/agentteams-controller) 目录）
- [agentteams.cloud](https://agentteams.cloud/) — 官网，含 [Dashboard 介绍](https://agentteams.cloud/#dashboard)

## 📄 许可证

本项目采用 Apache License 2.0 许可协议，完整文本见仓库根目录的 [LICENSE](LICENSE) 文件。

### Worker 环境变量与网关验证

在支持 `envEditable` 与 `POST /api/v1/workers/{name}/gateway-probe` 的
Controller 上，管理员可在 Worker 编辑弹窗中编辑运行时环境变量，并验证已保存的
模型/MCP 配置。未变更的变量不会出现在更新中；清空全部变量会提交空 map。托管容器
在变更后会被重建，可能中断进行中的任务；非托管 Worker 需手动重启以应用新环境。
变量值是字面字符串，系统自有键不可覆盖。低权限 Dashboard 会话既不能读取也不能
更新这些值。旧版 Controller 会提示环境编辑器不可用。

管理员可通过 MCP 页面经 Higress 开通原生 MCP 代理、以工具形式暴露的 HTTP API，
以及数据库 MCP 服务。配置流程会填写后端凭据与请求参数、发现工具，并为选定
Worker 授权同时保存其 MCP 绑定。数据库 MCP 需要部署侧支持。既有的仅端点注册在
导入受管配置前只是元数据。AI 路由的 Consumer 白名单可在模型管理中编辑。配置任
一服务后请验证 Worker 的实际访问。

验证使用已保存 Worker 在 Controller 内的 Consumer 凭据。模型验证可能返回 Harness
待处理请求，页面等待同一请求 ID 对应的健康结果；旧版 Controller 可能同步返回。
MCP 验证会初始化 Streamable HTTP 会话并列出工具，但不执行工具。仅接受已配置网关上的已保存 MCP 端点，探测不支持特定
厂商网关与旧版 SSE 端点。验证结果针对本次保存配置与
Worker 身份，Harness 模型探测的执行位置取决于部署的运行时；探测成功或排队成功
均不代表任务能完成。

**模型 → 测试** 按钮单独测试上游模型服务。使用 **模型 → 内部白名单** 管理允许
探测的内部模型服务主机：每行一个主机名或 IP，或用逗号分隔，不带协议、端口、
路径与通配符。保存后对后续探测立即生效（含删除项），无需重启 Controller。
Controller 将该策略持久化在其命名空间的 `agentteams-model-probe-policy`
ConfigMap 中，重启后仍然有效。仅管理员可读写，冲突保存需要重新加载当前版本。

内部模型测试被拒绝时，确认框会显示实际被拦截的主机。**添加并重试** 会把该主机
追加到当前策略并保存后重跑同一次模型测试；取消则不改动策略。新建连接的草稿与
已选模型保持不变。内部白名单页签在进入时刷新并保留未保存草稿，遇到策略冲突时
要求重新加载，而不是覆盖更新的设置。

在策略保存之前，Controller 读取 `MODEL_PROBE_ALLOW_HOSTS` 与
`MODEL_PROBE_ALLOW_PRIVATE_NETWORK` 作为部署默认值。已保存的策略会完全覆盖这些
默认值，包括空主机列表或关闭宽泛私网访问。高级私网开关为确有需要的部署保留
既有的全私网模式。审批通过只代表允许探测；模型凭据、网络可达性与服务可用性仍
需自行满足。旧版 Controller 会提示升级，而不是保存仅存在于浏览器的策略。未提供
模型资产管理能力的 Controller 保留 Dashboard 内的旧版直连探测，并沿用其环境
策略；受支持的 Controller 拒绝时不会触发直连探测。
