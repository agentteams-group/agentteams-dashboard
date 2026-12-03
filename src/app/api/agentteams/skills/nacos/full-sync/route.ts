import { NextRequest, NextResponse } from 'next/server';
import { nacosSyncEngine } from '@/lib/nacos-sync-engine';
import { getNacosConfig } from '@/lib/skill-center-config';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const denied = await enforceLevelOnlyRbac(request, 'update', 'skill.nacos', 'full-sync');
  if (denied) return denied;
  try {
    const config = await getNacosConfig();
    if (!config) {
      return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.full-sync.route.POST.1') }, { status: 400 });
    }

    const result = await nacosSyncEngine.fullSync();

    return NextResponse.json({
      success: true,
      downloaded: result.downloaded,
      skipped: result.skipped,
      failed: result.failed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.nacos.full-sync.route.POST.2');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
