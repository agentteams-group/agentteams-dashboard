import { apiUrl } from '@/lib/api-base';
import { $t } from '@/lib/i18n';

const reasons: Record<string, string> = {
  get ok() { return $t('lib.probe-harness-model.reasons.1'); },
  get authentication() { return $t('lib.probe-harness-model.reasons.2'); },
  get billing_or_quota() { return $t('lib.probe-harness-model.reasons.3'); },
  get rate_limit_or_quota() { return $t('lib.probe-harness-model.reasons.4'); },
  get model_or_endpoint() { return $t('lib.probe-harness-model.reasons.5'); },
  get upstream_unavailable() { return $t('lib.probe-harness-model.reasons.6'); },
  get configuration() { return $t('lib.probe-harness-model.reasons.7'); },
  get unsupported() { return $t('lib.probe-harness-model.reasons.8'); },
  get disabled() { return $t('lib.probe-harness-model.reasons.9'); },
  get timeout() { return $t('lib.probe-harness-model.reasons.10'); },
  get network() { return $t('lib.probe-harness-model.reasons.11'); },
};

type Result = { success: boolean; message: string; reason?: string };

function failure(response: Response, body: { message?: string; error?: string } | null): Result {
  return { success: false, message: response.status === 404 || response.status === 405
    ? $t('lib.probe-harness-model.failure.1')
    : body?.message || body?.error || $t('lib.probe-harness-model.failure.2', response.status) };
}

// Queue once. Only a result acknowledging this request can complete the check.
export async function probeHarnessModel(
  kind: 'workers' | 'managers',
  name: string,
  onProgress?: (_message: string) => void,
): Promise<Result> {
  const member = `/api/agentteams/${kind}/${encodeURIComponent(name)}`;
  const response = await fetch(apiUrl(`${member}/gateway-probe`), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    // Legacy Controllers can spend 20 seconds executing the model request.
    body: JSON.stringify({ kind: 'model' }), signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => null);
  // Older Controllers return a synchronous result; do not start a second probe.
  if (response.status !== 202) return response.ok && body?.success === true
    ? { success: true, message: body.message || $t('lib.probe-harness-model.probeHarnessModel.1') } : failure(response, body);
  const expires = Date.parse(body?.expires_at);
  if (body?.status !== 'pending' || body?.queued !== true || !/^[a-f0-9]{32}$/.test(body?.request_id || '') || !Number.isFinite(expires)) {
    return { success: false, message: $t('lib.probe-harness-model.probeHarnessModel.2') };
  }
  const deadline = Math.min(expires, Date.now() + 120_000);
  onProgress?.($t('lib.probe-harness-model.probeHarnessModel.3'));
  while (Date.now() < deadline) {
    const health = await fetch(apiUrl(`${member}/health`), {
      cache: 'no-store', signal: AbortSignal.timeout(Math.max(1, Math.min(15_000, deadline - Date.now()))),
    });
    const report = await health.json().catch(() => null);
    if (!health.ok) return failure(health, report);
    if (report?.version === 1 && report?.request_id === body.request_id) {
      return { success: report.status === 'ok' && report.reason === 'ok',
        message: reasons[report.reason] || $t('lib.probe-harness-model.probeHarnessModel.4'), reason: report.reason };
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(5000, deadline - Date.now()))));
  }
  return { success: false, message: reasons.timeout, reason: 'timeout' };
}
