import type { LicensePayload } from './types.ts';
import { hexToBytes, base64UrlEncode } from './licenseVerifier.ts';

export const ROOT_PRIVATE_KEY_PKCS8_HEX =
  'REDACTED_OLD_ROTATED_PRIVATE_KEY';

/**
 * Pre-signed valid Enterprise Perpetual license key
 * Grants all pro features offline forever.
 */
export const SAMPLE_ENTERPRISE_KEY =
  'ZE-PRO.REDACTED.SAMPLE_KEY_SIGNED_BY_ROTATED_ROOT';

/**
 * Pre-signed valid Pro Developer perpetual license key
 */
export const SAMPLE_PRO_KEY =
  'ZE-PRO.REDACTED.SAMPLE_KEY_SIGNED_BY_ROTATED_ROOT';

/**
 * Pre-signed expired license key (expired in 2024) for compliance testing
 */
export const SAMPLE_EXPIRED_KEY =
  'ZE-PRO.REDACTED.SAMPLE_KEY_SIGNED_BY_ROTATED_ROOT';

/**
 * Pre-signed tampered license key (signature does not match modified payload)
 */
export const SAMPLE_TAMPERED_KEY =
  'ZE-PRO.REDACTED.SAMPLE_KEY_SIGNED_BY_ROTATED_ROOT';

/**
 * Generate and cryptographically sign a custom license key with the Ed25519 root private key
 */
export async function signLicensePayload(
  payload: LicensePayload,
  privateKeyPkcs8Hex = ROOT_PRIVATE_KEY_PKCS8_HEX
): Promise<string> {
  const privKeyBytes = hexToBytes(privateKeyPkcs8Hex);
  const cryptoSubtle = typeof crypto !== 'undefined' ? crypto.subtle : null;

  if (!cryptoSubtle) {
    throw new Error('WebCrypto API unavailable');
  }

  const privKey = await cryptoSubtle.importKey(
    'pkcs8',
    privKeyBytes as Uint8Array<ArrayBuffer>,
    { name: 'Ed25519' },
    false,
    ['sign']
  );

  const jsonStr = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(jsonStr);
  const signatureBuffer = await cryptoSubtle.sign(
    'Ed25519',
    privKey,
    payloadBytes as Uint8Array<ArrayBuffer>
  );

  const signatureBytes = new Uint8Array(signatureBuffer);
  return `ZE-PRO.${base64UrlEncode(payloadBytes)}.${base64UrlEncode(signatureBytes)}`;
}
