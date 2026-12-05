import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBmp, encodeIco, encodeGif, encodeTiff, decodeTiff, decodePsd, type RgbaImage } from '../src/engine/image/imageCodecs.ts';
import { codecArgs, explainFfmpegFailure, AUDIO_TARGETS, VIDEO_TARGETS, MEDIA_MIME } from '../src/engine/media/codecArgs.ts';
import { sevenZipCreate, sevenZipExtract, sevenZipList, SEVEN_ZIP_WRITE } from '../src/engine/archives/sevenZip.ts';

const pixels = (w: number, h: number, alpha = 255): RgbaImage => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([i * 10, 255 - i * 10, (i * 37) % 256, alpha], i * 4);
  return { width: w, height: h, data };
};

describe('Image codecs', () => {
  it('writes 24-bit BMPs bottom-up in BGR order', () => {
    const bmp = encodeBmp(pixels(3, 2));
    const v = new DataView(bmp.buffer);
    assert.equal(String.fromCharCode(bmp[0], bmp[1]), 'BM');
    assert.equal(v.getUint32(2, true), bmp.length);
    assert.equal(v.getUint16(28, true), 24);
    const rowSize = 12; // 3 px × 3 bytes = 9, padded to 12
    assert.equal(bmp.length, 54 + rowSize * 2);
    // First pixel of the top row lives in the last stored row.
    const top = 54 + rowSize;
    assert.deepEqual([...bmp.subarray(top, top + 3)], [0, 255, 0]);
  });

  it('writes 32-bit BMPs with an alpha mask when needed', () => {
    const bmp = encodeBmp(pixels(2, 2, 128));
    const v = new DataView(bmp.buffer);
    assert.equal(v.getUint16(28, true), 32);
    assert.equal(v.getUint32(30, true), 3);
    assert.equal(v.getUint32(66, true), 0xff000000);
    assert.equal(bmp[14 + 108 + 3], 128);
  });

  it('packs PNG images into an ICO directory', () => {
    const png = (n: number) => new Uint8Array(n).fill(7);
    const ico = encodeIco([
      { width: 256, height: 256, png: png(30) },
      { width: 16, height: 16, png: png(10) },
    ]);
    const v = new DataView(ico.buffer);
    assert.deepEqual([v.getUint16(0, true), v.getUint16(2, true), v.getUint16(4, true)], [0, 1, 2]);
    assert.equal(ico[6], 16);
    assert.equal(ico[22], 0, '256 is stored as 0');
    assert.equal(v.getUint32(6 + 12, true), 38, 'first image follows the directory');
    assert.equal(ico.length, 38 + 40);
    assert.throws(() => encodeIco([]), /at least one/);
  });

  it('encodes looping animated GIFs with transparency', () => {
    const gif = encodeGif([pixels(4, 4), pixels(4, 4, 0)], { delayMs: 200 });
    const text = new TextDecoder('latin1').decode(gif);
    assert.ok(text.startsWith('GIF89a'));
    assert.ok(text.includes('NETSCAPE2.0'));
    assert.equal(gif[gif.length - 1], 0x3b, 'trailer');
    assert.throws(() => encodeGif([pixels(2, 2), pixels(3, 3)]), /same size/);
  });

  it('round-trips TIFF', () => {
    const img = pixels(5, 3);
    const [back] = decodeTiff(encodeTiff(img));
    assert.equal(back.width, 5);
    assert.equal(back.height, 3);
    assert.deepEqual([...back.data], [...img.data]);
  });

  it('reads raw and RLE Photoshop composites', () => {
    const build = (compression: 0 | 1) => {
      const w = 3;
      const h = 2;
      const channels = 3;
      const planes = [
        [10, 20, 30, 40, 50, 60],
        [1, 2, 3, 4, 5, 6],
        [200, 200, 200, 200, 200, 200],
      ];
      const body: number[] = [];
      if (compression === 0) {
        planes.forEach((p) => body.push(...p));
      } else {
        const rows: number[][] = [];
        for (const p of planes) {
          for (let r = 0; r < h; r++) {
            const row = p.slice(r * w, r * w + w);
            // Literal run for channel 0/1, repeat run for the flat channel 2.
            rows.push(row.every((x) => x === row[0]) ? [(1 - w) & 0xff, row[0]] : [w - 1, ...row]);
          }
        }
        rows.forEach((r) => body.push((r.length >> 8) & 0xff, r.length & 0xff));
        rows.forEach((r) => body.push(...r));
      }
      const header = [
        ...'8BPS'.split('').map((c) => c.charCodeAt(0)), 0, 1, 0, 0, 0, 0, 0, 0, 0, channels,
        0, 0, 0, h, 0, 0, 0, w, 0, 8, 0, 3,
        0, 0, 0, 0, // colour mode data
        0, 0, 0, 0, // image resources
        0, 0, 0, 0, // layers
        0, compression,
      ];
      return new Uint8Array([...header, ...body]);
    };
    for (const c of [0, 1] as const) {
      const img = decodePsd(build(c));
      assert.equal(img.width, 3);
      assert.deepEqual([...img.data.subarray(0, 8)], [10, 1, 200, 255, 20, 2, 200, 255], `compression ${c}`);
      assert.deepEqual([...img.data.subarray(20, 24)], [60, 6, 200, 255]);
    }
    assert.throws(() => decodePsd(new Uint8Array(40)), /not a Photoshop/);
  });
});

describe('Media encoder settings', () => {
  it('has an encoder for every offered audio and video target', () => {
    for (const t of [...AUDIO_TARGETS, ...VIDEO_TARGETS]) {
      const args = codecArgs(t);
      assert.ok(args.length > 0, t);
      assert.ok(MEDIA_MIME[t], `mime for ${t}`);
    }
    for (const t of AUDIO_TARGETS) assert.ok(codecArgs(t).includes('-vn'), `${t} drops video`);
    assert.deepEqual(codecArgs('mp3', '320k'), ['-vn', '-c:a', 'libmp3lame', '-b:a', '320k']);
    assert.throws(() => codecArgs('amr'), /not supported/);
  });
});

describe('7-Zip archives', () => {
  const enc = new TextEncoder();
  const files = [
    { path: 'docs/readme.txt', data: enc.encode('hello '.repeat(500)) },
    { path: 'a.bin', data: new Uint8Array([1, 2, 3, 4]) },
  ];
  const summary = (list: { path: string; data: Uint8Array }[]) => list.map((f) => `${f.path}:${f.data.length}`).sort();

  it('round-trips every writable container', async () => {
    for (const format of SEVEN_ZIP_WRITE.filter((f) => !['gz', 'bz2', 'xz'].includes(f))) {
      const archive = await sevenZipCreate(files, format, { level: 5 });
      assert.deepEqual(summary(await sevenZipExtract(archive, `x.${format}`)), ['a.bin:4', 'docs/readme.txt:3000'], format);
    }
  });

  it('compresses single files and refuses several', async () => {
    for (const format of ['gz', 'bz2', 'xz'] as const) {
      const archive = await sevenZipCreate([files[0]], format);
      assert.deepEqual(summary(await sevenZipExtract(archive, `readme.txt.${format}`)), ['readme.txt:3000'], format);
    }
    await assert.rejects(sevenZipCreate(files, 'gz'), /single file/);
  });

  it('encrypts 7z and ZIP with AES-256 and needs the password back', async () => {
    const locked = await sevenZipCreate(files, '7z', { password: 's3cret' });
    await assert.rejects(sevenZipExtract(locked, 'l.7z'), /password-protected/);
    await assert.rejects(sevenZipExtract(locked, 'l.7z', 'wrong'), /password is wrong/);
    assert.deepEqual(summary(await sevenZipExtract(locked, 'l.7z', 's3cret')), ['a.bin:4', 'docs/readme.txt:3000']);
    const listed = await sevenZipList(locked, 'l.7z', 's3cret');
    assert.ok(listed.every((e) => e.encrypted));
    const zip = await sevenZipCreate(files, 'zip', { password: 'pw' });
    assert.equal((await sevenZipExtract(zip, 'z.zip', 'pw')).length, 2);
    await assert.rejects(sevenZipCreate(files, 'tar', { password: 'x' }), /7z and ZIP/);
  });

  it('rejects files that are not archives and unsafe paths', async () => {
    await assert.rejects(sevenZipExtract(new Uint8Array(100), 'bad.7z'), /not an archive/);
    await assert.rejects(sevenZipCreate([{ path: '../', data: new Uint8Array(1) }], 'zip'), /Invalid file name/);
  });
});

describe('FFmpeg failure messages', () => {
  it('names AV1 input instead of the generic last line', () => {
    const log = [
      '[av1 @ 0xdf0070] Missing Sequence Header.',
      'Error while decoding stream #0:0: Invalid data found when processing input',
      'Cannot determine format of input stream 0:0 after EOF',
      'Error marking filters as finished',
      'Conversion failed!',
      'Aborted()',
    ];
    assert.match(explainFfmpegFailure(log) ?? '', /AV1.*cannot decode/);
  });

  it('explains damaged files, empty outputs and other decoders', () => {
    assert.match(explainFfmpegFailure(['[mov,mp4,m4a,3gp,3g2,mj2 @ 0x1] moov atom not found', 'Conversion failed!']) ?? '', /damaged/);
    assert.match(explainFfmpegFailure(['Output file #0 does not contain any stream', 'Conversion failed!']) ?? '', /no audio or video stream/);
    assert.match(explainFfmpegFailure(['[hevc @ 0x2] Error parsing NAL unit', 'Error while decoding stream #0:0: Invalid data found when processing input']) ?? '', /HEVC stream could not be decoded/);
  });

  it('falls back to the most specific error line, or nothing', () => {
    assert.equal(
      explainFfmpegFailure([
        '[libx264 @ 0x3] width not divisible by 2 (161x120)',
        'Error initializing output stream 0:0 -- Error while opening encoder for output stream #0:0 - maybe incorrect parameters such as bit_rate, rate, width or height',
        'Conversion failed!',
      ]),
      'width not divisible by 2 (161x120)'
    );
    assert.match(explainFfmpegFailure(["Unknown encoder 'libfoo'", 'Conversion failed!']) ?? '', /Unknown encoder/);
    assert.equal(explainFfmpegFailure(['Conversion failed!']), null);
    assert.equal(explainFfmpegFailure([]), null);
  });
});
