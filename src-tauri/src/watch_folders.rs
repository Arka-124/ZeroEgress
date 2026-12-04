use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchFolderStatus {
    pub watcher_id: String,
    pub input_dir: String,
    pub output_dir: String,
    pub target_format: String,
    pub is_active: bool,
    pub files_processed: u64,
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
    /// Re-encode PNG/JPEG/WebP images to WebP.
    WebP,
    /// Re-encode PNG/JPEG/WebP images in their own format, which drops EXIF/XMP/ICC metadata.
    StripMetadata,
}

impl WatchRule {
    fn parse(target_format: &str) -> Option<Self> {
        match target_format.trim().to_lowercase().as_str() {
            "webp" => Some(Self::WebP),
            "metadata" => Some(Self::StripMetadata),
            _ => None,
        }
    }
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

pub fn start_watch_folder(
    input_dir: String,
    output_dir: String,
    target_format: String,
) -> Result<String, String> {
    let rule = WatchRule::parse(&target_format).ok_or_else(|| {
        format!(
            "The native watcher does not support the \"{target_format}\" rule yet. Supported rules: webp, metadata (PNG, JPEG and WebP images)."
        )
    })?;

    let in_path = PathBuf::from(&input_dir);
    let out_path = PathBuf::from(&output_dir);

    if !in_path.exists() {
        return Err(format!("Input directory does not exist: {input_dir}"));
    }
    if !out_path.exists() {
        return Err(format!("Output directory does not exist: {output_dir}"));
    }

    let watcher_id = format!(
        "watch_{:x}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis()
    );

    let status = WatchFolderStatus {
        watcher_id: watcher_id.clone(),
        input_dir: input_dir.clone(),
        output_dir: output_dir.clone(),
        target_format: target_format.clone(),
        is_active: true,
        files_processed: 0,
    };

    let watchers_reg = get_watchers();
    let id_clone = watcher_id.clone();
    let reg_clone = watchers_reg.clone();
    let out_clone = out_path.clone();

    // Spawn native file system watcher using notify crate
    let watcher = match RecommendedWatcher::new(
        move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                if matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_)) {
                    for path in event.paths {
                        if path.is_file() {
                            // Convert and sanitize dropped file
                            if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                                if !file_name.starts_with('.') && !file_name.contains("_converted") {
                                    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("output");

                                    // A file still being written fails to decode here; the next
                                    // Modify event retries it. Unsupported files are skipped.
                                    let converted = fs::read(&path)
                                        .ok()
                                        .and_then(|bytes| process_image(&bytes, rule));

                                    if let Some((out_bytes, ext)) = converted {
                                        let dest_path = out_clone.join(format!("{stem}_converted.{ext}"));
                                        if fs::write(&dest_path, &out_bytes).is_ok() {
                                            if let Ok(mut map) = reg_clone.lock() {
                                                if let Some(handle) = map.get_mut(&id_clone) {
                                                    handle.status.files_processed += 1;
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        Config::default(),
    ) {
        Ok(mut w) => {
            w.watch(&in_path, RecursiveMode::NonRecursive)
                .map_err(|e| format!("Failed to watch {input_dir}: {e}"))?;
            Some(w)
        }
        Err(e) => return Err(format!("Failed to start file watcher: {e}")),
    };

    let mut map = watchers_reg.lock().unwrap();
    map.insert(
        watcher_id.clone(),
        ActiveWatcherHandle {
            status,
            _watcher: watcher,
        },
    );

    Ok(watcher_id)
}

pub fn stop_watch_folder(watcher_id: &str) -> Result<bool, String> {
    let watchers = get_watchers();
    let mut map = watchers.lock().unwrap();
    if let Some(handle) = map.get_mut(watcher_id) {
        handle.status.is_active = false;
        handle._watcher = None; // Dropping watcher stops background watching
        Ok(true)
    } else {
        Ok(false)
    }
}

pub fn get_watch_folder_statuses() -> Vec<WatchFolderStatus> {
    let watchers = get_watchers();
    let map = watchers.lock().unwrap();
    map.values().map(|h| h.status.clone()).collect()
}
