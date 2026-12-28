/** Only for operations on an individual object, never bucket listings. */
export function isMissingObject(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  return error.code === 'NoSuchKey' || error.code === 'NotFound' || error.code === 'NoSuchObject';
}
