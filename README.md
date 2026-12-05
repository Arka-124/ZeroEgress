# ZeroEgress — Air-Gapped Privacy-First File Utility Suite

> **Air-Gapped: 100% Client-Side (Zero Server Uploads)**  
> Modern, utilitarian file conversion, PDF studio, media transcoding, and forensic privacy suite running locally in your browser (PWA) or natively via Tauri v2.

---

## 1. Architecture Overview

ZeroEgress separates UI components from execution engines via a dual-runtime adapter layer (`src/engine/`):

- **Browser Sandbox (`BrowserAdapter`)**: Runs 100% locally in WebAssembly, Web Workers, OffscreenCanvas, and Service Worker cache. All `pdfjs-dist`, `@ffmpeg/core`, and `tesseract.js` assets (including `.traineddata.gz` language models) are bundled locally with zero external CDN requests.
- **Native Desktop (`DesktopAdapter` + `src-tauri/`)**: Tauri v2 Rust backend providing native FFmpeg transcoding with GPU H.264 (FFmpeg is bundled in the installers; see `src-tauri/src/media_jobs.rs`), Office-to-PDF, CAD/RAW parsing, PDF/A compliance, vector PDF redaction, OCR, and local watch folders.
- **Enforced Content-Security-Policy**: The production web build and the desktop app both ship `default-src 'self'` with no `unsafe-eval`, so the browser itself refuses requests to any other origin. The auditor below measures; the CSP enforces.
- **Real-Time Egress Auditor (`src/utils/networkAuditor.ts`)**: Monitors `fetch`, `XMLHttpRequest`, `Worker`/`SharedWorker`, `WebSocket`, and `navigator.sendBeacon` to verify zero external data egress.
- **Offline Ed25519 Licensing (`src/engine/license/`)**: Verifies `ZE-PRO.<payload>.<signature>` keys offline using RFC 8032 Ed25519 against a shared `rootPublicKey.json` used by both TypeScript and Rust (`src-tauri/build.rs`).

---

## 2. Implemented Tool Pillars

- **Universal Converter**: 114 formats and about 1,700 conversion pairs across 9 categories (Archive, Audio, Video, Document, Image, Spreadsheet, Vector, Font, Ebook), including 7-Zip archives, GIF/BMP/ICO/TIFF images and 12 audio and 14 video output formats.
- **PDF Studio (36 tools)**: everything iLovePDF offers, offline: merge, split, organize, remove/extract pages, rotate, crop, page numbers, compress, repair, OCR, grayscale, JPG/Scan/Word/PowerPoint/Excel/HTML to PDF, PDF to Word/PowerPoint/Excel/JPG/EPUB/text/PDF-A, edit, sign, watermark, forms, metadata, protect, unlock, and compare.
- **Only in ZeroEgress**:
  - *Verified redaction*: words and personal data are removed from the page content, then the output is re-read to prove nothing is left.
  - *Offline summaries*: key points, keywords and a personal-data warning, without any AI service.
  - *Workflows*: chain 22 steps into recipes and run them on a batch of files.
  - *Processing receipts*: a JSON record with SHA-256 hashes of every input and output and the network requests made during the job; **Verify a receipt** proves a file is exactly what a job produced.
- **Images & Visual Design**: Watermarking, Potrace bitmap-to-SVG tracing, SVGO optimization, Font conversion (TTF/OTF/WOFF/WOFF2), and CAD/Camera RAW previews.
- **Video & Audio Studio**: FFmpeg WASM / native transcoding, audio extraction, lossless trimming, GIF/frame extraction, and screen/tab capture with HTML to PDF.
- **Web app limits**: the browser build opens files up to 512 MB, takes 20 at a time and saves re-encoded video at up to 720p, and says so with a link to the desktop app, which has no such limits. Tune them in `src/engine/webLimits.ts`.
- **Data, Archives & Tables**: ZIP/TAR/TAR.GZ archives (`fflate`), Spreadsheet conversion (`XLSX`/`ODS`/`CSV`/`JSON`), and Web Worker-backed JSON/CSV/YAML formatting.
- **Watch Folders (desktop app)**: Drop files into a folder and they are converted as soon as they finish copying: images to lossless WebP, image metadata stripping, or media to MP3 with the bundled FFmpeg. The app checks for FFmpeg and a headless Chromium/Edge and tells you how to fix what is missing (Architecture → "Native tools on this computer").
- **Privacy, Security & Forensics**: Lossless binary EXIF/XMP/IPTC metadata scrubber, vector PDF redaction, and SHA-256/SHA-512/MD5 hash auditing.

---

## 3. Development & Verification

```bash
# Install dependencies
npm install

# Run unit test suite
npm test

# Run Oxlint linter
npm run lint

# Build production web & PWA bundle
npm run build

# Bump version (two-part MAJOR.MINOR) & update CHANGELOG.md
npm run version:minor -- "Summary of minor change"
npm run version:major -- "Summary of major change"

# Desktop installer with FFmpeg bundled, as the release workflow builds it
node scripts/fetch-ffmpeg.mjs            # pinned build for this machine, SHA-256 checked
npx tauri build --config src-tauri/tauri.ffmpeg.conf.json
```

`npx tauri dev` works without the bundled FFmpeg: the app then uses `ZEROEGRESS_FFMPEG` or an `ffmpeg` on the PATH.
