//! Where standard error goes in a program with no console (deck-media S19). std looks the handle up on
//! each write, so setting it once at start carries every `eprintln!` and panic, with no call site changed.
//! Windows only: elsewhere there is no console window to lose.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::os::windows::io::IntoRawHandle;
use std::path::{Path, PathBuf};

use windows_sys::Win32::Storage::FileSystem::{FILE_TYPE_DISK, FILE_TYPE_PIPE, GetFileType};
use windows_sys::Win32::System::Console::{
    ATTACH_PARENT_PROCESS, AttachConsole, GetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE,
    SetStdHandle,
};

/// The log's name in the store dir.
pub const LOG: &str = "rune.log";
/// Past this size the log is started afresh.
const BOUND: u64 = 1024 * 1024;

/// Sends standard error where someone can read it. A caller's pipe or file is left alone. A run that is
/// not a window (`--snap`, a bad flag) answers the terminal it was typed in. The rest goes to the log; one
/// that cannot be opened has nowhere to say so, and the window opens without it.
pub fn keep_stderr(window: bool) {
    // SAFETY: both calls take any handle value, null and invalid included.
    let (handle, kind) = unsafe {
        let handle = GetStdHandle(STD_ERROR_HANDLE);
        (handle, GetFileType(handle))
    };
    if kind == FILE_TYPE_DISK || kind == FILE_TYPE_PIPE {
        return;
    }
    // Null: Windows gives a program with no console no handle on its caller's. NUL, the caller's own
    // choice (`stdio: 'ignore'`), is not null and never reaches the terminal.
    if handle.is_null() && !window && attach_terminal() {
        return;
    }
    if let Ok(dir) = crate::client::deck_dir() {
        let _ = start(&dir);
    }
}

/// Standard error goes to `dir`'s `rune.log` from here on.
pub fn start(dir: &Path) -> io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let path = dir.join(LOG);
    if fs::metadata(&path).is_ok_and(|log| log.len() > BOUND) {
        File::create(&path)?;
    }
    // Append, so two windows on one log never write over each other.
    let file = OpenOptions::new().create(true).append(true).open(&path)?;
    // SAFETY: the handle is open and never closed: it is the process's standard error until it exits.
    if unsafe { SetStdHandle(STD_ERROR_HANDLE, file.into_raw_handle()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(path)
}

/// Takes the terminal of the process that started this one, if it has one. Attaching replaces every
/// standard handle, so a redirected standard output (`--list-scenes > file`) is put back.
fn attach_terminal() -> bool {
    // SAFETY: no pointer is passed, and the handle put back is the one this process was started with.
    unsafe {
        let out = GetStdHandle(STD_OUTPUT_HANDLE);
        let attached = AttachConsole(ATTACH_PARENT_PROCESS) != 0;
        if attached && !out.is_null() {
            SetStdHandle(STD_OUTPUT_HANDLE, out);
        }
        attached
    }
}
