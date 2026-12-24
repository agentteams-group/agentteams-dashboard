import { resourceBearer } from '@/lib/mobile-resources';
import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { getSessionFromRequest } from '@/lib/dashboard-session';
import { serverHomeserverCandidates } from '@/lib/static-identity';
import { readServerIdentity } from '@/lib/server-auth';
import { AVATAR_IMAGE_TYPES, AVATAR_MOTION_HEADER, MAX_AVATAR_BYTES, type AvatarKind } from '@/lib/avatars';
import { deleteAvatar, readAvatar, readAvatarCatalog, readAvatarPreset, writeAvatar } from '@/lib/avatar-storage';
import { getControllerUrl, proxyToAgentTeams } from '../../../proxy-helper';

type Params = { params: Promise<{ kind: string; name: string }> };

function validTarget(kind: string, name: string): kind is AvatarKind {
  return (kind === 'human' || kind === 'agent' || kind === 'team') && name.length > 0 && name.length <= 255 && !/[\/\\]/.test(name) && name !== "." && name !== "..";
}

export async function GET(request: NextRequest, { params }: Params) {
  if (!readServerIdentity(request)) return new NextResponse(null, { status: 401 });
  const { kind, name } = await params;
  if (!validTarget(kind, name)) return new NextResponse(null, { status: 404 });
  if (kind === 'agent' && request.nextUrl.searchParams.get('motion') === 'poses-v2') {
    return proxyToAgentTeams(request, getControllerUrl(request),
      `/api/v1/avatars/agent/${encodeURIComponent(name)}?motion=poses-v2`, {
        method: 'GET', forwardBody: false, stream: true,
        passthroughHeaders: [AVATAR_MOTION_HEADER,'x-content-type-options'],
      });
  }
  // Team avatars: the Controller owns the shared image (shared OSS). An unset
  // team avatar has no local fallback → the controller's 404 is passed through
  // and the UI falls back to the Leader avatar / team icon.
  if (kind === 'team') {
    const shared = await proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/teams/${encodeURIComponent(name)}/avatar`, { method: 'GET', forwardBody: false });
    if (!shared.ok) return shared;
    return new NextResponse(await shared.arrayBuffer(), {
      headers: {
        'Content-Type': shared.headers.get('content-type') || 'image/png',
        'Cache-Control': 'private, max-age=60',
        'Vary': 'Cookie, Authorization',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  // Worker avatars: the Controller owns the shared image (shared OSS + Matrix
  // profile mirror). Fall back to the local file when it is unset / out of scope.
  if (kind === 'agent') {
    const shared = await proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/workers/${encodeURIComponent(name)}/avatar`, { method: 'GET', forwardBody: false });
    if (shared.ok) {
      return new NextResponse(await shared.arrayBuffer(), {
        headers: {
          'Content-Type': shared.headers.get('content-type') || 'image/png',
          'Cache-Control': 'private, max-age=60',
          'Vary': 'Cookie, Authorization',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  }
  const image = await readAvatar(kind, name);
  const contentType = image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP'
    ? 'image/webp' : 'image/png';
  return new NextResponse(new Uint8Array(image), {
    headers: {
      'Content-Type': contentType, 'Cache-Control': 'private, max-age=60',
      'Vary': 'Cookie, Authorization', 'X-Content-Type-Options': 'nosniff',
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

// The Controller reports the best-effort Matrix sync next to the stored avatar:
// team PUT/DELETE answer 200 with { matrixSynced, matrixError? }, while older
// builds answered an empty 204. Return the result when it is present and keep
// the legacy 204 (no hint for the UI) otherwise.
async function readSyncResult(response: Response): Promise<{ matrixSynced: boolean; matrixError?: string } | null> {
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    const payload = JSON.parse(text) as { matrixSynced?: unknown; matrixError?: unknown };
    if (typeof payload.matrixSynced !== 'boolean') return null;
    return typeof payload.matrixError === 'string' && payload.matrixError
      ? { matrixSynced: payload.matrixSynced, matrixError: payload.matrixError }
      : { matrixSynced: payload.matrixSynced };
  } catch {
    return null;
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  const { kind, name } = await params;
  if (!validTarget(kind, name)) return new NextResponse(null, { status: 404 });
  // Human avatars live in the local file store (and the Matrix profile);
  // resetting them is a different operation than removing a shared
  // Worker/Team avatar, so this endpoint only handles the shared kinds.
  if (kind === 'human') return NextResponse.json({ error: '人类账号头像不支持删除' }, { status: 405 });
  if (identity.level < 2) {
    return NextResponse.json({ error: '没有权限修改此头像' }, { status: 403 });
  }
  // The Controller owns the shared image; its write policy (L1 admin or
  // the Team's L2 owner) is enforced upstream. Deleting is idempotent.
  const path = kind === 'team' ? `/api/v1/teams/${encodeURIComponent(name)}/avatar` : `/api/v1/workers/${encodeURIComponent(name)}/avatar`;
  const shared = await proxyToAgentTeams(request, getControllerUrl(request), path, { method: 'DELETE', forwardBody: false });
  if (!shared.ok) return shared;
  // Drop the local fallback cache too, or a later read would resurrect it.
  if (kind === 'agent') await deleteAvatar(kind, name);
  if (kind === 'team') {
    const sync = await readSyncResult(shared);
    if (sync) return NextResponse.json({ ok: true, ...sync });
  }
  return new NextResponse(null, { status: 204 });
}

export async function PUT(request: NextRequest, { params }: Params) {
  const identity = readServerIdentity(request);
  if (!identity) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  const { kind, name } = await params;
  if (!validTarget(kind, name)) return new NextResponse(null, { status: 404 });
  // Human accounts may edit only their own avatar; Worker and Team avatars are
  // editable by their owners (L2 humans) and administrators — the Controller
  // enforces team ownership/scope on the shared write.
  if (kind === 'human' ? identity.name !== name : identity.level < 2) {
    return NextResponse.json({ error: '没有权限修改此头像' }, { status: 403 });
  }
  if (kind === 'agent') {
    const workerResponse = await proxyToAgentTeams(request, getControllerUrl(request), `/api/v1/workers/${encodeURIComponent(name)}`, { method: 'GET', forwardBody: false });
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
      }
    }
  } catch {
    return NextResponse.json({ error: '无法读取所选头像，请换一张图片' }, { status: 400 });
  }
  if (kind === 'agent' || kind === 'team') {
    // Shared source of truth: store via the Controller (shared OSS; Worker
    // avatars also mirror to the Matrix profile). The local file is kept as a
    // fallback cache for Workers only.
    const avatarType = image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : 'image/png';
    const path = kind === 'team' ? `/api/v1/teams/${encodeURIComponent(name)}/avatar` : `/api/v1/workers/${encodeURIComponent(name)}/avatar`;
    const shared = await proxyToAgentTeams(request, getControllerUrl(request), path, { method: 'PUT', bodyBytes: image, contentType: avatarType });
    if (!shared.ok) return shared;
    if (kind === 'team') {
      const sync = await readSyncResult(shared);
      if (sync) return NextResponse.json({ ok: true, ...sync });
      return new NextResponse(null, { status: 204 });
    }
  }
  await writeAvatar(kind, name, image);
  if (kind === 'human') {
    const session = getSessionFromRequest(request);
    const token = session?.credential.kind === 'matrix' ? session.credential.token
      : session?.credential.kind === 'sa' ? /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
      : !session ? resourceBearer(request) : undefined;
    if (token && (identity.name !== name || !await syncProfile(name, token, image))) {
      return NextResponse.json({ matrixSynced: false });
    }
  }
  return new NextResponse(null, { status: 204 });
}
