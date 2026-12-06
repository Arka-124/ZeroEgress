<div align="center">

<img src="public/favicon.svg" width="72" alt="ZeroEgress logo" />

# ZeroEgress

### Private PDF & file tools. Your files never leave your device.

The work of iLovePDF and CloudConvert (merge, compress, convert, sign, OCR, 114 file formats)<br />
done on your own computer, in the browser or in a free desktop app. No uploads, no account.

[![License: MIT](https://img.shields.io/badge/license-MIT-10b981)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/Arka-124/ZeroEgress?color=863bff&label=desktop%20app)](https://github.com/Arka-124/ZeroEgress/releases/latest)
[![CI](https://github.com/Arka-124/ZeroEgress/actions/workflows/ci.yml/badge.svg)](https://github.com/Arka-124/ZeroEgress/actions/workflows/ci.yml)
![Windows | macOS | Linux](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Web-3f3f46)

**[Open the web app](https://zero-egress.vercel.app/)** ·
**[Download the desktop app](https://zero-egress-portal.vercel.app/#downloads)** ·
[Website](https://zero-egress-portal.vercel.app/) ·
[Changelog](CHANGELOG.md)

<img src="docs/screenshots/home.png" width="900" alt="The ZeroEgress home screen in day mode: the sentence &quot;I want to shrink this PDF&quot;, suggested tools and the Universal Converter" />

</div>

---

## Why

Most online PDF and file converters work by uploading your file to their servers. That's a problem for
contracts, payslips, medical records, IDs and anything under NDA.

ZeroEgress does the same jobs **on your device**. The web app is a set of static files: once loaded, the
conversion runs in WebAssembly inside your browser tab, and a Content-Security-Policy of `default-src 'self'`
means the browser itself refuses to send anything to another server. The desktop app does the same natively.

## Web app or desktop app?

**Everyday tools run in your browser. The pro tools and unlimited files are in the free desktop app.**

| | Web app | Desktop app |
|---|---|---|
| Merge, split, organize, rotate, crop, number pages | ✅ | ✅ |
| Compress PDF | ✅ | ✅ |
| PDF ↔ Word, Excel, PowerPoint (to PDF), images | ✅ | ✅ |
| Edit, sign, fill forms, watermark, protect, unlock | ✅ | ✅ |
| Universal Converter: images, documents, audio, video, data | ✅ | ✅ |
| Metadata and EXIF remover | ✅ | ✅ |
| OCR and Scan to PDF | | ✅ |
| Verified redaction | | ✅ |
| Compare, Summarize, PDF/A, Repair | | ✅ |
| Workflows (batch recipes) and processing receipts | | ✅ |
| Watch Folders | | ✅ |
| 7z/RAR/ISO archives, camera RAW, CAD, fonts, SVG tracing, page capture | | ✅ |
| File size | up to 512 MB | no limit |
| Files at a time | 20 | no limit |
| Video output | up to 720p | source resolution, GPU encoding |
| Install | nothing | Windows, macOS, Linux; FFmpeg included |
| Updates | always current | signed automatic updates |

Both are free. In the browser, desktop-only tools stay visible with a **Desktop app** badge, so you can see
what's there before installing. The list lives in one place: `DESKTOP_ONLY_TOOLS` in
[`src/engine/webLimits.ts`](src/engine/webLimits.ts).

## Screenshots

| PDF Studio | Universal Converter |
|---|---|
| <img src="docs/screenshots/pdf-studio.png" alt="PDF Studio with 36 tools grouped by Organize, Optimize and Convert" /> | <img src="docs/screenshots/universal-converter.png" alt="Four files converted: PDF to PNG, PNG to WebP, CSV to XLSX, Markdown to PDF" /> |
| **Organize PDF** | **Desktop-only tools in the browser** |
| <img src="docs/screenshots/organize-pdf.png" alt="Organize PDF showing page thumbnails of a four-page report" /> | <img src="docs/screenshots/desktop-only-ocr.png" alt="The OCR PDF card in the web app, explaining it runs in the free desktop app" /> |

## Features

- **PDF Studio, 36 tools.** Merge, split, organize, remove and extract pages, rotate, crop with automatic margin
  trim, page numbers, compress, repair, OCR, grayscale; JPG, scans, Word, PowerPoint, Excel, HTML and Markdown to
  PDF; PDF to Word, PowerPoint, Excel, images, EPUB, text and PDF/A; edit, sign, watermark, forms, metadata,
  protect (AES-256), unlock, compare.
- **Universal Converter.** 114 formats and about 1,700 conversion pairs across images (HEIC, PSD, AVIF, RAW…),
  documents, spreadsheets, presentations, e-books, fonts, vectors, archives, 12 audio and 14 video formats.
- **Verified redaction.** Removes words and personal data (emails, phone, card, IBAN and ID numbers) from the page
  content itself, then re-reads the output to prove none is left.
- **Offline summaries.** Key points, keywords and a personal-data warning, without any AI service.
- **Workflows and processing receipts.** Chain up to 22 steps into a recipe and run it on a batch. Each job can
  write a receipt with the SHA-256 of every input and output, so you can later prove a file is exactly what a job
  produced.
- **Desktop extras.** Native FFmpeg (bundled) with NVIDIA, Intel, AMD and Apple GPU encoding, files streamed from
  disk with no size limit, Watch Folders, and signed automatic updates.

## Install the desktop app

Download the installer for your system from the [website](https://zero-egress-portal.vercel.app/#downloads) or the
[latest release](https://github.com/Arka-124/ZeroEgress/releases/latest): `.exe` or `.msi` for Windows, `.dmg`
for macOS (Apple silicon and Intel), `.AppImage` or `.deb` for Linux. Running a newer installer upgrades the app in
place, and from v3.10 the app updates itself.

> **The installers are not code-signed yet.** Code-signing certificates cost money, so for now:
> - **Windows:** SmartScreen may say it protected your PC. Click **More info**, then **Run anyway**.
> - **macOS:** if it says the app can't be verified, open **System Settings → Privacy & Security** and click
>   **Open Anyway**.
>
> Every installer is built in public by [GitHub Actions](.github/workflows/release.yml) from this source, and each
> release has a `SHA256SUMS.txt`. Check your download against it:
>
> ```powershell
> Get-FileHash .\ZeroEgress_5.0.0_x64-setup.exe -Algorithm SHA256
> ```
> ```bash
> shasum -a 256 ZeroEgress_5.0.0_aarch64.dmg
> ```

## Privacy: what goes over the network

Being exact about this matters more than a slogan:

- **Web app.** Your browser downloads the app's files from Vercel like any website, and the app can then work
  offline (it's an installable PWA). Your files are read and converted inside the tab and are never sent anywhere.
  The CSP blocks requests to any other origin, and a built-in network audit (the **egress tripwire** chip in the header) counts
  every request the page makes.
- **Desktop app.** It makes one kind of request: the signed update check to GitHub, a few hours apart. It sends no
  files or settings and can be turned off under **Architecture → Updates**. With it off, the app makes no network
  requests at all, which you can confirm with Wireshark, `netstat` or Little Snitch.
- **No telemetry, no analytics, no accounts** in either.

## How it works

- **Web:** React 19, TypeScript and Vite. PDF work uses `pdf-lib` and `pdf.js`, OCR uses Tesseract, media uses
  FFmpeg compiled to WebAssembly, archives use `fflate` and 7-Zip WASM. Every engine is bundled; there are no CDN
  requests.
- **Desktop:** [Tauri v2](https://tauri.app/) with a Rust backend. Media jobs stream the file to disk in chunks and
  run the bundled native FFmpeg, picking a GPU H.264 encoder only after a real test encode succeeds
  ([`src-tauri/src/media_jobs.rs`](src-tauri/src/media_jobs.rs)).
- **One UI, two runtimes:** components talk to an adapter layer in [`src/engine/`](src/engine), which runs a job in
  WebAssembly in the browser or through Rust in the desktop app.

## Develop

```bash
npm install
npm test          # 180+ unit tests (Node's test runner)
npm run lint      # Oxlint
npm run dev       # web app on http://localhost:5173
npm run build     # production web build and PWA

# Desktop app (needs Rust and the Tauri prerequisites)
npx tauri dev                                    # uses ZEROEGRESS_FFMPEG or an ffmpeg on the PATH
node scripts/fetch-ffmpeg.mjs                    # pinned FFmpeg build for this machine, SHA-256 checked
npx tauri build --config src-tauri/tauri.ffmpeg.conf.json
```

Issues and pull requests are welcome. If ZeroEgress is useful to you, a ⭐ helps other people find it.

## License

[MIT](LICENSE) © Arka Datta. The desktop installers include [FFmpeg](https://ffmpeg.org/), a separate program
licensed under the GPL; its license ships next to it as `FFMPEG-LICENSE.txt`.
