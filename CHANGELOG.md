# Changelog

All notable changes to **ZeroEgress** are documented in this file.

ZeroEgress uses a two-part **`MAJOR.MINOR`** versioning scheme:
- **Major (`X.0`)**: Breaking architectural changes, new runtimes, or flagship feature overhauls (increments the 1st digit and resets the 2nd digit to `0`).
- **Minor (`X.Y`)**: Incremental features, UI/UX refinements, bug fixes, and maintenance updates (increments the 2nd digit).

---

## [Unreleased]
### Changed
- **The web app keeps the everyday tools; the pro tools are in the desktop app.** In the browser, OCR, Scan to PDF, Verified Redaction, Compare, Summarize, PDF/A, Repair, Grayscale, PDF to PowerPoint, PDF to EPUB, Workflows, processing receipts, Vector Tracing & SVGO, Font Converter, CAD & Camera RAW, Screen & Page Capture, Watch Folders, the hash audit, and 7z/RAR/ISO/DMG archives show a **Desktop app** badge; opening one explains what it does and links to the download. The Universal Converter locks the same conversions. Merge, split, compress, convert to and from PDF, edit, sign, forms, protect, unlock, image/audio/video conversion and metadata stripping stay on the web. The list is `DESKTOP_ONLY_TOOLS` in `src/engine/webLimits.ts`; the desktop app runs everything.

- **Clearer wording.** "Air-gapped" is gone: the app says what is true, that your files never leave your device (the desktop app's only request is the optional update check). "Air-Gap Diagnostics" is now **Network Audit**. The header links to the desktop app, the converter badge shows the real count (114 formats), and link previews use a proper image card.
- **Released under the MIT License.**

### Fixed
- The Universal Converter's format menu no longer runs off the right edge of the screen.
- macOS builds now include the signed `.app.tar.gz` update bundle, so Mac installs of 3.10 and later receive automatic updates (3.10.0 shipped update files for Windows and Linux only).

---

## [3.10] - 2026-12-05 (Minor)
### Added
- **Desktop app updates itself.** Shortly after launch and every 6 hours it checks GitHub for a newer published release, downloads it in the background, and offers **Restart and update**. Updates are signed: a download whose signature does not match the public key built into the app is refused. Architecture → Updates shows the status, has **Check now**, and can turn automatic checks off. This is the desktop app's only network request; it sends no files or settings. Installs of 3.9 and earlier have no updater, so they need one manual install of the next release.

### Changed
- Tauri 2.13 (crates and `@tauri-apps/api`/`cli`), required by the updater plugin.

---

## [3.9] - 2026-12-05 (Minor)
### Added
- **FFmpeg ships inside every desktop installer** (Windows, macOS Apple silicon and Intel, Linux), so audio and video work without installing anything. The build is pinned by SHA-256 (`scripts/fetch-ffmpeg.mjs`) and installed as `zeroegress-ffmpeg` next to the app with its GPL license (`FFMPEG-LICENSE.txt`). An FFmpeg on the PATH is still used if the bundled one is missing.
- **Desktop media runs on native FFmpeg with no limits.** Every audio and video conversion in the desktop app (Universal Converter, Video & Audio, GIF maker, trimmer) streams the file to disk in chunks, converts it there with progress and cancel, and keeps the source resolution. H.264 uses the GPU when a short test encode proves it works (NVIDIA NVENC, Intel Quick Sync, AMD AMF on Windows; VideoToolbox on Apple silicon); if the GPU refuses a file, the job is re-run on the CPU.
- **Web app limits for quick jobs**: files up to 512 MB, 20 files per selection and in the converter queue, and re-encoded video saved at up to 720p. A notice names every file left out and why, with a link to the desktop app, and each drop area states the limits. They live in one file, `src/engine/webLimits.ts`.

### Changed
- Re-encoded video is rounded to even dimensions, so odd-sized sources no longer fail in H.264 and the other 4:2:0 encoders.
- Desktop download links point to the Portal's download section.

### Fixed
- Dragging files onto drop areas in the Windows desktop app: Tauri's own file-drop handling no longer swallows the browser drop events.
- GPU encoder detection no longer reports NVENC, Quick Sync or AMF just because FFmpeg was built with them.
- Finding FFmpeg and probing encoders no longer runs on the desktop app's UI thread.

---

## [3.8] - 2026-12-05 (Minor)
### Added
- **PDF Studio: 36 tools in one searchable grid.** Organize (merge, split, visual organize, remove/extract pages, rotate, crop with automatic margin trim, page numbers); Optimize (compress, repair, OCR, grayscale); Convert to PDF (JPG/PNG/WebP/HEIC, camera Scan to PDF with document clean-up, Word/ODT/RTF, PowerPoint, Excel/ODS/CSV, HTML, Markdown, e-books); Convert from PDF (Word, PowerPoint, Excel, JPG/PNG/WebP, EPUB, HTML, Markdown, text, PDF/A); Edit & sign (text, images, shapes, white-out, highlight, freehand, drawn or typed signatures, watermark, form filling and flattening, metadata); Security (AES-256 protect, unlock, verified redaction).
- **Verified redaction**: removes the words and personal data (emails, phone numbers, cards, IBANs, national IDs) from the page content itself, then re-reads the output to prove none of it is left.
- **Searchable OCR PDFs** from scans or photos, with per-page confidence and the text as a .txt.
- **PDF/A-1b/2b/3b** with an honest preflight that lists what still blocks conformance.
- **Compare PDF**: word-level text diff plus a page-by-page visual diff (added ink green, removed ink red) and a downloadable HTML report.
- **Summarize** PDFs and documents offline: key points, keywords and a personal-data warning, with no AI service involved.
- **Workflows**: chain 22 steps (PDF, image, OCR, redaction, PDF/A, archives with passwords…) into recipes, run them on a whole batch, save, import and export them. Four built-in recipes.
- **Processing receipts**: every job can produce a JSON record with SHA-256 hashes of each input and output, the settings (passwords never recorded) and the number of network requests made while it ran. **Verify a receipt** proves a file is exactly what a job produced, and detects edited receipts.
- **Universal Converter**: 114 formats and about 1,700 conversion pairs. New image encoders (GIF, BMP, ICO, TIFF), PSD and TIFF decoding, 7-Zip read/write (7z, plus RAR, ISO, CAB, DMG and more as inputs), and 12 audio and 14 video output formats.

### Changed
- The header and processing receipts read the app version from `package.json`.
- Files that come out of a batch or workflow with the same name are numbered (`report.pdf`, `report-2.pdf`) instead of overwriting each other in the ZIP.

### Fixed
- A failed FFmpeg job no longer breaks later conversions: the WebAssembly core is restarted after a failure (it used to crash with "memory access out of bounds").
- FFmpeg errors say what went wrong (for example an AV1 video, which the built-in decoder cannot read, or a damaged file) instead of only an exit code.

---

## [3.7] - 2026-12-05 (Minor)
### Added
- Watch Folders now run natively in the desktop app: PNG/JPEG/WebP to lossless WebP, metadata stripping, and audio extraction to MP3 through the system FFmpeg. Files are converted once they finish copying, and the screen shows live counts and an activity log.
- The desktop app detects a missing FFmpeg or headless Chromium/Edge, explains how to install it, and lists both under Architecture → "Native tools on this computer".
- Word/Markdown/eBook, CAD & Camera RAW, Screen & Page Capture, and Watch Folders studios are now reachable from the workspace tabs.
- `cargo test` runs in CI.

### Changed
- The web build ships an enforced Content-Security-Policy (`default-src 'self'`): the browser itself refuses requests to any other origin. The desktop CSP matches it.
- Font previews load through the FontFace API instead of an injected `<style>` tag.

### Fixed
- WOFF2 conversion never finished in the browser: wawoff2's Emscripten glue exported its module only under Node. Its runtime code generation (`new Function`) is also patched out so it runs under a no-`unsafe-eval` CSP, which had blanked the font screens in the desktop app since 3.5.
- Native FFmpeg and browser calls no longer flash a console window on Windows.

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
