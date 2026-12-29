// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

for (const base of ['', '/dashboard']) {
  it(`keeps task requests and artifact links inside the ${base || 'root'} deployment`, async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', base);
    vi.resetModules();
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response('{"tasks":[]}', { status: 200 })));
    vi.stubGlobal('fetch', fetch);
    const api = await import('./agentteams-projects-api');
    await api.listTaskRows();
    expect(fetch.mock.calls[0][0]).toBe(base + '/api/agentteams/tasks/?from=0');
    expect(api.getTaskArtifactUrl('a/b', 'task 1')).toBe(
      `${base}/api/agentteams/tasks/task%201/files/`,
    );
  });
}
