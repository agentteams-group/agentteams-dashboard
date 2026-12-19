# 支持与问题反馈

## 先选择入口

| 问题 | 入口 |
|---|---|
| 安装、升级、备份、访问路径 | [部署与运维](docs/OPERATIONS.md) |
| 登录失败、空白页面、模型/Worker/聊天异常 | [故障排查](docs/TROUBLESHOOTING.md) |
| 模型连接、请求别名与网关授权 | [模型配置](MODEL_SETUP_GUIDE.md) |
| 开发环境与测试 | [开发指南](docs/DEVELOPER_GUIDE.md)、[贡献指南](CONTRIBUTING.md) |
| 疑似漏洞或凭据泄露 | [安全与私密报告](SECURITY.md)，不要公开利用细节 |
| 功能和接口说明 | [文档导航](docs/INDEX.md)、[接口契约](docs/INTERFACES.md) |

本仓库的 Issues 用于 Dashboard 缺陷和功能建议。Controller、Worker 运行时与 AgentTeams 安装器的上游问题，先确认责任层并参考 [AgentTeams 主仓](https://github.com/agentscope-ai/AgentTeams)。无法判断时说明已排查到哪一层，不必重复创建多个工单。社区支持不保证固定响应时限。

## 创建可复现的工单

先搜索已有 Issues，检查最新稳定版本的发行说明，再使用仓库的 Bug/Feature 模板。缺陷报告请包含：

- Dashboard 镜像 tag/commit、实际 buildId、Controller 版本，以及升级前后版本。
- OS、容器运行时、浏览器版本；root/unified 入口、实际 URL 路径（可脱敏）、单机/共享/无状态认证模式。
- 最小复现步骤、期望行为、实际行为、是否每次发生；相关账号的权限等级，不要提供账号密码。
- 浏览器控制台错误和 Network 中失败请求的路径、状态码、时间；不要粘贴 Authorization、Cookie 或完整 HAR。
- 脱敏后的服务端日志、截图；说明已执行的排查和验证命令，未验证的情况明确标注。

建议用测试账号和合成数据复现。默认日志收集入口是 **问天诊断插件 → 日志收集**；插件未启用时可在本机读取容器/开发服务器日志。自动 PII 脱敏不代表所有业务信息都已删除，发布前逐项审查。

## 上传前检查

删除 Token、API Key、Cookie、密码、会话文件、带凭据的 URL、内部地址与真实聊天/任务内容；文件名、截图和附件元数据也可能泄露信息。不要提交 `.env`、配置卷、MinIO 备份或完整运行时会话包。若发现凭据已经公开，先到对应服务撤销和轮换，再继续反馈。

功能建议说明使用场景、现有方法的限制、预期结果和可接受的取舍。贡献代码与文档前阅读 [CONTRIBUTING](CONTRIBUTING.md)。
