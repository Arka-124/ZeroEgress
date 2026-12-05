#!/usr/bin/env node
/**
 * Fetches the FFmpeg the desktop installers bundle, so nobody has to install it by hand.
 *
 *   node scripts/fetch-ffmpeg.mjs [target-triple]
 *
 * Writes, for Tauri's `externalBin` (see src-tauri/tauri.ffmpeg.conf.json):
 *   src-tauri/binaries/zeroegress-ffmpeg-<target-triple>[.exe]   the program
 *   src-tauri/binaries/FFMPEG-LICENSE.txt                         license and build notes
 *
 * Every download is checked against the SHA-256 pinned below before it is used. Without an
 * argument the script fetches the build for this machine. The release workflow runs it for
 * each installer; CI runs it to test conversions with the exact binary that ships.
 *
 * Builds: ffmpeg-static b6.1.1 (static, GPL), one source for every platform the installers
 * cover. Windows is gyan.dev's 6.1.1 essentials build, Linux johnvansickle.com's 7.0.2,
 * Intel macOS evermeet.cx's 8.0 and Apple silicon osxexperts.net's build. To update, pick a
 * new release, then replace RELEASE and every sha256 (the GitHub release page lists them).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const RELEASE = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1';

/** Tauri target triple → ffmpeg-static asset and the SHA-256 of each file used. */
const BUILDS = {
  'x86_64-pc-windows-msvc': {
    asset: 'win32-x64',
    gz: '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
    license: '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903',
    readme: 'a636a7183c58006351acbaf35303c0ed85c6e1320fd4e80de453ba6157de6311',
  },
  'aarch64-apple-darwin': {
    asset: 'darwin-arm64',
    gz: '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa',
    license: 'cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2',
    readme: '05ba4b92c96605434b1aaae3eedf5a2c280c9607bf78ffca9a5b536d9af2dc6a',
  },
  'x86_64-apple-darwin': {
    asset: 'darwin-x64',
    gz: '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106',
    license: '2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af',
    readme: 'e88a0325f8e5b75210355e37341824f074d3cd82def2125be54c914b62848a36',
  },
  'x86_64-unknown-linux-gnu': {
    asset: 'linux-x64',
    gz: 'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa',
    license: '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903',
    readme: '72f4b1b06d419d22ace6e7cc75f06826f90737345aa0b1736158929f4aacc537',
  },
  'aarch64-unknown-linux-gnu': {
    asset: 'linux-arm64',
    gz: '754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0',
    license: '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903',
    readme: 'd6777d2fd276b23f0ac6666fa619e88ffe4826521881c7ff83836e30cb4acec2',
  },
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'src-tauri', 'binaries');

function hostTriple() {
  try {
    const host = /^host:\s*(\S+)/m.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))?.[1];
    if (host) return host;
  } catch {
    // No Rust toolchain: derive the triple from Node's view of the machine.
  }
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch];
  const os = { win32: 'pc-windows-msvc', darwin: 'apple-darwin', linux: 'unknown-linux-gnu' }[process.platform];
  return `${arch}-${os}`;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function download(name, expected) {
  const url = `${RELEASE}/${name}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`${url} answered ${res.status} ${res.statusText}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      const actual = sha256(bytes);
      if (actual !== expected) throw new Error(`${name}: SHA-256 is ${actual}, expected ${expected}. Refusing to use it.`);
      return bytes;
    } catch (err) {
      if (attempt >= 3 || String(err).includes('Refusing')) throw err;
      console.warn(`${name}: ${err.message ?? err}; retrying`);
    }
  }
}

const triple = process.argv[2] || hostTriple();
const build = BUILDS[triple];
if (!build) {
  console.error(`No bundled FFmpeg for ${triple}. Known targets: ${Object.keys(BUILDS).join(', ')}`);
  process.exit(1);
}

const exe = triple.includes('windows') ? '.exe' : '';
const target = path.join(OUT_DIR, `zeroegress-ffmpeg-${triple}${exe}`);
const stamp = `${target}.sha256`;
fs.mkdirSync(OUT_DIR, { recursive: true });

if (fs.existsSync(target) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === build.gz) {
  console.log(`${path.relative(ROOT, target)} is already the pinned build`);
} else {
  const program = gunzipSync(await download(`ffmpeg-${build.asset}.gz`, build.gz));
  fs.writeFileSync(target, program, { mode: 0o755 });
  fs.chmodSync(target, 0o755);
  fs.writeFileSync(stamp, `${build.gz}\n`);
  console.log(`Wrote ${path.relative(ROOT, target)} (${(program.length / 1048576).toFixed(1)} MB)`);
}

const [license, readme] = await Promise.all([
  download(`${build.asset}.LICENSE`, build.license),
  download(`${build.asset}.README`, build.readme),
]);
const notice = `ZeroEgress desktop includes FFmpeg (https://ffmpeg.org), installed next to the app as
"zeroegress-ffmpeg" and run as a separate program for audio and video conversion.

FFmpeg is free software licensed under the GNU General Public License; this build is GPL
(the license text follows). Its source code is available from https://ffmpeg.org/download.html
and https://github.com/FFmpeg/FFmpeg; the build notes below name the exact version, source
revision and configuration.

This copy: ${RELEASE}/ffmpeg-${build.asset}.gz
SHA-256 of that download: ${build.gz}

=============================== Build notes ===============================

${readme.toString('utf8').trim()}

================================= License =================================

${license.toString('utf8').trim()}
`;
fs.writeFileSync(path.join(OUT_DIR, 'FFMPEG-LICENSE.txt'), notice);
console.log(`Wrote ${path.relative(ROOT, path.join(OUT_DIR, 'FFMPEG-LICENSE.txt'))}`);
