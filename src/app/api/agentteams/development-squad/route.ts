// The website does not serve CORS headers. Forward only this public JSON file.
export async function GET() {
  try {
    const res = await fetch('https://agentteams.cloud/skills/development-squad/manifest.json', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return Response.json(await res.json(), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    // Do not pass through an upstream error page.
  }
  return Response.json({ error: '暂时无法读取开发小队清单，请稍后重试。' }, { status: 502 });
}
