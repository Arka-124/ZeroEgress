//! Files handed to the app from outside: the "ZeroEgress" entry in Explorer's right-click
//! menu (written by the installer, see windows/hooks.nsh) and "Open with".
//!
//! Explorer starts `zeroegress.exe --ze-action <action> "<file>"` once per selected file.
//! The single-instance plugin forwards each later start to the window that is already open,
//! so every file ends up in one queue here. The page drains the queue when it loads and
//! whenever the "ze-launch" event says something new arrived, then reads each file in
//! chunks. Only paths that came in this way can be read.

use serde::Serialize;
use std::collections::{HashSet, VecDeque};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};

const ACTIONS: [&str; 4] = ["open", "convert", "compress-pdf", "clean"];
const MAX_READ: u64 = 16 * 1024 * 1024;
pub const LAUNCH_EVENT: &str = "ze-launch";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchFile {
    path: String,
    name: String,
    size: u64,
    last_modified: u64,
}

#[derive(Clone, Serialize)]
pub struct LaunchRequest {
    action: String,
    files: Vec<LaunchFile>,
}

#[derive(Default)]
pub struct LaunchState {
    queue: Mutex<VecDeque<LaunchRequest>>,
    allowed: Mutex<HashSet<PathBuf>>,
}

impl LaunchState {
    /// Whether `path` is one of the files the user opened from outside the app.
    pub fn is_allowed(&self, path: &Path) -> bool {
        let path = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        self.allowed.lock().map(|a| a.contains(&path)).unwrap_or(false)
    }
}

/// Reads `--ze-action <action> <paths…>` (or just `<paths…>` from "Open with").
fn parse(args: &[String], cwd: Option<&Path>) -> Option<LaunchRequest> {
    let mut action = "open".to_string();
    let mut files = Vec::new();
    let mut rest = args.iter().skip(1);
    while let Some(arg) = rest.next() {
        if arg == "--ze-action" {
            if let Some(a) = rest.next() {
                if ACTIONS.contains(&a.as_str()) {
                    action = a.clone();
                }
            }
            continue;
        }
        if arg.starts_with("--") {
            continue;
        }
        let mut path = PathBuf::from(arg);
        if path.is_relative() {
            if let Some(dir) = cwd {
                path = dir.join(path);
            }
        }
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        if !meta.is_file() {
            continue;
        }
        let path = std::fs::canonicalize(&path).unwrap_or(path);
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let last_modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        files.push(LaunchFile { path: path.to_string_lossy().into_owned(), name, size: meta.len(), last_modified });
    }
    (!files.is_empty()).then_some(LaunchRequest { action, files })
}

fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Queues the files from a start of the app (this one or a forwarded later one).
pub fn handle_args(app: &AppHandle, args: &[String], cwd: Option<&Path>) {
    let Some(request) = parse(args, cwd) else { return };
    let state = app.state::<LaunchState>();
    if let Ok(mut allowed) = state.allowed.lock() {
        allowed.extend(request.files.iter().map(|f| PathBuf::from(&f.path)));
    }
    if let Ok(mut queue) = state.queue.lock() {
        queue.push_back(request);
    }
    let _ = app.emit(LAUNCH_EVENT, ());
}

/// A second start of the app: hand its files to this window and bring it forward.
pub fn on_second_instance(app: &AppHandle, args: Vec<String>, cwd: String) {
    handle_args(app, &args, Some(Path::new(&cwd)));
    focus_main(app);
}

#[tauri::command]
pub fn launch_requests_take(state: State<'_, LaunchState>) -> Vec<LaunchRequest> {
    state.queue.lock().map(|mut q| q.drain(..).collect()).unwrap_or_default()
}

#[tauri::command]
pub async fn launch_file_read(state: State<'_, LaunchState>, path: String, offset: u64, length: u64) -> Result<Response, String> {
    let path = PathBuf::from(path);
    let allowed = state.allowed.lock().map(|a| a.contains(&path)).unwrap_or(false);
    if !allowed {
        return Err("This file was not opened from outside the app.".into());
    }
    let mut file = File::open(&path).map_err(|e| format!("Could not open {}: {e}", path.display()))?;
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(length.min(MAX_READ) as usize);
    file.take(length.min(MAX_READ)).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(Response::new(buf))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_action_and_skips_missing_files() {
        let dir = std::env::temp_dir().join("ze-launch-test");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.pdf");
        std::fs::write(&file, b"%PDF").unwrap();
        let args = vec![
            "zeroegress".to_string(),
            "--ze-action".to_string(),
            "compress-pdf".to_string(),
            "a.pdf".to_string(),
            "missing.pdf".to_string(),
        ];
        let request = parse(&args, Some(&dir)).expect("one file");
        assert_eq!(request.action, "compress-pdf");
        assert_eq!(request.files.len(), 1);
        assert_eq!(request.files[0].name, "a.pdf");
        assert_eq!(request.files[0].size, 4);

        let open_with = vec!["zeroegress".to_string(), file.to_string_lossy().into_owned()];
        assert_eq!(parse(&open_with, None).unwrap().action, "open");
        let unknown = vec!["zeroegress".to_string(), "--ze-action".to_string(), "rm".to_string(), file.to_string_lossy().into_owned()];
        assert_eq!(parse(&unknown, None).unwrap().action, "open");
        assert!(parse(&["zeroegress".to_string()], None).is_none());
    }
}
