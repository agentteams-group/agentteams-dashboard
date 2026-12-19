<div align="center">
  <img src="public/agentteams-logo.svg" alt="AgentTeams Logo" width="110" />

  # AgentTeams Dashboard

  **Mission Control for multi-agent teams — supervise Workers, Teams, Humans and Managers from a single console: workspace home, assistant chat, task board with human-in-the-loop interventions, artifacts and coding runs, asset center, members & teams, observability & governance, runtime-aware Matrix chat and AI-assisted diagnostics.**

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
    <img alt="Workspace home: task progress, collaborating teams and workspace assets" width="85%" src="https://agentteams.cloud/images/dashboard-tour/overview-two-lines-hd.webp" />
  </a>
</p>

## ✨ Overview

AgentTeams Dashboard is the **Mission Control** for [AgentTeams](https://github.com/agentscope-ai/AgentTeams) — a **Next.js** console where operators supervise multi-agent teams in real time. The sidebar has seven first-level entries (`workspace-navigation.tsx`): **首页 / 助手 / 我的团队 / 工作台 / 资产中心 / 成员与团队 / 观测与治理**, each expanding into its own sub-pages. Everything is supervised through one console with runtime-aware Matrix chat, human-in-the-loop interventions, RBAC/audit governance, tracing and an AI diagnostic assistant. It deploys standalone or embeds into an existing AgentTeams installation with a one-line script.

## 🖼 Screenshots

Real captures of the current UI, published with the [official site](https://agentteams.cloud/#dashboard).

| | |
|---|---|
| ![Workspace home](https://agentteams.cloud/images/dashboard-tour/overview-two-lines-hd.webp) | ![Task board](https://agentteams.cloud/images/dashboard-tour/tasks-hd.webp) |
| **首页** — hero with the AT assistant composer, featured task card, four workspace metrics, today's recommendations, in-progress tasks and workspace assets | **任务看板** — 待办 / 已派发 / 进行中 / 待验收 / 已完成 flow columns, plus a 需要关注 lane for 阻塞 / 需修订 / 失败 |
| ![Assistant](https://agentteams.cloud/images/dashboard-tour/assistant-hd.webp) | ![Members and teams](https://agentteams.cloud/images/dashboard-tour/teams-hd.webp) |
| **助手** — AT assistant or team assistant DM with a task / file / topic side panel, attachments and voice input | **成员与团队** — team card and topology views, Agent members with roles, human members, team assistant and team files |
| ![Skills](https://agentteams.cloud/images/dashboard-tour/skills-hd.webp) | |
| **技能** — skill registry with source filter, Nacos configuration, upload and distribution | |

## 🚀 Features

Entries marked L1/L2 are level-gated in the UI (L1 = admin); the Controller enforces the real boundary.

| Sidebar entry | Sub-pages | What it covers |
|------|------|------|
| **首页** | — | Workspace home: hero (一站式 AI 工作台 + clock + a composer that sends one prompt straight into the AT assistant chat), featured task card, four metrics (协作团队 / Agent / 任务 / 模型、技能和工具), 今日推荐 with quick-command chips, 正在推进 and 工作区资产 (模型管理 / 技能管理 / MCP 工具) |
| **助手** | AT assistant conversation, 平台助手设置 (L1) | Platform Manager or team Leader DM: team jump links, draft persistence, `@` mentions, file references, message actions, threads, attachments, voice input and a task / file / topic side panel |
| **我的团队** | — | Team work rooms the account belongs to, with an **Admin** / **Member** badge and access to the Leader DM when the account is a Team Admin |
| **工作台** | 任务看板, 产物, 编码执行 | Task board (看板 / 项目 views, 任务流程 columns, 需要关注 lane, search, archived tasks, task detail with event timeline, trace panel and node artifacts, cancel and collaboration-room actions), artifacts (project → task → artifact tree with preview/download) and coding runs (read-only coding-CLI run records and raw logs) |
| **资产中心** | 模型, 工具, 技能, 知识库, 文件 | Models (alias routing, availability, connection descriptions, LLM tuning, internal allowlist and probes), tools (MCP server registry, connection test, managed onboarding), skills (built-in / custom / Nacos, upload, distribution), knowledge base (Worker workspace files + wikilink graph) and files (Human file areas: upload, edit, trash, quota — L2+) |
| **成员与团队** | 团队总览, Agent, 用户 (L1), 团队 | Agent (Worker) lifecycle and detail panels (wake/sleep/ensure-ready/delete, runtime config, coding CLI, skills, telemetry, environment editor and gateway verification), teams (card / topology views, members, team assistant, team files, Leader prompt-delegation switch) and humans (L1) |
| **观测与治理** | 监控面板 (plugin), Tracing, 操作审计 (L2+) | Runtime monitor plugin, Tracing (Langfuse or Alibaba Cloud AgentLoop query backend) and operation audit (searchable, filterable, paginated event list with detail panel) |

Settings dialog tabs: **连接** (default) · **聊天** (chat input, voice input preferences and administrator DashScope ASR configuration) · **客户端** (stateless mode only) · **后端** · **外观** (theme editor) · **插件** · **更新** (self-update) · **实验性** (automation and bundled plugin entries, including WenTian diagnostics).

The header adds the **AgentCore 商业版** entry and, for administrators, **修改管理员密码**.

Two plugins ship bundled and run through the same manifest/activation flow as URL plugins: **监控面板** (cluster runtime monitoring) and **问天诊断** (WenTian — Settings → 实验性 entry, standalone diagnostics page with health snapshot and AI log analysis, overview widget, log-collection settings and offline ZIP export).

Other capabilities:

| Area | What it covers |
|------|----------------|
| **Voice input** | Click the mic, review the transcription in the draft, then send. Local Whisper recognition is free by default; optional paid DashScope ASR uses a server-side API key. See [docs/voice-input.md](docs/voice-input.md) |
| **Theming** | Built-in light / dark / high-contrast themes, a custom theme editor (30+ parameters) with JSON import/export, and enterprise `theme.config.json` injection |
| **Plugins** | Runtime plugin system: 5 extension points, dynamic loading, per-plugin error isolation, dev hot-reload, and a `create-dashboard-plugin` scaffold CLI |
| **Debug Log** | One-click debug log collection: bundled ZIP with container diagnostics, agent sessions and Matrix messages, PII-redacted by default. Reached through the 问天诊断 plugin; the collection API lives under `src/app/api/agentteams/debug-log/` |

## 🛠 Tech Stack

- **Framework**: Next.js 16 + React 19 + TypeScript 5
- **Styling**: Tailwind CSS v4 + shadcn/ui
- **State**: Zustand + TanStack Query
- **Runtime**: Node.js 22 (CI and the `node:22-alpine` image)
- **Deployment**: Docker, Next.js standalone output

## 💬 Matrix Chat

The chat workspace renders Matrix rooms with virtualized history, unread-aware scrolling, message actions, read receipts and on-demand thread panels. Root messages remain in the main timeline; `m.thread` replies are counted on their root and loaded in the thread panel.

Runtime messages are parsed from A2UI markers, AgentScope runtime `Message` repr bodies, `agentteams.workflow`, Tool Guard confirmations, the HITL inbox protocol and legacy card formats. The UI renders Markdown, collapsible reasoning, tool-call, workflow, confirmation and A2UI blocks. Optional `org.agentteams.run` payloads are supported as a runtime-adapter compatibility format; the Dashboard also handles standard Matrix `m.replace` revisions for streaming updates. Tool Guard / HITL confirmations surface as actionable cards that post the decision back as a normal Matrix reply, and everything waiting on the signed-in account (pending interventions, approvals and `@` mentions) is aggregated in the header notification sheet — 待处理 on the mobile quick bar.

The Dashboard does not implement or claim end-to-end encryption: chat content passes through the server-side proxy in plaintext, and encrypted rooms render as empty. Which layer can read what, and what operators must confirm for their deployment, is documented in [docs/trust-boundary.md](docs/trust-boundary.md).

## 🎨 Theming

The Dashboard ships three built-in themes (light, dark, high-contrast), follows the system preference, and persists the choice across reloads. A theme editor in *Settings → 外观* exposes 30+ visual parameters (colors, radius, font size) with live preview and JSON import/export. Operators can roll out an enterprise theme via `theme.config.json` or environment variables. See [docs/theme-customization.md](docs/theme-customization.md) (English) and [docs/theme-customization.zh-CN.md](docs/theme-customization.zh-CN.md) (中文).

## 🧩 Plugins

Third parties can extend the Dashboard without forking it. The plugin system provides five extension points (sidebar menu, standalone page, dashboard widget, detail-panel block, toolbar button), runtime dynamic loading, per-plugin error isolation, isolated state, an event bus, and dev hot-reload. A scaffold CLI generates a ready-to-run plugin project:

```bash
node tools/create-dashboard-plugin/bin/cli.js my-plugin
cd my-plugin && npm install && npm run dev
# then install http://localhost:5173/plugin.json via Settings → 插件
```

See [docs/plugin-development.md](docs/plugin-development.md) (English), [docs/plugin-development.zh-CN.md](docs/plugin-development.zh-CN.md) (中文) and the design doc [docs/plugin-system-design.md](docs/plugin-system-design.md).

## 🕸 MCP Governance

MCP servers get a governance surface, not just a list:

- **Registry with CRUD** — MCP server configs live in the storage-backed registry (name validation, duplicate rejection) and render in the resource center alongside skills.
- **Deployment catalog** — the Controller-side catalog (`GET /api/v1/mcp-servers`, upstream #1250) reports which workers are wired to each server; the UI degrades gracefully on older controllers.
- **Trusted-by-default wiring** — servers marked `trusted` in the catalog are pre-checked when creating a new Worker, so a fresh agent starts with the approved toolset (operators can uncheck per worker).
- **Audit trail** — MCP config mutations flow through the Dashboard audit log with actor, level and timestamp (append-only JSONL).
- **Credential hygiene** — upstream secrets (e.g. `Authorization` headers) are never echoed back to the browser; the selector projects transport names only.

One-click install from the skill/MCP catalog and the governance story above make the Dashboard the control point for what every agent can reach. See [docs/INTERFACES.md](docs/INTERFACES.md) for the wire contracts.

Worker polling supports slim list projections and private ETag revalidation, with full-detail reads before editing and a fallback for older Controllers. See [Worker list compatibility](docs/worker-list-compatibility.md) for the supported combinations and cache boundaries.

## 📦 Quick Start

### Install with AgentTeams (recommended)

```bash
# macOS / Linux
curl -fsSL https://agentteams.cloud/install.sh | bash

# Windows · PowerShell
iwr -UseBasicParsing https://agentteams.cloud/install.ps1 | iex
```

The [AgentTeams](https://github.com/agentscope-ai/AgentTeams) installer starts Dashboard by default alongside the Controller/Manager. The default local flow opens Dashboard and copies the login password to the clipboard; paste it into the login page with `admin` prefilled. A model API key is optional during installation: the Manager conversation links to model management when configuration is missing. Installer changes are contributed to the AgentTeams repository; the patch-based flow under `install/patches/` has been retired.

- **Dashboard release target**: `v1.4.4`. The app version source of truth is `version` in `package.json` (`1.4.4`); the matching release tag is `v1.4.4`.
- **Installer default**: `v1.4.4`; set `AGENTTEAMS_DASHBOARD_VERSION` to override
- **Entry point**: Core 1.2.8+ new embedded installs default to gateway `/dashboard/` (`AGENTTEAMS_UNIFIED_ENTRY=1`); upgrades retain saved/explicit choices. Root entry uses port `13000`, bound to `127.0.0.1` by default. See [operations](docs/OPERATIONS.md) before exposing it.
- **Available versions**: tagged at https://github.com/agentteams-group/agentteams-dashboard/tags
- **Integration PR**: https://github.com/agentscope-ai/AgentTeams/pull/1075
- **Platform**: Linux/macOS (Bash installer) and Windows (PowerShell installer, CI-verified).

### Install Dashboard only

For a host that already runs AgentTeams without Dashboard. Docker or Podman must be available and the `agentteams-net` network must exist; the script detects the Controller and Matrix configuration.

```bash
# macOS / Linux — official entry point
curl -fsSL https://agentteams.cloud/agentteams-dashboard.sh | bash

# or run the script from this repository
bash install/agentteams-dashboard.sh

# Windows — PowerShell install
install/agentteams-dashboard.ps1

# Uninstall
bash install/agentteams-dashboard.sh uninstall
```

Use the URL printed by the installer. Root entry uses `http://127.0.0.1:13000/`;
unified entry uses the gateway's `/dashboard/` path. Remote entry scripts may change
independently of this checkout; inspect the downloaded script and chosen image tag
rather than assuming its release matches the repository.

#### Integration environment variables

| Variable | Description | Default |
|----------|-------------|---------|
| `AGENTTEAMS_DASHBOARD` | Enable Dashboard installation (`1` = install, `0` = skip) | `1` |
| `AGENTTEAMS_PORT_DASHBOARD` | Host port mapped to the Dashboard container | `13000` |
| `AGENTTEAMS_DASHBOARD_VERSION` | Dashboard image tag (independent release) | `v1.4.4` |
| `AGENTTEAMS_DASHBOARD_IMAGE` | Full Dashboard image reference | `${AGENTTEAMS_REGISTRY}/agentteams/agentteams-dashboard:${AGENTTEAMS_DASHBOARD_VERSION}` |
| `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` | Higress Console URL for shared login (explicit config takes priority) | auto-detected |

**Key integration features**:
- Independent versioning — AgentTeams and Dashboard can release on different schedules
- Full env persistence — keep-all upgrades preserve all Dashboard settings
- Explicit URL priority — `AGENTTEAMS_AI_GATEWAY_ADMIN_URL` overrides auto-detection
- Auto URL normalization — `http://` is prepended if protocol is missing
- CLI token polling — 30s retry with graceful fallback
- Legacy HiClaw compatibility — also reads `/var/run/hiclaw/cli-token`

Non-interactive install example:

```bash
AGENTTEAMS_DASHBOARD=1 AGENTTEAMS_PORT_DASHBOARD=13000 AGENTTEAMS_DASHBOARD_VERSION=v1.4.4 \
  AGENTTEAMS_NON_INTERACTIVE=1 bash agentteams-install.sh
```

See [`install/AGENTTEAMS_PATCH.md`](install/AGENTTEAMS_PATCH.md) for detailed integration notes (verification and roadmap).

### Run standalone

```bash
# Install dependencies (reproducible; run this on first clone and after every pull)
npm ci --no-audit --no-fund --legacy-peer-deps

# Configure environment
cp .env.example .env.local
# Edit .env.local: set backend URLs; leave NEXT_PUBLIC_BASE_PATH empty for the root entry

# Development
npm run dev

# Production
npm run build
npm start
```

### Docker

Choose the image for the URL entry point: the root image serves `/`, while the
`-unified` image is built for `/dashboard/`. `NEXT_PUBLIC_BASE_PATH` is a build-time
setting; changing container environment variables cannot convert one into the other.
See [deployment and operations](docs/OPERATIONS.md) for prerequisites, verification,
backup and rollback.

**Standalone — one instance per user (default).** After `docker run`, open
the URL: the first-launch page collects the backend addresses (Controller /
Matrix / MinIO / Higress / SGLang, internal + external each), you save, and
the login page appears. Team members (L2) then log in with **their own
Matrix account and password only** — no tokens, no admin credentials.

```bash
docker run -d -p 127.0.0.1:13000:3000 \
  --name agentteams-dashboard \
  --restart unless-stopped \
  -v agentteams-dashboard-data:/data/agentteams-dashboard \
  higress-registry.cn-hangzhou.cr.aliyuncs.com/agentteams/agentteams-dashboard:v1.4.4
```

- Standalone startup generates a session secret beside the backend configuration
  when none is supplied; persist the data volume. Shared mode **requires** an explicit
  `DASHBOARD_SESSION_SECRET` (at least 64 characters; generate with `openssl rand -hex 32`).
  Sessions themselves live in process memory: restarts require login again, and a
  shared secret does not share sessions across replicas.
- This example binds to loopback and keeps the setup-token gate enabled. Read the
  setup token from `docker logs agentteams-dashboard` locally; never publish the logs.
- `DASHBOARD_SETUP_TOKEN_ENFORCE=0` lets the installer skip the pre-login
  setup token (trusted-LAN deployments only; the startup log records the
  open state). Omit it to keep the pre-login token gate — the same token
  stays the owner gate for `?setup=1` reconfiguration until the volume is
  reset (it is not consumed by the first save).
- Modern Controllers authorize Human accounts through `/api/v1/me`, including
  admins (L1), using their own Matrix credentials. Older Controllers may require
  the additional Console admin verification; an explicit Controller-token login
  remains a separate administrator path.
- Legacy or external Console-backed management and login additionally
  need `-e AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS=<console-host>`
  (SSRF guard). **The installer auto-merges the hostname of a
  custom Console URL typed at the prompt into that allowlist** (union,
  never replacing operator entries); when configuring a custom Console
  URL via raw `docker run`, append the hostname yourself or Console-backed
  login/operations may be rejected as a deployment configuration error.
  Modern Controller-only Human login does not require a Console session.

**Shared — multiple users on one instance.** Add:

```bash
  -e DASHBOARD_SHARED_MODE=1 \
  -e DASHBOARD_SESSION_SECRET="${DASHBOARD_SESSION_SECRET:?set a persistent secret}" \
  -e DASHBOARD_SETUP_TOKEN="${DASHBOARD_SETUP_TOKEN:?set a persistent setup token}"
```

Effects: only admin (L1) sessions may save the backend config (L2 save
returns 403); the setup token is read from env only and never written to the
volume — with no env token the pre-login setup path is closed (fail-closed;
set it so the `?setup=1` escape hatch works); every config write is audited
with actor + level + changed fields.
`AGENTTEAMS_AUTH_TOKEN` enables the legacy admin-password verification path.
Modern Controller Human login uses the user's Matrix identity; explicit
Controller-token login does not require a deployment-wide admin token.

**Embedded** (installed by `install/agentteams-install.sh`): addresses come
from the surrounding AgentTeams topology; the first-launch page only appears
when nothing is configured.

To reconfigure at any time: login page → "Cannot log in? Backend setup"
(`?setup=1`).

```bash
# Or build from source
docker build -t agentteams-dashboard:local .
```

## ⚙️ Configuration

| Variable | Description | Default |
|----------|-------------|---------|
| `AGENTTEAMS_CONTROLLER_URL` | AgentTeams Controller endpoint (server-side proxy) | `http://agentteams-controller:8090` |
| `AGENTTEAMS_RESOURCE_PREFIX` | Docker resource prefix for Worker workspace file access; match the Controller setting (including the trailing hyphen) | `agentteams-` |
| `NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL` | Browser-facing Controller URL (optional) | — |
| `NEXT_PUBLIC_MATRIX_API_URL` | Matrix Homeserver endpoint | — |
| `MATRIX_HOMESERVER_ALLOWLIST` | Comma-separated exact homeserver hostnames; list custom LAN hosts explicitly. Mandatory for stateless login/device revoke (`403 allowlist-not-configured` if absent). Normally exclusive for token-forwarding routes, but `MATRIX_ALLOW_PRIVATE_NETWORK=1` bypasses hostname checks; server-side account login also uses a private-network allowance. Do not treat this list as an unconditional network boundary; see [security](SECURITY.md) | built-in hosts for stateful proxy |
| `DASHBOARD_STATELESS` | `1` = stateless deployment mode: no server-side user sessions — the browser holds its own Matrix/Controller bearer token (localStorage) and presents it per request. See "Stateless deployment mode" below for the security model | unset (stateful) |
| `AGENTTEAMS_AUTH_TOKEN` | Deployment service token for legacy admin-password verification and service-credential proxy paths; modern Human sessions use their own credentials | — |
| `AGENTTEAMS_AUTH_TOKEN_FILE` | Token file path (supports rotation) | — |
| `DASHBOARD_SESSION_SECRET` | Cookie HMAC secret (at least 64 characters); required explicitly in shared mode, generated/persisted at standalone startup | standalone bootstrap |
| `DASHBOARD_CONFIG_FILE` | Backend config file written by the first-launch setup page (file takes precedence over `AGENTTEAMS_*_URL` env) | `/data/agentteams-dashboard/config.json` |
| `DASHBOARD_SETUP_TOKEN` | Pre-login setup token. Unset = auto-generated and printed once to the log (standalone); in shared mode the env is the only source (absent = pre-login path closed, fail-closed) | — |
| `DASHBOARD_SETUP_TOKEN_ENFORCE` | `0` = pre-login config save needs no token (trusted LAN) | unset (gate enforced) |
| `DASHBOARD_SHARED_MODE` | `1` = multiple users share this instance (L1-only config save, audited writes) | unset (one user per instance) |
| `DASHBOARD_ALLOWED_HOSTS` | Strict allowlist for the setup "test connection" probe (it is token/session-gated; the metadata sentinel 169.254.169.254 is denied in all modes) | unset (allow for session/token holders) |
| `NEXT_PUBLIC_BASE_PATH` | Build-time URL base path; root image uses empty, unified image uses `/dashboard` | empty in code |

The full list, including gateway, storage, speech and tracing variables, is documented in [`.env.example`](.env.example).

### Optional Worker tracing

AT and Dashboard can start without Langfuse. In **观测与治理 → Tracing**, an administrator can open **可观测配置**, enter the Langfuse project query credentials and an existing OTLP/HTTP Collector endpoint, test the connection, save, and apply to selected managed Workers. The Collector must already export to the same Langfuse project and be reachable from the Workers. Use ingestion-only Collector credentials; project query credentials stay in Controller-managed server-side configuration.

**观测与治理** also contains the enabled runtime-monitor plugin and operation audit. Runtime monitoring reports resource counts, Worker states and the Controller version. Audit displays up to 200 recent recorded events, with search, resource filters, pagination and a detail panel; coverage depends on the Controller's event producers. WenTian diagnostics ship as a bundled plugin with its own sidebar entry and page. WenTian's health checks and log ZIP export work independently of AI analysis, which requires its server-side model credentials.

Saving takes effect without a Dashboard restart. Since the Worker-tracing rework, the observability configuration is owned by the **Controller**: it lives in the `agentteams-observability` Secret of the Controller namespace (`data["config.json"]`) and is written through `PUT /api/agentteams/observability` → `/api/v1/observability/config`, using the caller's own Controller credentials. The Dashboard strips any client-supplied `controllerUrl` and no longer reads a local `observability.json` or the `LANGFUSE_*` environment variables. Deployments that saved settings before the upgrade must re-save them from the UI; the old file is neither migrated nor deleted. Secret fields are write-only in the API projection (`secretKeyConfigured` / `collectorHeadersConfigured`), and blank secret inputs retain the stored values. A stale `revision` returns `409`.

Collection defaults to off. Applying merges only telemetry environment variables through the Controller's existing Worker API. Running managed Workers are recreated; sleeping Workers use the settings on their next start. This requires telemetry-enabled QwenPaw or Hermes images and a Controller exposing editable Worker environments. Turning collection off also requires applying the saved settings; existing traces remain queryable. A successful connection test or configuration write does not prove Worker readiness or ingestion: run a task and inspect its trace.

Team/Worker filters and trace list/detail/session export use the current account's Controller permissions. Selecting a Worker also selects its configured runtime. Each Controller deployment/organization needs its own Langfuse project; reusing Worker names across organizations is not a tenant boundary. Trace details include the waterfall, session navigation/export, duration, token totals and usage breakdown. The implementation targets Langfuse v3 ingestion and v1 query APIs.

#### Alibaba Cloud AgentLoop

Select **阿里云 AgentLoop** as the query backend in tracing settings. Enter the Trace store region, CMS Workspace and the raw Trace SLS Project/Logstore resolved from that Workspace's CMS EntityStore (`apm.trace_set.storage`). This is the XTrace store, not the AgentSpace's `agent-trajectory` store. The binding is supplied explicitly by an administrator; Dashboard does not discover or validate the CMS binding automatically.

Dashboard uses the official `@alicloud/credentials` default server credential chain (including STS and RAM/OIDC roles), with read access scoped to the target Trace store. Cloud query credentials are never form fields or Worker environment values. The backend selection and the four source fields (region, CMS Workspace, SLS Project, Logstore) are entered in the UI and stored in the Controller Secret like Langfuse settings; `AGENTLOOP_SLS_ENDPOINT` remains the only server-side override and replaces the full Project endpoint for intranet access or local protocol testing.

Collector must export to the target Workspace using its OTLP/HTTP endpoint and ingestion headers. It may also export the same spans to Langfuse. Changing the query backend does not reconfigure Collector exporters. Worker telemetry supplies `gen_ai.span.kind`, Session/Turn, model usage and model/tool contents alongside existing Langfuse fields. This backend reads the documented raw Span schema with nanosecond `startTime`/`duration`; it does not create audit events, trajectory pipelines, datasets or evaluators.

Every SLS page must report complete results; incomplete pages retry without advancing, and budget/time failures return errors instead of partial sessions. Queries have a 100000-row, 32 MiB and roughly 60-second budget. Session queries cover retained history without a 24-hour cutoff. List responses omit content; details/export retain the current account's Worker/Team checks. Prices remain unknown unless reported, rather than being treated as zero.

The implementation is based on the [official AgentLoop query contract](https://help.aliyun.com/zh/agentloop/use-cases/agentloop-data-query-api-usage-guide) and [raw Trace schema](https://help.aliyun.com/zh/sls/raw-source-data-format-association-and-minimum-requirements). Local acceptance uses signed HTTP/OTLP fixtures; cloud ingestion and AgentLoop UI recognition await a supplied test endpoint.

### Stateless deployment mode (`DASHBOARD_STATELESS=1`)

For on-site/LAN deployments where no server-side user state is wanted. The
browser holds its own credential — a Matrix access token (or an optional
Controller admin token for the L1 view) kept in `localStorage` — and presents
it as a bearer token on every request; the server resolves the identity from
that token and the Controller applies its native per-token RBAC. Login goes
through `POST /api/matrix/static-login` (m.login.password proxied to the
operator-approved homeserver).

Security model — read before enabling:

- **XSS = account takeover.** The access token lives in `localStorage`, so any
  script injection into the dashboard origin can exfiltrate it. This is the
  same trust model as the AgentTeams workbench plugin (browser-held
  credentials); only deploy stateless mode on networks and images you control,
  and keep the dashboard image updated.
- **`MATRIX_HOMESERVER_ALLOWLIST` is mandatory.** With it unset, static login
  and device revoke return 403 (`allowlist-not-configured`) — login is
  impossible until the operator pins the approved homeserver hosts. The list is
  normally exclusive for these routes. `MATRIX_ALLOW_PRIVATE_NETWORK=1` bypasses
  hostname enforcement (except the IPv4 metadata range), so keep it unset in shared
  deployments and enforce outbound network restrictions independently.
- The public `GET /api/agentteams/mode` endpoint reports `authMode` and the
  server-side homeserver candidate list (deploy constants, no secrets).
- Session/audit semantics of the stateful mode (server session cookie, server
  audit of proxied mutations) still apply to the L1 admin-password path;
  stateless L2 traffic is authorized by the Controller itself.

## 🏗 Architecture

The browser never talks to the AgentTeams Controller or the Matrix Homeserver directly — every request goes through the Next.js API route proxy layer:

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

- `proxy-helper.ts` handles request forwarding, auth header injection, timeouts and error normalization.
- **Auth**: the Controller proxy prefers the signed-in user's server-side credential;
  stateless requests carry a browser bearer token. Only legacy service-account paths
  use the server token/file, re-read for rotation. UI L1 maps to internal RBAC level 3.
- **Security**: Matrix chat tokens remain browser-held even with stateful Controller
  sessions. Homeserver validation has private-network exceptions; see
  [trust boundaries](docs/trust-boundary.md) rather than assuming complete SSRF isolation.

## 📁 Project Structure

```
├── src/
│   ├── app/
│   │   ├── api/              # Proxy API routes: agentteams, matrix, higress, auth, dashboard, self-update
│   │   ├── replay/           # Session replay page
│   │   ├── tracing-demo/     # Isolated tracing demo (opt-in, no Controller)
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── dashboard/        # Shell, navigation and business components
│   │   │   ├── sections/     # Feature sections (chat, tasks, artifacts, loops, files, knowledge, …)
│   │   │   └── settings/     # Settings tabs (connection, chat, client, backend, appearance, plugins, update, experimental)
│   │   ├── plugins/          # Plugin host components
│   │   ├── ui/               # shadcn/ui primitives
│   │   ├── auth/             # Login components
│   │   ├── setup/            # First-launch setup wizard
│   │   └── theme/            # Theme system
│   ├── plugins/              # Bundled plugins (monitor-panel, wen-tian)
│   ├── hooks/                # TanStack Query hooks
│   ├── lib/                  # API clients, stores, protocol parsers, RBAC/audit, plugin runtime
│   ├── middleware.ts         # Session gate, identity/level header injection
│   └── __tests__/integration/  # Integration tests (require live backends)
├── scripts/                  # dev/start servers, speech assets, standalone copy, docs consistency, hotfix bundle
├── tools/
│   └── create-dashboard-plugin/  # Plugin scaffold CLI
├── install/                  # AgentTeams integration install scripts
├── deploy/                   # Docker Compose deployment examples
├── docs/                     # Documentation
├── public/                   # Static assets (incl. generated speech models)
├── Dockerfile
├── Makefile                  # Multi-arch Docker build/push
├── next.config.ts
├── vitest.config.ts
└── package.json
```

## 📜 Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Copy document-preview assets, prepare speech assets, then start the dev server (port 3000, log mirrored to `dev.log`) |
| `npm run prepare:speech` | Download the pinned Whisper tiny model + WASM into `public/speech/` |
| `npm run build` | Prepare speech assets, build the standalone bundle, copy standalone assets |
| `npm start` | Start the production server (log mirrored to `server.log`) |
| `npm run lint` | ESLint + typography scan (`scripts/typography-scan.mjs`) |
| `npm run lint:tone` | AI-tone copy scan (visible copy hard-word gate) |
| `npm run lint:typography` | Typography scan only |
| `npm run typecheck` | TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run the vitest unit/component suite |
| `npm run test:watch` | Vitest watch mode |
| `npm run test:coverage` | Vitest with coverage |
| `npx vitest run --config vitest.integration.config.ts` | Opt-in storage integration tests; configure live dependencies first (see developer guide) |

Documentation gates live outside `package.json`: `bash scripts/check-docs-consistency.sh`
(README/docs stale-string, installer-version and link checks) and
`bash install/agentteams-dashboard-tests.sh` (installer assertions).

## 🧪 Quality

- **Unit and component tests** with Vitest + Testing Library (`npm test`; counts depend on the checkout)
- **Lint-clean** ESLint configuration (`npm run lint`)
- **Type-safe** with strict TypeScript (`npm run typecheck`)
- **Reproducible builds** via `npm ci` + lockfile and multi-arch Docker images (`make help`)

## Documentation and community

- [Documentation hub](docs/INDEX.md) — guides organized by reader and task
- [Deployment and operations](docs/OPERATIONS.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Model setup](MODEL_SETUP_GUIDE.md) · [Developer guide](docs/DEVELOPER_GUIDE.md)
- [Contributing](CONTRIBUTING.md) · [Support and bug reports](SUPPORT.md)
- [Security and private disclosure](SECURITY.md) · [Trust boundaries](docs/trust-boundary.md)
- [Release process](docs/RELEASE.md) · [Historical changelog](CHANGELOG.md)

## 🤝 Related Projects

- [AgentTeams](https://github.com/agentscope-ai/AgentTeams) — multi-agent collaboration runtime (controller lives in [`agentteams-controller/`](https://github.com/agentscope-ai/AgentTeams/tree/main/agentteams-controller))
- [agentteams.cloud](https://agentteams.cloud/) — official site, including the [Dashboard tour](https://agentteams.cloud/#dashboard)

## 📄 License

This project is licensed under the Apache License 2.0. See the [LICENSE](LICENSE) file in the repository root for the full text.

### Worker environment variables and gateway verification

With a Controller that supports `envEditable` and
`POST /api/v1/workers/{name}/gateway-probe`, administrators can edit Worker
runtime environment variables and verify saved model/MCP configuration from the
Worker edit dialog. Unchanged variables are omitted from updates; removing all
variables sends an empty map. Managed containers are recreated after a change,
which can interrupt active tasks; unmanaged Workers require a manual restart with
the updated environment. Values are literal strings, and system-owned keys cannot
be overridden. Lower-privilege Dashboard sessions cannot read or update these
values. Older Controllers show the environment editor as unavailable.

Administrators can use the MCP page to provision native MCP proxies, HTTP APIs
exposed as tools, and database MCP services through Higress. The setup flow
configures backend credentials and request parameters, discovers tools, and grants
selected Workers access while saving their MCP bindings. Database MCP requires
deployment support. Existing endpoint-only registrations remain metadata until
imported into managed configuration. AI route Consumer allowlists can be edited
in model management. Verify saved Worker access after configuring either service.

Verification uses the saved Worker's Consumer credential inside the Controller.
Model verification may return a pending Harness request; the UI waits for the
health result matching that request ID. Older Controllers may return synchronously.
MCP verification initializes a Streamable HTTP session and lists tools without
executing them. Only saved MCP endpoints on the configured gateway are
accepted. Provider-specific gateways and legacy SSE endpoints are not supported
by this probe. Results apply to the saved configuration and
Worker identity; where Harness executes the model probe depends on the deployed
runtime. Neither a successful probe nor a pending response guarantees task completion.

The **Models → Test** button separately tests the model provider upstream. Use
**Models → Internal allowlist** to manage permitted internal
model-service hosts. Enter hostnames or IPs, one per line or comma-separated,
without schemes, ports, paths or wildcards. Saving takes effect immediately for
subsequent probes, including removals, without restarting Controller. The
Controller persists this policy in its namespace's `agentteams-model-probe-policy`
ConfigMap; it survives Controller restarts. Only administrators can read or write
it, and conflicting saves require reloading the current revision.

If an internal model test is rejected, a confirmation shows the actual blocked
host. **Add and retry** appends that host to the current policy and repeats the
same model test after saving; cancellation leaves policy unchanged. New-connection
drafts and saved-model selections remain in place. The Internal allowlist tab
refreshes on entry and preserves dirty drafts, requiring reload after a conflicting
policy update rather than overwriting newer settings.

Until a policy is saved, Controller reads `MODEL_PROBE_ALLOW_HOSTS` and
`MODEL_PROBE_ALLOW_PRIVATE_NETWORK` as deployment defaults. A saved policy fully
overrides those defaults, including an empty host list or disabled broad private
access. The advanced private-network switch preserves the existing all-private
mode for deployments that explicitly need it. A successful approval only permits
the probe; model credentials, network reachability and availability must still
succeed. Older Controllers show an upgrade message instead of saving browser-only
policy. Controllers without model asset management retain the legacy direct
probe in Dashboard, using its environment policy; supported Controller rejections
never trigger a direct probe.
