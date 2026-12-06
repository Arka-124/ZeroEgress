pub mod cad_raw;
pub mod capture;
pub mod compliance;
pub mod ffmpeg;
pub mod launch_files;
pub mod media_jobs;
pub mod office;
pub mod watch_folders;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use tauri::Manager;

include!(concat!(env!("OUT_DIR"), "/root_pubkey.rs"));

#[derive(Debug, Serialize, Deserialize)]
pub struct SystemCapabilities {
    pub os: String,
    pub arch: String,
    pub is_air_gapped: bool,
    pub engine_type: String,
    pub ffmpeg_cli_available: bool,
    pub headless_browser_available: bool,
    pub headless_browser_path: Option<String>,
    pub pro_entitlements_supported: bool,
    pub hardware_acceleration: ffmpeg::HardwareAccelerationStatus,
}

/// Mirrors the TypeScript `LicensePayload` (camelCase JSON keys), since keys are
/// signed over the exact JSON the TypeScript generator emits.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeLicensePayload {
    pub id: String,
    pub licensee: String,
    pub organization: Option<String>,
    pub tier: String,
    pub issued_at: String,
    #[serde(default)]
    pub expires_at: Option<String>,
    pub entitlements: Vec<String>,
    #[serde(default)]
    pub air_gapped_verified: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct NativeLicenseResult {
    pub is_valid: bool,
    pub status: String,
    pub payload: Option<NativeLicensePayload>,
    pub error: Option<String>,
}

/// Unified Request structure for uncapped CloudConvert native conversions
#[derive(Debug, Serialize, Deserialize)]
pub struct NativeConversionRequest {
    pub operation: String, // "office_to_pdf", "cad_dxf", "camera_raw", "pdf_redact", "pdfa_compliance", "forensic_hash", "website_capture"
    pub input_path: Option<String>,
    pub output_path: Option<String>,
    pub input_bytes: Option<Vec<u8>>,
    pub file_name: String,
    pub target_format: String,
    pub options: Option<serde_json::Value>,
}

/// Unified Response structure for uncapped CloudConvert native conversions
#[derive(Debug, Serialize, Deserialize)]
pub struct NativeConversionResponse {
    pub success: bool,
    pub output_file_name: String,
    pub output_path: Option<String>,
    pub output_bytes: Option<Vec<u8>>,
    pub duration_ms: u64,
    pub details: Option<String>,
    pub error: Option<String>,
}

/// Unified IPC endpoint connecting UI requests to compiled Rust native pipelines
#[tauri::command]
async fn execute_native_conversion(
    request: NativeConversionRequest,
) -> Result<NativeConversionResponse, String> {
    let start = std::time::Instant::now();

    // Determine input bytes (from disk path if streaming or from payload)
    let raw_bytes: Option<Vec<u8>> = if let Some(ref path) = request.input_path {
        fs::read(path).ok()
    } else {
        request.input_bytes.clone()
    };

    match request.operation.as_str() {
        "office_to_pdf" => {
            let bytes = raw_bytes.ok_or_else(|| "No input bytes or readable file path provided for Office conversion".to_string())?;
            let temp_dir = std::env::temp_dir();
            let pdf_bytes = office::convert_office_to_pdf_native(&bytes, &request.file_name, Some(&temp_dir))?;
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();
            let out_name = format!("{stem}.pdf");

            if let Some(ref out_p) = request.output_path {
                let _ = fs::write(out_p, &pdf_bytes);
            }

            Ok(NativeConversionResponse {
                success: true,
                output_file_name: out_name,
                output_path: request.output_path,
                output_bytes: Some(pdf_bytes),
                duration_ms: start.elapsed().as_millis() as u64,
                details: Some("Converted with Native Office Vectorized Engine".to_string()),
                error: None,
            })
        }

        "cad_dxf" => {
            let bytes = raw_bytes.ok_or_else(|| "No DXF file bytes provided".to_string())?;
            let dxf_text = String::from_utf8_lossy(&bytes);
            let drawing = cad_raw::DxfDrawing::parse(&dxf_text);
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();

            if request.target_format.to_lowercase() == "svg" {
                let svg_str = drawing.to_svg();
                let out_bytes = svg_str.into_bytes();
                let out_name = format!("{stem}.svg");
                if let Some(ref out_p) = request.output_path {
                    let _ = fs::write(out_p, &out_bytes);
                }
                Ok(NativeConversionResponse {
                    success: true,
                    output_file_name: out_name,
                    output_path: request.output_path,
                    output_bytes: Some(out_bytes),
                    duration_ms: start.elapsed().as_millis() as u64,
                    details: Some(format!("Parsed {} CAD primitives into SVG", drawing.entities.len())),
                    error: None,
                })
            } else {
                let pdf_bytes = drawing.to_vector_pdf(&request.file_name)?;
                let out_name = format!("{stem}_blueprint.pdf");
                if let Some(ref out_p) = request.output_path {
                    let _ = fs::write(out_p, &pdf_bytes);
                }
                Ok(NativeConversionResponse {
                    success: true,
                    output_file_name: out_name,
                    output_path: request.output_path,
                    output_bytes: Some(pdf_bytes),
                    duration_ms: start.elapsed().as_millis() as u64,
                    details: Some(format!("Rendered {} CAD primitives to Vector PDF", drawing.entities.len())),
                    error: None,
                })
            }
        }

        "camera_raw" => {
            let bytes = raw_bytes.ok_or_else(|| "No Camera RAW file bytes provided".to_string())?;
            let jpeg_bytes = cad_raw::extract_camera_raw_preview(&bytes)?;
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();
            let out_name = format!("{stem}_preview.jpg");

            if let Some(ref out_p) = request.output_path {
                let _ = fs::write(out_p, &jpeg_bytes);
            }

            Ok(NativeConversionResponse {
                success: true,
                output_file_name: out_name,
                output_path: request.output_path,
                output_bytes: Some(jpeg_bytes),
                duration_ms: start.elapsed().as_millis() as u64,
                details: Some("Extracted full-resolution Camera RAW frame".to_string()),
                error: None,
            })
        }

        "pdf_redact" => {
            let bytes = raw_bytes.ok_or_else(|| "No PDF bytes provided".to_string())?;
            let search_terms: Vec<String> = request.options
                .and_then(|o| o.get("search_terms").and_then(|t| serde_json::from_value(t.clone()).ok()))
                .unwrap_or_default();
            let redact_vectors = true;
            let redact_images = false;

            let out_bytes = compliance::redact_pdf_destructive(&bytes, &search_terms, redact_vectors, redact_images)?;
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();
            let out_name = format!("{stem}_redacted.pdf");

            if let Some(ref out_p) = request.output_path {
                let _ = fs::write(out_p, &out_bytes);
            }

            Ok(NativeConversionResponse {
                success: true,
                output_file_name: out_name,
                output_path: request.output_path,
                output_bytes: Some(out_bytes),
                duration_ms: start.elapsed().as_millis() as u64,
                details: Some("Destructive PDF DOM vector & text purge completed".to_string()),
                error: None,
            })
        }

        "pdfa_compliance" => {
            let bytes = raw_bytes.ok_or_else(|| "No PDF bytes provided".to_string())?;
            let out_bytes = compliance::convert_to_pdfa_compliant(&bytes, 1)?;
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();
            let out_name = format!("{stem}_PDFA.pdf");

            if let Some(ref out_p) = request.output_path {
                let _ = fs::write(out_p, &out_bytes);
            }

            Ok(NativeConversionResponse {
                success: true,
                output_file_name: out_name,
                output_path: request.output_path,
                output_bytes: Some(out_bytes),
                duration_ms: start.elapsed().as_millis() as u64,
                details: Some("Archival ISO 19005-1 PDF/A-1b metadata and OutputIntent added".to_string()),
                error: None,
            })
        }

        "forensic_hash" => {
            let bytes = raw_bytes.ok_or_else(|| "No bytes provided for forensic logging".to_string())?;
            let report = compliance::generate_forensic_report(&bytes, &request.file_name);
            let report_json = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
            let out_bytes = report_json.into_bytes();
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();
            let out_name = format!("{stem}_audit_report.json");

            if let Some(ref out_p) = request.output_path {
                let _ = fs::write(out_p, &out_bytes);
            }

            Ok(NativeConversionResponse {
                success: true,
                output_file_name: out_name,
                output_path: request.output_path,
                output_bytes: Some(out_bytes),
                duration_ms: start.elapsed().as_millis() as u64,
                details: Some(format!("Chain of Custody ID: {}", report.chain_of_custody_id)),
                error: None,
            })
        }

        "website_capture" => {
            let url = request.input_path.unwrap_or(request.file_name.clone());
            let is_pdf = request.target_format.to_lowercase() == "pdf";
            let format = if is_pdf { capture::CaptureFormat::Pdf } else { capture::CaptureFormat::Png };
            let stem = Path::new(&request.file_name).file_stem().unwrap_or_default().to_string_lossy();
            let ext = if is_pdf { "pdf" } else { "png" };
            let out_name = format!("{stem}_captured.{ext}");
            let temp_out = std::env::temp_dir().join(&out_name);
            let temp_str = temp_out.to_string_lossy().to_string();

            let bytes = capture::capture_url_headless(&url, &temp_str, format).await?;
            if let Some(ref out_p) = request.output_path {
                let _ = fs::write(out_p, &bytes);
            }
            let _ = fs::remove_file(&temp_out);

            Ok(NativeConversionResponse {
                success: true,
                output_file_name: out_name,
                output_path: request.output_path,
                output_bytes: Some(bytes),
                duration_ms: start.elapsed().as_millis() as u64,
                details: Some("Local page captured with sandboxed headless browser".to_string()),
                error: None,
            })
        }

        _ => Err(format!("Unsupported native operation: {}", request.operation)),
    }
}

/// Verify offline Ed25519 license key signature in native Rust with 0 network calls
#[tauri::command]
fn verify_license_key_native(license_key: String) -> Result<NativeLicenseResult, String> {
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use base64::Engine;
    use ed25519_dalek::{Signature, Verifier, VerifyingKey};

    let trimmed = license_key.trim();
    let parts: Vec<&str> = trimmed.split('.').collect();
    if parts.len() != 3 || parts[0] != "ZE-PRO" {
        return Ok(NativeLicenseResult {
            is_valid: false,
            status: "malformed".to_string(),
            payload: None,
            error: Some("Invalid key format. Expected ZE-PRO.<payload>.<sig>".to_string()),
        });
    }

    let malformed = |msg: String| NativeLicenseResult {
        is_valid: false,
        status: "malformed".to_string(),
        payload: None,
        error: Some(msg),
    };

    let payload_bytes = match URL_SAFE_NO_PAD.decode(parts[1]) {
        Ok(b) => b,
        Err(e) => return Ok(malformed(format!("Failed to base64 decode payload: {e}"))),
    };

    let sig_bytes = match URL_SAFE_NO_PAD.decode(parts[2]) {
        Ok(b) => b,
        Err(e) => return Ok(malformed(format!("Failed to base64 decode signature: {e}"))),
    };

    if sig_bytes.len() != 64 {
        return Ok(NativeLicenseResult {
            is_valid: false,
            status: "invalid_signature".to_string(),
            payload: None,
            error: Some(format!("Invalid signature length: {}", sig_bytes.len())),
        });
    }

    let verifying_key = VerifyingKey::from_bytes(&ROOT_PUBKEY_BYTES)
        .map_err(|e| format!("Invalid public key: {e}"))?;

    let mut sig_array = [0u8; 64];
    sig_array.copy_from_slice(&sig_bytes);
    let signature = Signature::from_bytes(&sig_array);

    if verifying_key.verify(&payload_bytes, &signature).is_err() {
        return Ok(NativeLicenseResult {
            is_valid: false,
            status: "invalid_signature".to_string(),
            payload: None,
            error: Some("Cryptographic signature check failed. Tampered license.".to_string()),
        });
    }

    let payload: NativeLicensePayload = match serde_json::from_slice(&payload_bytes) {
        Ok(p) => p,
        Err(e) => return Ok(malformed(format!("Failed to deserialize payload JSON: {e}"))),
    };

    // Expiry check, matching the TypeScript verifier: an unparseable date counts as expired.
    if let Some(expires_at) = payload.expires_at.clone() {
        let now_secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let expired = match parse_iso8601_utc_secs(&expires_at) {
            Some(expiry_secs) => now_secs > expiry_secs,
            None => true,
        };
        if expired {
            return Ok(NativeLicenseResult {
                is_valid: false,
                status: "expired".to_string(),
                error: Some(format!("License expired on {expires_at}.")),
                payload: Some(payload),
            });
        }
    }

    Ok(NativeLicenseResult {
        is_valid: true,
        status: "valid".to_string(),
        payload: Some(payload),
        error: None,
    })
}

/// Parse an ISO 8601 date (`YYYY-MM-DD`) or date-time (`YYYY-MM-DDTHH:MM[:SS[.fff]][Z|±HH:MM]`)
/// into Unix seconds. A date-time without an offset is treated as UTC.
fn parse_iso8601_utc_secs(raw: &str) -> Option<i64> {
    let s = raw.trim();
    let num = |t: &str| -> Option<i64> {
        if t.is_empty() || !t.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        t.parse().ok()
    };

    let (date_part, time_part) = match s.find(['T', 't', ' ']) {
        Some(i) => (&s[..i], Some(&s[i + 1..])),
        None => (s, None),
    };

    let mut d = date_part.split('-');
    let year = num(d.next()?)?;
    let month = num(d.next()?)?;
    let day = num(d.next()?)?;
    if d.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }

    // Days since 1970-01-01 (Howard Hinnant's days_from_civil).
    let y = if month <= 2 { year - 1 } else { year };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;

    let mut secs = days * 86_400;
    if let Some(t) = time_part {
        let (clock, offset_secs) = if let Some(c) = t.strip_suffix(['Z', 'z']) {
            (c, 0)
        } else if let Some(i) = t.rfind(['+', '-']) {
            let sign = if &t[i..i + 1] == "-" { -1 } else { 1 };
            let mut o = t[i + 1..].split(':');
            let oh = num(o.next()?)?;
            let om = o.next().map(num).unwrap_or(Some(0))?;
            (&t[..i], sign * (oh * 3600 + om * 60))
        } else {
            (t, 0)
        };
        let mut c = clock.split(':');
        let hour = num(c.next()?)?;
        let minute = num(c.next()?)?;
        let second = match c.next() {
            Some(sec) => num(sec.split('.').next()?)?,
            None => 0,
        };
        if hour > 23 || minute > 59 || second > 60 {
            return None;
        }
        secs += hour * 3600 + minute * 60 + second - offset_secs;
    }
    Some(secs)
}

#[cfg(test)]
mod license_date_tests {
    use super::parse_iso8601_utc_secs as p;

    #[test]
    fn parses_common_iso_forms() {
        assert_eq!(p("1970-01-01"), Some(0));
        assert_eq!(p("2000-03-01T00:00:00Z"), Some(951_868_800));
        assert_eq!(p("2026-12-05T10:30:00.123Z"), p("2026-12-05T10:30:00Z"));
        assert_eq!(p("2026-12-05T12:30:00+02:00"), p("2026-12-05T10:30:00Z"));
        assert_eq!(p("not-a-date"), None);
        assert_eq!(p("2026-13-01"), None);
    }
}

#[tauri::command]
fn redact_pdf_vector_native(
    input_bytes: Vec<u8>,
    search_terms: Vec<String>,
    redact_vectors: bool,
) -> Result<Vec<u8>, String> {
    compliance::redact_pdf_destructive(&input_bytes, &search_terms, redact_vectors, false)
}

#[tauri::command]
fn start_watch_folder_native(
    input_dir: String,
    output_dir: String,
    target_format: String,
) -> Result<String, String> {
    watch_folders::start_watch_folder(input_dir, output_dir, target_format)
}

#[tauri::command]
fn stop_watch_folder_native(watcher_id: String) -> Result<bool, String> {
    watch_folders::stop_watch_folder(&watcher_id)
}

#[tauri::command]
fn get_watch_folders_status_native() -> Result<Vec<watch_folders::WatchFolderStatus>, String> {
    Ok(watch_folders::get_watch_folder_statuses())
}

#[tauri::command]
fn compute_hash_native(file_bytes: Vec<u8>, algorithm: String) -> Result<String, String> {
    use sha2::{Digest, Sha256, Sha512};

    match algorithm.as_str() {
        "SHA-256" => {
            let mut hasher = Sha256::new();
            hasher.update(&file_bytes);
            Ok(format!("{:x}", hasher.finalize()))
        }
        "SHA-512" => {
            let mut hasher = Sha512::new();
            hasher.update(&file_bytes);
            Ok(format!("{:x}", hasher.finalize()))
        }
        "MD5" => {
            use md5::Md5;
            let mut hasher = Md5::new();
            hasher.update(&file_bytes);
            Ok(format!("{:x}", hasher.finalize()))
        }
        _ => Err(format!("Unsupported algorithm: {algorithm}")),
    }
}

/// Finding FFmpeg and probing GPU encoders takes a moment the first time, so these run on a
/// worker thread instead of the main (UI) thread that synchronous commands use.
#[tauri::command]
async fn get_hardware_acceleration_status_native() -> Result<ffmpeg::HardwareAccelerationStatus, String> {
    tauri::async_runtime::spawn_blocking(ffmpeg::detect_hardware_encoders)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_system_capabilities() -> Result<SystemCapabilities, String> {
    tauri::async_runtime::spawn_blocking(system_capabilities)
        .await
        .map_err(|e| e.to_string())
}

fn system_capabilities() -> SystemCapabilities {
    let ffmpeg_exists = ffmpeg::ffmpeg_available();
    let hw = ffmpeg::detect_hardware_encoders();
    let browser = capture::find_headless_browser();

    SystemCapabilities {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        is_air_gapped: true,
        engine_type: "Tauri Rust Native Architecture".to_string(),
        ffmpeg_cli_available: ffmpeg_exists,
        headless_browser_available: browser.is_some(),
        headless_browser_path: browser.map(str::to_string),
        pro_entitlements_supported: true,
        hardware_acceleration: hw,
    }
}

/// Removes service workers a web build left in the Windows WebView2 profile. Releases up to
/// 4.0 registered the web app's offline worker inside the desktop app too; it kept serving
/// the files it cached first, so an updated install still showed the old version. This
/// runs before the window (and so WebView2) starts; the app never registers a worker now.
fn remove_stale_service_workers(app: &tauri::App) {
    #[cfg(windows)]
    if let Ok(dir) = app.path().app_local_data_dir() {
        let workers = dir.join("EBWebView").join("Default").join("Service Worker");
        if workers.exists() {
            let _ = std::fs::remove_dir_all(&workers);
        }
    }
    #[cfg(not(windows))]
    let _ = app;
}

/// The window frame matches the app instead of the system's coloured title bar:
/// - Windows: no system title bar; the app's glass header is the title bar and draws its
///   own minimise / maximise / close buttons. The corners are square, like the Portal's paper
///   (see square_corners), and the window keeps its shadow.
/// - macOS: the title bar is see-through and the traffic lights sit inside the header.
/// - Linux: unchanged; some window managers cannot move or resize a frameless window.
/// The page reads `window.__ZE_CHROME__` to know which header to draw.
#[cfg(windows)]
fn with_app_chrome<'a, R: tauri::Runtime, M: tauri::Manager<R>>(
    builder: tauri::WebviewWindowBuilder<'a, R, M>,
) -> tauri::WebviewWindowBuilder<'a, R, M> {
    let builder = builder.decorations(false).shadow(true);
    // Mica needs Windows 11 (build 22000); on Windows 10 the window stays opaque.
    if windows_version::OsVersion::current().build >= 22000 {
        builder
            .transparent(true)
            .effects(tauri::window::EffectsBuilder::new().effect(tauri::window::Effect::Mica).build())
            .initialization_script("window.__ZE_CHROME__ = { kind: 'windows', mica: true };")
    } else {
        builder.initialization_script("window.__ZE_CHROME__ = { kind: 'windows', mica: false };")
    }
}

/// Windows 11 rounds the corners of every window; the app's paper look is square, so ask
/// the window manager not to. Windows 10 has square corners already and ignores the request.
#[cfg(windows)]
fn square_corners<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(hwnd: isize, attribute: u32, value: *const core::ffi::c_void, size: u32) -> i32;
    }
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_DONOTROUND: u32 = 1;
    if let Ok(hwnd) = window.hwnd() {
        let preference = DWMWCP_DONOTROUND;
        // SAFETY: a valid window handle, and a pointer to a u32 that lives for the call.
        unsafe {
            DwmSetWindowAttribute(
                hwnd.0 as isize,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &preference as *const u32 as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

#[cfg(target_os = "macos")]
fn with_app_chrome<'a, R: tauri::Runtime, M: tauri::Manager<R>>(
    builder: tauri::WebviewWindowBuilder<'a, R, M>,
) -> tauri::WebviewWindowBuilder<'a, R, M> {
    builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(18.0, 22.0))
        .initialization_script("window.__ZE_CHROME__ = { kind: 'mac', mica: false };")
}

#[cfg(not(any(windows, target_os = "macos")))]
fn with_app_chrome<'a, R: tauri::Runtime, M: tauri::Manager<R>>(
    builder: tauri::WebviewWindowBuilder<'a, R, M>,
) -> tauri::WebviewWindowBuilder<'a, R, M> {
    builder
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // One window: starting the app again (a right-click menu action, "Open with", a
        // shortcut) hands its files to the open window instead. Must be the first plugin.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            launch_files::on_second_instance(app, args, cwd);
        }))
        .manage(launch_files::LaunchState::default())
        // Signed self-updates: the app fetches only GitHub's latest.json and the signed
        // installer it names, and refuses any download whose signature does not match the
        // public key in tauri.conf.json. The frontend decides when to check (and can be told not to).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            remove_stale_service_workers(app);
            let args: Vec<String> = std::env::args_os().map(|a| a.to_string_lossy().into_owned()).collect();
            launch_files::handle_args(app.handle(), &args, std::env::current_dir().ok().as_deref());
            // The window is declared with "create": false so it opens only after the clean-up.
            if let Some(config) = app.config().app.windows.iter().find(|w| w.label == "main") {
                let builder = tauri::WebviewWindowBuilder::from_config(app.handle(), config)?;
                let _window = with_app_chrome(builder).build()?;
                #[cfg(windows)]
                square_corners(&_window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            execute_native_conversion,
            compute_hash_native,
            get_system_capabilities,
            get_hardware_acceleration_status_native,
            verify_license_key_native,
            redact_pdf_vector_native,
            start_watch_folder_native,
            stop_watch_folder_native,
            get_watch_folders_status_native,
            media_jobs::media_job_create,
            media_jobs::media_job_append,
            media_jobs::media_job_run,
            media_jobs::media_job_read,
            media_jobs::media_job_cancel,
            media_jobs::media_job_cleanup,
            launch_files::launch_requests_take,
            launch_files::launch_file_read
        ])
        .run(tauri::generate_context!())
        .expect("error while running ZeroEgress desktop application");
}
