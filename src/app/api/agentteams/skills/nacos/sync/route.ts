import { NextRequest, NextResponse } from 'next/server';
import { getNacosConfig, setNacosConfig } from '@/lib/skill-center-config';
import { syncNacosSkills } from '@/lib/skill-center-storage';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

export async function POST(request: NextRequest) {
  const denied = await enforceLevelOnlyRbac(request, 'update', 'skill.nacos', 'sync');
  if (denied) return denied;
  const config = await getNacosConfig();
  if (!config) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.sync.route.POST.1') }, { status: 400 });
  }

  if (!config.registryUrl) {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.sync.route.POST.2') }, { status: 400 });
  }

  try {
    const { nacosSkills, updatedConfig } = await syncNacosSkills(config);
    await setNacosConfig(updatedConfig);

    return NextResponse.json({
      success: true,
      synced: nacosSkills.length,
      totalNacos: config.lastSyncAt ? nacosSkills.length : 0,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : $t('app.api.agentteams.skills.nacos.sync.route.POST.3');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
