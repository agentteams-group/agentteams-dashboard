import { createHash, randomUUID, randomInt } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { configFilePath } from './backend-config';
import { avatarAssetPath, builtInAvatarCatalog, defaultAvatarPreset, defaultAvatarSeries, type AvatarCatalog, type AvatarKind } from './avatars';

function avatarAssetsDir() {
  return join(process.cwd(), 'public', 'avatars');
}

export async function readAvatarCatalog(kind: AvatarKind): Promise<AvatarCatalog> {
  const builtIn = builtInAvatarCatalog(kind);
  if (kind === 'agent') return builtIn;
  try {
    const local: AvatarCatalog = JSON.parse(await readFile(join(avatarAssetsDir(), 'local', 'catalog.json'), 'utf8'));
    return {
      series: [...local.series, ...builtIn.series],
      presets: [...local.presets.filter(({ id }) => /^local-[a-z0-9-]+$/.test(id)), ...builtIn.presets],
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return builtIn;
  }
}

export function readAvatarPreset(preset: string) {
  return readFile(join(avatarAssetsDir(), avatarAssetPath(preset)));
}

function avatarPath(kind: AvatarKind, name: string) {
  const key = createHash('sha256').update(`${kind}:${name}`).digest('hex');
  return join(dirname(configFilePath()), 'avatars', `${key}.png`);
}

export async function readAvatar(kind: AvatarKind, name: string) {
  try {
    return await readFile(avatarPath(kind, name));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return readAvatarPreset(defaultAvatarPreset(kind, name));
  }
}

async function writeAvatarFile(target: string, image: Buffer) {
  const temp = `${target}.${randomUUID()}.tmp`;
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temp, image, { mode: 0o600, flag: 'wx' });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

export function writeAvatar(kind: AvatarKind, name: string, image: Buffer) {
  return writeAvatarFile(avatarPath(kind, name), image);
}

const sourceDigest = (image: Buffer) => createHash('sha256').update(image).digest();
const motionPath = (name: string) => avatarPath('agent', name) + '.motion';

/** An empty result records that this image should keep its static appearance. */
export async function readAvatarMotion(name: string, source: Buffer) {
  try {
    const saved = await readFile(motionPath(name));
    const digest = sourceDigest(source);
    return digest.equals(saved.subarray(0, digest.length)) ? saved.subarray(digest.length) : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function writeAvatarMotion(name: string, source: Buffer, result: Buffer) {
  if (!(await readAvatar('agent', name)).equals(source)) return;
  await writeAvatarFile(motionPath(name), Buffer.concat([sourceDigest(source), result]));
}

export async function assignRandomAvatar(kind: AvatarKind, name: string) {
  const series = defaultAvatarSeries(kind);
  const choices = builtInAvatarCatalog(kind).presets.filter(preset => preset.series === series);
  await writeAvatar(kind, name, await readAvatarPreset(choices[randomInt(choices.length)].id));
}

export async function assignAvatarAfterCreate(response: Response, kind: AvatarKind) {
  if (response.status !== 201) return;
  try {
    const { name } = await response.clone().json();
    if (typeof name === 'string' && name) await assignRandomAvatar(kind, name);
  } catch {
    // The resource already exists. Its deterministic fallback still renders.
    console.warn('[avatars] Could not store the default avatar for a new account');
  }
}
