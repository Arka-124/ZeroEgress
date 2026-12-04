# Changelog

All notable changes to **ZeroEgress** are documented in this file.

ZeroEgress uses a two-part **`MAJOR.MINOR`** versioning scheme:
- **Major (`X.0`)**: Breaking architectural changes, new runtimes, or flagship feature overhauls (increments the 1st digit and resets the 2nd digit to `0`).
- **Minor (`X.Y`)**: Incremental features, UI/UX refinements, bug fixes, and maintenance updates (increments the 2nd digit).

---

## [3.3] - 2026-12-04 (Minor)
### Changed
- Remove duplicate lightning emoji from Universal Converter heading

---

## [3.2] - 2026-12-04 (Minor)
### Changed
- Shrink-wrapped and centered the master category navigation bar (`w-fit max-w-full mx-auto`) in `src/App.tsx` so the rounded container fits its buttons tightly on wide screens while remaining responsive and horizontally scrollable on smaller screens.
- Standardized project versioning to two-part `MAJOR.MINOR` format (`3.2`) across `package.json`, `package-lock.json`, and `src/components/Header.tsx`.
- Added `CHANGELOG.md` to track changes per version and `scripts/bump-version.mjs` for automated `major` / `minor` version bumping.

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

## [3.4] - 2026-12-04 (Minor)
### Changed
- Bundle pdf.js, FFmpeg, and Tesseract OCR assets locally and expand networkAuditor across XHR, Worker, WebSocket, and sendBeacon

---

## [3.5] - 2026-12-04 (Minor)
### Changed
- Rotate Ed25519 keypair into shared rootPublicKey.json, sanitize all HTML/SVG sinks with DOMPurify, tighten Tauri CSP, measure live networkAuditor metrics in compliance reports, align domain & READMEs, and add CI workflows

---

