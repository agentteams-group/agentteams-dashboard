# 故障排查

先记录 Dashboard tag/commit/buildId、Controller 版本、root/unified 入口与单机/共享/无状态模式。只对有权限的测试环境执行写操作；不要用关闭认证、清空卷或反复重装代替诊断。

## 推荐顺序

1. 浏览器 Network 确认失败请求的路径、状态码与时间；控制台确认是否为资源加载/脚本错误。
2. 读取本机 `dev.log` / `server.log` 或容器日志，核对同一时间的错误，不公开 Token/Cookie/正文。
3. 从 Dashboard 所在网络确认 Controller、Matrix、Console 和存储地址可解析/可达，再区分鉴权和功能错误。
4. 按下表定位；确认后的复现与脱敏证据按 [支持指南](../SUPPORT.md)提交。

## 常见现象

| 现象 | 优先检查 | 不要误判 |
|---|---|---|
| 页面空白、脚本 404、刷新失败 | 镜像是否为 root 或 `-unified`，实际 URL/basePath/反向代理转发前缀是否一致 | 运行时改 `NEXT_PUBLIC_BASE_PATH` 不会修复已构建的静态资源路径 |
| 首启保存 401/403 | setup token 是否正确；共享模式是否显式设置 token；登录账号是否有配置权限 | `DASHBOARD_SETUP_TOKEN_ENFORCE=0` 会开放配置写入口，不是安全的修复 |
| 会话密钥缺失/太短 | 共享模式显式密钥至少 64 字符；单机配置目录是否可写、密钥初始化是否成功 | 数据卷保留密钥不代表会话记录持久化 |
| 重启后退出登录、多副本随机 401 | 会话记录在进程内存；检查副本/路由和重启时间 | 同一密钥不能跨副本共享会话，不要靠重复登录掩盖拓扑问题 |
| 登录显示服务暂不可用 | Matrix/Controller 地址、DNS、TLS、超时与服务状态 | 网络错误、429/5xx 不能当作密码错误 |
| Matrix 请求返回主机拒绝/`allowlist-not-configured` | 服务端 `MATRIX_HOMESERVER_ALLOWLIST` 是否列出实际精确主机；无状态登录/设备吊销强制显式名单 | Console 白名单不用于 Matrix；不要启用宽泛私网许可绕过目标限制 |
| 管理页面 401/403 | 当前会话、Controller Token、Human 权限等级与团队作用域 | UI L1 对应内部 RBAC 等级 3；看得到入口不代表具有上游写权限 |
| 模型连接测试失败 | 区分鉴权失败、上游拒绝、网络错误和私网探测策略；检查模型 ID、协议与 Base URL | 草稿测试与保存后测试的凭据来源不同；按页面提示测试未保存配置，见模型指南 |
| 模型列表有连接但 Worker 无法用 | 模型来源/别名、路由模型谓词、Consumer 授权及运行时选择 | 上游连通性测试不等于网关鉴权成功，见 [模型配置](../MODEL_SETUP_GUIDE.md) |
| Worker 启动/重建后仍不可用 | 实际运行时状态与就绪结果、容器日志、镜像/网络、模型及技能配置 | 请求已接受或一次探测成功不等于运行时已就绪；避免在活动任务中重建 |
| 附件不显示/下载 404/发送失败 | basePath、所属房间/任务、Matrix 媒体与 Worker 数据面、实际上传/投递结果 | 字幕与附件投递是不同阶段，不能只看本地预览成功 |
| 房间可见却无消息 | 是否为加密房间，Matrix membership、历史权限及服务端返回 | 当前 Dashboard 不解密 `m.encrypted`，不会因此得到可读正文 |
| 搜索只覆盖部分内容 | homeserver 是否支持并启用全文索引，当前是否回退已加载消息 | 本地搜索不是完整历史搜索，详见 [信任边界](trust-boundary.md) |
| 技能/文件上传下载失败 | 对象存储地址/bucket/权限/限额、Worker/Human 数据面与文件类型限制 | Controller 健康不代表存储或 Worker 文件服务健康 |
| 插件上传后无入口/激活失败 | 清单、ES 模块资源路径、浏览器错误、最低权限、是否启用 | 插件是可信浏览器代码，不应关闭安全门禁加载未知包 |
| Tracing 无数据 | Controller 可观测配置、Worker 应用结果、Collector 导出、查询后端与权限 | 连接测试/保存成功不证明任务已经上报 Trace |
| 更新后仍旧页面/版本异常 | 构建元数据、浏览器资源、镜像与入口；版本相同但 buildId 不同 | 热补丁只影响一个实例，多副本应镜像更新；见 [发布流程](RELEASE.md) |

## 开发与校验

- 拉取后先 `npm ci --no-audit --no-fund --legacy-peer-deps`，缺包或 ESLint 插件错误先检查锁文件与安装结果，不修改规则绕过。
- 类型检查引用已经删除的路由时，检查旧 `.next` 类型；使用当前 Next 的 `npx next typegen` 重新生成后再 `npm run typecheck`，不要编辑生成类型或排除业务源码。
- `npm run test:integration` 的当前脚本未选择独立配置，默认配置排除集成目录。按 [开发指南](DEVELOPER_GUIDE.md)显式选择存储集成配置并准备真实依赖，不能把零用例当通过。
- `npm run dev` / `npm run build` 会准备语音与预览资产；下载失败先检查固定资源源与镜像配置。构建结果可能受网络限制，记录实际失败步骤。
- 文档检查不需要真实后端：`bash scripts/check-docs-consistency.sh --self-test`、`bash scripts/check-docs-consistency.sh`。该门禁检查结构事实，不证明外部安装/部署或业务功能已经验收。

日志收集说明见 [debug-log-collection](debug-log-collection.md)。如果疑似漏洞或凭据已泄露，先按 [SECURITY](../SECURITY.md)撤销/轮换与私密报告，不公开完整日志或 HAR。
