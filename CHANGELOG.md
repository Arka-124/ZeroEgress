# Changelog

All notable changes to **ZeroEgress** are documented in this file.

ZeroEgress uses a two-part **`MAJOR.MINOR`** versioning scheme:
- **Major (`X.0`)**: Breaking architectural changes, new runtimes, or flagship feature overhauls (increments the 1st digit and resets the 2nd digit to `0`).
- **Minor (`X.Y`)**: Incremental features, UI/UX refinements, bug fixes, and maintenance updates (increments the 2nd digit).

---

## [3.6] - 2026-12-04 (Minor)
### Changed
- Replace xlsx with read/write-excel-file (0 prod audit vulns), tighten CSP, eliminate all explicit any types, self-host Portal fonts, remove stale CLI/APK/pricing mismatches, add Portal tests & Tauri release workflow

---

## [3.5] - 2026-12-04 (Minor)
### Changed
- Rotated Ed25519 keypair into shared `src/engine/license/rootPublicKey.json` (single source of truth for TypeScript, Rust `build.rs`, and Portal), and removed committed private/sample keys.
- Sanitized all 5 `dangerouslySetInnerHTML` sinks with `DOMPurify` (`src/utils/sanitize.ts`).
- Tightened Tauri CSP (`script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; style-src-attr 'unsafe-inline'`) and moved preloader CSS/JS out of inline HTML tags.
- Measured live `networkAuditor` metrics in `complianceReport.ts`, aligned domain references to `zeroegress.is-a.dev`, updated READMEs, and added CI workflows.

---

## [3.4] - 2026-12-04 (Minor)
### Changed
- Bundled `pdf.js` worker, `@ffmpeg/core` JS/WASM, and `tesseract.js` worker/core/`.traineddata.gz` assets locally with zero external CDN requests.
- Expanded `networkAuditor` across `fetch`, `XMLHttpRequest`, `Worker`/`SharedWorker`, `WebSocket`, and `navigator.sendBeacon`.

---

## [3.3] - 2026-12-04 (Minor)
### Changed
- Removed duplicate lightning emoji from the Universal Converter heading.

---

## [3.2] - 2026-12-04 (Minor)
### Changed
- Shrink-wrapped and centered the master category navigation bar (`w-fit max-w-full mx-auto`) in `src/App.tsx` while keeping mobile horizontal scrolling.
- Standardized project versioning to two-part `MAJOR.MINOR` format (`3.2`) and added `CHANGELOG.md` + `scripts/bump-version.mjs`.

---

## [3.1] - 2026-10-12 (Minor)
### Added
- Flagship **Universal Converter** tab with cascading format picker and cross-category engine router (`src/engine/formatRegistry.ts`, `src/engine/converterRouter.ts`).
- Strict filtering of incompatible formats and removal of duplicate converters across specialized tabs.
- Overflow protection on master category tabs for medium displays.

---

## [3.0] - 2026-10-12 (Major)
### Added
- Initialized **Tauri v2** native desktop runtime (`src-tauri/`) with Rust pipelines for FFmpeg, Office, CAD/RAW, Capture, PDF/A compliance, and Watch Folders.
- Reorganized utility suite into 5 master categories (`Documents & PDF`, `Images & Design`, `Video & Audio`, `Data & Archives`, `Privacy & Security`) with sub-tool controls.
- Added comprehensive CloudConvert-style utilities (PDF power tools, fonts, vectors, ebooks, capture) and inline critical preloader.

---

## [2.0] - 2026-10-11 (Major)
### Added
- Added CloudConvert-style browser utilities: Archive tools, PDF Compressor, and Spreadsheet Converter.
- Unlocked all features by default, widened container to `max-w-[1600px]`, and configured GitHub Pages deployment.
