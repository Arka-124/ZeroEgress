import { describe, it } from 'node:test';
import assert from 'node:assert';
import { FORM_PRESETS, padJpeg, searchQuality, targetBox, describePreset } from '../src/engine/forms/formPresets.ts';

describe('Form presets', () => {
  it('every preset has a sane size window', () => {
    for (const p of FORM_PRESETS) {
      assert.ok(p.maxKB > 0, p.id);
      if (p.minKB) assert.ok(p.minKB < p.maxKB, p.id);
      if (p.squareMin) assert.ok(p.squareMax && p.squareMin <= p.squareMax, p.id);
    }
    assert.strictEqual(new Set(FORM_PRESETS.map((p) => p.id)).size, FORM_PRESETS.length);
  });

  it('describes a preset in one line', () => {
    const ibps = FORM_PRESETS.find((p) => p.id === 'ibps-photo')!;
    assert.strictEqual(describePreset(ibps), 'JPG · 200×230 px · 20–50 KB');
  });

  it('finds the highest quality that fits', async () => {
    // Fake encoder: size grows linearly with quality.
    const enc = async (q: number) => new Blob([new Uint8Array(Math.round(q * 100_000))]);
    const r = await searchQuality(enc, 50_000);
    assert.ok(r && r.blob.size <= 50_000);
    assert.ok(r!.quality > 0.45 && r!.quality <= 0.5);
    assert.strictEqual(await searchQuality(enc, 10_000), null);
    assert.strictEqual((await searchQuality(enc, 200_000))!.quality, 0.95);
  });

  it('pads a JPEG with comment segments up to the minimum', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
    const out = padJpeg(jpeg, 150_000);
    assert.ok(out.length >= 150_000 && out.length < 150_000 + 70_000);
    assert.deepStrictEqual([...out.subarray(0, 4)], [0xff, 0xd8, 0xff, 0xfe]);
    assert.deepStrictEqual([...out.subarray(-6)], [0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
    // Walk the segments: every COM length must match.
    let at = 2;
    while (out[at] === 0xff && out[at + 1] === 0xfe) at += 2 + ((out[at + 2] << 8) | out[at + 3]);
    assert.deepStrictEqual([...out.subarray(at, at + 2)], [0xff, 0xdb]);
    assert.strictEqual(padJpeg(jpeg, 4), jpeg);
  });

  it('picks the target box', () => {
    assert.deepStrictEqual(targetBox({ width: 200, height: 230 }, 4000, 3000), { width: 200, height: 230, crop: true });
    assert.deepStrictEqual(targetBox({ squareMin: 350, squareMax: 1000 }, 4000, 3000), { width: 1000, height: 1000, crop: true });
    assert.deepStrictEqual(targetBox({ squareMin: 600, squareMax: 1200 }, 400, 500), { width: 600, height: 600, crop: true });
    assert.deepStrictEqual(targetBox({}, 4800, 2400), { width: 2400, height: 1200, crop: false });
  });
});
