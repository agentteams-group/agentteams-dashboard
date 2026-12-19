# 发版规范（AgentTeams Dashboard）

本指南说明版本、镜像、Release 和热补丁发布流程。运维部署与回滚另见[运维指南](OPERATIONS.md)，产物与凭据安全见[安全说明](../SECURITY.md)。

## 1. 版本与源代码一致性

发布时核对，而不是机械执行一次版本 bump：

```text
最终源码提交上的 Git tag vX.Y.Z
  = package.json 的 version X.Y.Z
  = package-lock.json 顶层及 packages[""].version X.Y.Z
  = Dashboard 安装器默认版本 vX.Y.Z
  = 镜像与补丁实际使用的该提交源码
```

当前仓库核对基线为 `1.4.4` / `v1.4.4`：`package.json`、`package-lock.json` 与以下安装器的 Dashboard 默认值一致：

- `install/agentteams-dashboard.sh`：`DEFAULT_DASHBOARD_VERSION`；
- `install/agentteams-dashboard.ps1`：`DashboardVersion`；
- `install/agentteams-install.sh`：`AGENTTEAMS_DASHBOARD_VERSION` 的默认/回退值。

这只是当前源码基线，发版时应重新检查。Dashboard 版本独立于 AgentTeams Core/Worker 版本，不能将它们强行统一。纯文档维护不自动构成新应用版本；只有决定发布新版本时才同步修改上述版本来源。

- 正式发布使用三段版本号 `vX.Y.Z`。`compareSemver` 只比较前三个数字段，不能依赖第四段或预发布后缀区分更新。
- 页面上游更新检测使用 GitHub `/releases/latest`，draft/prerelease 不进入这条正式发布检测链路。预发布可以构建，但不能承诺在该入口提示。
- **已发布 tag 不覆盖**。若 tag 指向错误代码、产物需修复或已发布版本还需代码变更，发布新的 patch 版本并说明修复关系；不强制重打或强推旧标签。
- 打 tag 后不得从有额外修改的工作区构建同名产物。记录源码提交、源码树、构建参数和镜像 digest，避免只凭版本字符串认定来源一致。

## 2. root 与 unified 是两种构建产物

以 `.github/workflows/build.yml` 为准，当前镜像仓库为：

```text
higress-registry.cn-hangzhou.cr.aliyuncs.com/agentteams/agentteams-dashboard
```

| 产物 | 构建参数 `NEXT_PUBLIC_BASE_PATH` | 多架构 tag | 架构构建临时 tag |
| --- | --- | --- | --- |
| root 独立入口 | 空字符串 | `vX.Y.Z` | `vX.Y.Z-amd64`、`vX.Y.Z-arm64` |
| unified 统一入口 | `/dashboard` | `vX.Y.Z-unified` | `vX.Y.Z-unified-amd64`、`vX.Y.Z-unified-arm64` |

两个构建均支持 `linux/amd64`、`linux/arm64`，注入 `DASHBOARD_BUILD_ID=vX.Y.Z`。`-unified` 是部署变体后缀，不是另一应用版本。基础路径在 Next.js 构建时写入，不能只给 root 镜像设置运行时环境变量就变成 unified。

CI 先检查已有镜像的源码树与架构，满足条件可复用；否则分别构建架构镜像，再合并多架构 manifest，并写入 `io.agentteams.source-tree` 注解。不要用单架构镜像覆盖正式多架构 tag。

`latest` 不是所有构建都必然更新：root 的 tag 发布合并步骤按 `Makefile` 策略决定是否同步 `latest`，预发布不推 stable latest；手动 workflow_dispatch 的 root 合并显式不推 latest，unified 合并也不推 latest。应核对实际发布结果，不以 `latest` 代替版本或 digest 验收。

### 安装器与部署选择

- `install/agentteams-dashboard.sh` / `.ps1` 是独立 Dashboard 安装入口，默认 root 镜像；Shell 本地构建也显式使用空基础路径。
- `install/agentteams-install.sh` 的 `prepare_unified_entry()` 为默认镜像选择 `-unified` 变体；显式自定义镜像不会被无条件替换。
- Core 1.2.8 起新装可默认 unified；升级与已保存/显式选项另有保留规则。统一入口要求受支持的嵌入 Controller，安装器检查 Dashboard 的 `io.agentteams.dashboard-base-path=/dashboard` 标签，访问路径为统一入口下 `/dashboard/`。
- `deploy/docker-compose.yml` 是独立部署示例，当前引用 GHCR `latest`，不是上述 CI 发布仓库。使用前必须明确选择真实可拉取的镜像源、固定版本或 digest，并检查架构、路径与持久化配置。

## 3. 常规发布：优先镜像

### 发布前检查

1. 选定最终源码提交；核对目标版本在所有版本来源一致，确认没有同名已发布 tag/Release。
2. 完成项目质量门禁：`npm run typecheck`、`npm run lint`、`npm test`；检查文档一致性及与变更相关的专项验收。构建还需 `npm run build` 或 CI 镜像构建成功。不要跳过 hooks、签名或失败检查。
3. 审查提交范围，排除 `.env`、密钥、日志、运行数据、工作区缓存与临时产物。构建使用干净、可追溯的源码 checkout，不从运行中的生产目录或带凭据的开发目录发布。
4. 再核对部署需要 root 还是 unified，注册表凭据使用受控的 CI secrets / 凭据管理工具，不从工作区文件寻找或复制令牌。

### 推送指定 tag 与发布 Release

以下是人工发布步骤示例，`vX.Y.Z` 必须替换为已核对的实际版本，且执行这些操作需有明确发布授权：

```bash
VERSION=vX.Y.Z

# 最终版本提交先进入 main，再在该最终提交上创建一个新 tag。
git push origin main
git tag -a "$VERSION" -m "Release $VERSION"
git push origin "refs/tags/$VERSION"

# 查看对应 workflow；确认 root/unified 所需镜像均完成或被正确复用。
gh run list --workflow build.yml --limit 5

# 验收产物后创建正式 Release；不使用 draft/prerelease 作为正式更新来源。
gh release create "$VERSION" --verify-tag --generate-notes
```

只推送本次版本 tag，不推送所有本地标签。发布前确认当前 `HEAD` 正是最终 main 提交，不能将示例命令当作自动选择正确提交的保证。

`build.yml` 由版本 tag push 或手动 workflow_dispatch 触发；手动构建也必须选择目标 tag/同一源码提交，而不是在任意分支上填一个版本名。CI 发布镜像不等于自动创建 GitHub Release 或上传热补丁。

### 镜像验收与部署

检查：

- 两个目标架构及多架构 manifest 完整；源码树注解与所选提交一致；
- root/unified 的 tag、基础路径标签正确；
- 镜像与部署使用的注册表、版本/digest 一致；
- 运行后页面、API、登录、静态资源与 `/api/dashboard-build`（unified 为 `/dashboard/api/dashboard-build`）正确；
- 关键功能最小验收通过，旧版本镜像与配置备份可用于回滚。

Compose 可在核对实际配置后执行 `docker compose pull` 与 `docker compose up -d`；安装器管理的容器按对应安装/升级入口处理，不假定它使用这份 Compose。多副本部署使用统一镜像滚动更新。

## 4. 热补丁：受信任来源的单实例快速通道

热补丁不是镜像部署替代品，也不是签名校验机制。**优先发布和部署固定版本镜像**；仅在充分确认来源、路径变体与运行条件时使用应用内热更新。

### 生成、审查和上传

在无凭据与运行数据的干净 checkout 中，从对应版本提交构建。以下示例只生成 **root** 基础路径补丁：

```bash
VERSION=vX.Y.Z
NEXT_PUBLIC_BASE_PATH= DASHBOARD_BUILD_ID="$VERSION" npm run build
sh scripts/build-hotfix-bundle.sh "$VERSION"

# 完整审查归档路径；不要只确认这两个 marker 存在。
tar -tzf "dashboard-hotfix-$VERSION.tar.gz"
sha256sum -c "dashboard-hotfix-$VERSION.tar.gz.sha256"

# 仅在完成下面的产物审查后上传，且 Release/tag 与构建源码一致。
gh release upload "$VERSION" \
  "dashboard-hotfix-$VERSION.tar.gz" \
  "dashboard-hotfix-$VERSION.tar.gz.sha256"
```

没有 `sha256sum` 的系统可用相应 SHA-256 工具核对；脚本本身支持 `shasum -a 256` 生成摘要。

**必须审查产物**：`scripts/build-hotfix-bundle.sh` 直接复制 `.next/standalone`，再复制 `public` 与 `.next/static`，不负责过滤 tracing 夹带的工作区内容。文件大小正常、布局可运行或能通过 `server.js` / `.next/BUILD_ID` 检查，都不能证明产物干净。

- 归档中不得夹带 `.env`、令牌/凭据文件、私钥、会话数据库、日志、用户上传/运行数据、内部工作区配置或其他不必要文件。
- 检查全部路径、可疑文件内容与符号链接目标，排除越界路径和非预期链接；不要仅靠文件名过滤证明无敏感内容。
- 发现 standalone 污染时停止上传，定位 tracing/构建来源并重建干净产物，重新审查和生成摘要；不得把「已知污染但热替换兼容」作为发布理由。
- root 与 unified 补丁不可混用。当前自动选择热补丁仅按资产前缀与扩展名匹配，不检查目标基础路径，也不按部署变体选择。不能将多个不同变体放入同一匹配前缀后假定系统会选对；无法明确匹配时直接走镜像。
- 默认资产为 `dashboard-hotfix-*.tar.gz` 与对应 `.tar.gz.sha256`。后端可配置 `DASHBOARD_HOTFIX_REPO` / `DASHBOARD_HOTFIX_ASSET_PREFIX`，但这不是来源认证，也不代表前端上游检查自动切换仓库。

### 实际校验行为（重要）

`src/lib/hotfix.ts` 的 SHA-256 是**条件校验**：

1. Release 有匹配的 `.sha256` 资产，且其内容成功读取为非空摘要时，计算 tar 包摘要；不匹配会中止。
2. 没有摘要资产、摘要下载失败或读取为空时，当前代码**仍可能继续解包和应用**，不保证停止。
3. 解包后主要检查 `server.js` 与 `.next/BUILD_ID`，不提供完整内容白名单、基础路径验证或来源签名验证。

因此发布方应上传并独立核对摘要，运维方仍须确认可信仓库、Release、下载来源与源码。包与摘要来自同一个被篡改来源时，摘要一致也不证明真实性。不能向用户承诺「所有热更新都已通过 SHA-256 验证」。

### 应用与恢复边界

- 页面「设置 → 更新」检查到较新的正式 Release 后，L1 管理员可触发热更新；服务端检查管理员身份、记录审计并防止并发应用。
- 后端下载包，按上述条件校验、解包、替换当前应用目录；旧目录保留为 `<appDir>.prev`。随后终止进程，由部署监管方重新拉起；无需 Docker socket 或 Kubernetes API。
- 要求应用目录及其父目录可完成写入/重命名，且有正确的自动重启机制。不要仅为热更新普遍放开生产安全限制；只读文件系统等不适用环境优先镜像更新。
- 只影响接收该请求的实例，多副本不因此统一更新；Pod/容器重建后本地补丁可能丢失，除非应用目录另有持久化。必须最终收敛到同源码镜像。
- 正常回滚优先重部署旧版本镜像，并恢复兼容配置；`app.prev` 是紧急检查/恢复材料，不是完整备份，不保证业务数据回滚。
- 需要访问 GitHub release 元数据和资产下载地址；网络或权限不通时走镜像/受控离线部署，不绕过认证。

## 5. 页面更新检测与构建号

| 比较 | 当前行为 |
| --- | --- |
| 页面内嵌版本 vs 服务器 `/api/dashboard-build` 的 `version` | 版本不同才提示刷新追平；相同版本的 buildId 差异只作信息，不提示新版本 |
| 上游正式 Release tag vs 页面版本 | 仅前三数字段更高才提示上游更新；draft/prerelease 不在 `/releases/latest` 链路 |
| 旧服务器没有 `version` | 使用 buildId 差异作兼容判断 |
| 热更新完成 | 轮询服务器 version，相比基线发生变化后刷新，默认 5 分钟超时；还需人工确认确为目标版本 |

前端上游检查当前固定为项目 GitHub 仓库；后端热补丁仓库可另行配置，两者不自动联动。刷新采用 `?_b=` 避免命中旧 HTML；反向代理不得缓存构建身份接口。

`next.config.ts` 的构建号优先级为 `DASHBOARD_BUILD_ID` → Git short SHA → `.next/.build-id-lock`（无 Git 环境的 10 分钟锁定回退）。CI root/unified 均注入同一发布版本，客户端内联构建号与 `.next/BUILD_ID` 应一致；本地若需要与发布版本一致，应显式设置构建参数，不依赖时间戳。

## 6. 发布异常处理

- **质量门禁失败**：修复后重新验证，不跳过 hooks。
- **tag/代码错位或已发布产物需修改**：发布新 patch 版本，不覆盖旧 tag 或悄悄替换已发布版本。
- **镜像完成但更新页无提示**：核对正式 Release、版本数字段和页面版本；镜像构建不自动创建 Release。
- **热更新返回 404**：最新 Release 无匹配补丁，走镜像；没有 `.sha256` 不属于同一种 404 条件。
- **热更新成功但页面未追平**：核对进程重启、服务器目标版本、反向代理缓存与多副本一致性，不重复盲触发。
- **统一入口静态资源/API 404**：核对是否部署 `/dashboard` 构建变体，不用 root 热补丁覆盖。
- **产物可能包含凭据**：停止发布，隔离产物、评估撤回与轮换，再按[安全说明](../SECURITY.md)处理。

遇到未覆盖的问题见[故障排查](TROUBLESHOOTING.md)与[支持指南](../SUPPORT.md)。
