import { parseSquadManifest, squadId, SQUAD_ROOT } from '@/lib/development-squad-template';

// Only the official catalog can select directories. Never forward session headers.
export async function GET() {
  const signal = AbortSignal.timeout(8000);
  async function read(path: string) {
    const res = await fetch(SQUAD_ROOT + path, { cache: 'no-store', redirect: 'error', signal });
    return res.ok ? res.json() : null;
  }
  const catalog = await read('squads.json').catch(() => null);
  const ids = new Set<string>();
  if (catalog?.version === 1 && Array.isArray(catalog.squads)) {
    for (const id of catalog.squads.slice(0, 16)) {
      if (typeof id === 'string' && squadId.test(id)) ids.add(id);
    }
  }
  const results = await Promise.allSettled([...ids].map(async id =>
    parseSquadManifest(await read(id + '/manifest.json'), id)));
  return Response.json(results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []),
    { headers: { 'Cache-Control': 'no-store' } });
}
