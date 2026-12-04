import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  ROOT_PUBLIC_KEY_HEX,
  verifyLicenseKey,
  base64UrlEncode,
} from '../src/engine/license/licenseVerifier.ts';
import { signLicensePayload } from '../src/engine/license/licenseGenerator.ts';
import { generateComplianceReport } from '../src/engine/license/complianceReport.ts';
import type { LicensePayload } from '../src/engine/license/types.ts';

function generateEphemeralEd25519Pair(): {
  publicKeyHex: string;
  privateKeyPkcs8Hex: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' });
  return {
    publicKeyHex: spki.subarray(spki.length - 32).toString('hex'),
    privateKeyPkcs8Hex: pkcs8.toString('hex'),
  };
}

test('Offline Ed25519 Cryptographic Licensing & Compliance Verification', async (t) => {
  const { publicKeyHex, privateKeyPkcs8Hex } = generateEphemeralEd25519Pair();

  const enterpriseKey = await signLicensePayload(
    {
      id: 'lic_test_enterprise',
      licensee: 'Enterprise Defense Systems & Air-Gap Compliance',
      organization: 'ZeroEgress Certified Defense Lab',
      tier: 'enterprise',
      issuedAt: '2026-10-01T00:00:00Z',
      expiresAt: null,
      entitlements: ['vector_pdf_redaction', 'on_device_ocr', 'automated_watch_folders'],
      airGappedVerified: true,
    },
    privateKeyPkcs8Hex
  );

  const proKey = await signLicensePayload(
    {
      id: 'lic_test_pro',
      licensee: 'Security Research Team',
      organization: 'ZeroEgress Research',
      tier: 'pro',
      issuedAt: '2026-10-10T00:00:00Z',
      expiresAt: null,
      entitlements: ['vector_pdf_redaction', 'on_device_ocr', 'automated_watch_folders'],
      airGappedVerified: true,
    },
    privateKeyPkcs8Hex
  );

  const expiredKey = await signLicensePayload(
    {
      id: 'lic_test_expired',
      licensee: 'Trial Evaluator',
      tier: 'evaluation',
      issuedAt: '2024-01-01T00:00:00Z',
      expiresAt: '2024-03-01T00:00:00Z',
      entitlements: ['vector_pdf_redaction'],
      airGappedVerified: true,
    },
    privateKeyPkcs8Hex
  );

  await t.test('loads rotated 32-byte root public key from shared config', () => {
    assert.equal(ROOT_PUBLIC_KEY_HEX.length, 64);
    assert.notEqual(
      ROOT_PUBLIC_KEY_HEX,
      '077aa4b7fc3a0e4eee848f5a74f885545ab50b96fe8c97bf8f92a90edcdac624',
      'Exposed legacy key must remain rotated'
    );
  });

  await t.test('verifies valid Enterprise Perpetual license key with all entitlements', async () => {
    const res = await verifyLicenseKey(enterpriseKey, publicKeyHex);
    assert.equal(res.isValid, true);
    assert.equal(res.status, 'valid');
    assert.ok(res.payload);
    assert.equal(res.payload.tier, 'enterprise');
    assert.equal(res.payload.licensee, 'Enterprise Defense Systems & Air-Gap Compliance');
    assert.equal(res.payload.expiresAt, null);
    assert.deepEqual(res.payload.entitlements, [
      'vector_pdf_redaction',
      'on_device_ocr',
      'automated_watch_folders',
    ]);
  });

  await t.test('verifies valid Pro Developer license key', async () => {
    const res = await verifyLicenseKey(proKey, publicKeyHex);
    assert.equal(res.isValid, true);
    assert.equal(res.status, 'valid');
    assert.ok(res.payload);
    assert.equal(res.payload.tier, 'pro');
  });

  await t.test('detects and flags expired license keys accurately', async () => {
    const res = await verifyLicenseKey(expiredKey, publicKeyHex);
    assert.equal(res.isValid, false);
    assert.equal(res.status, 'expired');
    assert.ok(res.payload);
    assert.match(res.error || '', /expired on 2024-03-01/);
  });

  await t.test('detects tampered payload data and rejects signature mismatch', async () => {
    const [, , sigPart] = enterpriseKey.split('.');
    const tamperedPayload = base64UrlEncode(
      new TextEncoder().encode(
        JSON.stringify({
          id: 'lic_tampered',
          licensee: 'Tampered',
          tier: 'enterprise',
          issuedAt: '2026-10-01T00:00:00Z',
          expiresAt: null,
          entitlements: ['vector_pdf_redaction'],
          airGappedVerified: true,
        })
      )
    );
    const res = await verifyLicenseKey(`ZE-PRO.${tamperedPayload}.${sigPart}`, publicKeyHex);
    assert.equal(res.isValid, false);
    assert.equal(res.status, 'invalid_signature');
    assert.match(res.error || '', /signature mismatch|verification failed/i);
  });

  await t.test('rejects keys signed by the old exposed keypair against the rotated root public key', async () => {
    const res = await verifyLicenseKey(enterpriseKey);
    assert.equal(res.isValid, false);
    assert.equal(res.status, 'invalid_signature');
  });

  await t.test('rejects malformed or empty license strings', async () => {
    const resEmpty = await verifyLicenseKey('');
    assert.equal(resEmpty.isValid, false);
    assert.equal(resEmpty.status, 'unlicensed');

    const resMalformed = await verifyLicenseKey('not-a-license-key');
    assert.equal(resMalformed.isValid, false);
    assert.equal(resMalformed.status, 'malformed');
  });

  await t.test('dynamically signs and verifies newly generated license payload', async () => {
    const customPayload: LicensePayload = {
      id: 'lic_audit_dynamic_' + Date.now(),
      licensee: 'National Laboratory Cyber Defense',
      organization: 'DoD Air-Gap Division',
      tier: 'enterprise',
      issuedAt: new Date().toISOString(),
      expiresAt: null,
      entitlements: ['vector_pdf_redaction', 'on_device_ocr'],
      airGappedVerified: true,
    };

    const signedKey = await signLicensePayload(customPayload, privateKeyPkcs8Hex);
    assert.ok(signedKey.startsWith('ZE-PRO.'));

    const verification = await verifyLicenseKey(signedKey, publicKeyHex);
    assert.equal(verification.isValid, true);
    assert.equal(verification.status, 'valid');
    assert.equal(verification.payload?.licensee, 'National Laboratory Cyber Defense');
    assert.deepEqual(verification.payload?.entitlements, [
      'vector_pdf_redaction',
      'on_device_ocr',
    ]);
  });

  await t.test('generates compliant corporate compliance audit report', async () => {
    const verification = await verifyLicenseKey(enterpriseKey, publicKeyHex);
    const report = generateComplianceReport(verification);

    assert.ok(report.reportId.startsWith('ZE-AUDIT-'));
    assert.equal(report.licenseStatus, 'valid');
    assert.equal(report.securityAudit.telemetryActive, false);
    assert.equal(report.securityAudit.externalHttpConnections, 0);
    assert.equal(report.cryptography.signatureVerifiedOffline, true);
    assert.equal(report.unlockedFeatures.vectorPdfRedaction, true);
    assert.equal(report.unlockedFeatures.onDeviceOcr, true);
    assert.equal(report.unlockedFeatures.automatedWatchFolders, true);
  });
});
