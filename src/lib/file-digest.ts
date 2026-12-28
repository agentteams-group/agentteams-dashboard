// Content IDs and conditional deletes must agree with the server on HTTP too.
// Keep Web Crypto on secure origins and load the fallback only when unavailable.
export async function fileDigest(data: Blob | Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  let bytes: Uint8Array;
  if (subtle) {
    const input = data instanceof Uint8Array ? data : await data.arrayBuffer();
    bytes = new Uint8Array(await subtle.digest('SHA-256', input));
  } else {
    const { sha256 } = await import('@noble/hashes/sha2.js');
    if (data instanceof Uint8Array) {
      bytes = sha256(data);
    } else {
      const hash = sha256.create();
      const chunk = 1024 * 1024;
      for (let offset = 0; offset < data.size; offset += chunk) {
        hash.update(new Uint8Array(await data.slice(offset, offset + chunk).arrayBuffer()));
      }
      bytes = hash.digest();
    }
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
