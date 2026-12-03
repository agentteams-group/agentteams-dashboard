import { $t } from '@/lib/i18n';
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
      return runtime || $t('lib.runtime-labels.runtimeLabel.1');
  }
}

const OPENCLAW: Record<string, string> = {
  get gateway() { return $t('lib.runtime-labels.OPENCLAW.1'); },
  get models() { return $t('lib.runtime-labels.OPENCLAW.2'); },
  agents: 'Agent',
  get tools() { return $t('lib.runtime-labels.OPENCLAW.3'); },
  get channels() { return $t('lib.runtime-labels.OPENCLAW.4'); },
  get messaging() { return $t('lib.runtime-labels.OPENCLAW.5'); },
  get voice() { return $t('lib.runtime-labels.OPENCLAW.6'); },
  get session() { return $t('lib.runtime-labels.OPENCLAW.7'); },
  get automation() { return $t('lib.runtime-labels.OPENCLAW.8'); },
  get 'skills-plugins'() { return $t('lib.runtime-labels.OPENCLAW.9'); },
  mcp: 'MCP',
  get browser() { return $t('lib.runtime-labels.OPENCLAW.10'); },
  get security() { return $t('lib.runtime-labels.OPENCLAW.11'); },
  get observability() { return $t('lib.runtime-labels.OPENCLAW.12'); },
  get ui() { return $t('lib.runtime-labels.OPENCLAW.13'); },
  get workspace() { return $t('lib.runtime-labels.OPENCLAW.14'); },
};

const HERMES: Record<string, string> = {
  get model() { return $t('lib.runtime-labels.HERMES.1'); },
  get providers() { return $t('lib.runtime-labels.HERMES.2'); },
  get fallback_providers() { return $t('lib.runtime-labels.HERMES.3'); },
  get fallback() { return $t('lib.runtime-labels.HERMES.4'); },
  get credential_pool_strategies() { return $t('lib.runtime-labels.HERMES.5'); },
  get toolsets() { return $t('lib.runtime-labels.HERMES.6'); },
  get database() { return $t('lib.runtime-labels.HERMES.7'); },
  get runtime() { return $t('lib.runtime-labels.HERMES.8'); },
  get session() { return $t('lib.runtime-labels.HERMES.9'); },
  get sessions() { return $t('lib.runtime-labels.HERMES.10'); },
  get attachments() { return $t('lib.runtime-labels.HERMES.11'); },
  agent: 'Agent',
  get terminal() { return $t('lib.runtime-labels.HERMES.12'); },
  web: 'Web',
  get browser() { return $t('lib.runtime-labels.HERMES.13'); },
  get worktrees() { return $t('lib.runtime-labels.HERMES.14'); },
  get checkpoints() { return $t('lib.runtime-labels.HERMES.15'); },
  get context() { return $t('lib.runtime-labels.HERMES.16'); },
  get memory() { return $t('lib.runtime-labels.HERMES.17'); },
  get compression() { return $t('lib.runtime-labels.HERMES.18'); },
  get prompt_caching() { return $t('lib.runtime-labels.HERMES.19'); },
  mcp: 'MCP',
  get mcp_servers() { return $t('lib.runtime-labels.HERMES.20'); },
  get tool_output() { return $t('lib.runtime-labels.HERMES.21'); },
  get tool_loop_guardrails() { return $t('lib.runtime-labels.HERMES.22'); },
  get tools() { return $t('lib.runtime-labels.HERMES.23'); },
  get skills() { return $t('lib.runtime-labels.HERMES.24'); },
  get plugins() { return $t('lib.runtime-labels.HERMES.25'); },
  get hooks() { return $t('lib.runtime-labels.HERMES.26'); },
  get approvals() { return $t('lib.runtime-labels.HERMES.27'); },
  get security() { return $t('lib.runtime-labels.HERMES.28'); },
  get auth() { return $t('lib.runtime-labels.HERMES.29'); },
  get vault() { return $t('lib.runtime-labels.HERMES.30'); },
  get secrets() { return $t('lib.runtime-labels.HERMES.31'); },
  get privacy() { return $t('lib.runtime-labels.HERMES.32'); },
  get telemetry() { return $t('lib.runtime-labels.HERMES.33'); },
  get monitoring() { return $t('lib.runtime-labels.HERMES.34'); },
  get logging() { return $t('lib.runtime-labels.HERMES.35'); },
  get network() { return $t('lib.runtime-labels.HERMES.36'); },
  get proxy() { return $t('lib.runtime-labels.HERMES.37'); },
  get gateway() { return $t('lib.runtime-labels.HERMES.38'); },
  get streaming() { return $t('lib.runtime-labels.HERMES.39'); },
  get model_catalog() { return $t('lib.runtime-labels.HERMES.40'); },
  get model_overrides() { return $t('lib.runtime-labels.HERMES.41'); },
  get auxiliary() { return $t('lib.runtime-labels.HERMES.42'); },
  get delegation() { return $t('lib.runtime-labels.HERMES.43'); },
  get goals() { return $t('lib.runtime-labels.HERMES.44'); },
  get loops() { return $t('lib.runtime-labels.HERMES.45'); },
  get timezone() { return $t('lib.runtime-labels.HERMES.46'); },
  slack: 'Slack',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  matrix: 'Matrix',
  get platforms() { return $t('lib.runtime-labels.HERMES.47'); },
  get display() { return $t('lib.runtime-labels.HERMES.48'); },
  get dashboard() { return $t('lib.runtime-labels.HERMES.49'); },
  get voice() { return $t('lib.runtime-labels.HERMES.50'); },
  get tts() { return $t('lib.runtime-labels.HERMES.51'); },
  get stt() { return $t('lib.runtime-labels.HERMES.52'); },
  get vision() { return $t('lib.runtime-labels.HERMES.53'); },
  get wake_word() { return $t('lib.runtime-labels.HERMES.54'); },
  get code_execution() { return $t('lib.runtime-labels.HERMES.55'); },
  get computer_use() { return $t('lib.runtime-labels.HERMES.56'); },
  get desktop() { return $t('lib.runtime-labels.HERMES.57'); },
  get local_runtime() { return $t('lib.runtime-labels.HERMES.58'); },
  get updates() { return $t('lib.runtime-labels.HERMES.59'); },
  get doctor() { return $t('lib.runtime-labels.HERMES.60'); },
  get cron() { return $t('lib.runtime-labels.HERMES.61'); },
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
  get llmRetry() { return $t('lib.runtime-labels.SUB_SECTION_LABELS.1'); },
  get llmRateLimiter() { return $t('lib.runtime-labels.SUB_SECTION_LABELS.2'); },
  get context() { return $t('lib.runtime-labels.SUB_SECTION_LABELS.3'); },
  get memory() { return $t('lib.runtime-labels.SUB_SECTION_LABELS.4'); },
  get embeddingModel() { return $t('lib.runtime-labels.SUB_SECTION_LABELS.5'); },
  get toolExecutionLevel() { return $t('lib.runtime-labels.SUB_SECTION_LABELS.6'); },
};
