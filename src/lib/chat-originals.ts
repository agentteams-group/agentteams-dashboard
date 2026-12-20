// Store only complete Matrix originals. User-editable workspace paths and
// signed links must stay live. No access tokens in keys or values.
const budget = 512 * 1024 * 1024;
const revoked = new Set<string>();
let connection: Promise<IDBDatabase> | undefined;

function database() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('agentteams-chat-originals', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('files');
      store.createIndex('time', 'time');
      store.createIndex('session', 'session');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); connection = undefined; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function clearOriginals(session: string) {
  revoked.add(session);
  try {
    const db = await database();
    const tx = db.transaction('files', 'readwrite');
    const cursor = tx.objectStore('files').index('session').openCursor(session);
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (row) { row.delete(); row.continue(); }
    };
    await new Promise<void>(resolve => { tx.oncomplete = tx.onabort = () => resolve(); });
  } catch { /* Rotating session keys also prevent reuse. */ }
}

export async function cachedOriginal(key: string): Promise<Blob | undefined> {
  if (!key) return;
  try {
    const db = await database();
    return await new Promise<Blob | undefined>(resolve => {
      const tx = db.transaction('files', 'readwrite');
      const store = tx.objectStore('files');
      const request = store.get(key);
      tx.onabort = () => resolve(undefined);
      request.onsuccess = () => {
        const item = request.result;
        if (!item || revoked.has(item.session) || !item.blob?.size) return resolve(undefined);
        store.put({ ...item, time: Date.now() }, key);
        resolve(item.blob);
      };
    });
  } catch { return; }
}

export async function rememberOriginal(key: string, response: Response) {
  if (!key || response.status !== 200 || response.headers.has('content-range')) return;
  try {
    const [session] = JSON.parse(key);
    const size = Number(response.headers.get('content-length'));
    if (size > budget || revoked.has(session)) return;
    const blob = await response.blob();
    if (!blob.size || blob.size > budget || (size && !response.headers.has('content-encoding') && size !== blob.size)) return;
    const db = await database();
    if (revoked.has(session)) return;
    const tx = db.transaction('files', 'readwrite');
    const store = tx.objectStore('files');
    store.put({ session, time: Date.now(), blob }, key);
    const cursor = store.index('time').openCursor(null, 'prev');
    let left = budget, count = 0;
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      if (++count > 512 || row.value.blob.size > left) row.delete();
      else left -= row.value.blob.size;
      row.continue();
    };
    await new Promise<void>(resolve => { tx.oncomplete = tx.onabort = () => resolve(); });
  } catch { /* Storage quota and private browsing must not block playback. */ }
}
