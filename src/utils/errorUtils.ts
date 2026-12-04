/**
 * Extract a human-readable error message from an unknown caught value.
 */
export function getErrorMessage(err: unknown, fallback = 'Operation failed'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}

/**
 * Convert a Uint8Array (potentially backed by SharedArrayBuffer) into a standard ArrayBuffer-backed Uint8Array for Blob constructors.
 */
export function toBlobUint8Array(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return new Uint8Array(bytes);
}
