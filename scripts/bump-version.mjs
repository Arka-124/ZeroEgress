#!/usr/bin/env node
/**
 * Automated two-part (MAJOR.MINOR) version bumper & changelog updater for ZeroEgress.
 *
 * Usage:
 *   node scripts/bump-version.mjs minor "Summary of minor change"
 *   node scripts/bump-version.mjs major "Summary of major change"
 *   npm run version:minor -- "Summary of minor change"
 *   npm run version:major -- "Summary of major change"
 *
 * Options:
 *   --dry-run   Preview the next version and files that would be updated without writing.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const positional = args.filter((a) => !a.startsWith('--'));
const bumpType = (positional[0] || '').toLowerCase();
const changeNote = positional.slice(1).join(' ').trim();

if (bumpType !== 'major' && bumpType !== 'minor') {
  console.error('Usage: node scripts/bump-version.mjs <major|minor> ["Change description"] [--dry-run]');
  process.exit(1);
}

function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function writeFileIfChanged(relPath, nextContent) {
  const fullPath = path.join(ROOT, relPath);
  const prevContent = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
  if (prevContent === nextContent) return false;
  if (!dryRun) {
    fs.writeFileSync(fullPath, nextContent, 'utf8');
  }
  return true;
}

const pkg = readJson('package.json');
const match = String(pkg.version || '').trim().match(/^(\d+)\.(\d+)/);
if (!match) {
  console.error(`Invalid current version in package.json: "${pkg.version}"`);
  process.exit(1);
}

const currentMajor = Number.parseInt(match[1], 10);
const currentMinor = Number.parseInt(match[2], 10);
const currentVersion = `${currentMajor}.${currentMinor}`;

const nextMajor = bumpType === 'major' ? currentMajor + 1 : currentMajor;
const nextMinor = bumpType === 'major' ? 0 : currentMinor + 1;
const nextVersion = `${nextMajor}.${nextMinor}`;
const nextSemverForRust = `${nextVersion}.0`; // Cargo & Tauri schemas require 3-part semver

const updatedFiles = [];

// 1. package.json
{
  const pkgPath = path.join(ROOT, 'package.json');
  const raw = fs.readFileSync(pkgPath, 'utf8');
  const updated = raw.replace(
    /("version"\s*:\s*")([^"]+)(")/,
    `$1${nextVersion}$3`
  );
  if (writeFileIfChanged('package.json', updated)) updatedFiles.push('package.json');
}

// 2. package-lock.json (root version fields)
if (fs.existsSync(path.join(ROOT, 'package-lock.json'))) {
  const lockPath = path.join(ROOT, 'package-lock.json');
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  let changed = false;
  if (lock.version !== nextVersion) {
    lock.version = nextVersion;
    changed = true;
  }
  if (lock.packages && lock.packages[''] && lock.packages[''].version !== nextVersion) {
    lock.packages[''].version = nextVersion;
    changed = true;
  }
  if (changed) {
    if (!dryRun) {
      fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
    }
    updatedFiles.push('package-lock.json');
  }
}

// 3. src/components/Header.tsx
{
  const headerPath = path.join(ROOT, 'src/components/Header.tsx');
  if (fs.existsSync(headerPath)) {
    const raw = fs.readFileSync(headerPath, 'utf8');
    const updated = raw.replace(/\bv-\d+\.\d+(?:\.\d+)?\b/, `v-${nextVersion}`);
    if (writeFileIfChanged('src/components/Header.tsx', updated)) {
      updatedFiles.push('src/components/Header.tsx');
    }
  }
}

// 4. src-tauri/Cargo.toml
{
  const cargoPath = path.join(ROOT, 'src-tauri/Cargo.toml');
  if (fs.existsSync(cargoPath)) {
    const raw = fs.readFileSync(cargoPath, 'utf8');
    const updated = raw.replace(
      /^(version\s*=\s*")([^"]+)(")/m,
      `$1${nextSemverForRust}$3`
    );
    if (writeFileIfChanged('src-tauri/Cargo.toml', updated)) {
      updatedFiles.push('src-tauri/Cargo.toml');
    }
  }
}

// 5. src-tauri/tauri.conf.json
{
  const tauriConfPath = path.join(ROOT, 'src-tauri/tauri.conf.json');
  if (fs.existsSync(tauriConfPath)) {
    const raw = fs.readFileSync(tauriConfPath, 'utf8');
    const updated = raw.replace(
      /("version"\s*:\s*")([^"]+)(")/,
      `$1${nextSemverForRust}$3`
    );
    if (writeFileIfChanged('src-tauri/tauri.conf.json', updated)) {
      updatedFiles.push('src-tauri/tauri.conf.json');
    }
  }
}

// 6. CHANGELOG.md
{
  const changelogPath = path.join(ROOT, 'CHANGELOG.md');
  const today = new Date().toISOString().slice(0, 10);
  const label = bumpType === 'major' ? 'Major' : 'Minor';
  const bullet = changeNote || `Release v${nextVersion}.`;
  const entry = `## [${nextVersion}] - ${today} (${label})\n### Changed\n- ${bullet}\n\n---\n\n`;

  if (fs.existsSync(changelogPath)) {
    const raw = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
    const marker = '---\n\n';
    const idx = raw.indexOf(marker);
    const updated =
      idx !== -1
        ? `${raw.slice(0, idx + marker.length)}${entry}${raw.slice(idx + marker.length)}`
        : `${raw.trimEnd()}\n\n${entry}`;
    if (writeFileIfChanged('CHANGELOG.md', updated)) {
      updatedFiles.push('CHANGELOG.md');
    }
  }
}

// 7. Sync ../ZeroEgress-Portal/src/data/releases.ts and rootPublicKey.json if sibling repo exists
{
  const portalReleasesPath = path.resolve(ROOT, '..', 'ZeroEgress-Portal', 'src', 'data', 'releases.ts');
  if (fs.existsSync(portalReleasesPath)) {
    const raw = fs.readFileSync(portalReleasesPath, 'utf8');
    const updated = raw
      .replace(/export const APP_VERSION = 'v[^']+'/, `export const APP_VERSION = 'v${nextVersion}'`)
      .replace(/ZeroEgress-v\d+\.\d+(?:\.\d+)?-/g, `ZeroEgress-v${nextVersion}-`);
    if (raw !== updated) {
      if (!dryRun) {
        fs.writeFileSync(portalReleasesPath, updated, 'utf8');
      }
      updatedFiles.push('../ZeroEgress-Portal/src/data/releases.ts');
    }
  }

  const appPubKeyPath = path.join(ROOT, 'src', 'engine', 'license', 'rootPublicKey.json');
  const portalPubKeyPath = path.resolve(ROOT, '..', 'ZeroEgress-Portal', 'src', 'utils', 'rootPublicKey.json');
  if (fs.existsSync(appPubKeyPath) && fs.existsSync(path.dirname(portalPubKeyPath))) {
    const pubKeyContent = fs.readFileSync(appPubKeyPath, 'utf8');
    const prevPortalKey = fs.existsSync(portalPubKeyPath) ? fs.readFileSync(portalPubKeyPath, 'utf8') : '';
    if (pubKeyContent !== prevPortalKey) {
      if (!dryRun) {
        fs.writeFileSync(portalPubKeyPath, pubKeyContent, 'utf8');
      }
      updatedFiles.push('../ZeroEgress-Portal/src/utils/rootPublicKey.json');
    }
  }
}

console.log(
  `${dryRun ? '[dry-run] ' : ''}Version bump (${bumpType}): ${currentVersion} -> ${nextVersion}`
);
// 7. Sync ../ZeroEgress-Portal/src/data/releases.ts if sibling repo exists
{
  const portalReleasesPath = path.resolve(ROOT, '..', 'ZeroEgress-Portal', 'src', 'data', 'releases.ts');
  if (fs.existsSync(portalReleasesPath)) {
    const raw = fs.readFileSync(portalReleasesPath, 'utf8');
    const updated = raw
      .replace(/export const APP_VERSION = 'v[^']+'/, `export const APP_VERSION = 'v${nextVersion}'`)
      .replace(/ZeroEgress-v\d+\.\d+(?:\.\d+)?-/g, `ZeroEgress-v${nextVersion}-`);
    if (raw !== updated) {
      if (!dryRun) {
        fs.writeFileSync(portalReleasesPath, updated, 'utf8');
      }
      updatedFiles.push('../ZeroEgress-Portal/src/data/releases.ts');
    }
  }
}

console.log(`Updated files: ${updatedFiles.join(', ') || 'none'}`);
