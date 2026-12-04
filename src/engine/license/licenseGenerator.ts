import type { LicensePayload } from './types.ts';
import { hexToBytes, base64UrlEncode } from './licenseVerifier.ts';

/**
 * Generate and cryptographically sign a license key with an Ed25519 PKCS#8 private key.
 * No private keys or pre-signed perpetual keys are stored in this repository.
 */
export async function signLicensePayload(
  payload: LicensePayload,
  privateKeyPkcs8Hex: string
): Promise<string> {
  if (!privateKeyPkcs8Hex) {
    throw new Error('An Ed25519 PKCS#8 private key is required to sign a license payload.');
  }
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
