//! A file saved to the user's Downloads folder (deck-media S18, spec 18, A15). The name is the deck's stored one,
//! so it is data: it is made safe here, nothing is written outside the folder, and nothing there is replaced.

use std::fs::{self, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use rune::dirs::AppDirs;

/// The user's Downloads folder, where Windows says it is, since it can be moved to another drive.
/// `RUNE_DIRS_ROOT` puts it under a test's own folder.
pub fn folder() -> Option<PathBuf> {
    let dirs = AppDirs::new("pilot-deck");
    #[cfg(windows)]
    if !dirs.as_ref().is_some_and(AppDirs::is_rooted)
        && let Some(moved) = known_downloads()
    {
        return Some(moved);
    }
    dirs?.downloads().map(Path::to_path_buf)
}

#[cfg(windows)]
fn known_downloads() -> Option<PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::UI::Shell::{FOLDERID_Downloads, SHGetKnownFolderPath};

    let mut path = std::ptr::null_mut();
    // SAFETY: on success `path` is a NUL-ended string of the system's, read before it is freed; it is freed
    // either way, as the call asks, and freeing null does nothing.
    unsafe {
        let found = SHGetKnownFolderPath(&FOLDERID_Downloads, 0, std::ptr::null_mut(), &mut path);
        let dir = (found == 0 && !path.is_null()).then(|| {
            let len = (0..).take_while(|&at| *path.add(at) != 0).count();
            std::ffi::OsString::from_wide(std::slice::from_raw_parts(path, len)).into()
        });
        CoTaskMemFree(path.cast());
        dir
    }
}

/// `name` as a plain file name on any system: its last part, with what Windows refuses replaced.
fn safe_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let plain: String = last
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            // Marks that turn text around can hide a name's real ending.
            '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let plain = plain.trim_start().trim_end_matches([' ', '.']);
    if plain.is_empty() {
        return "download".to_string();
    }
    // Windows opens a device for these, whatever follows the first dot.
    let stem = plain.split('.').next().unwrap_or_default();
    let stem = stem.trim_end().to_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|n| n.chars().count() == 1 && n.contains(|c| "0123456789¹²³".contains(c)));
    if port || ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&stem.as_str()) {
        return format!("_{plain}");
    }
    plain.to_string()
}

/// Where a file named `name` goes in `dir`: the name made safe, then ` (1)` and on while it is taken.
pub fn free_path(dir: &Path, name: &str) -> PathBuf {
    let name = safe_name(name);
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
        _ => (name.as_str(), String::new()),
    };
    let mut path = dir.join(&name);
    let mut n = 0;
    // Not `exists`, which a link to nothing answers no to.
    while path.symlink_metadata().is_ok() {
        n += 1;
        path = dir.join(format!("{stem} ({n}){ext}"));
    }
    path
}

/// Makes an empty file at the free path, so no other program takes the name between the look and the write.
fn claim(dir: &Path, name: &str) -> io::Result<PathBuf> {
    let mut tries = 0;
    loop {
        let path = free_path(dir, name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Ok(path),
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists && tries < 10 => tries += 1,
            Err(err) => return Err(err),
        }
    }
}

/// Saves `bytes` in `dir` under `name`: written to a part file first, so a full disk leaves no half of it.
pub fn save(dir: &Path, name: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let part = claim(dir, &format!("{}.part", safe_name(name)))?;
    let saved = fs::write(&part, bytes)
        .and_then(|()| claim(dir, name))
        .and_then(|to| match fs::rename(&part, &to) {
            Ok(()) => Ok(to),
            Err(err) => {
                clear(&to);
                Err(err)
            }
        });
    if saved.is_err() {
        clear(&part);
    }
    saved
}

/// Removes what a failed save left; one that stays is said in the log, for its name is in the user's folder.
fn clear(left: &Path) {
    if let Err(err) = fs::remove_file(left) {
        eprintln!("pilot-deck: {} was not removed: {err}", left.display());
    }
}
