# ZeroEgress — Air-Gapped Privacy-First File Utility Suite

> **Air-Gapped: 100% Client-Side (Zero Server Uploads)**  
> Modern, utilitarian file conversion, PDF studio, media transcoding, and forensic privacy suite running locally in your browser (PWA) or natively via Tauri v2.

---

## 1. Architecture Overview

ZeroEgress separates UI components from execution engines via a dual-runtime adapter layer (`src/engine/`):

- **Browser Sandbox (`BrowserAdapter`)**: Runs 100% locally in WebAssembly, Web Workers, OffscreenCanvas, and Service Worker cache. All `pdfjs-dist`, `@ffmpeg/core`, and `tesseract.js` assets (including `.traineddata.gz` language models) are bundled locally with zero external CDN requests.
- **Native Desktop (`DesktopAdapter` + `src-tauri/`)**: Tauri v2 Rust backend providing native FFmpeg/GPU hardware-accelerated transcoding, Office-to-PDF, CAD/RAW parsing, PDF/A compliance, vector PDF redaction, OCR, and local watch folders.
- **Real-Time Egress Auditor (`src/utils/networkAuditor.ts`)**: Monitors `fetch`, `XMLHttpRequest`, `Worker`/`SharedWorker`, `WebSocket`, and `navigator.sendBeacon` to verify zero external data egress.
- **Offline Ed25519 Licensing (`src/engine/license/`)**: Verifies `ZE-PRO.<payload>.<signature>` keys offline using RFC 8032 Ed25519 against a shared `rootPublicKey.json` used by both TypeScript and Rust (`src-tauri/build.rs`).

---

## 2. Implemented Tool Pillars

- **Universal Converter**: Cross-category and intra-category router supporting 9 format categories (Archive, Audio, Video, Document, Image, Spreadsheet, Vector, Font, Ebook).
- **Documents & PDF Studio**: Split & Merge, Compress & Rotate, Security & Watermark, Vector Redaction, PDF/A Archival, and On-Device Tesseract OCR.
- **Images & Visual Design**: Watermarking, Potrace bitmap-to-SVG tracing, SVGO optimization, Font conversion (TTF/OTF/WOFF/WOFF2), and CAD/Camera RAW previews.
- **Video & Audio Studio**: FFmpeg WASM / native transcoding, audio extraction, lossless trimming, and GIF/frame extraction.
- **Data, Archives & Tables**: ZIP/TAR/TAR.GZ archives (`fflate`), Spreadsheet conversion (`XLSX`/`ODS`/`CSV`/`JSON`), and Web Worker-backed JSON/CSV/YAML formatting.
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
```
