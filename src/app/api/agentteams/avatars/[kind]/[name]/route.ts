import { after, NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { assistantPoses } from '@/lib/assistant-poses';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { serverHomeserverCandidates } from '@/lib/static-identity';
import { readServerIdentity } from '@/lib/server-auth';
import { AVATAR_IMAGE_TYPES, AVATAR_MOTION_HEADER, MAX_AVATAR_BYTES, type AvatarKind } from '@/lib/avatars';
import { readAvatar, readAvatarCatalog, readAvatarMotion, readAvatarPreset, writeAvatar } from '@/lib/avatar-storage';
import { avatarMotionEnabled, generateTeamAssistantAvatarMotion } from '@/lib/avatar-motion';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

type Params = { params: Promise<{ kind: string; name: string }> };

function validTarget(kind: string, name: string): kind is AvatarKind {
  return (kind === 'human' || kind === 'agent') && name.length > 0 && name.length <= 255;
}

export async function GET(request: NextRequest, { params }: Params) {
  if (!readServerIdentity(request)) return new NextResponse(null, { status: 401 });
  const { kind, name } = await params;
  if (!validTarget(kind, name)) return new NextResponse(null, { status: 404 });
  const source = await readAvatar(kind, name);
  if (kind === 'agent' && request.nextUrl.searchParams.get('motion') === 'poses-v2') {
    const legacy = avatarMotionEnabled() ? await readAvatarMotion(name, source).catch(() => null) : null;
    const poses = await assistantPoses(source,legacy).catch(() => null);
    if (poses) return new NextResponse(new Uint8Array(poses), { headers: {
      'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=60',
      'Vary': 'Cookie, Authorization', [AVATAR_MOTION_HEADER]: 'poses-v2',
    } });
  }
  const motion = kind === 'agent' && avatarMotionEnabled() && request.nextUrl.searchParams.get('motion') === '1'
    ? await readAvatarMotion(name, source).catch(() => null)
    : null;
  const image = motion?.length ? motion : source;
  const contentType = image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP'
    ? 'image/webp' : 'image/png';
  return new NextResponse(new Uint8Array(image), {
    headers: {
      'Content-Type': contentType, 'Cache-Control': 'private, max-age=60',
      'Vary': 'Cookie, Authorization', 'X-Content-Type-Options': 'nosniff',
      ...(motion !== null ? { [AVATAR_MOTION_HEADER]: motion.length ? 'ready' : 'static' } : {}),
    },
  });
}

// Matrix emits m.room.member updates when the user changes their profile.
// Verify the chat account against the deployment server before sending any image.
async function syncProfile(name: string, token: string, image: Buffer): Promise<boolean> {
  try {
    const server = serverHomeserverCandidates()[0];
    if (!server) return false;
    const root = server.replace(/\/$/, '') + '/_matrix';
    const headers = { Authorization: 'Bearer ' + token };
    const options = { headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) } as const;
    const who = await fetch(root + '/client/v3/account/whoami', options);
    if (!who.ok) return false;
    const { user_id } = await who.json();
    if (typeof user_id !== 'string' || !user_id.startsWith('@' + name + ':')) return false;
    const upload = await fetch(root + '/media/v3/upload', {
      ...options, method: 'POST', body: new Uint8Array(image),
      headers: { ...headers, 'Content-Type': image.toString('ascii', 0, 4) === 'RIFF' ? 'image/webp' : 'image/png' },
    });
    if (!upload.ok) return false;
    const { content_uri } = await upload.json();
    if (typeof content_uri !== 'string' || !content_uri.startsWith('mxc://')) return false;
    const saved = await fetch(root + '/client/v3/profile/' + encodeURIComponent(user_id) + '/avatar_url', {
      ...options, method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatar_url: content_uri }),
    });
    return saved.ok;
  } catch {
    return false;
  }
}

export async function PUT(request: NextRequest, { params }: Params) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  const { kind, name } = await params;
  if (!validTarget(kind, name)) return new NextResponse(null, { status: 404 });
  if (kind === 'human' ? identity.name !== name : identity.level < 3) {
    return NextResponse.json({ error: '没有权限修改此头像' }, { status: 403 });
  }
  let workerResponse: Response | undefined;
  if (kind === 'agent') {
    workerResponse = await proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/workers/${encodeURIComponent(name)}`, { method: 'GET', forwardBody: false });
    if (!workerResponse.ok) return workerResponse;
  }

  const contentType = request.headers.get('content-type') || '';
  const isPreset = contentType === 'application/json';
  const limit = isPreset ? 256 : MAX_AVATAR_BYTES;
  const reader = request.body?.getReader();
  if (!reader || (!isPreset && !AVATAR_IMAGE_TYPES.includes(contentType))) {
    return NextResponse.json({ error: '请选择预设头像，或上传 PNG、JPEG、WebP、GIF 图片' }, { status: 400 });
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return NextResponse.json({ error: '图片不能超过 2 MB' }, { status: 413 });
    }
    chunks.push(value);
  }

  const data = Buffer.concat(chunks);
  let image: Buffer;
  let makeMotion = false;
  try {
    if (isPreset) {
      const { preset } = JSON.parse(data.toString('utf8'));
      const { presets } = await readAvatarCatalog(kind);
      if (!presets.some(entry => entry.id === preset)) throw new Error('Invalid preset');
      image = await readAvatarPreset(preset);
    } else {
      const source = sharp(data, { animated: true, limitInputPixels: 16_000_000 });
      const { format, pages = 1, width, height, pageHeight, delay, loop } = await source.metadata();
      if (!format || !AVATAR_IMAGE_TYPES.includes(`image/${format}`)) throw new Error('Invalid image');
      if (pages > 1) {
        if (pages > 120 || width * (pageHeight ?? height) * pages > 16_000_000) {
          return NextResponse.json({ error: '动图帧数或尺寸过大，请选择较短或较小的动图' }, { status: 400 });
        }
        image = await source.resize(192, 192, { fit: 'cover', withoutEnlargement: true })
          .webp({ delay, loop, quality: 82 }).toBuffer();
      } else {
        image = await source.rotate().resize(192, 192, { fit: 'cover' }).png().toBuffer();
        makeMotion = !!workerResponse && avatarMotionEnabled();
      }
    }
  } catch {
    return NextResponse.json({ error: '无法读取所选头像，请换一张图片' }, { status: 400 });
  }
  await writeAvatar(kind, name, image);
  if (makeMotion && workerResponse) {
    const worker = workerResponse;
    after(() => generateTeamAssistantAvatarMotion(name, image, worker));
    return new NextResponse(null, { status: 204, headers: { [AVATAR_MOTION_HEADER]: 'pending' } });
  }
  if (kind === 'human') {
    const session = getSessionFromRequest(request);
    const token = session?.credential.kind === 'matrix' ? session.credential.token
      : session?.credential.kind === 'sa' ? /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
      : undefined;
    if (token && (session?.user !== name || !await syncProfile(name, token, image))) {
      return NextResponse.json({ matrixSynced: false });
    }
  }
  return new NextResponse(null, { status: 204 });
}
