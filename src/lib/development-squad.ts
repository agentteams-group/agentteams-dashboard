import { agentteamsApi } from './agentteams-api';
import { matrixApi } from './matrix-api';
import { useMatrixStore } from './matrix-store';
import { developmentSquadNameError, developmentSquadRepositorySlug } from './development-squad-repository';
import { DEVELOPMENT_ROLES } from './development-squad-template';
export { DEVELOPMENT_ROLES } from './development-squad-template';

export interface SquadDeploymentRequest { name: string; repository: string; model?: string; githubMcp?: string; requestId: string }
export interface SquadDeploymentResult { teamName: string; managerName: string; roomId: string; eventId: string }

export function developmentSquadPrompt(request: SquadDeploymentRequest): string {
  return `请部署开发小队，持久记录请求 ${request.requestId}，不要重复创建资源。
请先用终端执行 curl -fsSL --connect-timeout 10 --max-time 30 https://agentteams.cloud/skills/development-squad/manifest.json，直接下载并解析原始 JSON。清单和角色 Skill 文件都固定用 curl 下载原文；web_fetch 是网页提取工具，不适合下载这些部署文件。按清单中的相对路径获取四份角色 Skill。使用你现有的资产管理、Worker 管理和团队管理工具完成部署，不依赖额外安装名为 development-squad 的 Skill。
小队标识：${request.name}
负责仓库：https://github.com/${request.repository}
四个角色统一使用 Codex runtime（codex），包括 Leader、开发、代码评审、测试。
本次一键部署明确要求本小队四个 Worker 的工具审批为自动通过。使用 agt apply -f 递交 Worker YAML，在 spec 中设置 approvalMode: allow。续接同一个部署请求时，只补齐本小队现有 Worker 缺失的审批和角色 Skill 配置。用 agt get workers <名称> 逐个读回 approvalMode，报告真实配置。
${request.model?.trim() ? `四个 Agent 统一指定模型：${request.model.trim()}。先验证可用，失败时报告阻塞，不要换模型。` : '创建时使用当前集群默认模型；需要显式填写模型字段时先读取当前默认值。'}

部署顺序：先发布四份角色 Skill 到「资产中心 → 技能」的部署级目录，再创建并分发到四个 Worker，最后创建 Team 并等待 Agent 就绪。
1. 对清单中的每个角色，用 mc stat 检查 \${AGENTTEAMS_STORAGE_PREFIX}/agents/global/skills/<技能名>/SKILL.md。已有资产直接复用，保留已有编辑；只有明确不存在时才从官网下载并打成 ZIP，顶层为 <技能名>/，目录内保留 SKILL.md 和清单中列出的配套文件。逐个执行 agt skill publish -f <技能名>.zip，核对返回的 name 与 scope=deployment，再用 mc stat 读回发布文件。只有下载到 Manager 或复制到 Worker 工作区，不算发布到资产中心。
2. 对每个 Worker 复用已发布的对应 Skill。仅对缺少分配或文件的 Worker，将已发布的 Skill 备好到 Manager 的 worker-skills 目录，用 worker-management 提供的 push-worker-skills.sh --worker <Worker 名称> --add-skill <技能名> 分发和登记。用 agt get workers <Worker 名称> 核对 skills，确认 \${AGENTTEAMS_STORAGE_PREFIX}/agents/<Worker 名称>/skills/<技能名>/SKILL.md 已落盘。已有正确分配和文件不重复推送。
3. 逐个报告每份 Skill 的资产发布与 Worker 分发结果；四份均通过读回才报告 Skill 部署完成。遇到权限、发布或分发失败，保留已完成的步骤，报告具体阻塞；续接时只补缺项，不覆盖无关同名资源。
GitHub 授权：
${request.githubMcp ? `Dashboard 已预配受管 GitHub MCP：${request.githubMcp}。小队创建后，对本队四个 Worker 分别运行 agt gateway mcps bind ${request.githubMcp} --worker <Worker 名称>，保留已有其他团队授权。等待同步，用 agt gateway mcps verify ${request.githubMcp} --worker <Worker 名称> 逐个读回。验证任务仓库可读再启动巡检。` : '本次未配置 GitHub MCP。请先部署小队，告知用户可回到团队页的「部署开发小队」为同一个小队配置 GitHub Token。'}
配置 GitHub 授权后，以实际网关和目标仓库读回结果为准。尚未配置或验证失败时，保留已部署的小队并报告待授权及原因。禁止读取、索取或在聊天中复制访问密钥。验证通过后再开始仓库巡检。
角色对应：${DEVELOPMENT_ROLES.map(role => `${request.name}-${role.id} → ${role.skillName}`).join('；')}。

在部署 ${request.name}-leader 时，用 agt apply -f 将仓库职责写入该 Worker 的 spec.agents，作为 Leader 的 AGENTS.md 内容。写明：“你负责跟进 https://github.com/${request.repository} 的 Issue 和相关 PR。每轮助手提醒都用已授权的 GitHub MCP 检查这个仓库的新 Issue 和重要 PR 变化。结合最近检查、已有任务和用户确认的优先级去重；对首次发现且未跟踪的新 Issue，给出标题、链接和判断依据，在助手会话询问用户是否跟踪。”职责在 MCP 待授权时也要保存。
续接部署时，先读回 Leader 的 agents 和工作区 AGENTS.md，保留已有自定义内容。只补齐同一仓库的职责，已有不同仓库职责时，保留原配置并报告冲突。通过 agt get workers ${request.name}-leader -o json 核对 agents，并读取对象存储中该 Leader 的工作区文件，核对 AGENTS.md 已落盘且包含同一仓库，再报告保存完成。
由 Leader 使用自己的身份调用 agt assistant business --team ${request.name} 读取团队共享业务上下文，并用 agt assistant remember-business --team ${request.name} --file <JSON> 保存负责仓库和已确认的 Issue 跟进重点。用读回结果中的 owner 和 revision 合并原有 summary，保存后读回确认。权限验证通过后，通过主动助手公共协议使用当前助手提醒周期。报告开关和周期的实际读回值，由用户在助手会话调整。
发现新 Issue 时由 Leader 发送带原始链接、标题和判断依据的待确认提示；没有新信息时提交 skipped 回执。未确认时不得创建 Task、派发开发或创建 PR。
只有授权用户明确确认某个 Issue 后，才为它创建一条稳定 ID 的主 Task；同一仓库和 Issue 复用该 Task，开发、评审和测试用执行子任务跟进，不再创建 Leader 或新团队。
确认后分析 Issue 和关联 PR；进入开发后，由开发 Worker 自测，并在获授权时通过 GitHub MCP 创建或更新同一 Draft PR，交接 URL 和完整 head SHA。Tester 独立验证该提交并在结束时复核远端 head；明确要求独立代码评审时安排在开发和测试之间。交付待审核 PR 时，你在初始任务图中规划五个执行节点：需求分析完成后，开发并创建草稿 PR、测试设计并行。独立测试依赖开发和测试设计两个节点。最后一个节点由同一开发 Worker 负责，依赖独立测试节点，将原草稿 PR 转为待审核（ready_for_review）。若原请求只要求草稿或本地交付，则省略最后一个节点。独立测试通过且被测 SHA 与 head 相同后，由开发直接通过 MCP 在原草稿 PR 标记待 Review，并回读状态及 head。开发将成功回执交给 Leader，Leader 结单并在原私聊返回链接，等用户确认合并；用户指定保留草稿时按原请求交付；返工更新原 PR 后重新测试。
部署请求不授权推送代码、创建 PR、合并或公开评论；具体 Issue 任务的发布授权另行核对。
请在本会话报告小队、角色、模型、Skill 资产、仓库绑定与提醒配置的实际结果。若官网角色清单、公共管理工具或主动助手接口不可用，请明确报告阻塞，不要假装已完成。`;
}

/** The Dashboard submits intent; the Manager owns provisioning and its receipts. */
export async function deployDevelopmentSquad(request: SquadDeploymentRequest): Promise<SquadDeploymentResult> {
  const invalidName = developmentSquadNameError(request.name);
  if (invalidName) throw new Error(invalidName);
  const repository = developmentSquadRepositorySlug(request.repository);
  if (!repository) throw new Error('填写 owner/repository，或粘贴 GitHub 仓库链接。');
  if (request.githubMcp && !/^[a-z][a-z0-9-]{0,39}$/.test(request.githubMcp)) throw new Error('GitHub MCP 名称无效。');
  if (request.model?.trim() && !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(request.model.trim())) throw new Error('请填写有效的模型名称。');
  const { homeserver, accessToken, isLoggedIn } = useMatrixStore.getState();
  if (!isLoggedIn || !homeserver || !accessToken) throw new Error('请先连接对话，再交给 Manager 部署。');
  const manager = (await agentteamsApi.listManagers()).find(item => item.name === 'default');
  if (!manager?.roomID || !manager.matrixUserID || manager.phase !== 'Running') throw new Error('默认 Manager 尚未就绪，请在助手页面检查状态。');
  const joined = await matrixApi.getJoinedRooms(homeserver, accessToken);
  if (!joined.joined_rooms.includes(manager.roomID)) throw new Error('当前账号尚未加入 Manager 会话，请先在助手页面连接。');
  const receipt = await matrixApi.sendMessage(homeserver, accessToken, manager.roomID, developmentSquadPrompt({ ...request, repository }), {
    mentions: { user_ids: [manager.matrixUserID] },
  });
  return { teamName: request.name, managerName: manager.name, roomId: manager.roomID, eventId: receipt.event_id };
}
