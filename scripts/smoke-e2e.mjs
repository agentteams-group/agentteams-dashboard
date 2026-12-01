import { createRequire } from 'node:module';
import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const maxBodyBytes = 2 * 1024 * 1024;
const requiredHeaders = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(self), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
};

class SmokeError extends Error {
  constructor(code) {
    super(code);
    this.name = 'SmokeError';
    this.code = code;
  }
}

export function sanitizeUrl(value) {
  const url = new URL(value);
  return `${url.origin}${url.pathname}`;
}

function parseTarget(raw) {
  if (!raw) throw new SmokeError('E2E_BASE_URL is required');
  let url;
  try { url = new URL(raw); }
  catch { throw new SmokeError('E2E_BASE_URL must be an absolute HTTP(S) URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new SmokeError('E2E_BASE_URL must not contain credentials, query, or fragment');
  }
  const basePath = url.pathname === '/' ? '/' : url.pathname.replace(/\/+$/, '');
  url.pathname = basePath === '/' ? '/' : `${basePath}/`;
  return { url, basePath, displayUrl: sanitizeUrl(url.href) };
}

async function readLimited(response) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBodyBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBodyBytes - total;
      const chunk = value.subarray(0, remaining);
      chunks.push(Buffer.from(chunk));
      total += chunk.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}

async function get(url) {
  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'manual',
      headers: { Accept: 'application/json, text/html;q=0.9, */*;q=0.1', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new SmokeError(error?.name === 'TimeoutError' ? 'request-timeout' : 'network-error');
  }
  const bytes = await readLimited(response);
  return { response, bytes };
}

function addCheck(checks, name, error = null, details = {}) {
  checks.push({ name, ...details, status: error ? 'failed' : 'passed', ...(error ? { code: error.code || 'check-failed' } : {}) });
}

export async function runHttpSmoke(target, options = {}) {
  const checks = [];
  const root = await get(target.url.href);
  addCheck(checks, 'dashboard-document', root.response.status === 200 ? null : new SmokeError(`http-${root.response.status}`), {
    httpStatus: root.response.status,
    bytes: root.bytes.length,
  });
  if (root.response.status === 200) {
    const html = root.bytes.toString('utf8');
    addCheck(checks, 'html-document', /<html[\s>]/i.test(html) ? null : new SmokeError('not-html'));
    for (const [header, expected] of Object.entries(requiredHeaders)) {
      addCheck(checks, `security-header-${header}`, root.response.headers.get(header) === expected
        ? null : new SmokeError('header-mismatch'), { expected });
    }
    addCheck(checks, 'powered-by-disabled', !root.response.headers.has('x-powered-by')
      ? null : new SmokeError('header-present'));
    const csp = root.response.headers.get('content-security-policy-report-only') || '';
    addCheck(checks, 'security-header-csp-report-only', ["object-src 'none'", "frame-ancestors 'self'", "base-uri 'self'"].every((directive) => csp.includes(directive))
      ? null : new SmokeError('header-mismatch'), { expected: 'present-with-critical-directives' });
  }

  const build = await get(new URL(`api/dashboard-build/`, target.url.href));
  let identity = null;
  try {
    if (build.response.status !== 200) throw new SmokeError(`http-${build.response.status}`);
    const value = JSON.parse(build.bytes.toString('utf8'));
    if (typeof value.buildId !== 'string' || !value.buildId.trim() || value.buildId === 'unknown') {
      throw new SmokeError('invalid-build-id');
    }
    if (value.builtAt !== null && value.builtAt !== undefined && Number.isNaN(Date.parse(value.builtAt))) {
      throw new SmokeError('invalid-built-at');
    }
    if (typeof value.version !== 'string' || !value.version) throw new SmokeError('invalid-version');
    if (options.expectedBuildId && value.buildId !== options.expectedBuildId) throw new SmokeError('build-id-mismatch');
    if (options.expectedVersion && value.version !== options.expectedVersion) throw new SmokeError('version-mismatch');
    identity = { buildId: value.buildId, version: value.version };
    addCheck(checks, 'build-identity');
  } catch (error) {
    addCheck(checks, 'build-identity', error instanceof SmokeError ? error : new SmokeError('invalid-json'));
  }

  const boundary = await get(new URL('api/agentteams/status/', target.url.href));
  addCheck(checks, 'anonymous-api-boundary', [401, 403].includes(boundary.response.status)
    ? null : new SmokeError(`unexpected-http-${boundary.response.status}`), { httpStatus: boundary.response.status });

  const session = await get(new URL('api/auth/session/', target.url.href));
  try {
    if (session.response.status !== 200) throw new SmokeError(`http-${session.response.status}`);
    const value = JSON.parse(session.bytes.toString('utf8'));
    if (value.authenticated !== false) throw new SmokeError('not-anonymous');
    addCheck(checks, 'anonymous-session', null, { authenticated: false });
  } catch (error) {
    addCheck(checks, 'anonymous-session', error instanceof SmokeError ? error : new SmokeError('invalid-json'));
  }

  const mode = await get(new URL('api/agentteams/mode/', target.url.href));
  try {
    if (mode.response.status !== 200) throw new SmokeError(`http-${mode.response.status}`);
    const value = JSON.parse(mode.bytes.toString('utf8'));
    if (!['stateful', 'stateless'].includes(value.authMode)) throw new SmokeError('invalid-auth-mode');
    addCheck(checks, 'login-mode-probe', null, { authMode: value.authMode });
  } catch (error) {
    addCheck(checks, 'login-mode-probe', error instanceof SmokeError ? error : new SmokeError('invalid-json'));
  }
  return { checks, identity, basePath: target.basePath };
}

function findBrowserModule() {
  for (const name of ['playwright', 'playwright-core', 'puppeteer', 'puppeteer-core']) {
    try { return { name, path: require.resolve(name) }; }
    catch { /* Try the next already-installed automation package. */ }
  }
  return null;
}

async function runBrowserChecks(module, target) {
  const loaded = await import(pathToFileURL(module.path).href);
  const playwright = module.name.startsWith('playwright') ? loaded : null;
  let browser;
  try {
    browser = playwright
      ? await playwright.chromium.launch({ headless: true })
      : await loaded.default.launch({ headless: true });
  } catch {
    return { status: 'skipped', reason: 'browser-package-present-but-browser-unavailable', checks: [] };
  }
  const checks = [];
  let blockedMutations = 0;
  try {
    const context = playwright
      ? await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' })
      : await browser.createBrowserContext();
    await context.route('**/*', async (route) => {
      const request = route.request();
      const method = request.method();
      const requestUrl = new URL(request.url());
      if (requestUrl.origin !== target.url.origin || !['GET', 'HEAD'].includes(method)) {
        if (!['GET', 'HEAD'].includes(method)) blockedMutations += 1;
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });
    const page = await context.newPage();
    let pageErrors = 0;
    page.on('pageerror', () => { pageErrors += 1; });
    const response = await page.goto(target.url.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    addCheck(checks, 'browser-document', response && response.ok() ? null : new SmokeError('navigation-failed'), {
      httpStatus: response ? response.status() : null,
    });
    const login = page.locator('#higress-password, #sl-password').first();
    try {
      await login.waitFor({ state: 'visible', timeout: 20_000 });
      addCheck(checks, 'login-page');
    } catch {
      addCheck(checks, 'login-page', new SmokeError('login-form-not-visible'));
    }
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    let focus = null;
    for (let step = 1; step <= 20; step += 1) {
      await page.keyboard.press('Tab');
      focus = await page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement)) return null;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          focusable: ['input', 'button', 'a', 'select', 'textarea'].includes(element.tagName.toLowerCase()) || element.tabIndex >= 0,
          visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
          step: null,
        };
      });
      if (focus?.focusable && focus.visible) {
        focus.step = step;
        break;
      }
    }
    addCheck(checks, 'keyboard-focus', focus?.focusable && focus.visible ? null : new SmokeError('no-visible-keyboard-focus'), focus || {});
    addCheck(checks, 'browser-runtime', pageErrors === 0 ? null : new SmokeError('page-errors'), { pageErrors });
    addCheck(checks, 'no-browser-mutations', blockedMutations === 0 ? null : new SmokeError('mutation-blocked'), { blockedMutations });
    await context.close();
  } finally {
    await browser.close();
  }
  return { status: 'passed', automation: module.name, checks };
}

export async function runSmoke(options = {}) {
  const target = parseTarget(options.baseUrl || process.env.E2E_BASE_URL);
  const expectedBasePath = options.basePath ?? process.env.E2E_BASE_PATH;
  if (expectedBasePath !== undefined) {
    const normalized = expectedBasePath === '/' ? '/' : expectedBasePath.replace(/\/+$/, '');
    if (!normalized.startsWith('/') || normalized.includes('..') || normalized !== target.basePath) {
      throw new SmokeError('E2E_BASE_PATH does not match E2E_BASE_URL');
    }
  }
  const http = await runHttpSmoke(target, {
    expectedBuildId: options.expectedBuildId || process.env.E2E_EXPECTED_BUILD_ID,
    expectedVersion: options.expectedVersion || process.env.E2E_EXPECTED_VERSION,
  });
  const automation = findBrowserModule();
  let browser;
  try {
    browser = automation
      ? await runBrowserChecks(automation, target)
      : { status: 'skipped', reason: 'no-installed-browser-automation-package', checks: [] };
  } catch {
    browser = {
      status: 'failed',
      reason: 'browser-check-error',
      checks: [{ name: 'browser-runner', status: 'failed', code: 'browser-error' }],
    };
  }
  const checks = [...http.checks, ...browser.checks];
  const failed = checks.filter((check) => check.status === 'failed');
  return {
    command: 'test:e2e',
    status: failed.length === 0 ? 'passed' : 'failed',
    mode: 'read-only',
    mutationAllowed: options.allowMutation === true,
    target: target.displayUrl,
    basePath: target.basePath,
    buildIdentity: http.identity,
    browser,
    checks,
    note: browser.status === 'skipped'
      ? 'Browser login/keyboard/focus checks were skipped; deterministic HTTP/auth-boundary checks ran instead.'
      : 'Browser login/keyboard/focus checks ran without credentials or live mutations.',
  };
}

function writeEvidence(directory, report) {
  if (!directory) throw new SmokeError('E2E_EVIDENCE_DIR is required');
  const root = path.resolve(directory);
  mkdirSync(root, { recursive: true });
  const destination = path.join(root, 'e2e-smoke.json');
  const temporary = path.join(root, `.e2e-smoke.${process.pid}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  chmodSync(temporary, 0o600);
  renameSync(temporary, destination);
  return destination;
}

function usage() {
  process.stdout.write('Usage: node scripts/smoke-e2e.mjs [--allow-mutation]\n'
    + 'Required environment: E2E_BASE_URL, E2E_EVIDENCE_DIR\n'
    + 'Optional: E2E_BASE_PATH, E2E_EXPECTED_BUILD_ID, E2E_EXPECTED_VERSION\n'
    + 'Mutation opt-in also requires E2E_ALLOW_MUTATION=1; this smoke defines no mutation scenarios.\n');
}

export async function main(argv = process.argv.slice(2), env = process.env, output = process.stdout) {
  if (argv.includes('--help') || argv.includes('-h')) { usage(); return 0; }
  const allowMutation = argv.includes('--allow-mutation');
  if (argv.some((arg) => arg !== '--allow-mutation')) throw new SmokeError('unknown-argument');
  if (allowMutation !== (env.E2E_ALLOW_MUTATION === '1')) {
    throw new SmokeError('mutation-opt-in-requires-both-flag-and-env');
  }
  let report;
  try {
    report = await runSmoke({
      baseUrl: env.E2E_BASE_URL,
      basePath: env.E2E_BASE_PATH,
      expectedBuildId: env.E2E_EXPECTED_BUILD_ID,
      expectedVersion: env.E2E_EXPECTED_VERSION,
      allowMutation,
    });
  } catch (error) {
    report = {
      command: 'test:e2e',
      status: 'failed',
      mode: 'read-only',
      mutationAllowed: allowMutation,
      target: null,
      browser: { status: 'skipped', reason: 'smoke-not-completed', checks: [] },
      checks: [{ name: 'smoke', status: 'failed', code: error instanceof SmokeError ? error.code : 'internal-error' }],
      note: 'Smoke did not complete; no response bodies, credentials, or raw errors were persisted.',
    };
  }
  writeEvidence(env.E2E_EVIDENCE_DIR, report);
  output.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.status === 'passed' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`E2E smoke error: ${error instanceof SmokeError ? error.code : 'internal-error'}\n`);
    process.exitCode = 2;
  });
}
