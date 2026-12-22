import { apiUrl } from './api-base';

export type Library = { folders: string[]; locations: Record<string, string>; uploads: string[]; removed?: string[] };
export const child = (folder: string, name: string) => (folder ? folder + '/' + name : name);
export const safeName = (s: string) =>
  !!s &&
  s !== '.' &&
  s !== '..' &&
  !/[\\/]/.test(s) &&
  !Array.from(s).some((c) => c.charCodeAt(0) < 32) &&
  new TextEncoder().encode(s).length <= 150;

export async function digest(...fields: string[]) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fields.join('\0')));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function moveItem(lib: Library, key: string, target: string): Library | undefined {
  if (target && !lib.folders.includes(target)) return;
  if (!key.startsWith('folder:')) {
    if ((lib.locations[key] || '') === target) return;
    const locations = { ...lib.locations };
    if (target) locations[key] = target;
    else delete locations[key];
    return { ...lib, locations };
  }
  const old = key.slice(7);
  if (!lib.folders.includes(old) || target === old || target.startsWith(old + '/')) return;
  const dest = child(target, old.split('/').pop()!);
  if (lib.folders.includes(dest)) return;
  const replace = (s: string) => (s === old || s.startsWith(old + '/') ? dest + s.slice(old.length) : s);
  return {
    ...lib,
    folders: lib.folders.map(replace),
    locations: Object.fromEntries(Object.entries(lib.locations).map(([k, v]) => [k, replace(v)])),
  };
}

export async function libraryRequest(
  homeserver: string,
  userId: string,
  token: string,
  scope: string,
  next?: Library,
): Promise<Library> {
  const url = apiUrl('/api/matrix/artifact-library?' + new URLSearchParams({ userId, homeserver, scope }));
  const res = await fetch(url, {
    method: next ? 'PUT' : 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: next && JSON.stringify(next),
  });
  if (!next && res.status === 404) return { folders: [], locations: {}, uploads: [] };
  if (!res.ok) throw new Error('个人目录暂时不可用');
  if (next) return next;
  const data: Library = await res.json();
  if (
    !Array.isArray(data.folders) ||
    !data.folders.every((f) => typeof f === 'string') ||
    !Array.isArray(data.uploads) ||
    !data.uploads.every((s) => typeof s === 'string' && safeName(s)) ||
    (data.removed != null && (!Array.isArray(data.removed) || !data.removed.every(k => typeof k === "string"))) ||
    !data.locations ||
    typeof data.locations !== 'object' ||
    Array.isArray(data.locations) ||
    !Object.values(data.locations).every((s) => typeof s === 'string')
  )
    throw new Error('目录格式不兼容');
  return data;
}

// Only change this user's account data. Task evidence and personal uploads remain intact.
export function removeItem(lib: Library, key: string): Library {
  const folder = key.startsWith('folder:') ? key.slice(7) : undefined;
  if (folder !== undefined && !lib.folders.includes(folder)) return lib;
  const inside = (path: string) => folder !== undefined && (path === folder || path.startsWith(folder + '/'));
  const locations = { ...lib.locations };
  const ids = folder === undefined ? [key] : Object.keys(locations).filter(id => inside(locations[id]));
  const removed = new Set(lib.removed);
  const uploads = new Set(lib.uploads);
  for (const id of ids) {
    delete locations[id];
    if (id.startsWith('upload:')) uploads.delete(id.slice(7));
    else removed.add(id);
  }
  return { ...lib, folders: lib.folders.filter(path => !inside(path)), locations,
    removed: [...removed], uploads: [...uploads] };
}
