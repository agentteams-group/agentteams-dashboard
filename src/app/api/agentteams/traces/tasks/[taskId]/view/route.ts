import { NextRequest, NextResponse } from 'next/server';
import { readServerIdentity } from '@/lib/server-auth';
import { observabilityController } from '@/lib/observability-controller';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, context: { params: Promise<{ taskId: string }> }) {
  if (!readServerIdentity(request)) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  const { taskId } = await context.params;
  const query = new URLSearchParams();
  for (const key of ['team', 'view', 'as_of', 'agent', 'page', 'trace_page', 'infrastructure', 'trace_id', 'span_id']) {
    const value = request.nextUrl.searchParams.get(key);
    if (value) query.set(key, value);
  }
  return observabilityController(request, `/api/v1/tasks/${encodeURIComponent(taskId)}/trace-view?${query}`, 'GET', undefined, 90000);
}
