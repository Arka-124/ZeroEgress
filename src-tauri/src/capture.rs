use std::fs;
use std::path::Path;
use std::process::Command;

#[derive(Debug)]
pub enum CaptureFormat {
    Png,
    Pdf,
}

/// True for targets that stay on this machine: `file://` URLs, existing local paths,
/// and http(s) URLs whose host is a loopback address. Anything else would send
/// traffic off the device, which the air-gap guarantee forbids.
pub fn is_local_capture_target(target_url: &str) -> bool {
    let t = target_url.trim();
    let lower = t.to_ascii_lowercase();
    if lower.starts_with("file://") {
        return true;
    }
    for scheme in ["http://", "https://"] {
        if let Some(rest) = lower.strip_prefix(scheme) {
            let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
            if authority.contains('@') {
                return false; // reject user-info tricks like http://localhost@evil.example
            }
            let host = if let Some(v6) = authority.strip_prefix('[') {
                v6.split(']').next().unwrap_or("")
            } else {
                authority.split(':').next().unwrap_or("")
            };
            return matches!(host, "localhost" | "127.0.0.1" | "::1")
                || host.ends_with(".localhost");
        }
    }
    !lower.contains("://") && Path::new(t).exists()
}

/// Locate an installed Chromium-family browser that can run headless.
/// Absolute install paths are checked on every OS. Bare names are only probed with
/// `--version` off Windows, because on Windows that flag opens a browser window.
pub fn find_headless_browser() -> Option<&'static str> {
    let candidates: &[&'static str] = if cfg!(target_os = "windows") {
        &[
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]
    } else if cfg!(target_os = "macos") {
        &[
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "google-chrome",
            "chromium",
        ]
    } else {
        &[
            "google-chrome",
            "google-chrome-stable",
            "chromium-browser",
            "chromium",
            "brave-browser",
        ]
    };

    candidates.iter().copied().find(|bin| {
        if bin.contains('/') || bin.contains('\\') {
            Path::new(bin).exists()
        } else {
            !cfg!(target_os = "windows")
                && Command::new(bin)
                    .arg("--version")
                    .output()
                    .map(|o| o.status.success())
                    .unwrap_or(false)
        }
    })
}

/// Capture a local webpage (file or loopback URL) to a PNG screenshot or PDF.
pub async fn capture_url_headless(
    target_url: &str,
    output_path: &str,
    format: CaptureFormat,
) -> Result<Vec<u8>, String> {
    if !is_local_capture_target(target_url) {
        return Err(
            "Capture is limited to local pages (file paths, file:// or localhost URLs) so no data leaves this device."
                .to_string(),
        );
    }

    let browser_bin = find_headless_browser();

    if let Some(bin) = browser_bin {
        let mut cmd = crate::ffmpeg::background_command(bin);
        cmd.arg("--headless=new")
            .arg("--disable-gpu")
            // Send any remote request a local page makes (images, scripts, fonts) to a
            // dead proxy. Chrome bypasses the proxy for loopback, so localhost still works.
            .arg("--proxy-server=http://127.0.0.1:9")
            .arg("--disable-software-rasterizer")
            .arg("--hide-scrollbars")
            .arg("--window-size=1920,1080");

        match format {
            CaptureFormat::Png => {
                cmd.arg(format!("--screenshot={output_path}"));
            }
            CaptureFormat::Pdf => {
                cmd.arg(format!("--print-to-pdf={output_path}"));
            }
        }

        cmd.arg(target_url);

        let output = cmd.output().map_err(|e| format!("Headless browser failed to execute: {e}"))?;
        if output.status.success() && Path::new(output_path).exists() {
            let bytes = fs::read(output_path).map_err(|e| format!("Failed to read captured output: {e}"))?;
            return Ok(bytes);
        }
    }

    // Fallback: If URL is a local file or HTML snippet, convert directly via pure Rust
    if target_url.ends_with(".html") || target_url.ends_with(".htm") || target_url.starts_with("file://") {
        let local_path = target_url.trim_start_matches("file://");
        if let Ok(html_str) = fs::read_to_string(local_path) {
            return crate::office::convert_office_to_pdf_native(
                html_str.as_bytes(),
                "webpage_capture.html",
                None,
            );
        }
    }

    Err("No compatible headless browser (Edge/Chrome/Chromium) found for live URL capture.".to_string())
}

#[cfg(test)]
mod tests {
    use super::is_local_capture_target as local;

    #[test]
    fn only_local_targets_are_allowed() {
        assert!(local("file:///C:/pages/report.html"));
        assert!(local("http://localhost:5173/"));
        assert!(local("https://127.0.0.1/app"));
        assert!(local("http://[::1]:8080"));
        assert!(local("http://dev.localhost"));
        assert!(!local("https://example.com"));
        assert!(!local("http://localhost@evil.example/"));
        assert!(!local("http://localhost.evil.example/"));
        assert!(!local("ftp://localhost/file"));
    }
}
