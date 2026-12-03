import { NextRequest, NextResponse } from 'next/server';
import { getControllerUrl, proxyToAgentTeams } from '../../../../proxy-helper';
import { $t } from '@/lib/i18n';

// Coding run record detail (#146 gap 2, read-only): GET passes through upstream
// `GET /api/v1/coding-runs/{taskID}/runs/{run}`. By default passes the raw run log through as `text/plain` bytes
// (run-YYYYMMDD-HHMMSS.log); `?format=json` returns the structured envelope
// {meta, input, output} (upstream v2 @ agentscope-ai/AgentTeams#1381). taskID and
// run filename are validated locally (path traversal prevention); the `team` (team prefix restriction) and `format` query params
// are forwarded as is, others dropped. Read-only, no audit.

// Aligned with upstream isSafeTaskID: first char alphanumeric, the rest alphanumeric / `.` / `_` / `-`.
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const RUN_FILE = /^run-\d{8}-\d{6}\.log$/;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ taskID: string; run: string }> },
) {
  const { taskID, run } = await params;
  if (taskID.length > 128 || !TASK_ID.test(taskID)) {
    return NextResponse.json({ error: $t('app.api.agentteams.coding-runs.taskID.runs.run.route.GET.1') }, { status: 400 });
  }
  if (!RUN_FILE.test(run)) {
    return NextResponse.json({ error: $t('app.api.agentteams.coding-runs.taskID.runs.run.route.GET.2') }, { status: 400 });
  }
  const controllerUrl = getControllerUrl(request);
  const team = request.nextUrl.searchParams.get('team');
  const format = request.nextUrl.searchParams.get('format');
  const query = new URLSearchParams();
  if (team) query.set('team', team);
  if (format) query.set('format', format);
  const search = query.size > 0 ? `?${query.toString()}` : '';
  const path = `/api/v1/coding-runs/${encodeURIComponent(taskID)}/runs/${encodeURIComponent(run)}${search}`;
  return proxyToAgentTeams(request, controllerUrl, path, {
    forwardBody: false,
    method: 'GET',
  });
}
