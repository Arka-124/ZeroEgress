use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::ffmpeg;

/// How many log entries each watcher keeps for the UI.
const MAX_LOG_ENTRIES: usize = 50;
/// How long to wait for a file that is still being copied in before giving up.
const SETTLE_TIMEOUT: Duration = Duration::from_secs(120);
const SETTLE_POLL: Duration = Duration::from_millis(500);

/// Media containers the MP3 rule hands to FFmpeg. Anything else is skipped.
const MP3_SOURCE_EXTENSIONS: &[&str] = &[
    "mp4", "m4v", "mov", "mkv", "avi", "webm", "wmv", "flv", "mpg", "mpeg", "ts", "m4a", "wav",
    "flac", "ogg", "oga", "opus", "aac", "wma", "aiff", "aif",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchFolderLogEntry {
    pub timestamp_ms: u64,
    pub file_name: String,
    /// "detected", "processed", "skipped" or "error"
    pub status: String,
    pub details: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchFolderStatus {
    pub watcher_id: String,
    pub input_dir: String,
    pub output_dir: String,
    pub target_format: String,
    pub is_active: bool,
    pub files_processed: u64,
    pub bytes_processed: u64,
    /// Newest first, at most MAX_LOG_ENTRIES.
    pub recent_events: Vec<WatchFolderLogEntry>,
}

pub struct ActiveWatcherHandle {
    pub status: WatchFolderStatus,
    pub _watcher: Option<RecommendedWatcher>,
}

pub type WatcherRegistry = Arc<Mutex<HashMap<String, ActiveWatcherHandle>>>;

pub fn get_watchers() -> WatcherRegistry {
    static REGISTRY: OnceLock<WatcherRegistry> = OnceLock::new();
    REGISTRY
        .get_or_init(|| Arc::new(Mutex::new(HashMap::new())))
        .clone()
}

/// Rules the native watcher can actually carry out. Anything else is refused at start,
/// so the UI never reports a pipeline that silently does nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WatchRule {
    /// Re-encode PNG/JPEG/WebP images to lossless WebP.
    WebP,
    /// Copy PNG/JPEG/WebP images without their EXIF/XMP/text metadata. The pixels are not
    /// re-encoded, so nothing is lost; colour profiles stay so colours do not shift.
    StripMetadata,
    /// Extract the audio track of a video or audio file to MP3 with FFmpeg (the copy bundled
    /// with the app, or one on the PATH).
    Mp3,
}

impl WatchRule {
    fn parse(target_format: &str) -> Option<Self> {
        match target_format.trim().to_lowercase().as_str() {
            "webp" => Some(Self::WebP),
            "metadata" => Some(Self::StripMetadata),
            "mp3" => Some(Self::Mp3),
            _ => None,
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Carry out `rule` on an image.
/// Returns the output bytes and file extension, or None if the file is not a supported image.
fn process_image(bytes: &[u8], rule: WatchRule) -> Option<(Vec<u8>, &'static str)> {
    use image::ImageFormat;

    let source_format = image::guess_format(bytes).ok()?;
    match (rule, source_format) {
        (WatchRule::WebP, ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP) => {
            let img = image::load_from_memory_with_format(bytes, source_format).ok()?;
            // The WebP encoder only accepts 8-bit RGB/RGBA (not 16-bit or grayscale PNGs).
            let img = image::DynamicImage::ImageRgba8(img.to_rgba8());
            let mut out = std::io::Cursor::new(Vec::new());
            img.write_to(&mut out, ImageFormat::WebP).ok()?;
            Some((out.into_inner(), "webp"))
        }
        (WatchRule::StripMetadata, ImageFormat::Png) => Some((strip_png(bytes)?, "png")),
        (WatchRule::StripMetadata, ImageFormat::Jpeg) => Some((strip_jpeg(bytes)?, "jpg")),
        (WatchRule::StripMetadata, ImageFormat::WebP) => Some((strip_webp(bytes)?, "webp")),
        _ => None,
    }
}

/// JPEG without EXIF, XMP, IPTC, comments or other APPn segments. Kept: JFIF (APP0), the
/// ICC colour profile (APP2 "ICC_PROFILE") and Adobe's colour transform (APP14), which
/// decoders need. The compressed image data is copied byte for byte.
fn strip_jpeg(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(&bytes[..2]);
    let mut i = 2;
    loop {
        // Skip fill bytes before a marker.
        while i < bytes.len() && bytes[i] == 0xFF && bytes.get(i + 1) == Some(&0xFF) {
            i += 1;
        }
        if i + 1 >= bytes.len() || bytes[i] != 0xFF {
            return None;
        }
        let marker = bytes[i + 1];
        // Markers with no length field.
        if marker == 0x01 || (0xD0..=0xD7).contains(&marker) {
            out.extend_from_slice(&bytes[i..i + 2]);
            i += 2;
            continue;
        }
        if marker == 0xD9 {
            out.extend_from_slice(&bytes[i..i + 2]);
            return Some(out);
        }
        let len = u16::from_be_bytes([*bytes.get(i + 2)?, *bytes.get(i + 3)?]) as usize;
        let end = i + 2 + len;
        if len < 2 || end > bytes.len() {
            return None;
        }
        let body = &bytes[i + 4..end];
        let keep = match marker {
            0xE0 | 0xEE => true,
            0xE2 => body.starts_with(b"ICC_PROFILE\0"),
            0xE1..=0xEF | 0xFE => false,
            _ => true,
        };
        if keep {
            out.extend_from_slice(&bytes[i..end]);
        }
        i = end;
        // Start of scan: the rest is entropy-coded data and later markers; copy it as is.
        if marker == 0xDA {
            out.extend_from_slice(&bytes[i..]);
            return Some(out);
        }
    }
}

/// PNG without text (tEXt, zTXt, iTXt), EXIF (eXIf) or the modification time (tIME).
fn strip_png(bytes: &[u8]) -> Option<Vec<u8>> {
    const SIG: &[u8] = b"\x89PNG\r\n\x1a\n";
    if !bytes.starts_with(SIG) {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(SIG);
    let mut i = SIG.len();
    while i + 8 <= bytes.len() {
        let len = u32::from_be_bytes(bytes[i..i + 4].try_into().ok()?) as usize;
        let end = i.checked_add(12)?.checked_add(len)?;
        if end > bytes.len() {
            return None;
        }
        let kind = &bytes[i + 4..i + 8];
        if !matches!(kind, b"tEXt" | b"zTXt" | b"iTXt" | b"eXIf" | b"tIME") {
            out.extend_from_slice(&bytes[i..end]);
        }
        i = end;
        if kind == b"IEND" {
            return Some(out);
        }
    }
    None
}

/// WebP without its EXIF and XMP chunks; the image chunks are copied as they are.
fn strip_webp(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() < 12 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(&bytes[..12]);
    let mut i = 12;
    while i + 8 <= bytes.len() {
        let kind = &bytes[i..i + 4];
        let len = u32::from_le_bytes(bytes[i + 4..i + 8].try_into().ok()?) as usize;
        let end = (i + 8).checked_add(len + (len & 1))?.min(bytes.len());
        if i + 8 + len > bytes.len() {
            return None;
        }
        match kind {
            b"EXIF" | b"XMP " => {}
            b"VP8X" if len >= 1 => {
                let start = out.len();
                out.extend_from_slice(&bytes[i..end]);
                // Clear the "has EXIF" (0x08) and "has XMP" (0x04) flags.
                out[start + 8] &= !0x0C;
            }
            _ => out.extend_from_slice(&bytes[i..end]),
        }
        i = end;
    }
    let riff_len = u32::try_from(out.len() - 8).ok()?;
    out[4..8].copy_from_slice(&riff_len.to_le_bytes());
    Some(out)
}

fn is_mp3_source(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| MP3_SOURCE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Files the watcher must never pick up: hidden files, partial downloads and its own output.
fn is_ignored(file_name: &str) -> bool {
    let lower = file_name.to_ascii_lowercase();
    file_name.starts_with('.')
        || file_name.starts_with('~')
        || lower.contains("_converted")
        || lower.ends_with(".tmp")
        || lower.ends_with(".part")
        || lower.ends_with(".crdownload")
}

/// Size + modification time, used to tell when a copy has finished and to avoid
/// converting the same unchanged file twice.
type FileStamp = (u64, Option<SystemTime>);

fn file_stamp(path: &Path) -> Option<FileStamp> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some((meta.len(), meta.modified().ok()))
}

/// Wait until the file's size and mtime stop changing (it has finished copying in).
fn wait_until_stable(path: &Path) -> Option<FileStamp> {
    let deadline = std::time::Instant::now() + SETTLE_TIMEOUT;
    let mut previous = file_stamp(path)?;
    loop {
        std::thread::sleep(SETTLE_POLL);
        let current = file_stamp(path)?;
        if current == previous && current.0 > 0 {
            return Some(current);
        }
        if std::time::Instant::now() > deadline {
            return None;
        }
        previous = current;
    }
}

fn push_log(registry: &WatcherRegistry, watcher_id: &str, entry: WatchFolderLogEntry, processed_bytes: Option<u64>) {
    if let Ok(mut map) = registry.lock() {
        if let Some(handle) = map.get_mut(watcher_id) {
            if let Some(bytes) = processed_bytes {
                handle.status.files_processed += 1;
                handle.status.bytes_processed += bytes;
            }
            handle.status.recent_events.insert(0, entry);
            handle.status.recent_events.truncate(MAX_LOG_ENTRIES);
        }
    }
}

/// Convert one settled input file. Returns (status, details, bytes read) for the log.
fn process_file(path: &Path, out_dir: &Path, rule: WatchRule) -> (&'static str, String, Option<u64>) {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("output");

    match rule {
        WatchRule::WebP | WatchRule::StripMetadata => {
            let bytes = match fs::read(path) {
                Ok(b) => b,
                Err(e) => return ("error", format!("Could not read file: {e}"), None),
            };
            match process_image(&bytes, rule) {
                Some((out_bytes, ext)) => {
                    let dest = out_dir.join(format!("{stem}_converted.{ext}"));
                    match fs::write(&dest, &out_bytes) {
                        Ok(()) => (
                            "processed",
                            format!(
                                "Saved {} ({} → {} bytes)",
                                dest.file_name().and_then(|n| n.to_str()).unwrap_or(""),
                                bytes.len(),
                                out_bytes.len()
                            ),
                            Some(bytes.len() as u64),
                        ),
                        Err(e) => ("error", format!("Could not write {}: {e}", dest.display()), None),
                    }
                }
                None => (
                    "skipped",
                    "Not a PNG, JPEG or WebP image, so this rule does not apply.".to_string(),
                    None,
                ),
            }
        }
        WatchRule::Mp3 => {
            if !is_mp3_source(path) {
                return (
                    "skipped",
                    "Not a recognised audio or video file, so the MP3 rule does not apply.".to_string(),
                    None,
                );
            }
            let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
            let dest = out_dir.join(format!("{stem}_converted.mp3"));
            match ffmpeg::extract_mp3(path, &dest) {
                Ok(()) => (
                    "processed",
                    format!(
                        "Extracted audio to {}",
                        dest.file_name().and_then(|n| n.to_str()).unwrap_or("")
                    ),
                    Some(size),
                ),
                Err(e) => ("error", e, None),
            }
        }
    }
}

pub fn start_watch_folder(
    input_dir: String,
    output_dir: String,
    target_format: String,
) -> Result<String, String> {
    let rule = WatchRule::parse(&target_format).ok_or_else(|| {
        format!(
            "The native watcher does not support the \"{target_format}\" rule. Supported rules: webp, metadata (PNG, JPEG and WebP images) and mp3 (audio/video, needs FFmpeg)."
        )
    })?;

    if rule == WatchRule::Mp3 && !ffmpeg::ffmpeg_available() {
        return Err(ffmpeg::FFMPEG_MISSING_HINT.to_string());
    }

    let in_path = PathBuf::from(input_dir.trim());
    let out_path = PathBuf::from(output_dir.trim());

    if !in_path.is_dir() {
        return Err(format!("Input folder does not exist: {input_dir}"));
    }
    if !out_path.is_dir() {
        return Err(format!("Output folder does not exist: {output_dir}"));
    }

    let watcher_id = format!("watch_{:x}", now_ms());

    let status = WatchFolderStatus {
        watcher_id: watcher_id.clone(),
        input_dir: input_dir.clone(),
        output_dir: output_dir.clone(),
        target_format: target_format.clone(),
        is_active: true,
        files_processed: 0,
        bytes_processed: 0,
        recent_events: vec![WatchFolderLogEntry {
            timestamp_ms: now_ms(),
            file_name: "watcher".to_string(),
            status: "detected".to_string(),
            details: format!("Watching {input_dir} → {output_dir} ({target_format})"),
        }],
    };

    let registry = get_watchers();
    let reg_for_events = registry.clone();
    let id_for_events = watcher_id.clone();
    // Files currently being settled or converted, and the stamp of each file already
    // converted, so repeated Modify events for one copy convert it only once.
    let in_flight: Arc<Mutex<HashSet<PathBuf>>> = Arc::new(Mutex::new(HashSet::new()));
    let done: Arc<Mutex<HashMap<PathBuf, FileStamp>>> = Arc::new(Mutex::new(HashMap::new()));

    let mut watcher = RecommendedWatcher::new(
        move |res: notify::Result<Event>| {
            let Ok(event) = res else { return };
            if !matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_)) {
                return;
            }
            for path in event.paths {
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
                    continue;
                };
                if is_ignored(&file_name) || !path.is_file() {
                    continue;
                }
                match in_flight.lock() {
                    Ok(mut set) => {
                        if !set.insert(path.clone()) {
                            continue; // already being handled
                        }
                    }
                    Err(_) => continue,
                }

                let registry = reg_for_events.clone();
                let watcher_id = id_for_events.clone();
                let out_dir = out_path.clone();
                let in_flight = in_flight.clone();
                let done = done.clone();

                // Settle and convert off the notify thread so one large copy does not
                // hold up events for other files.
                std::thread::spawn(move || {
                    if let Some(stamp) = wait_until_stable(&path) {
                        let already_done = done
                            .lock()
                            .map(|d| d.get(&path) == Some(&stamp))
                            .unwrap_or(false);
                        if !already_done {
                            let (status, details, bytes) = process_file(&path, &out_dir, rule);
                            if let Ok(mut d) = done.lock() {
                                d.insert(path.clone(), stamp);
                            }
                            push_log(
                                &registry,
                                &watcher_id,
                                WatchFolderLogEntry {
                                    timestamp_ms: now_ms(),
                                    file_name: file_name.clone(),
                                    status: status.to_string(),
                                    details,
                                },
                                bytes,
                            );
                        }
                    }
                    if let Ok(mut set) = in_flight.lock() {
                        set.remove(&path);
                    }
                });
            }
        },
        Config::default(),
    )
    .map_err(|e| format!("Failed to start file watcher: {e}"))?;

    watcher
        .watch(&in_path, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Failed to watch {input_dir}: {e}"))?;

    let mut map = registry.lock().map_err(|_| "Watcher registry is unavailable".to_string())?;
    map.insert(
        watcher_id.clone(),
        ActiveWatcherHandle {
            status,
            _watcher: Some(watcher),
        },
    );

    Ok(watcher_id)
}

pub fn stop_watch_folder(watcher_id: &str) -> Result<bool, String> {
    let watchers = get_watchers();
    let mut map = watchers.lock().map_err(|_| "Watcher registry is unavailable".to_string())?;
    if let Some(handle) = map.get_mut(watcher_id) {
        handle.status.is_active = false;
        handle._watcher = None; // Dropping the watcher stops background watching
        handle.status.recent_events.insert(
            0,
            WatchFolderLogEntry {
                timestamp_ms: now_ms(),
                file_name: "watcher".to_string(),
                status: "detected".to_string(),
                details: "Watcher stopped".to_string(),
            },
        );
        handle.status.recent_events.truncate(MAX_LOG_ENTRIES);
        Ok(true)
    } else {
        Ok(false)
    }
}

pub fn get_watch_folder_statuses() -> Vec<WatchFolderStatus> {
    let watchers = get_watchers();
    let map = match watchers.lock() {
        Ok(m) => m,
        Err(_) => return Vec::new(),
    };
    map.values().map(|h| h.status.clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, Rgba, RgbaImage};

    fn sample_png() -> Vec<u8> {
        let img = RgbaImage::from_pixel(4, 4, Rgba([200, 10, 10, 255]));
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut out, ImageFormat::Png)
            .unwrap();
        out.into_inner()
    }

    #[test]
    fn parses_supported_rules_only() {
        assert_eq!(WatchRule::parse("WebP"), Some(WatchRule::WebP));
        assert_eq!(WatchRule::parse("metadata"), Some(WatchRule::StripMetadata));
        assert_eq!(WatchRule::parse("mp3"), Some(WatchRule::Mp3));
        assert_eq!(WatchRule::parse("redact"), None);
    }

    #[test]
    fn converts_png_to_webp() {
        let (bytes, ext) = process_image(&sample_png(), WatchRule::WebP).expect("converted");
        assert_eq!(ext, "webp");
        assert_eq!(image::guess_format(&bytes).unwrap(), ImageFormat::WebP);
    }

    #[test]
    fn strip_metadata_keeps_format() {
        let (bytes, ext) = process_image(&sample_png(), WatchRule::StripMetadata).expect("converted");
        assert_eq!(ext, "png");
        assert_eq!(image::guess_format(&bytes).unwrap(), ImageFormat::Png);
    }

    fn png_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut c = (data.len() as u32).to_be_bytes().to_vec();
        c.extend_from_slice(kind);
        c.extend_from_slice(data);
        c.extend_from_slice(&[0, 0, 0, 0]); // CRC is not checked by the stripper
        c
    }

    #[test]
    fn png_loses_text_exif_and_time_but_keeps_pixels() {
        let clean = sample_png();
        // Put metadata chunks right after IHDR (8-byte signature + 25-byte IHDR chunk).
        let mut tagged = clean[..33].to_vec();
        tagged.extend(png_chunk(b"tEXt", b"Author\0Somebody"));
        tagged.extend(png_chunk(b"eXIf", b"MM\0*GPS"));
        tagged.extend(png_chunk(b"tIME", &[7, 234, 12, 6, 10, 0, 0]));
        tagged.extend_from_slice(&clean[33..]);
        let (out, _) = process_image(&tagged, WatchRule::StripMetadata).expect("stripped");
        assert_eq!(out, clean, "only the metadata chunks are removed");
    }

    fn sample_jpeg() -> Vec<u8> {
        let img = image::RgbImage::from_pixel(8, 8, image::Rgb([30, 120, 200]));
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(img).write_to(&mut out, ImageFormat::Jpeg).unwrap();
        out.into_inner()
    }

    fn jpeg_segment(marker: u8, body: &[u8]) -> Vec<u8> {
        let mut s = vec![0xFF, marker];
        s.extend_from_slice(&((body.len() + 2) as u16).to_be_bytes());
        s.extend_from_slice(body);
        s
    }

    #[test]
    fn jpeg_loses_exif_xmp_and_comments_without_reencoding() {
        let clean = sample_jpeg();
        let icc = jpeg_segment(0xE2, b"ICC_PROFILE\0\x01\x01profile");
        let mut tagged = clean[..2].to_vec();
        tagged.extend(jpeg_segment(0xE1, b"Exif\0\0GPS 51.5N"));
        tagged.extend(jpeg_segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0<x/>"));
        tagged.extend(jpeg_segment(0xFE, b"shot on a phone"));
        tagged.extend(icc.clone());
        tagged.extend_from_slice(&clean[2..]);

        let (out, ext) = process_image(&tagged, WatchRule::StripMetadata).expect("stripped");
        assert_eq!(ext, "jpg");
        let mut expected = clean[..2].to_vec();
        expected.extend(icc);
        expected.extend_from_slice(&clean[2..]);
        assert_eq!(out, expected, "metadata gone, colour profile and image data untouched");
        assert!(image::load_from_memory(&out).is_ok());
    }

    #[test]
    fn webp_loses_exif_and_xmp_chunks() {
        let mut body = b"WEBP".to_vec();
        body.extend_from_slice(b"VP8X");
        body.extend_from_slice(&10u32.to_le_bytes());
        body.extend_from_slice(&[0x0C, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        body.extend_from_slice(b"VP8L");
        body.extend_from_slice(&3u32.to_le_bytes());
        body.extend_from_slice(&[1, 2, 3, 0]); // odd length, padded
        body.extend_from_slice(b"EXIF");
        body.extend_from_slice(&4u32.to_le_bytes());
        body.extend_from_slice(b"GPS!");
        body.extend_from_slice(b"XMP ");
        body.extend_from_slice(&2u32.to_le_bytes());
        body.extend_from_slice(b"<x");
        let mut tagged = b"RIFF".to_vec();
        tagged.extend_from_slice(&(body.len() as u32).to_le_bytes());
        tagged.extend(body);

        let out = strip_webp(&tagged).expect("stripped");
        assert!(!out.windows(4).any(|w| w == b"EXIF" || w == b"XMP "));
        assert_eq!(out[20] & 0x0C, 0, "the EXIF and XMP flags are cleared");
        assert_eq!(u32::from_le_bytes(out[4..8].try_into().unwrap()) as usize, out.len() - 8);
        assert!(out.ends_with(&[1, 2, 3, 0]));
    }

    #[test]
    fn non_images_are_skipped() {
        assert!(process_image(b"plain text, not an image", WatchRule::WebP).is_none());
    }

    #[test]
    fn ignores_own_output_and_partial_files() {
        assert!(is_ignored("photo_converted.webp"));
        assert!(is_ignored(".DS_Store"));
        assert!(is_ignored("movie.mp4.part"));
        assert!(!is_ignored("photo.png"));
        assert!(is_mp3_source(Path::new("talk.MP4")));
        assert!(!is_mp3_source(Path::new("notes.txt")));
    }
}
