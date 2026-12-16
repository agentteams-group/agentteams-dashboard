# 文档导航

按读者和任务选择入口。当前功能与默认值以代码、安装器和配置为准，设计评估与历史 Spec 不代表已经交付的能力。

## 快速开始

| 任务 | 文档 |
|---|---|
| 了解项目与安装入口 | [English README](../README.md)、[中文 README](../README.zh-CN.md) |
| 选择 root/unified、单机/共享/无状态并部署 | [部署与运维](OPERATIONS.md) |
| 配置模型与 Worker/Manager 请求别名 | [模型配置教程](../MODEL_SETUP_GUIDE.md)、[网关配置](AI_GATEWAY_GUIDE.md) |
| 定位失败、提交可复现工单 | [故障排查](TROUBLESHOOTING.md)、[支持指南](../SUPPORT.md) |
| 了解风险、私密报告漏洞 | [安全说明](../SECURITY.md)、[信任边界](trust-boundary.md) |

## 使用指南

- [工作区与团队协作](superagent-workspace.md)：首页、助手、我的团队、工作台、资产与治理。
- [项目功能](项目.md)：用户视角的项目操作。
- [聊天消息排队](chat-message-queue.md)：直聊排队、回复中输入与摘要预览。
- [运行时审批](runtime-approval.md)：Runtime 工具审批协议与用户决策。
- [语音输入](voice-input.md)：本地 Whisper 与可选百炼服务。
- [调试日志收集](debug-log-collection.md)：诊断导出，公开前仍需检查敏感内容。
- 主题定制：[English](theme-customization.md) / [中文](theme-customization.zh-CN.md)。

## 部署、维护与发布

- [部署与运维](OPERATIONS.md)：网络/服务前提、入口、验证、持久化、备份、升级与回滚。
- [故障排查](TROUBLESHOOTING.md)：登录、资源路径、模型、聊天、插件与开发校验。
- [环境变量参考](../.env.example)：配置起点，生产凭据必须单独安全管理。
- [安装集成说明](../install/AGENTTEAMS_PATCH.md)：Dashboard 与 AgentTeams 的集成边界。
- [Coolify 部署](../deploy/coolify/README.md)：特定平台部署说明，另核对自己的入口与网络。
- [发布规范](RELEASE.md)：版本、root/unified 镜像、热补丁限制与不可变标签。
- [历史变更记录](../CHANGELOG.md)：已记录版本的历史，不是当前能力/验收清单。

## 开发与扩展

- [贡献指南](../CONTRIBUTING.md)：开发门禁、评审和协作规范。
- [开发指南](DEVELOPER_GUIDE.md)：环境、源码导览、测试与模块开发。
- [架构](ARCHITECTURE.md)：服务边界、数据流、认证、存储与插件。
- [接口参考](INTERFACES.md)：代理、网关、Controller 契约与兼容边界。
- [A2UI 目录](A2UI_CATALOG.md)：块类型、降级行为与扩展流程。
- [项目开发](项目开发.md)：组件、API 客户端与缓存。
- 插件开发：[English](plugin-development.md) / [中文](plugin-development.zh-CN.md)；[系统设计](plugin-system-design.md)。
- [文档维护规范](DOCUMENTATION.md)：结构、事实来源、双语一致性、链接与验收。
- [PR 模板](../PULL_REQUEST_TEMPLATE.md)、[Apache-2.0 许可证](../LICENSE)。

## 概念与兼容性参考

- [运行时能力](runtime-capabilities.md)、[Worker 列表兼容性](worker-list-compatibility.md)。
- 专有概念：[技能中心](专有概念/技能中心.md)、[模型别名绑定](专有概念/模型别名绑定.md)、[部署模式](专有概念/部署模式.md)。
- 模块：[Dashboard](模块/Dashboard.md)、[技能中心](模块/技能中心.md)、[服务端 API](模块/服务端API.md)、[部署与交付](模块/部署与交付.md)。

## 设计、评估与历史资料

以下是特定时期的设计/评估，不应当作为即用操作教程或当前发布承诺：

- [MCP 接入设计](design/mcp-onboarding.md)。
- [外部 Runtime 接入评估](external-runtime-integration-assessment.md)。
- [AT Bot 可行性评估](at-bot-feasibility-assessment.md)。
- [代码审查问题记录](code-review-issues.md)。
- [Mission Control 发布稿草稿](release-notes-mission-control-draft.md)。
- [README 配图说明](images/README.md)：素材与历史录制信息。

`.monkeycode/specs/` 保存历史需求、设计与验收记录；`.monkeycode/docs/` 保留内部知识镜像。现行公开说明在根目录和 `docs/`，不承诺内部任务目录的状态或归档结论适用于当前版本。
