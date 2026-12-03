import type { ExtensionPointId, PluginManifest } from './types';
import { EXTENSION_POINTS } from './types';
import { satisfies } from './semver';
import { $t } from '@/lib/i18n';

/**
 * plugin.json parsing and validation.
 *
 * The manifest format is intentionally aligned with the upstream AgentTeams
 * plugin manifest (id/name/version/description/author/entry/dependencies) so
 * one plugin package can carry both a backend entry (`entry.backend`,
 * consumed by AgentTeams) and a Dashboard UI entry (`entry.dashboard`,
 * consumed here).
 */

export class PluginManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PluginManifestError';
  }
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-_]{0,63}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ValidateManifestOptions {
  /** Dashboard version used for the compatibility check. */
  dashboardVersion?: string;
  /** Skip the dashboardVersion gate (tests). */
  skipVersionCheck?: boolean;
}

export function validatePluginManifest(
  input: unknown,
  options: ValidateManifestOptions = {}
): PluginManifest {
  if (!isRecord(input)) {
    throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.1'));
  }

  const id = input.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.2'));
  }

  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : id;
  const version = input.version;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version.trim())) {
    throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.3', id));
  }

  const entry = input.entry;
  if (!isRecord(entry)) {
    throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.4', id));
  }
  const dashboardEntry = entry.dashboard;
  if (typeof dashboardEntry !== 'string' || dashboardEntry.trim().length === 0) {
    throw new PluginManifestError(
      $t('lib.plugins.manifest.validatePluginManifest.5', id)
    );
  }

  const manifest: PluginManifest = {
    id,
    name,
    version: version.trim(),
    entry: { dashboard: dashboardEntry.trim() },
  };

  if (input.apiVersion === 'agentteams.agentteam/v1alpha1' || typeof input.apiVersion === 'string') {
    manifest.apiVersion = String(input.apiVersion);
  }
  if (typeof input.kind === 'string') manifest.kind = input.kind;
  if (typeof input.description === 'string') manifest.description = input.description;
  if (typeof input.author === 'string') manifest.author = input.author;
  if (typeof input.homepage === 'string') manifest.homepage = input.homepage;
  if (typeof entry.backend === 'string') manifest.entry.backend = entry.backend;

  if (input.extensionPoints !== undefined) {
    if (!Array.isArray(input.extensionPoints)) {
      throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.6', id));
    }
    const points: ExtensionPointId[] = [];
    for (const p of input.extensionPoints) {
      if (!EXTENSION_POINTS.includes(p as ExtensionPointId)) {
        throw new PluginManifestError(
          $t('lib.plugins.manifest.validatePluginManifest.7', id, String(p), EXTENSION_POINTS.join(', '))
        );
      }
      points.push(p as ExtensionPointId);
    }
    manifest.extensionPoints = points;
  }

  if (input.permissions !== undefined) {
    if (!Array.isArray(input.permissions) || input.permissions.some((x) => typeof x !== 'string')) {
      throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.8', id));
    }
    manifest.permissions = input.permissions as string[];
  }

  if (input.dependencies !== undefined) {
    if (!Array.isArray(input.dependencies) || input.dependencies.some((x) => typeof x !== 'string')) {
      throw new PluginManifestError($t('lib.plugins.manifest.validatePluginManifest.9', id));
    }
    manifest.dependencies = input.dependencies as string[];
  }

  const declaredRange =
    typeof input.dashboardVersion === 'string' && input.dashboardVersion.trim()
      ? input.dashboardVersion.trim()
      : typeof input.min_version === 'string' && input.min_version.trim()
        ? `>=${input.min_version.trim()}`
        : undefined;
  if (typeof input.dashboardVersion === 'string') {
    manifest.dashboardVersion = declaredRange;
  }
  if (typeof input.min_version === 'string') {
    manifest.min_version = input.min_version.trim();
  }

  if (!options.skipVersionCheck && declaredRange && options.dashboardVersion) {
    if (!satisfies(options.dashboardVersion, declaredRange)) {
      throw new PluginManifestError(
        $t('lib.plugins.manifest.validatePluginManifest.10', id, declaredRange, options.dashboardVersion)
      );
    }
  }

  return manifest;
}

/** Validates a contribution id (used across all register* methods). */
export function validateContributionId(pluginId: string, id: unknown): string {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-_]{0,63}$/i.test(id)) {
    throw new Error($t('lib.plugins.manifest.validateContributionId.1', pluginId));
  }
  return id;
}
