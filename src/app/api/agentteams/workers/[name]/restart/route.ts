import { NextRequest, NextResponse } from 'next/server';
import { isValidNameSegment } from '@/lib/skill-package';
import { restartWorkerForSkillReload } from '@/lib/worker-restart';
import { enforceServerSideRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!isValidNameSegment(name)) {
    return NextResponse.json({ error: $t('app.api.agentteams.workers.name.restart.route.POST.1') }, { status: 400 });
  }

  const denied = await enforceServerSideRbac(request, 'wake', 'worker', name);
  if (denied) return denied;

  const restart = await restartWorkerForSkillReload(name, undefined, request);
  if (!restart.ok) {
    return NextResponse.json(
      {
        error: restart.error ?? $t('app.api.agentteams.workers.name.restart.route.POST.2'),
        phase: restart.phase ?? null,
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    success: true,
    note: $t('app.api.agentteams.workers.name.restart.route.POST.3'),
    phase: restart.phase ?? null,
  });
}
