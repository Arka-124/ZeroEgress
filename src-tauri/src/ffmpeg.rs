use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareAccelerationStatus {
    pub nvenc: bool,
    pub videotoolbox: bool,
    pub qsv: bool,
    pub amf: bool,
    /// The H.264 encoder native conversions use, as a label for the UI.
    pub best_encoder: String,
}

/// Shown when a feature needs FFmpeg and none can be run.
pub const FFMPEG_MISSING_HINT: &str = "FFmpeg could not be started. The ZeroEgress installers include it, so reinstalling restores it; an FFmpeg on your PATH also works. In-app media tools keep working through the built-in WebAssembly engine.";

/// File name of the FFmpeg the installers place next to the app executable (Tauri
/// `externalBin`, see tauri.ffmpeg.conf.json). Named apart from `ffmpeg` so a Linux package
/// never collides with the distribution's own.
pub const SIDECAR_NAME: &str = if cfg!(windows) { "zeroegress-ffmpeg.exe" } else { "zeroegress-ffmpeg" };

/// A command for a console tool that never opens a console window (the desktop app is a
/// GUI process on Windows, so spawning a console program would otherwise flash a window).
pub fn background_command(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Runs `cmd` with its output discarded; false if it fails or runs past `limit` (a GPU
/// driver can hang an encoder probe).
fn succeeds_within(mut cmd: Command, limit: Duration) -> bool {
    let Ok(mut child) = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else {
        return false;
    };
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if start.elapsed() < limit => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

fn runs(program: &Path) -> bool {
    let mut cmd = background_command(program);
    cmd.arg("-version");
    succeeds_within(cmd, Duration::from_secs(10))
}

/// Where to look for FFmpeg, in order: `ZEROEGRESS_FFMPEG` (development and tests), the
/// copy bundled next to the app, then `ffmpeg` on the PATH.
fn ffmpeg_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(path) = std::env::var_os("ZEROEGRESS_FFMPEG") {
        candidates.push(PathBuf::from(path));
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf)) {
        candidates.push(dir.join(SIDECAR_NAME));
    }
    candidates.push(PathBuf::from("ffmpeg"));
    candidates
}

/// The FFmpeg this app runs, found once per launch. None if no candidate starts.
pub fn ffmpeg_program() -> Option<&'static Path> {
    static PROGRAM: OnceLock<Option<PathBuf>> = OnceLock::new();
    PROGRAM.get_or_init(|| ffmpeg_candidates().into_iter().find(|p| runs(p))).as_deref()
}

/// True if an FFmpeg can be run (bundled or installed).
pub fn ffmpeg_available() -> bool {
    ffmpeg_program().is_some()
}

/// A background command for the FFmpeg this app runs.
pub fn ffmpeg_command() -> Result<Command, String> {
    ffmpeg_program()
        .map(background_command)
        .ok_or_else(|| FFMPEG_MISSING_HINT.to_string())
}

/// The H.264 encoders native conversions can use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum H264Encoder {
    Libx264,
    Nvenc,
    Qsv,
    Amf,
    VideoToolbox,
}

impl H264Encoder {
    pub fn name(self) -> &'static str {
        match self {
            Self::Libx264 => "libx264",
            Self::Nvenc => "h264_nvenc",
            Self::Qsv => "h264_qsv",
            Self::Amf => "h264_amf",
            Self::VideoToolbox => "h264_videotoolbox",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Libx264 => "libx264 (CPU)",
            Self::Nvenc => "h264_nvenc (NVIDIA GPU)",
            Self::Qsv => "h264_qsv (Intel Quick Sync)",
            Self::Amf => "h264_amf (AMD GPU)",
            Self::VideoToolbox => "h264_videotoolbox (Apple media engine)",
        }
    }

    pub fn is_hardware(self) -> bool {
        self != Self::Libx264
    }

    /// Encoder options, each tuned near libx264's CRF 23 (the browser build's setting).
    pub fn args(self) -> &'static [&'static str] {
        match self {
            Self::Libx264 => &["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"],
            Self::Nvenc => &["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "23", "-b:v", "0", "-pix_fmt", "yuv420p"],
            Self::Qsv => &["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "23", "-pix_fmt", "nv12"],
            Self::Amf => &["-c:v", "h264_amf", "-quality", "balanced", "-rc", "cqp", "-qp_i", "22", "-qp_p", "24", "-pix_fmt", "yuv420p"],
            Self::VideoToolbox => &["-c:v", "h264_videotoolbox", "-q:v", "60", "-pix_fmt", "yuv420p"],
        }
    }

    /// Hardware encoders worth trying on this platform, fastest first. VideoToolbox's
    /// constant-quality mode needs Apple silicon, so Intel Macs encode on the CPU.
    fn candidates() -> &'static [H264Encoder] {
        if cfg!(target_os = "macos") {
            if cfg!(target_arch = "aarch64") {
                &[Self::VideoToolbox]
            } else {
                &[]
            }
        } else if cfg!(windows) {
            &[Self::Nvenc, Self::Qsv, Self::Amf]
        } else {
            &[Self::Nvenc, Self::Qsv]
        }
    }
}

/// Encodes a few test frames: full FFmpeg builds list NVENC, QSV and AMF whether or not
/// the GPU and driver they need are present, so only a real encode tells.
fn encoder_works(program: &Path, encoder: H264Encoder) -> bool {
    let mut cmd = background_command(program);
    cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "lavfi", "-i", "color=c=black:s=640x360:r=30:d=0.2"])
        .args(encoder.args())
        .args(["-frames:v", "3", "-f", "null", "-"]);
    succeeds_within(cmd, Duration::from_secs(15))
}

/// The fastest H.264 encoder that works on this computer, probed once per launch.
pub fn best_h264_encoder() -> H264Encoder {
    static BEST: OnceLock<H264Encoder> = OnceLock::new();
    *BEST.get_or_init(|| {
        let Some(program) = ffmpeg_program() else {
            return H264Encoder::Libx264;
        };
        H264Encoder::candidates()
            .iter()
            .copied()
            .find(|encoder| encoder_works(program, *encoder))
            .unwrap_or(H264Encoder::Libx264)
    })
}

/// Which hardware encoder native conversions use (at most one is reported as on).
pub fn detect_hardware_encoders() -> HardwareAccelerationStatus {
    let best = best_h264_encoder();
    HardwareAccelerationStatus {
        nvenc: best == H264Encoder::Nvenc,
        videotoolbox: best == H264Encoder::VideoToolbox,
        qsv: best == H264Encoder::Qsv,
        amf: best == H264Encoder::Amf,
        best_encoder: best.label().to_string(),
    }
}

/// Extract the audio track of `input` to a 192 kbps MP3 at `output`.
pub fn extract_mp3(input: &Path, output: &Path) -> Result<(), String> {
    let result = ffmpeg_command()?
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i"])
        .arg(input)
        .args(["-vn", "-c:a", "libmp3lame", "-b:a", "192k"])
        .arg(output)
        .output()
        .map_err(|e| format!("Could not run FFmpeg: {e}. {FFMPEG_MISSING_HINT}"))?;

    if result.status.success() && output.exists() {
        return Ok(());
    }
    let _ = fs::remove_file(output);
    let stderr = String::from_utf8_lossy(&result.stderr);
    let reason = stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("unknown error");
    Err(format!("FFmpeg could not extract audio: {reason}"))
}
