import { NextRequest, NextResponse } from 'next/server';
import {
  getNacosConfig,
  setNacosConfig,
  maskNacosConfig,
  isNacosPasswordMask,
} from '@/lib/skill-center-config';
import type { NacosConfig } from '@/lib/skill-center-config';
import { enforceLevelOnlyRbac } from '@/lib/server-auth';
import { $t } from '@/lib/i18n';

function isValidNacosUrl(url: string): boolean {
  return /^nacos:\/\/[a-zA-Z0-9._-]+(:[0-9]+)?\/[a-zA-Z0-9._-]+$/.test(url);
}

export async function GET(request: NextRequest) {
  const denied = await enforceLevelOnlyRbac(request, 'view', 'skill.nacos.config', 'config');
  if (denied) return denied;
  try {
    const config = await getNacosConfig();
    // 密码不出服务端：响应中只回掩码占位符。
    return NextResponse.json({ config: maskNacosConfig(config) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const denied = await enforceLevelOnlyRbac(request, 'update', 'skill.nacos.config', 'config');
  if (denied) return denied;
  let body: { registryUrl?: string; namespace?: string; alias?: string; protocol?: 'http' | 'https'; apiPrefix?: string; mode?: 'services' | 'skills'; username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: $t('app.api.agentteams.skills.nacos.config.route.PUT.1') }, { status: 400 });
  }

  const { registryUrl, namespace, alias, protocol, apiPrefix, mode, username, password } = body;

  if (!registryUrl || !isValidNacosUrl(registryUrl)) {
    return NextResponse.json(
      { error: $t('app.api.agentteams.skills.nacos.config.route.PUT.2') },
      { status: 400 }
    );
  }

  try {
    // 客户端传回掩码占位符表示"保留已存密码"，从存储回填真实值。
    let effectivePassword = password || undefined;
    if (isNacosPasswordMask(effectivePassword)) {
      const saved = await getNacosConfig();
      effectivePassword = saved?.password;
    }

    const newConfig: NacosConfig = {
      registryUrl,
      namespace: namespace || 'public',
      alias: alias || undefined,
      protocol: protocol || 'http',
      apiPrefix: apiPrefix || '/nacos',
      mode: mode || 'services',
      username: username || undefined,
      password: effectivePassword,
      lastSyncAt: undefined,
      lastSyncStatus: undefined,
      lastSyncError: undefined,
    };

    await setNacosConfig(newConfig);

    // 密码不出服务端：响应中只回掩码占位符。
    return NextResponse.json({ success: true, config: maskNacosConfig(newConfig) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
