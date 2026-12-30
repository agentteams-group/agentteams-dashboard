import { apiUrl } from './api-base';
import type { MatrixAuth } from './matrix-write';

export function formatLimit(bytes: number) {
  return bytes % 1048576 === 0 ? bytes / 1048576 + ' MiB' : bytes.toLocaleString() + ' 字节';
}

export async function mediaLimit({ homeserver, accessToken }: MatrixAuth): Promise<number | null> {
  if (!homeserver || !accessToken) return null;
  try {
    const res = await fetch(apiUrl('/api/matrix/media-config') + '?homeserver=' + encodeURIComponent(homeserver), {
      headers: { Authorization: 'Bearer ' + accessToken }, cache: 'no-store', signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const bytes = (await res.json())['m.upload.size'];
    return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
  } catch { return null; }
}
