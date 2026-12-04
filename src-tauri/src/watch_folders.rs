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
    /// Re-encode PNG/JPEG/WebP images in their own format, which drops EXIF/XMP/ICC metadata.
    StripMetadata,
    /// Extract the audio track of a video or audio file to MP3 with the system FFmpeg.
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

/// Decode an image and re-encode it according to `rule`.
/// Returns the output bytes and file extension, or None if the file is not a supported image.
fn process_image(bytes: &[u8], rule: WatchRule) -> Option<(Vec<u8>, &'static str)> {
    use image::ImageFormat;

    let source_format = image::guess_format(bytes).ok()?;
    let (out_format, ext) = match (rule, source_format) {
        (WatchRule::WebP, ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP) => {
            (ImageFormat::WebP, "webp")
        }
        (WatchRule::StripMetadata, ImageFormat::Png) => (ImageFormat::Png, "png"),
        (WatchRule::StripMetadata, ImageFormat::Jpeg) => (ImageFormat::Jpeg, "jpg"),
        (WatchRule::StripMetadata, ImageFormat::WebP) => (ImageFormat::WebP, "webp"),
        _ => return None,
    };

    let mut img = image::load_from_memory_with_format(bytes, source_format).ok()?;
    match out_format {
        // JPEG has no alpha channel.
        ImageFormat::Jpeg => img = image::DynamicImage::ImageRgb8(img.to_rgb8()),
        // The WebP encoder only accepts 8-bit RGB/RGBA (not 16-bit or grayscale PNGs).
        ImageFormat::WebP => img = image::DynamicImage::ImageRgba8(img.to_rgba8()),
        _ => {}
    }
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, out_format).ok()?;
    Some((out.into_inner(), ext))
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
