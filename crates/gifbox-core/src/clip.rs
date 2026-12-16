//! Put the GIF file on the system clipboard (the file, so it pastes animated), using what the OS ships.

use crate::error::{msg, Result};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

fn have(tool: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|p| {
        std::env::split_paths(&p)
            .any(|d| d.join(tool).is_file() || d.join(format!("{tool}.exe")).is_file())
    })
}

/// The tool that would be used here, for doctor.
pub fn tool() -> Option<&'static str> {
    if cfg!(target_os = "macos") {
        have("osascript").then_some("osascript")
    } else if cfg!(target_os = "windows") {
        have("powershell").then_some("powershell")
    } else if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        have("wl-copy").then_some("wl-copy")
    } else {
        have("xclip").then_some("xclip")
    }
}

pub fn copy_file(path: &Path) -> Result<&'static str> {
    let t = tool().ok_or_else(|| {
        msg(if cfg!(target_os = "macos") {
            "no clipboard tool: osascript missing"
        } else if cfg!(target_os = "windows") {
            "no clipboard tool: powershell missing"
        } else {
            "no clipboard tool: install wl-copy (Wayland) or xclip (X11)"
        })
    })?;
    let p = path.to_string_lossy();
    let status = match t {
        "osascript" => {
            let esc = p.replace('\\', "\\\\").replace('"', "\\\"");
            Command::new("osascript")
                .arg("-e")
                .arg(format!("set the clipboard to (POSIX file \"{esc}\")"))
                .status()?
        }
        "powershell" => Command::new("powershell")
            .args(["-NoProfile", "-Command", "Set-Clipboard", "-Path"])
            .arg(&*p)
            .status()?,
        "wl-copy" => {
            let mut c = Command::new("wl-copy")
                .args(["--type", "image/gif"])
                .stdin(Stdio::piped())
                .spawn()?;
            c.stdin.take().unwrap().write_all(&std::fs::read(path)?)?;
            c.wait()?
        }
        _ => Command::new("xclip")
            .args(["-selection", "clipboard", "-t", "image/gif", "-i"])
            .arg(&*p)
            .status()?,
    };
    if status.success() {
        Ok(t)
    } else {
        Err(msg(format!("{t} exited with {status}")))
    }
}

/// Convert mp4 or webm to GIF with ffmpeg when it is installed. Source frame rate and size are kept.
pub fn video_to_gif(bytes: &[u8]) -> Option<Vec<u8>> {
    let is_video = (bytes.len() > 12 && &bytes[4..8] == b"ftyp")
        || bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]);
    if !is_video || !have("ffmpeg") {
        return None;
    }
    let dir = std::env::temp_dir().join(format!(
        "gifbox-{}",
        crate::id_of(&[&format!("{:?}", std::time::SystemTime::now())])
    ));
    std::fs::create_dir_all(&dir).ok()?;
    let (i, o) = (dir.join("in"), dir.join("out.gif"));
    std::fs::write(&i, bytes).ok()?;
    let ok = Command::new("ffmpeg")
        .args(["-loglevel", "error", "-y", "-i"])
        .arg(&i)
        .args([
            "-filter_complex",
            "split[a][b];[a]palettegen[p];[b][p]paletteuse",
        ])
        .arg(&o)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    let out = if ok { std::fs::read(&o).ok() } else { None };
    let _ = std::fs::remove_dir_all(&dir);
    out
}
