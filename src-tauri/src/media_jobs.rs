//! Native media conversion for the desktop app. The webview streams a file into a job
//! folder in chunks, FFmpeg converts it there on disk (on a hardware H.264 encoder when one
//! works), progress arrives as `media-job-progress` events, and the webview reads the result
//! back in chunks. No size, count or resolution limits apply; the browser build has those.
//!
//! The webview never names a path or an FFmpeg argument: it sends a target format and trim
//! times, and the arguments are built here from a fixed table.

use crate::ffmpeg::{self, H264Encoder};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter};

pub const PROGRESS_EVENT: &str = "media-job-progress";
/// Job folders older than this are leftovers of a crash or a killed app.
const STALE_AFTER: Duration = Duration::from_secs(24 * 60 * 60);
/// Largest chunk the webview may read at once.
const MAX_READ: u64 = 64 * 1024 * 1024;
const LOG_LINES: usize = 80;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaJobOptions {
    pub target_format: String,
    pub bitrate: Option<String>,
    pub start_time: Option<f64>,
    pub end_time: Option<f64>,
    pub lossless_trim: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaJobOutcome {
    pub success: bool,
    pub cancelled: bool,
    pub output_size: u64,
    pub encoder: String,
    pub hardware_accelerated: bool,
    /// The end of FFmpeg's log, for the webview to explain a failure.
    pub log: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    job_id: String,
    ratio: f64,
    time_ms: u64,
}

struct Job {
    dir: PathBuf,
    input: PathBuf,
    input_ext: String,
    output: Option<PathBuf>,
    child: Arc<Mutex<Option<Child>>>,
    cancelled: Arc<AtomicBool>,
}

fn jobs() -> &'static Mutex<HashMap<String, Job>> {
    static JOBS: OnceLock<Mutex<HashMap<String, Job>>> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

fn jobs_root() -> PathBuf {
    std::env::temp_dir().join("zeroegress-media")
}

/// Lower-case extension of a file name, or "bin" if it has none usable.
fn extension_of(file_name: &str) -> String {
    Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .filter(|e| !e.is_empty() && e.len() <= 8 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| "bin".to_string())
}

fn new_job_id() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{nanos:x}{:04x}", COUNTER.fetch_add(1, Ordering::Relaxed))
}

/// Removes job folders a previous run left behind, once per launch.
fn purge_stale_jobs() {
    static DONE: AtomicBool = AtomicBool::new(false);
    if DONE.swap(true, Ordering::Relaxed) {
        return;
    }
    let Ok(entries) = fs::read_dir(jobs_root()) else { return };
    for entry in entries.flatten() {
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > STALE_AFTER);
        if old {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

fn with_job<T>(job_id: &str, f: impl FnOnce(&mut Job) -> Result<T, String>) -> Result<T, String> {
    let mut jobs = jobs().lock().map_err(|_| "Media job registry is unavailable.".to_string())?;
    let job = jobs.get_mut(job_id).ok_or_else(|| "This media job no longer exists.".to_string())?;
    f(job)
}

// ------------------------------------------------------------------ arguments

/// Targets encoded with H.264 (and so with a hardware encoder when one works).
fn uses_h264(target: &str) -> bool {
    matches!(target, "mp4" | "mov" | "m4v" | "mkv" | "ts")
}

/// Output arguments for `target`. Mirrors `codecArgs` in src/engine/media/codecArgs.ts (the
/// browser build's table) without the web app's 720p cap: video keeps its resolution and is
/// only rounded to even sizes. Change both tables together.
pub fn codec_args(target: &str, bitrate: &str, h264: H264Encoder) -> Result<Vec<String>, String> {
    const EVEN: &str = "scale=trunc(iw/2)*2:trunc(ih/2)*2";
    let ac3_rate = if bitrate == "192k" { "384k" } else { bitrate };
    let mut v: Vec<&str> = Vec::new();
    match target {
        // ------------------------------------------------------------ audio
        "mp3" => v.extend(["-vn", "-c:a", "libmp3lame", "-b:a", bitrate]),
        "wav" => v.extend(["-vn", "-c:a", "pcm_s16le"]),
        "aac" => v.extend(["-vn", "-c:a", "aac", "-b:a", bitrate, "-f", "adts"]),
        "m4a" => v.extend(["-vn", "-c:a", "aac", "-b:a", bitrate, "-movflags", "+faststart", "-f", "ipod"]),
        "ogg" => v.extend(["-vn", "-c:a", "libvorbis", "-b:a", bitrate]),
        "opus" => v.extend(["-vn", "-c:a", "libopus", "-b:a", bitrate, "-f", "ogg"]),
        "flac" => v.extend(["-vn", "-c:a", "flac"]),
        "aiff" => v.extend(["-vn", "-c:a", "pcm_s16be", "-f", "aiff"]),
        "wma" => v.extend(["-vn", "-c:a", "wmav2", "-b:a", bitrate, "-f", "asf"]),
        "ac3" => v.extend(["-vn", "-c:a", "ac3", "-b:a", ac3_rate]),
        "au" => v.extend(["-vn", "-c:a", "pcm_s16be", "-f", "au"]),
        "weba" => v.extend(["-vn", "-c:a", "libopus", "-b:a", bitrate, "-f", "webm"]),
        // ------------------------------------------------------------ video
        "mp4" | "mov" | "m4v" | "mkv" | "ts" => {
            v.extend(["-vf", EVEN]);
            v.extend(h264.args());
            v.extend(["-c:a", "aac", "-b:a", "160k"]);
            match target {
                "mp4" | "mov" => v.extend(["-movflags", "+faststart"]),
                "m4v" => v.extend(["-movflags", "+faststart", "-f", "mp4"]),
                "ts" => v.extend(["-f", "mpegts"]),
                _ => {}
            }
        }
        "3gp" => v.extend([
            "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "baseline", "-pix_fmt", "yuv420p",
            "-vf", "scale=-2:min(ih\\,480)", "-c:a", "aac", "-b:a", "96k", "-ac", "1", "-ar", "22050", "-f", "3gp",
        ]),
        "webm" => v.extend(["-vf", EVEN, "-c:v", "libvpx", "-b:v", "1M", "-crf", "10", "-c:a", "libvorbis", "-b:a", "160k"]),
        "ogv" => v.extend(["-vf", EVEN, "-c:v", "libtheora", "-q:v", "7", "-c:a", "libvorbis", "-q:a", "5"]),
        "avi" => v.extend(["-vf", EVEN, "-c:v", "mpeg4", "-q:v", "4", "-c:a", "libmp3lame", "-b:a", "192k"]),
        "flv" => v.extend(["-vf", EVEN, "-c:v", "flv1", "-q:v", "4", "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100"]),
        "wmv" => v.extend(["-vf", EVEN, "-c:v", "wmv2", "-q:v", "4", "-c:a", "wmav2", "-b:a", "160k", "-f", "asf"]),
        "mpeg" | "mpg" => v.extend(["-vf", EVEN, "-c:v", "mpeg2video", "-q:v", "4", "-c:a", "mp2", "-b:a", "192k", "-f", "mpeg"]),
        "png" => v.extend(["-an", "-vf", "thumbnail=60", "-frames:v", "1"]),
        "jpg" => v.extend(["-an", "-vf", "thumbnail=60", "-frames:v", "1", "-q:v", "2"]),
        "gif" => v.extend([
            "-an",
            "-vf",
            "fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
        ]),
        other => return Err(format!("Converting to .{other} is not supported.")),
    }
    Ok(v.into_iter().map(str::to_string).collect())
}

/// Bitrates arrive from the webview, so only plain values like "192k" pass.
fn clean_bitrate(bitrate: Option<&str>) -> &str {
    match bitrate {
        Some(b) if (2..=8).contains(&b.len()) && b.ends_with('k') && b[..b.len() - 1].chars().all(|c| c.is_ascii_digit()) => b,
        _ => "192k",
    }
}

/// The full FFmpeg command line for a job.
pub fn ffmpeg_args(input: &Path, input_ext: &str, output: &Path, options: &MediaJobOptions, h264: H264Encoder) -> Result<Vec<OsString>, String> {
    let target = options.target_format.trim_start_matches('.').to_ascii_lowercase();
    let mut args: Vec<OsString> = ["-hide_banner", "-nostdin", "-y", "-progress", "pipe:1", "-nostats"].map(OsString::from).into();
    let start = options.start_time.filter(|t| t.is_finite() && *t > 0.0);
    let end = options.end_time.filter(|t| t.is_finite() && *t > 0.0);
    if let Some(s) = start {
        args.extend(["-ss".into(), s.to_string().into()]);
    }
    if let Some(e) = end {
        args.extend(["-to".into(), e.to_string().into()]);
    }
    args.push("-i".into());
    args.push(input.into());

    // Same rule as the browser build: a trim within one container copies the streams.
    let has_trim = options.start_time.is_some() || options.end_time.is_some();
    if has_trim && input_ext == target && options.lossless_trim != Some(false) {
        args.extend(["-c".into(), "copy".into()]);
    } else {
        let bitrate = clean_bitrate(options.bitrate.as_deref());
        args.extend(codec_args(&target, bitrate, h264)?.into_iter().map(OsString::from));
    }
    args.push(output.into());
    Ok(args)
}

/// Seconds in an FFmpeg "Duration: 00:01:02.50," log line.
fn parse_duration(line: &str) -> Option<f64> {
    let rest = line.trim_start().strip_prefix("Duration:")?.trim_start();
    let stamp = rest.split(',').next()?.trim();
    let mut parts = stamp.split(':');
    let (h, m, s) = (parts.next()?, parts.next()?, parts.next()?);
    Some(h.parse::<f64>().ok()? * 3600.0 + m.parse::<f64>().ok()? * 60.0 + s.parse::<f64>().ok()?)
}

/// Length of the output in seconds, from the input's duration and the trim.
fn clip_seconds(duration: Option<f64>, options: &MediaJobOptions) -> Option<f64> {
    let start = options.start_time.filter(|t| *t > 0.0).unwrap_or(0.0);
    let end = match (options.end_time.filter(|t| *t > 0.0), duration) {
        (Some(e), Some(d)) => e.min(d),
        (Some(e), None) => e,
        (None, Some(d)) => d,
        (None, None) => return None,
    };
    Some(end - start).filter(|s| *s > 0.0)
}

// ------------------------------------------------------------------ running

struct RunResult {
    success: bool,
    cancelled: bool,
    log: Vec<String>,
}

fn run_ffmpeg(
    program: &Path,
    args: &[OsString],
    options: &MediaJobOptions,
    child_slot: &Arc<Mutex<Option<Child>>>,
    cancelled: &AtomicBool,
    on_progress: &dyn Fn(f64, u64),
) -> Result<RunResult, String> {
    let mut child = ffmpeg::background_command(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start FFmpeg: {e}"))?;
    let stdout = child.stdout.take().ok_or("FFmpeg has no output pipe")?;
    let stderr = child.stderr.take().ok_or("FFmpeg has no error pipe")?;
    if let Ok(mut slot) = child_slot.lock() {
        *slot = Some(child);
    }
    if cancelled.load(Ordering::SeqCst) {
        kill(child_slot);
    }

    // The log goes to stderr; read it on its own thread so neither pipe can fill and stall FFmpeg.
    let duration = Arc::new(Mutex::new(None::<f64>));
    let duration_writer = Arc::clone(&duration);
    let log_reader = std::thread::spawn(move || {
        let mut tail = VecDeque::with_capacity(LOG_LINES);
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Some(seconds) = parse_duration(&line) {
                let mut d = duration_writer.lock().unwrap_or_else(|e| e.into_inner());
                d.get_or_insert(seconds);
            }
            if tail.len() == LOG_LINES {
                tail.pop_front();
            }
            tail.push_back(line);
        }
        Vec::from(tail)
    });

    // `-progress pipe:1` writes key=value blocks; out_time_us is the position in the output.
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Some(us) = line.strip_prefix("out_time_us=").and_then(|v| v.trim().parse::<i64>().ok()) else {
            continue;
        };
        let seconds = us.max(0) as f64 / 1_000_000.0;
        let total = clip_seconds(*duration.lock().unwrap_or_else(|e| e.into_inner()), options);
        if let Some(total) = total {
            on_progress((seconds / total).clamp(0.0, 1.0), (seconds * 1000.0) as u64);
        }
    }

    let child = child_slot.lock().ok().and_then(|mut slot| slot.take());
    let status = match child {
        Some(mut c) => c.wait().map_err(|e| format!("FFmpeg did not finish: {e}"))?,
        None => return Ok(RunResult { success: false, cancelled: true, log: Vec::new() }),
    };
    let log = log_reader.join().unwrap_or_default();
    let was_cancelled = cancelled.load(Ordering::SeqCst);
    Ok(RunResult { success: status.success() && !was_cancelled, cancelled: was_cancelled, log })
}

fn kill(child_slot: &Arc<Mutex<Option<Child>>>) {
    if let Ok(mut slot) = child_slot.lock() {
        if let Some(child) = slot.as_mut() {
            let _ = child.kill();
        }
    }
}

// ------------------------------------------------------------------ commands

/// Opens a job for one file and returns its id.
#[tauri::command]
pub async fn media_job_create(file_name: String) -> Result<String, String> {
    purge_stale_jobs();
    let id = new_job_id();
    let dir = jobs_root().join(&id);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create a work folder: {e}"))?;
    let input_ext = extension_of(&file_name);
    let input = dir.join(format!("input.{input_ext}"));
    File::create(&input).map_err(|e| format!("Could not create the input file: {e}"))?;
    let job = Job {
        dir,
        input,
        input_ext,
        output: None,
        child: Arc::new(Mutex::new(None)),
        cancelled: Arc::new(AtomicBool::new(false)),
    };
    jobs().lock().map_err(|_| "Media job registry is unavailable.")?.insert(id.clone(), job);
    Ok(id)
}

/// Appends the raw request body to the job's input file. The job id travels in the
/// `x-job-id` header because the body is the file's bytes.
#[tauri::command]
pub async fn media_job_append(request: Request<'_>) -> Result<(), String> {
    let job_id = request
        .headers()
        .get("x-job-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing x-job-id header.")?
        .to_string();
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the file's bytes as the request body.".to_string());
    };
    let input = with_job(&job_id, |job| Ok(job.input.clone()))?;
    OpenOptions::new()
        .append(true)
        .open(&input)
        .and_then(|mut f| f.write_all(bytes))
        .map_err(|e| format!("Could not write the input file: {e}"))
}

/// Converts the job's input. Emits `media-job-progress` while it runs.
#[tauri::command]
pub async fn media_job_run(app: AppHandle, job_id: String, options: MediaJobOptions) -> Result<MediaJobOutcome, String> {
    let program = ffmpeg::ffmpeg_program().ok_or(ffmpeg::FFMPEG_MISSING_HINT)?;
    let target = extension_of(&format!("out.{}", options.target_format.trim_start_matches('.')));
    let (input, input_ext, output, child_slot, cancelled) = with_job(&job_id, |job| {
        let output = job.dir.join(format!("output.{target}"));
        job.output = Some(output.clone());
        Ok((job.input.clone(), job.input_ext.clone(), output, Arc::clone(&job.child), Arc::clone(&job.cancelled)))
    })?;

    tauri::async_runtime::spawn_blocking(move || -> Result<MediaJobOutcome, String> {
        let progress = |ratio: f64, time_ms: u64| {
            let _ = app.emit(PROGRESS_EVENT, ProgressPayload { job_id: job_id.clone(), ratio, time_ms });
        };
        // A hardware encoder can refuse a particular input (size, profile); then the CPU encoder runs.
        let best = ffmpeg::best_h264_encoder();
        let encoders: Vec<H264Encoder> = if uses_h264(&target) && best.is_hardware() {
            vec![best, H264Encoder::Libx264]
        } else {
            vec![H264Encoder::Libx264]
        };
        let mut last = None;
        for encoder in encoders {
            let args = ffmpeg_args(&input, &input_ext, &output, &options, encoder)?;
            let run = run_ffmpeg(program, &args, &options, &child_slot, &cancelled, &progress)?;
            let done = run.success || run.cancelled;
            last = Some((run, encoder));
            if done {
                break;
            }
        }
        let (run, encoder) = last.ok_or("FFmpeg did not run.")?;
        let output_size = if run.success { fs::metadata(&output).map(|m| m.len()).unwrap_or(0) } else { 0 };
        let used = if uses_h264(&target) { encoder } else { H264Encoder::Libx264 };
        Ok(MediaJobOutcome {
            success: run.success && output_size > 0,
            cancelled: run.cancelled,
            output_size,
            encoder: if uses_h264(&target) { used.name().to_string() } else { "cpu".to_string() },
            hardware_accelerated: uses_h264(&target) && used.is_hardware(),
            log: run.log,
        })
    })
    .await
    .map_err(|e| format!("Media job stopped unexpectedly: {e}"))?
}

/// Reads up to `length` bytes of the job's output from `offset`, as raw bytes.
#[tauri::command]
pub async fn media_job_read(job_id: String, offset: u64, length: u64) -> Result<Response, String> {
    let output = with_job(&job_id, |job| job.output.clone().ok_or_else(|| "This job has no output yet.".to_string()))?;
    let mut file = File::open(&output).map_err(|e| format!("Could not open the converted file: {e}"))?;
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(length.min(MAX_READ) as usize);
    file.take(length.min(MAX_READ)).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(Response::new(buf))
}

/// Stops a running conversion.
#[tauri::command]
pub async fn media_job_cancel(job_id: String) -> Result<(), String> {
    with_job(&job_id, |job| {
        job.cancelled.store(true, Ordering::SeqCst);
        kill(&job.child);
        Ok(())
    })
}

/// Stops the job if needed and deletes its folder.
#[tauri::command]
pub async fn media_job_cleanup(job_id: String) -> Result<(), String> {
    let job = jobs().lock().map_err(|_| "Media job registry is unavailable.")?.remove(&job_id);
    if let Some(job) = job {
        job.cancelled.store(true, Ordering::SeqCst);
        kill(&job.child);
        let _ = fs::remove_dir_all(&job.dir);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(target: &str) -> MediaJobOptions {
        MediaJobOptions { target_format: target.to_string(), ..Default::default() }
    }

    fn strings(args: &[OsString]) -> Vec<String> {
        args.iter().map(|a| a.to_string_lossy().into_owned()).collect()
    }

    #[test]
    fn builds_paths_and_codecs_here_not_from_the_webview() {
        let args = strings(&ffmpeg_args(Path::new("in.mov"), "mov", Path::new("out.mp4"), &opts("mp4"), H264Encoder::Libx264).unwrap());
        assert_eq!(&args[..6], ["-hide_banner", "-nostdin", "-y", "-progress", "pipe:1", "-nostats"]);
        assert_eq!(args[6..8], ["-i".to_string(), "in.mov".to_string()]);
        assert_eq!(args.last().unwrap(), "out.mp4");
        assert!(args.contains(&"libx264".to_string()));
        // Desktop keeps the source resolution: no 720p cap, only even sizes.
        assert!(args.contains(&"scale=trunc(iw/2)*2:trunc(ih/2)*2".to_string()));
        assert!(!args.iter().any(|a| a.contains("720")));
        assert!(ffmpeg_args(Path::new("a"), "mp4", Path::new("b"), &opts("exe"), H264Encoder::Libx264).is_err());
    }

    #[test]
    fn swaps_in_a_hardware_encoder_for_h264_targets_only() {
        let mp4 = strings(&ffmpeg_args(Path::new("i"), "mov", Path::new("o"), &opts("mp4"), H264Encoder::Nvenc).unwrap());
        assert!(mp4.contains(&"h264_nvenc".to_string()));
        assert!(uses_h264("mkv") && !uses_h264("webm") && !uses_h264("3gp") && !uses_h264("mp3"));
    }

    #[test]
    fn copies_streams_for_a_trim_within_one_container() {
        let mut o = opts("mp4");
        o.start_time = Some(2.5);
        o.end_time = Some(10.0);
        let args = strings(&ffmpeg_args(Path::new("i.mp4"), "mp4", Path::new("o.mp4"), &o, H264Encoder::Libx264).unwrap());
        assert_eq!(args[6..10], ["-ss", "2.5", "-to", "10"].map(String::from));
        assert!(args.windows(2).any(|w| w == ["-c", "copy"]));
        o.lossless_trim = Some(false);
        let args = strings(&ffmpeg_args(Path::new("i.mp4"), "mp4", Path::new("o.mp4"), &o, H264Encoder::Libx264).unwrap());
        assert!(!args.windows(2).any(|w| w == ["-c", "copy"]));
    }

    #[test]
    fn accepts_only_plain_bitrates() {
        assert_eq!(clean_bitrate(Some("320k")), "320k");
        assert_eq!(clean_bitrate(Some("-i /etc/passwd")), "192k");
        assert_eq!(clean_bitrate(None), "192k");
    }

    #[test]
    fn reads_durations_and_trims() {
        assert_eq!(parse_duration("  Duration: 00:01:02.50, start: 0.000000, bitrate: 128 kb/s"), Some(62.5));
        assert_eq!(parse_duration("Stream #0:0: Video: h264"), None);
        let mut o = opts("mp3");
        assert_eq!(clip_seconds(Some(60.0), &o), Some(60.0));
        o.start_time = Some(10.0);
        o.end_time = Some(90.0);
        assert_eq!(clip_seconds(Some(60.0), &o), Some(50.0));
        assert_eq!(clip_seconds(None, &opts("mp3")), None);
    }

    #[test]
    fn keeps_job_folders_and_names_tame() {
        assert_eq!(extension_of("Holiday Clip.MOV"), "mov");
        assert_eq!(extension_of("../../evil"), "bin");
        assert_eq!(extension_of("x.a/b"), "bin");
        let id = new_job_id();
        assert!(id.chars().all(|c| c.is_ascii_hexdigit()));
    }

    /// Converts a generated clip to every target with a real FFmpeg. Runs when
    /// ZEROEGRESS_FFMPEG names one, e.g. the binary fetched for the installers.
    #[test]
    fn converts_to_every_target_with_a_real_ffmpeg() {
        let Some(program) = std::env::var_os("ZEROEGRESS_FFMPEG").map(PathBuf::from) else {
            eprintln!("ZEROEGRESS_FFMPEG not set; skipping the real conversion test");
            return;
        };
        let dir = std::env::temp_dir().join(format!("zeroegress-media-test-{}", new_job_id()));
        fs::create_dir_all(&dir).unwrap();
        let input = dir.join("input.mp4");
        // Odd sizes on purpose: the even-size filter must make them encodable.
        let made = ffmpeg::background_command(&program)
            .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1921x1081:r=25:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2"])
            .args(["-c:v", "libx264", "-pix_fmt", "yuv444p", "-c:a", "aac", "-shortest"])
            .arg(&input)
            .status()
            .unwrap();
        assert!(made.success());

        let targets = [
            "mp3", "wav", "aac", "m4a", "ogg", "opus", "flac", "aiff", "wma", "ac3", "au", "weba", "mp4", "webm", "mkv", "mov", "avi",
            "flv", "wmv", "3gp", "m4v", "mpeg", "mpg", "ts", "ogv", "gif", "png", "jpg",
        ];
        let child = Arc::new(Mutex::new(None));
        let cancelled = AtomicBool::new(false);
        let mut failures = Vec::new();
        for target in targets {
            let output = dir.join(format!("output.{target}"));
            let args = ffmpeg_args(&input, "mp4", &output, &opts(target), H264Encoder::Libx264).unwrap();
            let last = Mutex::new(0.0);
            let run = run_ffmpeg(&program, &args, &opts(target), &child, &cancelled, &|r, _| *last.lock().unwrap() = r).unwrap();
            let size = fs::metadata(&output).map(|m| m.len()).unwrap_or(0);
            if !run.success || size == 0 {
                failures.push(format!("{target}: {}", run.log.join(" | ")));
            }
        }
        let _ = fs::remove_dir_all(&dir);
        assert!(failures.is_empty(), "failed targets:\n{}", failures.join("\n"));
    }
}
