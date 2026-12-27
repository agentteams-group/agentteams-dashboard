// Runtime metadata: per-runtime icon, badge colors and one-line capability note.
// Shared by the Worker card (feature strip), the RuntimeBadge and the Chat
// corner badges so the same runtime looks identical everywhere.

import type { WorkerRuntime } from '@/lib/agentteams-api';

export interface RuntimeMeta {
  /** Product logo, bundled locally; provenance is in public/runtime-logos/README.md. */
  logo: string;
  /** Runtime family with support for model-driven autonomous checks. */
  supportsAutonomousHeartbeat?: boolean;
  /** One-line capability note shown in tooltips and the card feature strip. */
  description: string;
}

export const RUNTIME_META: Record<WorkerRuntime, RuntimeMeta> = {
  'qwenpaw-chatgpt': { logo: '/runtime-logos/qwenpaw.svg', description: '使用个人 ChatGPT 套餐运行 QwenPaw' },
  'deepseek-harness-chatgpt': { logo: '/runtime-logos/deepseek-harness.svg', description: '使用个人 ChatGPT 套餐运行 DeepSeek Harness' },
  'qoder-subscription': { logo: '/runtime-logos/qoder.svg', description: '使用个人 Qoder 订阅运行 Qoder' },
  'codex-chatgpt': {
    logo: '/runtime-logos/codex.svg',
    description: '通过 ChatGPT 账号使用 Codex 订阅额度',
  },
  antigravity: {
    logo: '/runtime-logos/antigravity.svg',
    description: '通过个人 Google 账号使用 Antigravity 原生模型',
  },
  claudecode: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/claudecode.svg',
    description: 'Claude Code Harness，支持原生工具、会话与审批',
  },
  codex: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/codex.svg',
    description: 'Codex Harness，支持 Matrix 任务消息与运行时审批回执',
  },
  openclaw: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/openclaw.svg',
    description: '兼容运行时，资源占用较大，不推荐新建',
  },
  copaw: {
    logo: '/runtime-logos/copaw.png',
    description: '已停止新建，请升级到 QwenPaw',
  },
  hermes: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/hermes.svg',
    description: '原生 chat 适配，依赖上游 streaming',
  },
  openhuman: {
    logo: '/runtime-logos/openhuman.svg',
    description: '基础兜底渲染，通用 Matrix 协议',
  },
  qwenpaw: {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/qwenpaw.svg',
    description: '完整流式协议，思考以 Thinking: 前缀识别',
  },
  'deepseek-harness': {
    supportsAutonomousHeartbeat: true,
    logo: '/runtime-logos/deepseek-harness.svg',
    description: 'DeepSeek 工具调用 Harness，思考与工具以结构化流呈现',
  },
};

/** Look up runtime metadata; returns null for unknown / empty runtime strings. */
export function getRuntimeMeta(runtime: string | null | undefined): RuntimeMeta | null {
  if (!runtime) return null;
  return RUNTIME_META[runtime as WorkerRuntime] ?? null;
}
