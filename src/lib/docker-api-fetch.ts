/**
 * Use the baseline Docker API version unless the daemon explicitly requires a
 * newer version. Version negotiation is only performed after a rejection so
 * normal requests do not incur an extra round trip.
 */
export async function dockerApiFetch(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 400) return response;

  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'HEAD') {
    const message = await response.clone().text();
    if (!/client version .* is too old/i.test(message)) return response;
  }

  const original = new URL(url);
  if (!original.pathname.startsWith('/docker/v1.41/')) return response;

  try {
    const versionUrl = new URL('/docker/version', original);
    const versionResponse = await fetch(versionUrl.toString(), {
      method: 'GET',
      headers: init.headers,
      cache: 'no-store',
      signal: init.signal,
    });
    if (!versionResponse.ok) return response;
    const version = await versionResponse.json() as { MinAPIVersion?: unknown; ApiVersion?: unknown };
    if (typeof version.MinAPIVersion !== 'string' || typeof version.ApiVersion !== 'string') return response;
    const min = /^1\.(\d+)$/.exec(version.MinAPIVersion);
    const max = /^1\.(\d+)$/.exec(version.ApiVersion);
    if (!min || !max || Number(min[1]) <= 41 || Number(min[1]) > Number(max[1])) return response;

    original.pathname = original.pathname.replace('/docker/v1.41/', `/docker/v${version.MinAPIVersion}/`);
  } catch {
    return response;
  }
  return fetch(original.toString(), init);
}
