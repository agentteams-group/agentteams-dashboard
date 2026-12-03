/**
 * Matrix 侧会话能力清单（方案 v3 B-6，治「功能为什么不在」这类困惑）。
 *
 * 与 `capability-probe.ts` 不是一回事：那份探测的是 AgentTeams **Controller** 的
 * 可选契约（循环写、项目写、v2 协议块），这一份说的是 **Matrix 会话能力**在
 * 本控制台与 homeserver 两边的支持情况。两者都遵循同一条口径（§7.4 降级可见）：
 * 缺什么要写清是谁缺的，不能留一个没有解释的死按钮。
 *
 * 每一项必须回答两个问题：本控制台实现到什么程度，以及没实现/不能用时到底是谁
 * 的限制。「服务端能力」和「本控制台能力」混标成「不支持」，会让运营者去翻
 * homeserver 配置，而真正缺的是这里的代码。
 *
 * 只有全文检索有实测数据：`/search` 关掉索引时返回错误码而不是空结果，检索路径
 * 拿得到确定答案，于是记下来（`recordSearchProbe`），弹层显示「已实测」而不是猜。
 * 其余四项在本仓里是代码事实，不需要探测，也不假装探测过。
 */

import type { StatusToken } from '@/lib/status-tokens';
import { $t } from '@/lib/i18n';

/** 一项能力的支持状态。`server-dependent` 只用于检索这种确实要看服务端的项。 */
export type MatrixCapabilityState = 'supported' | 'not-supported' | 'server-dependent';

export interface MatrixCapabilityRow {
  key: 'threads' | 'reactions' | 'search' | 'encryption' | 'push';
  label: string;
  state: MatrixCapabilityState;
  /** 一句话：能不能用、谁的限制。写给运营者看，不写协议代号以外的黑话。 */
  detail: string;
  /** 检索项的实测结论；其余项恒为 undefined（没有可探测的来源）。 */
  probe?: { unsupported: boolean; reason?: string; atText: string };
}

/** 状态 → 徽标 token 与文案（单轨：只走 status token，不引入新色值）。 */
export const MATRIX_CAPABILITY_PRESENTATION: Record<
  MatrixCapabilityState,
  { token: StatusToken; label: string }
> = {
  'supported': { token: 'done', get label() { return $t('lib.matrix-capabilities.MATRIX_CAPABILITY_PRESENTATION.1'); } },
  'not-supported': { token: 'blocked', get label() { return $t('lib.matrix-capabilities.MATRIX_CAPABILITY_PRESENTATION.2'); } },
  'server-dependent': { token: 'waiting', get label() { return $t('lib.matrix-capabilities.MATRIX_CAPABILITY_PRESENTATION.3'); } },
};

/**
 * 全文检索的实测结果。
 *
 * 记在模块级而不是 store：这是一次 HTTP 调用顺带得到的事实，没有第二个写入方，
 * 也不需要触发重渲染——弹层是用户主动打开时才读它。
 */
export interface SearchProbe {
  unsupported: boolean;
  /** 服务端 `error` 原文（如 Synapse 的 "Searching is not enabled"）。 */
  reason?: string;
  /** 探测时刻（epoch ms）。 */
  at: number;
}

let searchProbe: SearchProbe | null = null;

/** 检索路径每次拿到确定结果时调用（可用与不可用两种都记）。 */
export function recordSearchProbe(unsupported: boolean, reason?: string): void {
  searchProbe = { unsupported, ...(reason ? { reason } : {}), at: Date.now() };
}

export function getSearchProbe(): SearchProbe | null {
  return searchProbe;
}

/** 测试出口：清掉实测记录，让每个用例从「未探测」开始。 */
export function resetSearchProbeForTests(): void {
  searchProbe = null;
}

/** 探测时刻的短文案；交出去而不是在清单里拼死，方便测试与本地化。 */
export function probeTimeText(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return $t('lib.matrix-capabilities.probeTimeText.1');
  if (seconds < 3600) return $t('lib.matrix-capabilities.probeTimeText.2', Math.floor(seconds / 60));
  if (seconds < 86_400) return $t('lib.matrix-capabilities.probeTimeText.3', Math.floor(seconds / 3600));
  return $t('lib.matrix-capabilities.probeTimeText.4', Math.floor(seconds / 86_400));
}

const SEARCH_UNAVAILABLE_DETAIL =
  $t('lib.matrix-capabilities.SEARCH_UNAVAILABLE_DETAIL.1');

/**
 * 能力清单。四项的依据是代码事实，改动这些实现时要同步这里：
 * - threads：`sections/chat/structures/ThreadPanel.tsx` 与发送侧 `rel_type: 'm.thread'`。
 * - reactions：全仓无 `m.reaction`（既不发也不渲染），所以是「本控制台不支持」，
 *   不能推给 homeserver。
 * - encryption：面是手写 REST 代理，无 olm/megolm，不解密（决断见方案 v3 B-5）。
 * - push：无 pusher 注册、无 push gateway，实时性来自 /sync 长连接。
 */
export function listMatrixCapabilities(now: number = Date.now()): MatrixCapabilityRow[] {
  const probe = getSearchProbe();
  const searchRow: MatrixCapabilityRow = {
    key: 'search',
    label: $t('lib.matrix-capabilities.listMatrixCapabilities.1'),
    state: probe ? (probe.unsupported ? 'not-supported' : 'supported') : 'server-dependent',
    detail: probe
      ? probe.unsupported
        ? $t('lib.matrix-capabilities.listMatrixCapabilities.2', probe.reason ? `——${probe.reason}` : '')
        : $t('lib.matrix-capabilities.listMatrixCapabilities.3')
      : SEARCH_UNAVAILABLE_DETAIL,
    ...(probe ? { probe: { unsupported: probe.unsupported, ...(probe.reason ? { reason: probe.reason } : {}), atText: probeTimeText(probe.at, now) } } : {}),
  };

  return [
    {
      key: 'threads',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.4'),
      state: 'supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.5'),
    },
    {
      key: 'reactions',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.6'),
      state: 'not-supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.7'),
    },
    searchRow,
    {
      key: 'encryption',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.8'),
      state: 'not-supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.9'),
    },
    {
      key: 'push',
      label: $t('lib.matrix-capabilities.listMatrixCapabilities.10'),
      state: 'not-supported',
      detail:
        $t('lib.matrix-capabilities.listMatrixCapabilities.11'),
    },
  ];
}
