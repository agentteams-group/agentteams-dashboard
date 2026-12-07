'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import { apiUrl } from '@/lib/api-base';
import { probeHarnessModel } from '@/lib/probe-harness-model';
import { InfoTip } from '@/components/dashboard/info-tip';

export function WorkerGatewayProbe({ workerName }: { workerName: string }) {
  const { t: translate } = useDashboardLocale();
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  async function verify(kind: 'model' | 'mcp') {
    setPending(true);
    setResults([]);
    try {
      // Always reload persisted spec: unsaved form values must not be reported
      // as verified, and a renamed worker may have a different consumer name.
      const saved = await agentteamsApi.getWorker(workerName);
      if (kind === 'model') {
        const label = saved.model || tr('模型');
        const result = await probeHarnessModel('workers', workerName, (message) => setResults([`${label}：${message}`]));
        setResults([`${label}：${result.success ? tr('验证通过') : tr('未通过')} · ${result.message}`]);
        return;
      }
      const targets = (saved.mcpServers || []).map((server) => server.name);
      if (!targets.length) { setResults([tr('尚未保存 MCP 配置。')]); return; }
      for (const server of targets) {
        const response = await fetch(apiUrl(`/api/agentteams/workers/${encodeURIComponent(workerName)}/gateway-probe`), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, server }),
        });
        const body = await response.json().catch(() => null);
        const message = response.status === 404 || response.status === 405
          ? tr('Controller 暂不支持此验证，请升级后重试。')
          : body?.message || body?.error || `HTTP ${response.status}`;
        setResults((previous) => [...previous, `${server || saved.model || tr('模型')}：${response.ok && body?.success ? tr('验证通过') : tr('未通过')} · ${message}`]);
      }
    } catch { setResults([tr('验证请求失败，请检查连接与权限。')]); }
    finally { setPending(false); }
  }
  return <div className="space-y-2 rounded border p-3 text-xs">
    <div className="flex items-center gap-1">
      <p className="font-medium">{translate('已保存配置的网关验证')}</p>
      <InfoTip label={translate('网关验证说明')}>
        <span className="block">{translate('验证使用该 Worker 的 Consumer 身份，不使用上游 API Key。请先保存修改；表单中尚未保存的模型与 MCP 不参与验证。')}</span>
        <span className="mt-1 block">{translate('模型验证由 Harness 按实际模型配置执行，页面会等待本次探测结果，可能产生少量推理费用；MCP 验证由 Controller 初始化并读取工具列表，不执行工具。')}</span>
        <span className="mt-1 block">{translate('未授权时，请管理员在「模型管理 → Consumers」检查 AI 路由绑定范围；MCP 需通过 Manager 或 Higress 授权。这里不会自动扩大权限。')}</span>
        <span className="mt-1 block">{translate('验证成功表示当前 Consumer 能完成该探测，不代表业务链路端到端可用。')}</span>
      </InfoTip>
    </div>
    <div className="flex gap-2"><Button type="button" variant="outline" disabled={pending} onClick={() => void verify('model')}>{translate('验证已保存模型')}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => void verify('mcp')}>{translate('验证已保存 MCP')}</Button></div>
    <div role="status">{pending && <p>{translate('正在验证…')}</p>}{results.map((result, index) => <p key={index} className="break-words">{result}</p>)}</div>
  </div>;
}
