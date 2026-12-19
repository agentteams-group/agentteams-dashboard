# 部署与运维指南

本指南面向安装与维护人员；功能入口见 [README](../README.zh-CN.md)，发布流程见 [RELEASE](RELEASE.md)。Dashboard 不会替代或自动提供已有环境的 Controller、Matrix、对象存储和模型服务。

## 1. 选择访问入口与认证模式

访问入口和认证模式是两个独立选择。

| 入口 | 镜像/构建 | 浏览器路径 | 注意事项 |
|---|---|---|---|
| 根入口 | 正常版本 tag，构建时 `NEXT_PUBLIC_BASE_PATH` 为空 | `/`，独立安装通常为 `http://127.0.0.1:13000/` | 宿主端口需显式绑定；npm 开发默认 3000 |
| 统一入口 | 同版本 `-unified` tag，构建时 basePath 为 `/dashboard` | 网关地址的 `/dashboard/` | Core 1.2.8+ 新建嵌入安装默认启用；需要支持统一入口的 Controller 镜像 |

安装器的 `AGENTTEAMS_UNIFIED_ENTRY` 显式或已保存值优先，升级不自动迁移旧入口。网关默认端口为 18080；最终以安装器打印的 URL 和部署配置为准。自定义镜像必须与入口匹配；容器启动时改变 `NEXT_PUBLIC_BASE_PATH` 不能改变已经构建的资源路径。

| 认证模式 | 配置 | 状态与限制 |
|---|---|---|
| 单机（默认） | 保留配置卷；未显式提供密钥时启动自动生成 | 配置/密钥可持久化，会话记录仍在进程内存 |
| 共享 | `DASHBOARD_SHARED_MODE=1`，显式会话密钥与 setup token | 配置保存由管理员门控；缺 setup token 时登录前配置路径关闭 |
| 无状态 | `DASHBOARD_STATELESS=1`，显式 Matrix 主机名单 | 浏览器持有 bearer，信任不可信插件/XSS 的风险更高；L1 密码路径仍可有状态 |

有状态实例重启后需要重新登录。相同密钥不是会话共享机制，多副本/多进程不能仅凭相同密钥实现可靠的跨实例登录；若使用粘性路由仍须接受重启重新登录的限制。不要将共享模式理解为任意多租户隔离方案。

## 2. 安装前确认

- 已有可访问的 Controller 与 Matrix；模型、MCP、技能/文件存储等能力按需配置相应服务。
- Docker/Podman、所需镜像架构与网络可用。Dashboard 服务端必须能解析并访问上游；浏览器能打开 Dashboard 不代表容器能访问后端。
- 明确内部地址、外部地址、端口、认证方式和持久化目录；配置文件中的地址优先于相应环境默认值。
- 自定义 Matrix 主机列入 `MATRIX_HOMESERVER_ALLOWLIST`；Console 管理主机列入 `AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS`。两者不是同一白名单。
- 按 [安全指南](../SECURITY.md)规划 TLS、setup 门禁、最小权限及出站网络策略，不使用共享默认密码。

完整变量参见 [环境示例](../.env.example)。源码运行使用 Node.js 22.13+ 和锁文件；指南中的版本 tag 是本检出的默认值，不是远端镜像可拉取性的验收结果。

## 3. 部署步骤

### AgentTeams 集成安装（推荐）

使用 [README 快速开始](../README.zh-CN.md)的官方入口，执行前检查下载脚本的来源与内容。安装器维护容器网络、后端发现与访问入口；Dashboard 版本独立于 Core，可通过 `AGENTTEAMS_DASHBOARD_VERSION` 选择。集成边界见 [安装说明](../install/AGENTTEAMS_PATCH.md)。不要在运行中的生产主机重复执行首次安装作为排障手段。

### 已有后端上的独立容器

下面使用根路径镜像，仅绑定本机，并保留 setup 门禁：

```bash
docker run -d \
  --name agentteams-dashboard \
  --restart unless-stopped \
  -p 127.0.0.1:13000:3000 \
  -v agentteams-dashboard-data:/data/agentteams-dashboard \
  higress-registry.cn-hangzhou.cr.aliyuncs.com/agentteams/agentteams-dashboard:v1.4.4
```

在本机查看 `docker logs agentteams-dashboard`，保存其中的 setup token，不公开原始日志。打开根入口，填写可从容器访问的后端地址，使用 token 保存并登录。Docker 中 `127.0.0.1` 指向 Dashboard 自己，不是宿主或其他容器；需使用实际共享网络、宿主访问地址或可路由的服务地址。自定义 Matrix/Console 地址还需在创建容器时注入对应白名单。

共享部署应将稳定的 `DASHBOARD_SESSION_SECRET`（至少 64 字符，可用 `openssl rand -hex 32` 生成）和 `DASHBOARD_SETUP_TOKEN` 安全注入环境，不在每次重建时生成新值；需要旧版 L1 密码验证路径时再配置 Controller token。数据卷必须可写；单机持久化失败会警告并仅为本次进程保留密钥。

[Compose 文件](../deploy/docker-compose.yml)是**待修改示例**，不是可直接投入生产的完整集群：它使用 GHCR `latest`、Controller `8080`、示例存储凭据和未预设的服务网络。执行前必须改为实际镜像/固定版本、Controller 地址（本仓默认通常为 8090）、Matrix 白名单、存储 bucket/凭据与网络；不要照抄 `change-me` 或假设容器名自动可解析。先运行 `docker compose config --quiet` 校验配置。

### 源码开发/生产运行

```bash
npm ci --no-audit --no-fund --legacy-peer-deps
cp .env.example .env.local
# 编辑 .env.local，根入口将 NEXT_PUBLIC_BASE_PATH 留空
npm run dev
```

生产先 `npm run build`，再 `npm start`；变更构建期参数必须重新构建。首次语音资源准备可能下载约 65 MB，离线环境按 [语音指南](voice-input.md)准备固定版本资产。开发与生产日志分别写入 `dev.log`、`server.log`，不得直接公开。

## 4. 部署后验收

1. 确认容器/进程正常、实际镜像 tag 和入口相符；使用正确路径请求构建元数据：

   ```bash
   curl --fail --silent --show-error http://127.0.0.1:13000/api/dashboard-build
   # unified 入口示例（网关使用默认本机端口时）
   curl --fail --silent --show-error http://127.0.0.1:18080/dashboard/api/dashboard-build
   ```

2. 在浏览器验证静态资源、首启保存、登录/退出、刷新后身份，以及未登录与低权限账号不能执行管理员写操作。
3. 验证实际账号可见的 Worker/Team、Matrix 房间收发、任务状态和附件；不要只以健康端点的 200 判定完整功能正常。
4. 按需测试模型连接、保存后的 Worker/Harness 验证和一个低风险任务；Controller 探测成功不等于 Worker 容器可达或任务完成。
5. 检查文件/技能上传下载、权限隔离和对象存储；检查审计与 Tracing 的真实生产者/采集链路。外部服务未提供时记录为未验证。
6. 重启测试与凭据轮换只能在测试环境或维护窗口进行；重启后需要重新登录是当前会话实现的预期行为。

## 5. 持久化与备份

| 数据 | 位置/所有者 | 备份注意 |
|---|---|---|
| 后端配置、单机会话密钥、setup token、语音等本地设置 | `DASHBOARD_CONFIG_FILE` 所在目录，默认 `/data/agentteams-dashboard` | 按凭据文件保护；会话密钥不包含会话记录 |
| 本地审计与运行日志 | `AGENTTEAMS_AUDIT_LOG_PATH` / 部署日志目录 | 可能含原文与内部信息，配置权限、轮转与保留期 |
| 技能、MCP 注册元数据、Nacos 配置、相关对象 | 配置的 MinIO/兼容对象存储 | 按实际 bucket/prefix 备份，不假定只备份 Dashboard 卷就够 |
| Worker/Human 工作区、Matrix 消息与媒体、Controller 资源 | 对应上游服务 | 按上游恢复流程单独备份 |
| 可观测配置 | Controller 命名空间的 `agentteams-observability` Secret | 保护 Secret 与查询密钥；Trace 数据保存在实际查询后端 |

记录版本、镜像摘要、入口、变量名与备份时间，凭据值另行安全保存。按后端一致性要求在维护窗口取得备份，在隔离环境恢复并验证；不要直接把生产备份上传为工单附件。更改会话密钥、账号密码与 Token 的影响不同，凭据撤销应在其所属服务执行。

## 6. 升级与回滚

- 阅读发行说明，记录当前镜像/tag/摘要及配置，完成敏感数据备份，再部署目标的同入口镜像。
- 安装器管理的容器使用其升级流程；Compose 部署在配置已核对后使用 `docker compose pull` 与 `docker compose up -d`。不要混用生命周期管理工具。
- 重复上述浏览器验收，特别检查路径、权限、聊天、附件、Worker 就绪与持久化；失败时保留脱敏诊断。
- 回滚优先重新部署已验证的旧镜像；若数据/上游契约不兼容，按预先验证的恢复方案操作，不能只回退前端版本。
- 应用内热补丁只作用于当前实例，可随 Pod 重建丢失；其条件校验与产物限制见 [发布指南](RELEASE.md)。多副本以镜像滚动更新为准。

失败排查见 [TROUBLESHOOTING](TROUBLESHOOTING.md)，求助需附版本、入口、认证模式及已完成的检查，见 [SUPPORT](../SUPPORT.md)。
