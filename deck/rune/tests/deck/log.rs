//! deck-media S19: the window has no console, so what it says on standard error lands in the store dir's
//! `rune.log`, unless its caller reads standard error itself. Each test runs the built exe.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

/// A bad route: refused before any window or fetch, with this line and exit code 2.
const BAD: [&str; 2] = ["--open", "nonsense"];
const REFUSED: &str = "pilot-deck: --open nonsense: nonsense is not key=value";

fn store(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pilot-rune-log-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("a scratch store dir");
    dir
}

/// The exe on `dir` as its store and a port where no deck listens.
fn run(dir: &Path, args: &[&str], stderr: Stdio) -> Output {
    Command::new(env!("CARGO_BIN_EXE_pilot-deck"))
        .args(args)
        .env("PILOT_DECK_DIR", dir)
        .env("PILOT_DECK_PORT", "9")
        .env_remove("PILOT_DECK_HOST")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(stderr)
        .output()
        .expect("the exe starts")
}

fn log(dir: &Path) -> String {
    fs::read_to_string(dir.join("rune.log")).unwrap_or_default()
}

/// `Stdio::null()` is how `pilot deck` starts the window: an open handle on NUL, not a missing one.
#[test]
fn a_log_line_reaches_the_file() {
    let dir = store("line");
    let store = dir.join("not-made-yet");
    let out = run(&store, &BAD, Stdio::null());
    assert_eq!(out.status.code(), Some(2));
    assert_eq!(log(&store).trim_end(), REFUSED);

    run(&store, &BAD, Stdio::null());
    assert_eq!(log(&store).lines().count(), 2, "a second start adds to it");
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn a_redirected_standard_error_is_left_alone() {
    let dir = store("piped");
    let out = run(&dir, &BAD, Stdio::piped());
    assert_eq!(out.status.code(), Some(2));
    assert_eq!(String::from_utf8_lossy(&out.stderr).trim_end(), REFUSED);

    let file = dir.join("caller.txt");
    run(&dir, &BAD, fs::File::create(&file).expect("a file").into());
    assert_eq!(fs::read_to_string(&file).unwrap().trim_end(), REFUSED);
    assert!(!dir.join("rune.log").exists(), "the caller had it");
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn the_log_stays_small() {
    let dir = store("small");
    let old = "x".repeat(1024 * 1024);
    fs::write(dir.join("rune.log"), &old).unwrap();
    run(&dir, &BAD, Stdio::null());
    assert!(log(&dir).starts_with(&old), "1 MB is kept");
    assert!(log(&dir).ends_with(&format!("{REFUSED}\n")));

    run(&dir, &BAD, Stdio::null());
    assert_eq!(log(&dir).trim_end(), REFUSED, "over 1 MB starts afresh");
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn a_log_that_cannot_be_opened_does_not_stop_the_window() {
    let dir = store("blocked");
    fs::create_dir(dir.join("rune.log")).unwrap();
    let tree = dir.join("tree.txt");
    let out = run(&dir, &["--tree", tree.to_str().unwrap()], Stdio::null());
    assert_eq!(out.status.code(), Some(0));
    assert!(fs::metadata(&tree).is_ok_and(|made| made.len() > 0));
    let _ = fs::remove_dir_all(dir);
}
