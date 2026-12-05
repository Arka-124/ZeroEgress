import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DESKTOP_APP_URL,
  WEB_LIMITS,
  describeWebLimitReport,
  formatBytes,
  limitIntake,
  oversizeError,
  splitByWebLimits,
} from '../src/engine/webLimits.ts';
import { AUDIO_TARGETS, codecArgs, videoScaleFilter } from '../src/engine/media/codecArgs.ts';

const MB = 1024 * 1024;
// Only name and size matter to the limits, so no real bytes are needed.
const file = (name: string, size: number) => ({ name, size }) as unknown as File;

describe('Web app limits', () => {
  it('opens files up to 512 MB, 20 at a time, and saves video at up to 720p', () => {
    assert.equal(WEB_LIMITS.maxFileBytes, 512 * MB);
    assert.equal(WEB_LIMITS.maxFiles, 20);
    assert.equal(WEB_LIMITS.maxVideoShortSide, 720);
    assert.equal(DESKTOP_APP_URL, 'https://zero-egress-portal.vercel.app/#downloads');
  });

  it('leaves out files over the size limit and says which', () => {
    const { accepted, report } = splitByWebLimits([file('small.mp4', 10 * MB), file('film.mkv', 1.5 * 1024 * MB), file('edge.mov', 512 * MB)]);
    assert.deepEqual(accepted.map((f) => f.name), ['small.mp4', 'edge.mov']);
    assert.deepEqual(report?.tooLarge, [{ name: 'film.mkv', size: 1.5 * 1024 * MB }]);
    assert.equal(report?.overCount, 0);
    assert.deepEqual(describeWebLimitReport(report!), ['film.mkv (1.5 GB) is larger than the 512 MB the web app opens.']);
  });

  it('takes the first 20 files of a selection and counts the rest', () => {
    const many = Array.from({ length: 27 }, (_, i) => file(`photo-${i}.jpg`, MB));
    const { accepted, report } = splitByWebLimits(many);
    assert.equal(accepted.length, 20);
    assert.equal(accepted[0].name, 'photo-0.jpg');
    assert.equal(report?.overCount, 7);
    assert.deepEqual(describeWebLimitReport(report!), ['The web app takes 20 files at a time, so 7 files were not added.']);
  });

  it('fills only the room left in a queue', () => {
    const { accepted, report } = splitByWebLimits([file('a.pdf', MB), file('b.pdf', MB), file('c.pdf', MB)], 1);
    assert.deepEqual(accepted.map((f) => f.name), ['a.pdf']);
    assert.equal(report?.overCount, 2);

    const full = splitByWebLimits([file('d.pdf', MB)], 0);
    assert.equal(full.accepted.length, 0);
    assert.match(describeWebLimitReport(full.report!)[0], /queue already holds 20 files.*1 file was not added/);
    // A negative room (queue somehow over the limit) is treated as full.
    assert.equal(splitByWebLimits([file('e.pdf', MB)], -3).accepted.length, 0);
  });

  it('reports nothing when every file fits', () => {
    assert.equal(splitByWebLimits([file('a.mp3', MB)]).report, null);
    assert.equal(limitIntake([file('a.mp3', MB)]).length, 1);
  });

  it('names several oversized files without listing them all', () => {
    const big = ['a', 'b', 'c', 'd', 'e'].map((n) => file(`${n}.mov`, 600 * MB));
    const [line] = describeWebLimitReport(splitByWebLimits(big).report!);
    assert.equal(line, '5 files are larger than the 512 MB the web app opens: a.mov, b.mov, c.mov and 2 more.');
  });

  it('stops oversized files that reach an engine without passing intake', () => {
    assert.equal(oversizeError({ name: 'ok.mp4', size: 100 * MB }), null);
    const err = oversizeError({ name: 'huge.mp4', size: 2 * 1024 * MB });
    assert.match(err ?? '', /huge\.mp4 is 2\.0 GB, larger than the 512 MB the web app handles\. The desktop app has no size limit/);
  });

  it('formats sizes the way the notices print them', () => {
    assert.equal(formatBytes(512 * MB), '512 MB');
    assert.equal(formatBytes(3 * 1024 * MB), '3.0 GB');
    assert.equal(formatBytes(2048), '2 KB');
  });
});

describe('Video scaling', () => {
  // Evaluates the filter's width/height expressions the way FFmpeg's scale filter does.
  const evalScale = (filter: string, iw: number, ih: number) => {
    const body = filter.replace(/^scale=/, '').replaceAll('\\,', ',');
    const [w, h] = body.split(/:(?![^(]*\))/);
    const run = (expr: string) =>
      Function('iw', 'ih', 'min', 'trunc', `return ${expr};`)(iw, ih, Math.min, Math.trunc) as number;
    return [run(w), run(h)];
  };

  it('brings the shorter side down to 720 and never enlarges', () => {
    const cap = videoScaleFilter(720);
    assert.deepEqual(evalScale(cap, 1920, 1080), [1280, 720]);
    assert.deepEqual(evalScale(cap, 3840, 2160), [1280, 720]);
    assert.deepEqual(evalScale(cap, 1080, 1920), [720, 1280]); // portrait phone video
    assert.deepEqual(evalScale(cap, 640, 360), [640, 360]);
    assert.deepEqual(evalScale(cap, 1280, 720), [1280, 720]);
  });

  it('always rounds to even sizes, which 4:2:0 encoders need', () => {
    assert.deepEqual(evalScale(videoScaleFilter(), 641, 359), [640, 358]);
    assert.deepEqual(evalScale(videoScaleFilter(720), 2001, 1001), [1438, 720]);
  });

  it('applies the cap to every re-encoded video format but not to audio, stills or GIF', () => {
    for (const target of ['mp4', 'mov', 'm4v', 'mkv', 'ts', 'webm', 'ogv', 'avi', 'flv', 'wmv', 'mpeg', 'mpg']) {
      const args = codecArgs(target, '192k', { maxShortSide: 720 });
      assert.equal(args[args.indexOf('-vf') + 1], videoScaleFilter(720), target);
    }
    for (const target of AUDIO_TARGETS) assert.equal(codecArgs(target).includes('-vf'), false, target);
    assert.equal(codecArgs('gif', '192k', { maxShortSide: 720 }).join(' ').includes('720'), false);
    assert.equal(codecArgs('png', '192k', { maxShortSide: 720 }).join(' ').includes('720'), false);
    // Without a cap (desktop) the source resolution is kept, only rounded to even sizes.
    assert.deepEqual(codecArgs('mp4').slice(0, 2), ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2']);
  });
});

describe('desktop-only tools', async () => {
  const { DESKTOP_ONLY_TOOLS, desktopOnly, desktopOnlyConversion, desktopOnlyFormatError } = await import('../src/engine/webLimits.ts');

  it('reserves the pro tools for the desktop app in the browser', () => {
    for (const tool of ['ocr', 'redact', 'workflows', 'watch-folders', 'compare', 'receipts'] as const) {
      assert.equal(desktopOnly(tool), true, tool);
    }
    assert.ok(!('html-to-pdf' in DESKTOP_ONLY_TOOLS), 'HTML/Markdown to PDF stays on the web');
  });

  it('keeps everyday conversions on the web', () => {
    for (const [file, target] of [
      ['a.pdf', 'docx'], ['a.pdf', 'jpg'], ['a.pdf', 'txt'], ['a.docx', 'pdf'], ['a.md', 'pdf'], ['a.png', 'webp'],
      ['a.mp4', 'mp3'], ['a.zip', 'tar.gz'], ['a.png', 'zip'], ['a.tar.gz', 'zip'], ['a.svg', 'png'],
    ]) {
      assert.equal(desktopOnlyConversion(file, target), null, `${file} -> ${target}`);
    }
  });

  it('routes the gated conversions to their desktop tool', () => {
    assert.equal(desktopOnlyConversion('a.7z', 'zip'), 'archives-pro');
    assert.equal(desktopOnlyConversion('a.zip', '7z'), 'archives-pro');
    assert.equal(desktopOnlyConversion('disk.iso', 'tar'), 'archives-pro');
    assert.equal(desktopOnlyConversion('photo.CR2', 'jpg'), 'cad-raw');
    assert.equal(desktopOnlyConversion('plan.dxf', 'svg'), 'cad-raw');
    assert.equal(desktopOnlyConversion('font.ttf', 'woff2'), 'fonts');
    assert.equal(desktopOnlyConversion('logo.png', 'svg'), 'vector');
    assert.equal(desktopOnlyConversion('logo.svg', 'svg'), 'vector');
    assert.equal(desktopOnlyConversion('deck.pdf', 'PPTX'), 'pdf-to-ppt');
    assert.equal(desktopOnlyConversion('book.pdf', 'epub'), 'pdf-to-epub');
  });

  it('explains a gated job with a link to the desktop app', () => {
    const msg = desktopOnlyFormatError('a.rar', 'zip');
    assert.ok(msg?.includes('7-Zip, RAR & disk images') && msg.includes(DESKTOP_APP_URL), msg ?? '');
    assert.equal(desktopOnlyFormatError('a.pdf', 'docx'), null);
  });
});
