import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enhanceScan, otsuThreshold, percentiles } from '../src/engine/image/scanEnhance.ts';
import { diffImages } from '../src/engine/image/pixelDiff.ts';
import type { RgbaImage } from '../src/engine/image/imageCodecs.ts';

function image(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** A grey "photo of paper" (200) with dark "ink" (60) in the left quarter. */
const photo = image(40, 20, (x) => (x < 10 ? [60, 62, 58] : [200, 198, 195]));

describe('Scan clean-up', () => {
  it('finds the threshold between ink and paper', () => {
    const hist = new Uint32Array(256);
    hist[60] = 100;
    hist[200] = 300;
    const t = otsuThreshold(hist);
    assert.ok(t >= 60 && t < 200, `threshold ${t}`);
    assert.deepEqual(percentiles(hist, 0.01), [60, 200]);
  });

  it('black & white turns paper white and ink black', () => {
    const out = enhanceScan(photo, 'bw');
    assert.deepEqual([...out.data.subarray(0, 4)], [0, 0, 0, 255]);
    assert.deepEqual([...out.data.subarray(out.data.length - 4)], [255, 255, 255, 255]);
    assert.equal(photo.data[0], 60, 'input is not modified');
  });

  it('document mode whitens the paper and keeps ink dark', () => {
    const out = enhanceScan(photo, 'document');
    const paper = out.data[(5 * 40 + 30) * 4];
    const ink = out.data[(5 * 40 + 2) * 4];
    assert.equal(paper, 255);
    assert.ok(ink < 40, `ink ${ink}`);
    assert.equal(enhanceScan(photo, 'none'), photo);
  });
});

describe('Visual diff', () => {
  it('reports identical pages as unchanged', () => {
    const d = diffImages(photo, photo);
    assert.equal(d.changed, 0);
    assert.equal(d.ratio, 0);
  });

  it('marks added ink green and removed ink red', () => {
    const a = image(10, 10, () => [255, 255, 255]);
    const b = image(10, 10, (x, y) => (x === 2 && y === 3 ? [0, 0, 0] : [255, 255, 255]));
    const added = diffImages(a, b);
    assert.equal(added.changed, 1);
    assert.deepEqual([...added.image.data.subarray((3 * 10 + 2) * 4, (3 * 10 + 2) * 4 + 3)], [22, 163, 74]);
    const removed = diffImages(b, a);
    assert.deepEqual([...removed.image.data.subarray((3 * 10 + 2) * 4, (3 * 10 + 2) * 4 + 3)], [220, 38, 38]);
    assert.equal(added.ratio, 0.01);
  });

  it('counts a size difference as changed area', () => {
    const d = diffImages(image(10, 10, () => [255, 255, 255]), image(10, 12, () => [255, 255, 255]));
    assert.equal(d.changed, 20);
    assert.equal(d.image.height, 10);
  });
});
