import { tr } from '@/lib/tr';
// Runtime / face display names (Chinese dictionary).
//
// The surfaces ship English ids and labels; this table is our own naming
// dictionary for the faces users actually see (same table the workbench plugin
// uses). Unknown faces fall back to the upstream label, then the raw id —
// technical threshold faces intentionally stay in English.

export function runtimeLabel(runtime: string | null | undefined): string {
  switch ((runtime || '').toLowerCase()) {
    case 'claudecode':
      return 'Claude Code';
    case 'codex':
      return 'Codex';
    case 'qwenpaw':
      return 'QwenPaw';
    case 'openclaw':
      return 'OpenClaw';
    case 'hermes':
      return 'Hermes';
    case 'deepseek-harness':
      return 'DeepSeek Harness';
    case 'copaw':
      return 'CoPaw';
    case 'openhuman':
      return 'OpenHuman';
    default:
      return runtime || tr('未知运行时');
  }
}

const OPENCLAW: Record<string, string> = {
  get gateway() { return tr('网关'); },
  get models() { return tr('模型'); },
  agents: 'Agent',
  get tools() { return tr('工具'); },
  get channels() { return tr('频道'); },
  get messaging() { return tr('消息'); },
  get voice() { return tr('语音'); },
  get session() { return tr('会话'); },
  get automation() { return tr('自动化'); },
  get 'skills-plugins'() { return tr('技能与插件'); },
  mcp: 'MCP',
  get browser() { return tr('浏览器'); },
  get security() { return tr('安全'); },
  get observability() { return tr('可观测'); },
  get ui() { return tr('界面'); },
  get workspace() { return tr('工作区'); },
};

const HERMES: Record<string, string> = {
  get model() { return tr('模型'); },
  get providers() { return tr('提供方'); },
  get fallback_providers() { return tr('备用提供方'); },
  get fallback() { return tr('回退策略'); },
  get credential_pool_strategies() { return tr('凭据池策略'); },
  get toolsets() { return tr('工具集'); },
  get database() { return tr('数据库'); },
  get runtime() { return tr('运行时'); },
  get session() { return tr('会话'); },
  get sessions() { return tr('会话'); },
  get attachments() { return tr('附件'); },
  agent: 'Agent',
  get terminal() { return tr('终端'); },
  web: 'Web',
  get browser() { return tr('浏览器'); },
  get worktrees() { return tr('工作树'); },
  get checkpoints() { return tr('检查点'); },
  get context() { return tr('上下文'); },
  get memory() { return tr('记忆'); },
  get compression() { return tr('压缩'); },
  prompt_caching: '提示缓存',
  mcp: 'MCP',
  get mcp_servers() { return tr('MCP 服务'); },
  get tool_output() { return tr('工具输出'); },
  get tool_loop_guardrails() { return tr('工具循环护栏'); },
  get tools() { return tr('工具'); },
  get skills() { return tr('技能'); },
  get plugins() { return tr('插件'); },
  get hooks() { return tr('钩子'); },
  get approvals() { return tr('审批'); },
  get security() { return tr('安全'); },
  get auth() { return tr('认证'); },
  get vault() { return tr('密钥库'); },
  get secrets() { return tr('密钥'); },
  get privacy() { return tr('隐私'); },
  get telemetry() { return tr('遥测'); },
  get monitoring() { return tr('监控'); },
  get logging() { return tr('日志'); },
  get network() { return tr('网络'); },
  get proxy() { return tr('代理'); },
  get gateway() { return tr('网关'); },
  get streaming() { return tr('流式'); },
  get model_catalog() { return tr('模型目录'); },
  get model_overrides() { return tr('模型覆盖'); },
  get auxiliary() { return tr('辅助模型'); },
  get delegation() { return tr('委派'); },
  get goals() { return tr('目标'); },
  get loops() { return tr('循环'); },
  get timezone() { return tr('时区'); },
  slack: 'Slack',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  matrix: 'Matrix',
  get platforms() { return tr('平台'); },
  get display() { return tr('显示'); },
  get dashboard() { return tr('仪表盘'); },
  get voice() { return tr('语音'); },
  get tts() { return tr('语音合成'); },
  get stt() { return tr('语音识别'); },
  get vision() { return tr('视觉'); },
  get wake_word() { return tr('唤醒词'); },
  get code_execution() { return tr('代码执行'); },
  get computer_use() { return tr('电脑操作'); },
  get desktop() { return tr('桌面'); },
  get local_runtime() { return tr('本地运行时'); },
  get updates() { return tr('更新'); },
  get doctor() { return tr('诊断'); },
  get cron() { return tr('定时任务'); },
};

const BY_RUNTIME: Record<string, Record<string, string>> = {
  openclaw: OPENCLAW,
  hermes: HERMES,
};

export function faceLabel(runtime: string, faceId: string, fallback?: string): string {
  const table = BY_RUNTIME[(runtime || '').toLowerCase()] ?? {};
  return table[faceId] ?? (fallback && fallback.trim() ? fallback : faceId);
}

export function fieldLabel(key: string, fallback?: string): string {
  if (fallback && fallback.trim()) return fallback;
  const tail = key.split('.').pop() ?? key;
  return tail.replace(/[_-]+/g, ' ');
}

export const SUB_SECTION_LABELS: Record<string, string> = {
  reactAgent: 'React Agent',
  agentLoop: 'Agent Loop',
  get llmRetry() { return tr('LLM 重试'); },
  get llmRateLimiter() { return tr('LLM 限流'); },
  get context() { return tr('上下文'); },
  get memory() { return tr('记忆'); },
  get embeddingModel() { return tr('嵌入模型'); },
  get toolExecutionLevel() { return tr('工具执行级别'); },
};
