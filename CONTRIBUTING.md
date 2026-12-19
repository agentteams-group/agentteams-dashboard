# 参与开发（CONTRIBUTING）

## 开发环境

```bash
# 首次克隆与每次拉取后
npm ci --no-audit --no-fund --legacy-peer-deps
npm run dev
```

使用 Node.js 22.13+（CI 与镜像使用 Node 22）和 npm；具体依赖版本以锁文件为准。先阅读[开发指南](docs/DEVELOPER_GUIDE.md)和[文档导航](docs/INDEX.md)，复制 `.env.example` 为本地配置，凭据不得提交。

## 每次改动必过「三门」

1. `npm run typecheck`（tsc --noEmit，`noImplicitAny: true` 完整 strict 语义）
2. `npm run lint`（eslint，0 警告基线）
3. `npm test`（vitest 全量）

三项全绿再提交。注意：vitest 用 esbuild 转译、运行时不做类型检查——新测试文件只有 tsc 能暴露类型错误，务必三门同跑。

`npm run lint` 里除 eslint 还跑一道排版门禁（`scripts/typography-scan.mjs`，也可单独 `npm run lint:typography`）：界面字号只允许三档——标题 `text-sm font-semibold`、正文 `text-sm`、元信息 `text-xs`，不准写 `text-[10px]` 这类任意值。理由是这台机器的企业主题用 `fontSize` 改根字号（`src/lib/theme/apply.ts`），px 写死的字不跟着缩放，放大字号的用户会看到别的都变大、只有那块不变；三套主题下逐处写死的小字号也没人能一次改全。

可点面五态（悬停 / 按下 / 键盘聚焦 / 禁用 / 正在忙）走 `src/lib/interaction-states.ts` 里同一份配方，别在组件里手写 `hover:bg-accent transition-colors`：`Button` 基元已带齐五态；行和块用 `INTERACTIVE_SURFACE_CLASS`（选中态自带底色的用 `INTERACTIVE_STATES_CLASS`，否则通用悬停底色会跟选中底色打架，谁赢取决于样式表顺序）；卡片用 `INTERACTIVE_CARD_CLASS`（`glass-card` 的底是毛玻璃，卡片的反馈只能放在位移和边框上）。`div` 装按钮的地方一律 `role="button"` + `tabIndex={0}` + `onKeyDown={handleActivate(onClick)}`（空格要 `preventDefault`，否则页面先滚一段），没有 `onClick` 的卡片就别给它按钮语义。运行状态色同理：阶段名 → 颜色只在 `src/lib/status-tokens.ts`（`PHASE_STATUS_TOKEN` 加 `statusBadgeClass` / `statusTextClass` / `statusDotClass`）一处，组件里不再自带 `PHASE_COLOR` 表——三套主题加高对比逐处写死是修不完的。

## AI 协作痕迹约定

涉及 AI 生成或 AI 辅助修改的文案（README、docs、UI 文案），提交前过一遍语调门禁：

```bash
npm run lint:tone
```

脚本仅扫描 `src/` 中非测试 TS/TSX 的硬词，不能代替 README/docs 的人工语调审阅；将夸大、套话与无法证明的承诺改为平实陈述。

## 上游对齐流程（B3）

本仓依赖上游 `agentscope-ai/AgentTeams`（安装器、Controller API 契约）。上游 minor 版本发布后：

1. **过一遍 proxy 层端点**：检查 `src/app/api/agentteams` 下的 `route.ts` 及 `proxyToAgentTeams` 使用的 `api/v1/*` 契约；端点数量以当前代码为准。提取方式：

   ```bash
   grep -rn "api/v1/" src/app/api/agentteams --include="*.ts" | grep -v test | grep -oE "/api/v1/[^\`'\"]+"
   ```

   对照上游 changelog 与 controller 代码，确认请求/响应字段、分页参数、错误码未漂移；变化点更新到 `docs/INTERFACES.md` 的「上游版本对照记录」。

2. **安装器漂移**：weekly cron（`.github/workflows/upstream-drift.yml`）自动 diff 上游安装器并超阈值开 issue；本地也可手动比对 `install/agentteams-install.sh`。

3. **安装器改动走上游**：本仓安装器是上游工作副本，dashboard 集成改动直接向 `agentscope-ai/AgentTeams` 提 PR（见 `install/AGENTTEAMS_PATCH.md`），不长期驻留本仓分支。

4. **runtime 生态兼容**：会话目录/端点变更保持旧路径回退一个版本周期；上游 runtime 发版冒烟按第 1 步流程执行。原则全文见 `docs/runtime-capabilities.md`「生态兼容维护原则」。

## 提交约定

- 每个独立改动一个 commit（任务式开发：一个任务点一个 commit）。
- commit message 用 conventional 风格前缀（feat/fix/refactor/test/docs/chore + 作用域）。
- 涉及上游语义的合入，更新 [接口契约](docs/INTERFACES.md) 并在 PR 写明 Controller 版本与复核证据；内部 Spec 可归档详细记录，但不能代替公开说明。

## 提交与评审

1. 缺陷先提供最小复现；较大功能先在仓库讨论范围，避免与进行中的工作重复。
2. 从最新 `main` 创建主题分支，改动保持聚焦，补充与修复对应的测试。
3. 使用 [PR 模板](PULL_REQUEST_TEMPLATE.md) 说明原因、行为变化、兼容边界与实际验证结果。界面改动附截图并在浏览器验证正常路径和边界场景。
4. 三门、文档门禁与相关构建通过后请求评审；未经验证的外部服务场景须明确列为未验证，不能用静态测试代替部署验收。
5. 不提交 `.env`、日志、会话、构建缓存、临时审查资料或真实凭据；不要强制覆写共享分支与已发布标签。

## 文档维护

公开入口为根目录 README、贡献/支持/安全文档及 `docs/`；内部知识镜像和历史 Spec 不作为现行用户指南。遵循[文档维护规范](docs/DOCUMENTATION.md)：更新用户操作、配置、接口和英文/中文 README 的相同事实，再更新索引。

```bash
bash scripts/check-docs-consistency.sh --self-test
bash scripts/check-docs-consistency.sh
npm run lint:tone
```

相对链接、标题锚点、版本与安装器默认值都需校验；示例必须标明前置条件和占位值。测试数量和部署验收结论不能作为不带日期的永久保证。

## 协作与反馈

讨论围绕事实与代码，尊重不同经验与观点，不公开他人的私人信息，不进行骚扰或人身攻击。一般求助和缺陷按[支持指南](SUPPORT.md)提交；疑似安全漏洞使用[私密报告流程](SECURITY.md)，不要在公开 Issue、PR 或日志附件中披露可利用细节。
