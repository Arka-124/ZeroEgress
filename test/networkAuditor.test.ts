import { describe, it } from 'node:test';
import assert from 'node:assert';
import { networkAuditor, isLocalUrl } from '../src/utils/networkAuditor.ts';

describe('Network Auditor & Air-Gap Egress Verification', () => {
  it('accurately classifies local vs external URLs across HTTP, WebSocket, and blob schemes', () => {
    const base = 'https://zero-egress.vercel.app/app';
    assert.strictEqual(isLocalUrl('/tessdata/eng.traineddata.gz', base), true);
    assert.strictEqual(isLocalUrl('blob:https://zero-egress.vercel.app/123', base), true);
    assert.strictEqual(isLocalUrl('data:text/plain;base64,SGVsbG8=', base), true);
    assert.strictEqual(isLocalUrl('https://zero-egress.vercel.app/assets/worker.js', base), true);

    assert.strictEqual(isLocalUrl('https://unpkg.com/@ffmpeg/core', base), false);
    assert.strictEqual(isLocalUrl('https://cdn.jsdelivr.net/npm/tesseract.js', base), false);
    assert.strictEqual(isLocalUrl('wss://telemetry.example.com/ws', base), false);
    // Ensure host substring spoofing in query string does not bypass origin check
    assert.strictEqual(isLocalUrl('https://evil.com/?ref=zero-egress.vercel.app', base), false);
  });

  it("counts the desktop app's own IPC bridge as local, only inside the desktop app", () => {
    const desktop = 'http://tauri.localhost/';
    assert.strictEqual(isLocalUrl('http://ipc.localhost/plugin%3Aupdater%7Ccheck', desktop, true), true);
    assert.strictEqual(isLocalUrl('ipc://localhost/get_system_capabilities', 'tauri://localhost/', true), true);
    assert.strictEqual(isLocalUrl('http://asset.localhost/C%3A/file.png', desktop, true), true);
    assert.strictEqual(isLocalUrl('https://evil.com/ipc.localhost', desktop, true), false);
    assert.strictEqual(isLocalUrl('http://ipc.localhost/x', 'https://zero-egress.vercel.app/', false), false);
  });

  it('reports 100% air-gapped status with zero external egress initially', () => {
    const report = networkAuditor.getReport();
    assert.strictEqual(report.externalEgressCount, 0, 'No external egress calls made');
    assert.strictEqual(report.externalBytesSent, 0, '0 bytes transmitted to external hosts');
    assert.strictEqual(report.isAirGapped, true, 'Air-gapped status confirmed');
    assert.strictEqual(typeof report.lastCheckedAt, 'number');
  });

  it('allows subscription to audit reports and unregisters cleanly', () => {
    let callCount = 0;
    const unsubscribe = networkAuditor.subscribe((report) => {
      callCount++;
      assert.strictEqual(typeof report.isAirGapped, 'boolean');
    });

    assert.ok(callCount >= 1, 'Subscriber called immediately on registration');
    unsubscribe();
  });
});
