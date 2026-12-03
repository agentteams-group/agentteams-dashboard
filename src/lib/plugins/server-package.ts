import AdmZip from 'adm-zip';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validatePluginManifest, PluginManifestError } from './manifest';
import type { PluginManifest } from './types';
import { $t } from '@/lib/i18n';

/**
 * Server-side plugin package handling.
 *
 * A plugin package is a zip containing `plugin.json` plus the built entry
 * code (the Dashboard cannot compile plugin sources, so authors package the
 * output of `vite build`). Packages are unpacked into `public/plugins/<id>/`
 * where the existing `GET /api/dashboard/plugins` discovery route picks them
 * up and they are served as static assets alongside the Dashboard.
 *
 * Security: zip-slip (path traversal via entry names) is rejected, and both
 * the compressed and expanded sizes are bounded.
 */

const PLUGINS_DIR_NAME = 'plugins';
/** Compressed upload cap. */
export const MAX_ZIP_BYTES = 5 * 1024 * 1024;
/** Expanded package cap. */
export const MAX_EXPANDED_BYTES = 20 * 1024 * 1024;
/** Fallback entry candidates, tried when manifest.entry.dashboard is missing. */
const ENTRY_FALLBACKS = [
  'dist/main.js',
  'dist/index.js',
  'dist/main.mjs',
  'dist/index.mjs',
  'main.js',
  'index.js',
  'out/main.js',
  'build/main.js',
];

function safeEntryName(entryName: string, pluginId: string, pluginsDir: string): string {
  if (!entryName || entryName.includes('\\')) {
    throw new PluginManifestError($t('lib.plugins.server-package.safeEntryName.1', pluginId, entryName));
  }
  const normalized = entryName.split('/').filter(Boolean);
  if (normalized.some((seg) => seg === '..' || seg.includes('\0'))) {
    throw new PluginManifestError($t('lib.plugins.server-package.safeEntryName.2', pluginId, entryName));
  }
  const dest = path.join(pluginsDir, ...normalized);
  if (!dest.startsWith(pluginsDir + path.sep)) {
    throw new PluginManifestError($t('lib.plugins.server-package.safeEntryName.3', pluginId, entryName));
  }
  return dest;
}

/** Locates `plugin.json` inside the package (root, or any single top-level dir). */
function findManifestEntry(zip: AdmZip): AdmZip.IZipEntry | null {
  const candidates = zip
    .getEntries()
    .filter(
      (e) => !e.isDirectory && (e.entryName === 'plugin.json' || e.entryName.endsWith('/plugin.json'))
    );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.entryName.length - b.entryName.length);
  return candidates[0];
}

/**
 * Unpacks a plugin package zip into `public/plugins/<id>/` and returns the
 * plugin id plus the manifest URL it is now served from.
 */
export async function installPluginPackage(
  zipBuffer: Buffer,
  options: { pluginsDir?: string } = {}
): Promise<{
  id: string;
  manifestUrl: string;
  manifest: PluginManifest;
}> {
  const pluginsDir = options.pluginsDir ?? path.join(process.cwd(), 'public', PLUGINS_DIR_NAME);
  if (zipBuffer.length === 0) {
    throw new PluginManifestError($t('lib.plugins.server-package.installPluginPackage.1'));
  }
  if (zipBuffer.length > MAX_ZIP_BYTES) {
    throw new PluginManifestError($t('lib.plugins.server-package.installPluginPackage.2', Math.round(MAX_ZIP_BYTES / 1024 / 1024)));
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    throw new PluginManifestError($t('lib.plugins.server-package.installPluginPackage.3'));
  }

  // Locate + validate the manifest first, so a bad package is rejected before
  // anything touches disk.
  const manifestEntry = findManifestEntry(zip);
  if (!manifestEntry) {
    throw new PluginManifestError($t('lib.plugins.server-package.installPluginPackage.4'));
  }
  let manifest: PluginManifest;
  try {
    const raw = JSON.parse(manifestEntry.getData().toString('utf8'));
    manifest = validatePluginManifest(raw);
  } catch (err) {
    if (err instanceof PluginManifestError) throw err;
    throw new PluginManifestError($t('lib.plugins.server-package.installPluginPackage.5', err instanceof Error ? err.message : String(err)));
  }

  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const pluginDir = path.join(pluginsDir, manifest.id);

  // Reject path traversal / oversized expansion before writing.
  let expandedBytes = 0;
  for (const entry of zip.getEntries()) {
    safeEntryName(entry.entryName, manifest.id, pluginDir);
    if (!entry.isDirectory) expandedBytes += entry.header.size;
    if (expandedBytes > MAX_EXPANDED_BYTES) {
      throw new PluginManifestError(
        $t('lib.plugins.server-package.installPluginPackage.6', manifest.id, Math.round(MAX_EXPANDED_BYTES / 1024 / 1024))
      );
    }
  }

  // Write the package (id already validated by the manifest rules).
  await rm(pluginDir, { recursive: true, force: true });
  await mkdir(pluginDir, { recursive: true });
  try {
    for (const entry of zip.getEntries()) {
      const dest = safeEntryName(entry.entryName, manifest.id, pluginDir);
      if (entry.isDirectory) {
        await mkdir(dest, { recursive: true });
        continue;
      }
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, entry.getData());
    }
  } catch (err) {
    await rm(pluginDir, { recursive: true, force: true });
    throw new PluginManifestError($t('lib.plugins.server-package.installPluginPackage.7', err instanceof Error ? err.message : String(err)));
  }

  // Ensure the entry file actually exists; if not, fall back to a built entry
  // found in the package (common when authors forget to update plugin.json
  // after `vite build`).
  try {
    await ensureEntry(pluginDir, manifest);
  } catch (err) {
    await rm(pluginDir, { recursive: true, force: true });
    throw err;
  }

  return {
    id: manifest.id,
    manifestUrl: `${basePath}/plugins/${manifest.id}/plugin.json`,
    manifest,
  };
}

async function ensureEntry(pluginDir: string, manifest: PluginManifest): Promise<void> {
  const entry = manifest.entry.dashboard;
  const manifestPath = path.join(pluginDir, 'plugin.json');

  if (entry) {
    const candidate = path.resolve(pluginDir, ...entry.split('/').filter(Boolean));
    if (candidate.startsWith(pluginDir + path.sep)) {
      try {
        const s = await stat(candidate);
        if (s.isFile()) return; // declared entry exists — nothing to do
      } catch {
        // fall through to fallback scan
      }
    }
  }

  for (const fallback of ENTRY_FALLBACKS) {
    try {
      const s = await stat(path.join(pluginDir, fallback));
      if (s.isFile()) {
        manifest.entry.dashboard = fallback;
        await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
        return;
      }
    } catch {
      // keep scanning
    }
  }

  throw new PluginManifestError(
    $t('lib.plugins.server-package.ensureEntry.1', manifest.id, entry, ENTRY_FALLBACKS.join(' / '))
  );
}

/** Removes an installed server plugin package from `public/plugins/<id>/`. */
export async function removePluginPackage(
  id: string,
  options: { pluginsDir?: string } = {}
): Promise<void> {
  if (!/^[a-z0-9][a-z0-9-_]{0,63}$/.test(id)) {
    throw new PluginManifestError($t('lib.plugins.server-package.removePluginPackage.1'));
  }
  const pluginsDir = options.pluginsDir ?? path.join(process.cwd(), 'public', PLUGINS_DIR_NAME);
  const pluginDir = path.join(pluginsDir, id);
  await rm(pluginDir, { recursive: true, force: true });
}
