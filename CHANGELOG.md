# Changelog

All notable changes to **ZeroEgress** are documented in this file.

ZeroEgress uses a two-part **`MAJOR.MINOR`** versioning scheme:
- **Major (`X.0`)**: Breaking architectural changes, new runtimes, or flagship feature overhauls (increments the 1st digit and resets the 2nd digit to `0`).
- **Minor (`X.Y`)**: Incremental features, UI/UX refinements, bug fixes, and maintenance updates (increments the 2nd digit).

---

## [5.2] - 2026-12-06 (Minor)
### Changed
- Decorative colour is now ink: tool icons, badges and notices no longer use amber or orange. Amber stays for warnings.

---

## [5.1] - 2026-12-06 (Minor)
### Fixed
- Bug fixes.

---

## [5.0] - 2026-12-06 (Major)
### Added
- **A new look: paper by day, night shift by night.** The website and the desktop app now match the ZeroEgress Portal. Day mode is ruled paper with black ink and red for proof; night shift is violet-black with UV light. Corners are square, labels are typewriter capitals, and the glass is gone.
- **Day mode by default.** Like the Portal, ZeroEgress now opens in day mode. Night shift is remembered once you pick it.
- **Say what you want to do.** The home page starts with a sentence, "I want to shrink this PDF.", whose coloured words you click to change. It suggests the three tools that fit. The sentence sits above the tabs on every page.
- **ALL TOOLS menu.** One dropdown lists every tool by category, marks the one that is open, and keeps the rest of the 36 PDF tools in a submenu that opens on hover.
- **A receipt for every job.** Every tool now prints a till receipt when it finishes: what went in, what came out, each file's SHA-256 fingerprint and how many bytes left the device (0). The **Receipts** button in the title bar keeps this session's receipts. They are kept in memory only and never uploaded.
- **Workflows as an evidence board.** Recipe steps are pinned cards joined by red string, from "Evidence in" to "Verdict".
- **File X-Ray's UV lamp.** What a file leaks is hidden like invisible ink until you switch on the UV lamp.

### Changed
- **Folder tabs and an evidence bag.** Categories are folder tabs; drop zones are evidence bags with a red seal strip. Progress bars black out the line like a redaction marker.
- **Every tool and dialog restyled.** Ink buttons, index-tab sub-tool rows, results shown as a paper docket, and dialogs as case files with an ink band across the top.
- **Square doodle window buttons (Windows).** Minimise, maximise and close are hand-drawn ink squares: hover inks them in, close turns red. The window's corners are square too.
- **A hand-drawn title bar.** Every box in the title bar (the buttons, the network chip, the logo and the version tag) is drawn in ink by hand, and hover fills it in. The bar's bottom edge is a pen line.
- On the website, "Processing receipt: desktop app" now reads **Save receipt (JSON): desktop app**, since the receipt itself shows on screen.

### Fixed
- The format picker in the Universal Converter was unreadable in light mode.
- The Compliance, Architecture and audit-key dialogs now close with Esc or a click outside, and keyboard shortcuts no longer fire behind them. The signature pad, recipe link and file-naming dialogs close with Esc.
- The title bar no longer runs off screen in smaller windows, in the desktop app or on the website: below 1700 px its buttons show only their icons, each with its tooltip.
- The search box no longer shows a red outline while you type.
- The search palette's tool count matches the ALL TOOLS menu, and "1 files" now reads "1 file".

---

## [4.7] - 2026-12-06 (Minor)
### Added
- **ZeroEgress in the right-click menu (Windows).** Right-click any file in File Explorer and choose **ZeroEgress** to open it straight in the app. On Windows 11 it is under "Show more options". The actions:
  - **Open in ZeroEgress**: shows the tools that fit the file, as when you drop it on the app.
  - **Convert to another format**: opens it in the Universal Converter.
  - **Compress PDF**: shown for PDF files only.
  - **Remove hidden data**: opens the metadata scrubber.
- **Several files at once.** Select several files and pick an action, and they arrive together. Open five PDFs and Merge is offered first.
- **"Open with" ZeroEgress** works too.

### Changed
- **One ZeroEgress window.** Starting ZeroEgress again, from the menu or a shortcut, brings the open window forward and hands it the files instead of opening a second copy.
- If a file does not suit the action you chose (Compress PDF on a photo), the app shows the tools that do fit instead of failing.
- The app can only read files that you opened this way, nothing else on your disk. Uninstalling removes the menu.

---

## [4.6] - 2026-12-06 (Minor)
### Added
- **A real app icon.** ZeroEgress has its own icon: a dark glass tile with the teal layers mark from the app header. It replaces the plain black lightning bolt on the desktop app, its window, the taskbar, the Start menu and the macOS Dock.
- **The installer has the icon too.** The Windows setup file shows the ZeroEgress icon instead of the generic installer icon.
- **The website and the Portal use the new icon.** Browser tabs, the loading screen and installed web app shortcuts show the new icon instead of the old purple lightning bolt. Adding the site to an iPhone or iPad home screen now gives a sharp icon too.

---

## [4.5] - 2026-12-06 (Minor)
### Changed
- **Drop zones fit the window.** In the website and the desktop app, an empty drop zone now sizes itself to the window: in a normal window it shrinks so the header, the tool and the footer fit without scrolling, and full screen or maximised it grows to fill the space between the top and bottom bars. In a very short window it keeps its usual size and the page scrolls as before, and once you add files it returns to its compact size so the file list has room. This applies to the Universal Converter and to every tool that uses the shared drop zone.

---

## [4.4] - 2026-12-06 (Minor)
### Changed
- **Round glass window buttons.** Minimise, maximise and close in the Windows desktop app are now round glass buttons: a faint glass disc at rest, brighter glass with a lit rim on hover, and red for close. Their icons are redrawn to match the header's other icons, with a rounded square for maximise and two overlapping squares for restore. Both light and dark themes have their own glass.

---

## [4.3] - 2026-12-06 (Minor)
### Added
- **The desktop window matches the app.** On Windows the coloured system title bar is gone: the glass header is the title bar. Drag the window by it, double-click to maximise, and use minimise, maximise and close in the top-right corner (close turns red on hover, as in Windows). Windows 11 keeps its rounded corners and shadow. On macOS the traffic lights sit inside the glass header; Linux keeps its usual title bar.
- **Mica on Windows 11.** The window lets Windows draw a soft tint of your wallpaper behind the glass, and calms down when you switch to another window. Windows 10 gets the same title bar on a solid window.
- **The window follows the theme.** Switching between light and dark switches the window frame and Mica too.
- **Job progress on the window.** While a job runs, a thin teal line fills along the top edge of the window and the taskbar button shows the progress, so you can follow it with the app in the background or minimised.

### Changed
- The website no longer shows a version number in its header (it always runs the latest). The desktop app still shows it in Pro mode.
- The desktop app no longer shows the website's "PWA Ready" indicator.

### Known limitation
- Hovering over the maximise button no longer opens Windows 11's Snap Layouts menu. Win+arrow keys and dragging the window to a screen edge still snap.

---

## [4.2] - 2026-12-06 (Minor)
### Fixed
- **Menus, popovers and dialogs are readable again.** Floating panels (the network tripwire, "I want to" menus, the command palette, dialogs, toasts, the tour) were nearly transparent when they opened inside another glass surface, so the page showed through the text. They are now near-solid in both themes, and the glass everywhere else has more body.
- **The desktop app's network tripwire no longer reports false alarms.** The web build's security policy also ended up in the desktop app and refused the app's own bridge to its Rust side (`ipc.localhost`), which the tripwire then counted as data sent out and a blocked request. Nothing ever left the device. The desktop app now uses its own policy, which allows that bridge, and the tripwire counts the app's own addresses as local loads. The web app's policy and tripwire are unchanged.
- **One click on the category arrow reaches the end of the list.** The arrows scrolled a fixed 220 px, which was less than the hidden part of the bar, so it took two clicks. They now move a page at a time.
- **No stray line across the category tabs.** When the category bar scrolled (in narrower windows, including the desktop app), its glass edge scrolled with the tabs and its corner showed across the last one. The edge now stays on the bar's outline. Scrolling dialogs (Architecture, License) and the Workflows "Add step" menu had the same hidden issue and are fixed too.

---

## [4.1] - 2026-12-06 (Minor)
### Fixed
- **The desktop app now shows the version you installed.** Since 3.8 the web app's offline service worker also registered inside the Windows desktop app and kept serving the files it cached first, so an updated install still showed the old version (and, from 3.8 or 3.9, the old version without the updater). The desktop app no longer registers a service worker, removes any it finds, and on Windows clears the leftover one before the window opens. If you installed 3.8 or 3.9, install 4.1 once by hand; from 3.10 on it arrives as a normal update.

### Changed
- The desktop window title is simply "ZeroEgress".

---

## [4.0] - 2026-12-05 (Major)
**A redesign.** ZeroEgress now has a liquid-glass look, is quicker to drive from the keyboard, shows its privacy claims as they happen, and has workflows that are easier to build. Every file still stays on your device.

### Highlights
- **Liquid glass design.** Every surface is redesigned in translucent glass that reacts to the pointer, over a slowly drifting backdrop that takes its colour from the image you drop in.
- **"I want to…" goals.** Pick what you are trying to do ("make it smaller", "fit an upload form", "share it safely") instead of hunting for the right tool.
- **Form-ready photos and documents.** One click resizes, crops and compresses photos, signatures and PDFs to the exact size and KB limits of Indian exam, government-portal and passport/visa forms.
- **Visual workflow builder.** Recipes are now a row of connected cards you can drag to reorder, and you can describe one in plain English ("merge, number the pages, then protect"), share it as a link, and undo any change.
- **Privacy you can see.** A live network tripwire in the header, File X-Ray leak scores with one-click cleaning, receipt slips for every job and a panic wipe (Esc Esc).

### New
- **Command palette** (Ctrl/Cmd+K or /): jump to any tool, setting or action.
- **Smart drop**: drop a file anywhere and get the tools that fit it; drops and pastes go to the tool on screen.
- **Quick Look** (Space) to preview a file, a **shortcut sheet** (hold ?), and **Alt+1–7** to switch categories.
- **Favourites, recents and Pro mode** for tools, plus a short first-run tour.
- **Form-ready** presets for SSC, UPSC, IBPS/SBI, NEET/JEE (NTA), visas and passports, and government portals. Every limit can be edited, and a size bar shows where the result falls in the allowed range.
- **Before/after slider** to compare an image result with the original (Form-ready and image conversions).
- **Next-step suggestions** after every job: one click opens the result in a tool that fits it, e.g. JPG → PDF.
- **Plain-English recipe bar** in Workflows, which shows the steps it understood and highlights the words it did not.
- **Recipe links**: share a workflow as a link (passwords are never included). On the web the link shows what the recipe does; the desktop app opens it straight into the builder.
- **Undo timeline** in Workflows and the PDF page grid: Ctrl+Z / Ctrl+Y, or click any earlier step to jump back.
- **Output naming rules**: one template ({name}, {date}, {time}, {n}, {ext}) with lowercase, dashes and plain-letter options, applied to every download, including files inside ZIPs.
- **PDF page grid with keyboard control**: pages are cards you move with h/j/k/l or the arrows. J/K move a page, r rotates, x deletes, y duplicates, o adds a blank page and u undoes; reordering is animated.
- **Live network tripwire** with a request log, proof the page sends nothing while it works.
- **File X-Ray**: a leak score for hidden data in images, PDFs, Office files and video, with one-click clean and a re-scan to confirm.
- **Receipt slips** with a verified stamp for every job, a **shredder animation** after verified redaction, and optional **self-destructing results** with a countdown and Keep.
- **Panic wipe** (press Esc twice) clears every file from the page at once.
- **Little rewards**: confetti for big size savings, haptics, an optional chime and an on-device "saved here" total.

### Improved
- Light and dark themes with a teal accent, and a circular reveal when you switch themes.
- The Geist and Geist Mono fonts are bundled with the app; nothing loads from a CDN.
- Category pill that slides, a workspace glow for each category, cards that lift, springier buttons.
- Drop zones with a dot field, ripples as you drag over them, and an animated vault emblem.
- Converter queue: rows slide in, progress rings, results flip in, and before/after size changes are shown.
- Respects reduced-motion, reduced-transparency and high-contrast settings, and falls back to plain panels on low-power devices and browsers without backdrop blur.
- **The web app keeps the everyday tools; the pro tools are in the desktop app.** OCR, Scan to PDF, Verified Redaction, Compare, Summarize, PDF/A, Repair, Grayscale, PDF to PowerPoint/EPUB, Workflows, receipts, Vector Tracing & SVGO, Font Converter, CAD & Camera RAW, Screen & Page Capture, Watch Folders, the hash audit and 7z/RAR/ISO/DMG archives carry a **Desktop app** badge on the web. Merge, split, compress, convert, edit, sign, forms, protect, unlock, media conversion and metadata stripping stay on the web.
- Clearer wording: no more "air-gapped". The app says what is true: your files never leave your device. "Air-Gap Diagnostics" is now **Network Audit**.
- Released under the **MIT License**.

### Fixed
- In light mode, text in some colours (sky, emerald and others) was hard to read on white.
- PDF metadata reports showed pdf-lib as the creator.
- The Remove button in Verified Redaction did nothing.
- The Universal Converter's format menu could run off the right edge of the screen.
- macOS builds include the signed update bundle, so Mac installs receive automatic updates.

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
