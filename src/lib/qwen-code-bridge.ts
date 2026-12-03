// Pure logic for installing/updating the "QwenPaw × QwenCode bridge" (no React / no DOM, unit-testable).
//
// Semantics ported from the workbench QwenCodeBridgeSection + bridgeModuleModel (release-1669,
// 2026-11-08 Millforge module card design): no per-version buttons — a status label (not installed / update available /
// up to date / no update in this channel / no version in this channel yet) + channel picker (stable/beta/alpha) +
// version dropdown (current version and versions lacking artifacts are disabled) + a single install/update/downgrade button.
//
// Data plane (dashboard):
// - Index: GET /millforge/index?source=github&repo=LUOSENGWA/Millforge&ref=main&channel=<selection>
// - Installed: version of plugin id qwen-code-bridge in GET /workers/{name}/plugins
// - Install: POST /workers/{name}/plugins/install (body.module = module key,
//   channel = current channel)
//
// Module key ≠ pluginId: the install body uses the module key qwenpaw-qwencode-bridge, while installed-state matching uses
// plugin id qwen-code-bridge (see 方案与设计/Millforge/模块更新-前端接口-20261108.md §0).

import type { MillforgeIndex, ModuleInstallRequest, PluginMetadataEntry } from './agentteams-api';
import { $t } from '@/lib/i18n';

/** Index module key (the module field of the install body). */
export const BRIDGE_MODULE_KEY = 'qwenpaw-qwencode-bridge';
/** QwenPaw plugin id after installation (used to match against the installed list). */
export const BRIDGE_PLUGIN_ID = 'qwen-code-bridge';

/**
 * The CodingCLI bridge must not appear on the Millforge "module update" surface: it only serves QwenPaw × QwenCode,
 * and its install/update entry is fixed in the CodingCLI → QwenCode card. Index entries appear by module key,
 * the installed registry lists them by plugin id; filter both kinds of key.
 */
export function isCodingCliBridgeModule(module: string, pluginId?: string | null): boolean {
  return (
    module === BRIDGE_MODULE_KEY ||
    module === BRIDGE_PLUGIN_ID ||
    pluginId === BRIDGE_MODULE_KEY ||
    pluginId === BRIDGE_PLUGIN_ID
  );
}

/** Fixed query params for this section (source/repo/ref fixed; channel chosen by the user). */
export const BRIDGE_SOURCE = 'github' as const;
export const BRIDGE_REPO = 'LUOSENGWA/Millforge';
export const BRIDGE_REF = 'main';

export const BRIDGE_CHANNELS = ['stable', 'beta', 'alpha'] as const;
export type BridgeChannel = (typeof BRIDGE_CHANNELS)[number];
export const BRIDGE_DEFAULT_CHANNEL: BridgeChannel = 'stable';

/** Normalized version entry (artifact/sha256 already filled in from the artifact manifest). */
export interface BridgeVersion {
  version: string;
  /** zip artifact filename (required in the install payload). */
  artifact: string;
  /** Artifact sha256 (required in the install payload; mismatch → 409). */
  sha256: string;
  deprecated: boolean;
}

/** Normalized bridge module entry. */
export interface BridgeModule {
  /** The index entry's latest (null = no version in this channel yet). */
  latest: string | null;
  versions: BridgeVersion[];
}

/** Bridge section install status (ahead = installed version is newer than the index latest, e.g. preinstalled/index lag). */
export type BridgeState =
  | 'not-installed'
  | 'update-available'
  | 'up-to-date'
  | 'ahead'
  | 'no-versions';

/** Version dropdown option (disabled reasons are flags; the UI composes the text). */
export interface BridgeOption {
  version: string;
  /** Installed version (labeled "current" and disabled). */
  current: boolean;
  /** Not installable, e.g. missing artifact/sha256 (labeled "unavailable" and disabled). */
  disabled: boolean;
  /** Default selection (newest installable that isn't current). */
  defaultSelected: boolean;
}

/** Direction of the selected version relative to the installed one (decides the button label). */
export type BridgeDirection = 'install' | 'update' | 'downgrade' | 'current';

/** The QwenCode bridge surface appears only on the QwenPaw runtime (other runtimes don't render the section at all). */
export function showQwenCodeBridge(runtime: string | undefined | null): boolean {
  return runtime === 'qwenpaw';
}

/** Plain-object check, prototype-less included (entry condition for lenient index-shape parsing). */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * semver-lite version comparison: returns -1 / 0 / 1 (a<b / a==b / a>b).
 * Prerelease suffixes (`-alpha.2`) take part per semver: `0.1.1-alpha.2 > 0.1.0`
 * and `0.1.1-alpha.2 < 0.1.1`; numeric segments compare numerically, others lexicographically.
 */
export function compareBridgeVersions(a: string, b: string): number {
  const split = (value: string) => {
    const [core, ...rest] = value.trim().replace(/^v/i, '').split('-');
    return {
      core: core.split('.').map((segment) => Number.parseInt(segment, 10) || 0),
      pre: rest.join('-'),
    };
  };
  const pa = split(a);
  const pb = split(b);
  const length = Math.max(pa.core.length, pb.core.length, 3);
  for (let i = 0; i < length; i += 1) {
    const diff = (pa.core[i] ?? 0) - (pb.core[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  if (!pa.pre && !pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  const sa = pa.pre.split('.');
  const sb = pb.pre.split('.');
  const preLength = Math.max(sa.length, sb.length);
  for (let i = 0; i < preLength; i += 1) {
    const xa = sa[i];
    const xb = sb[i];
    if (xa === undefined) return -1;
    if (xb === undefined) return 1;
    const na = Number(xa);
    const nb = Number(xb);
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      if (na !== nb) return na < nb ? -1 : 1;
      continue;
    }
    if (xa !== xb) return xa < xb ? -1 : 1;
  }
  return 0;
}

/** Pick the zip from the artifact manifest (defaults to the first) — installation accepts only zip. */
function pickArtifact(raw: Record<string, unknown>, pinned: string): { name: string; sha256: string } | null {
  const artifacts = Array.isArray(raw.artifacts)
    ? raw.artifacts.filter(
        (item): item is { name: string; sha256: string } =>
          isPlainObject(item) &&
          typeof item.name === 'string' &&
          item.name.length > 0 &&
          typeof item.sha256 === 'string' &&
          item.sha256.length > 0,
      )
    : [];
  if (artifacts.length === 0) return null;
  const exact = pinned ? artifacts.find((item) => item.name === pinned) : undefined;
  return exact ?? artifacts.find((item) => item.name.endsWith('.zip')) ?? artifacts[0];
}

/** Normalize a single version entry (fill artifact/sha256; supports the artifacts array shape). */
function normalizeVersion(version: string, raw: Record<string, unknown>): BridgeVersion {
  let artifact = typeof raw.artifact === 'string' ? raw.artifact : '';
  let sha256 = typeof raw.sha256 === 'string' ? raw.sha256 : '';
  if (!artifact || !sha256) {
    const picked = pickArtifact(raw, artifact);
    if (picked) {
      artifact = artifact || picked.name;
      sha256 = sha256 || picked.sha256;
    }
  }
  return { version, artifact, sha256, deprecated: raw.deprecated === true };
}

/** Lenient version-list parsing: object map (upstream shape, key=version) / array / entry that is itself a single version. */
function normalizeVersions(entry: Record<string, unknown>): BridgeVersion[] {
  const raw = entry.versions;
  if (Array.isArray(raw)) {
    return raw
      .filter(
        (item): item is Record<string, unknown> =>
          isPlainObject(item) && typeof item.version === 'string' && item.version.length > 0,
      )
      .map((item) => normalizeVersion(item.version as string, item));
  }
  if (isPlainObject(raw)) {
    return Object.entries(raw)
      .filter(([, value]) => isPlainObject(value))
      .map(([version, value]) => normalizeVersion(version, value as Record<string, unknown>));
  }
  if (typeof entry.version === 'string' && entry.version.length > 0) {
    return [normalizeVersion(entry.version, entry)];
  }
  return [];
}

/**
 * Find the bridge module in the index and normalize it (module key first; also accepts entries named/labeled by pluginId).
 * The input is unknown: the index shape (versions object map / array) is leniently parsed here.
 */
export function bridgeModuleFromIndex(index: MillforgeIndex | unknown): BridgeModule | null {
  if (!isPlainObject(index)) return null;
  const modules = index.modules;
  if (!isPlainObject(modules)) return null;
  const direct = modules[BRIDGE_MODULE_KEY];
  const byPlugin = Object.entries(modules).find(
    ([, entry]) => isPlainObject(entry) && entry.pluginId === BRIDGE_PLUGIN_ID,
  )?.[1];
  const byKey = modules[BRIDGE_PLUGIN_ID];
  const entry = direct ?? byPlugin ?? byKey;
  if (!isPlainObject(entry)) return null;
  return {
    latest: typeof entry.latest === 'string' && entry.latest ? entry.latest : null,
    versions: normalizeVersions(entry),
  };
}

/** Installable = artifact and checksum fields complete (any missing means incomplete index/400). */
export function bridgeInstallable(version: BridgeVersion): boolean {
  return Boolean(version.artifact) && Boolean(version.sha256);
}

/** Version list: drop deprecated → newest first. */
export function bridgeVersions(module: BridgeModule | null | undefined): BridgeVersion[] {
  return (module?.versions ?? [])
    .filter((version) => !version.deprecated)
    .sort((a, b) => compareBridgeVersions(b.version, a.version));
}

/** Newest installable version number (none = null). */
export function bridgeLatest(versions: BridgeVersion[]): string | null {
  return versions.find(bridgeInstallable)?.version ?? null;
}

/**
 * Status determination:
 * - index latest is null / no installable version → no-versions (no version in this channel yet);
 * - not installed → not-installed; latest > installed → update-available;
 * - latest == installed → up-to-date; latest < installed → ahead (no update in this channel).
 */
export function bridgeState({
  installedVersion,
  versions,
  latest,
}: {
  installedVersion?: string | null;
  versions: BridgeVersion[];
  latest?: string | null;
}): BridgeState {
  // latest explicitly null = no version in this channel yet; undefined (field missing) defers to the version table.
  const top = bridgeLatest(versions);
  if (latest === null || !top) return 'no-versions';
  const installed = (installedVersion ?? '').trim();
  if (!installed) return 'not-installed';
  const cmp = compareBridgeVersions(top, installed);
  if (cmp > 0) return 'update-available';
  if (cmp === 0) return 'up-to-date';
  return 'ahead';
}

/**
 * Version dropdown options: newest first; the installed version is labeled "current" and disabled; missing artifact/sha256
 * is labeled "unavailable" and disabled; the first installable non-current one = default selection.
 * Versions below the installed one are still listed (explicit downgrade allowed, design doc §1.3).
 */
export function bridgeOptions(
  versions: BridgeVersion[],
  installedVersion?: string | null,
): BridgeOption[] {
  const installed = (installedVersion ?? '').trim();
  const options: BridgeOption[] = versions.map((version) => {
    const current = Boolean(installed) && compareBridgeVersions(version.version, installed) === 0;
    return {
      version: version.version,
      current,
      disabled: current || !bridgeInstallable(version),
      defaultSelected: false,
    };
  });
  const preferred = options.find((option) => !option.disabled);
  if (preferred) preferred.defaultSelected = true;
  return options;
}

/** Direction of the selected version relative to the installed one (decides the button label). */
export function bridgeDirection(
  version: string,
  installedVersion?: string | null,
): BridgeDirection {
  const installed = (installedVersion ?? '').trim();
  if (!installed) return 'install';
  const cmp = compareBridgeVersions(version, installed);
  if (cmp > 0) return 'update';
  if (cmp < 0) return 'downgrade';
  return 'current';
}

/** Whether this status needs an install action (up-to-date / ahead / no-versions show no button). */
export function bridgeHasAction(state: BridgeState): boolean {
  return state === 'not-installed' || state === 'update-available';
}

/** Installed plugin match (plugin id authoritative; module key/display name as fallback, tolerating old list shapes). */
export function matchBridgePlugin(
  plugins: PluginMetadataEntry[] | null | undefined,
): PluginMetadataEntry | null {
  return (
    (plugins ?? []).find(
      (plugin) =>
        plugin?.id === BRIDGE_PLUGIN_ID ||
        plugin?.name === BRIDGE_PLUGIN_ID ||
        plugin?.id === BRIDGE_MODULE_KEY ||
        plugin?.name === BRIDGE_MODULE_KEY,
    ) ?? null
  );
}

/** Installed bridge plugin version (none = null). */
export function bridgeInstalledVersion(
  plugins: PluginMetadataEntry[] | null | undefined,
): string | null {
  return matchBridgePlugin(plugins)?.version ?? null;
}

/** Channel display names (Select labels kept in one place to prevent copy drift). */
export function bridgeChannelLabel(channel: BridgeChannel): string {
  return channel;
}

/** Install body (module uses the module key; channel = currently selected channel). */
export function bridgeInstallBody(
  version: BridgeVersion,
  channel: BridgeChannel,
  repo: string = BRIDGE_REPO,
): ModuleInstallRequest {
  return {
    module: BRIDGE_MODULE_KEY,
    source: BRIDGE_SOURCE,
    repo: repo.trim() || BRIDGE_REPO,
    ref: BRIDGE_REF,
    channel,
    version: version.version,
    artifact: version.artifact,
    sha256: version.sha256,
  };
}

/**
 * Install failure messages (same semantics as the Millforge module card): 409 sha mismatch / 502 offline / 404 version
 * not found / 400 not installable / 503 runtime shape unsupported.
 */
export function bridgeInstallErrorText(status: number, detail?: string): string {
  const base =
    status === 409
      ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.1')
      : status === 502
        ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.2')
        : status === 404
          ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.3')
          : status === 400
            ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.4')
            : status === 503
              ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.5')
              : status === 403
                ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.6')
                : $t('lib.qwen-code-bridge.bridgeInstallErrorText.7');
  const text = (detail ?? '').trim();
  return text ? $t('lib.qwen-code-bridge.bridgeInstallErrorText.8', base, text) : base;
}
