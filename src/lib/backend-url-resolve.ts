// Backend address scheme resolution (server-side only: issues network probes, must not enter the client bundle).
//
// Operators often enter `host:port` (scheme omitted) on the settings page. The previous implementation always added
// `http://`, storing TLS ports as http, so later requests were rejected by nginx with 400
// ("plain HTTP request was sent to HTTPS port"). The industry convention is HTTPS first:
// browser address bars (Chrome/Edge HTTPS-Upgrades, Firefox HTTPS-Only) try HTTPS for scheme-less
// input and fall back to HTTP on failure; `curl --proto-default https` likewise; the WHATWG
// URL parser throws on scheme-less strings, so the application must decide the scheme.
//
// Therefore: for scheme-less input first probe `https://<raw>` (redirect: 'manual', any HTTP
// response counts as a hit: getting a response means TLS works), then try `http://<raw>` on failure; if neither
// connects, treat it as https (safe default, never silently downgrade to http) and report
// scheme_unresolved so the UI can hint "if only http is supported, write http:// explicitly". Addresses with an explicit
// http(s):// are used as-is, neither upgraded nor rewritten.
import { hasScheme, isHttpUrl, normalizeHttpUrl } from './backend-config';

export type ResolvedScheme = 'http' | 'https';

export interface ResolvedBackendUrl {
  /** Resolved canonical address (with scheme, trailing slash stripped). */
  url: string;
  /** Scheme adopted; null for non-http(s) input (left for isHttpUrl to reject). */
  scheme: ResolvedScheme | null;
  /** Whether the scheme is determined: explicit scheme / probe hit = true; both paths fail = false. */
  resolved: boolean;
  /** Whether resolution rewrote the user input (always true for scheme-less input). */
  changed: boolean;
  /** Marker for landing on https when the service could not be probed. */
  warning?: 'scheme_unresolved';
}

const RESOLUTION_TTL_MS = 600_000;

interface CacheEntry {
  result: ResolvedBackendUrl;
  at: number;
}

// globalThis-scoped (same reason as workingMap): Next may instantiate server modules
// several times in one process, which would fragment a module-level Map.
function resolutionCache(): Map<string, CacheEntry> {
  const g = globalThis as unknown as { __dashboardBackendUrlResolution?: Map<string, CacheEntry> };
  if (!g.__dashboardBackendUrlResolution) g.__dashboardBackendUrlResolution = new Map();
  return g.__dashboardBackendUrlResolution;
}

/** For tests: clear the resolution cache (a cache shared across cases would hide fetch call counts). */
export function __resetBackendUrlResolutionForTests(): void {
  resolutionCache().clear();
}

/** Submittable/probeable address forms: explicit http(s) URL, or scheme-less
 * `host[:port][/path]`. Both save and test endpoints use it as the first shape check (the scheme is decided by
 * resolveBackendUrl); credential shapes are parsed separately. */
export function isAddressLike(value: string | undefined | null): boolean {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return false;
  if (hasScheme(raw)) return isHttpUrl(normalizeHttpUrl(raw));
  if (/\s/.test(raw)) return false;
  try {
    const parsed = new URL(`http://${raw}`);
    return parsed.hostname !== '';
  } catch {
    return false;
  }
}

/** One scheme probe: getting any HTTP response (including 4xx/5xx/3xx) means the scheme works. */
async function schemeReachable(url: string, timeoutMs: number): Promise<boolean> {
  try {
    await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return true;
  } catch {
    return false;
  }
}

/** Resolve a user-entered address into a definite http(s) URL (https first, see file header).
 * Results for the same `host:port[/path]` are cached in-process for 10 minutes: the settings page "Test"
 * and "Save" each resolve the same address once and should not probe twice. Only hits are cached: a failed
 * probe means the service is unreachable right now, and when the user starts it and tests again we must re-probe rather
 * than being stuck for 10 minutes on a cached "treat as https". */
export async function resolveBackendUrl(
  raw: string | undefined | null,
  timeoutMs = 3000,
): Promise<ResolvedBackendUrl> {
  const input = typeof raw === 'string' ? raw.trim() : '';
  if (!input) return { url: '', scheme: null, resolved: false, changed: false };

  const explicit = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(input);
  if (explicit) {
    const scheme = explicit[1].toLowerCase();
    if (scheme === 'http' || scheme === 'https') {
      return {
        url: normalizeHttpUrl(input),
        scheme,
        resolved: true,
        changed: false,
      };
    }
    // Other schemes returned as-is, left for isHttpUrl to reject.
    return { url: input, scheme: null, resolved: false, changed: false };
  }
  // Known non-http schemes without `//` (javascript: etc.): same basis as normalizeHttpUrl.
  if (hasScheme(input)) return { url: input, scheme: null, resolved: false, changed: false };

  const key = normalizeHttpUrl(input).toLowerCase();
  const cached = resolutionCache().get(key);
  if (cached && Date.now() - cached.at < RESOLUTION_TTL_MS) return { ...cached.result };

  for (const scheme of ['https', 'http'] as const) {
    const candidate = normalizeHttpUrl(`${scheme}://${input}`);
    if (await schemeReachable(candidate, timeoutMs)) {
      const result: ResolvedBackendUrl = {
        url: candidate,
        scheme,
        resolved: true,
        changed: true,
      };
      resolutionCache().set(key, { result, at: Date.now() });
      return { ...result };
    }
  }

  return {
    url: normalizeHttpUrl(`https://${input}`),
    scheme: 'https',
    resolved: false,
    changed: true,
    warning: 'scheme_unresolved',
  };
}
