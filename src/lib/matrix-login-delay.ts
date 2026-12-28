// Matrix homeservers can send HTTP Retry-After, legacy retry_after_ms, or both.
// Keep the later deadline when a proxy and the homeserver disagree.
export async function matrixLoginDelay(response: Response): Promise<number> {
  const header = response.headers.get('retry-after')?.trim();
  const delay = !header ? 0 : /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  const body = await response.json().catch(() => null);
  const legacy = body?.retry_after_ms;
  const milliseconds = typeof legacy === 'string' && /^\d+$/.test(legacy) ? Number(legacy) : legacy;
  const wait = Math.max(
    Number.isSafeInteger(delay) ? delay : 0,
    Number.isSafeInteger(milliseconds) ? milliseconds : 0,
  );
  return wait > 0 ? wait : 30_000;
}
