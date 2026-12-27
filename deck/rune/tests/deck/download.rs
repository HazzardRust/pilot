//! deck-media S18 (spec 18): the name a downloaded file is saved under. The deck's stored name is data, so it
//! never leaves the folder and never lands on a file already there.

use std::path::PathBuf;

use pilot_deck::download::free_path;

fn scratch_dir(name: &str) -> PathBuf {
    let dir =
        std::env::temp_dir().join(format!("pilot-rune-download-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a scratch dir");
    dir
}

#[test]
fn a_download_never_leaves_the_folder() {
    let dir = scratch_dir("names");
    for (stored, saved) in [
        ("shot.png", "shot.png"),
        (r"..\x", "x"),
        ("a/b", "b"),
        (r"C:\Windows\evil.png", "evil.png"),
        ("..", "download"),
        ("", "download"),
        ("a/", "download"),
        ("CON.txt", "_CON.txt"),
        ("nul", "_nul"),
        ("com1 .tar.gz", "_com1 .tar.gz"),
        ("COM\u{b9}.png", "_COM\u{b9}.png"),
        ("console.txt", "console.txt"),
        // A colon would write another stream of `a.txt`, and Windows drops a last dot or space.
        ("a.txt:hidden", "a.txt_hidden"),
        ("a?*<b>|\"\u{7}.png", "a___b____.png"),
        ("a.png. .", "a.png"),
        // Text turned right to left hides the real ending.
        ("a\u{202e}gnp.exe", "a_gnp.exe"),
    ] {
        assert_eq!(free_path(&dir, stored), dir.join(saved), "{stored:?}");
    }
}

#[test]
fn a_download_never_overwrites() {
    let dir = scratch_dir("taken");
    for (stored, first, second) in [
        ("shot.png", "shot (1).png", "shot (2).png"),
        ("a.tar.gz", "a.tar (1).gz", "a.tar (2).gz"),
        ("README", "README (1)", "README (2)"),
    ] {
        for (taken, next) in [(stored, first), (first, second)] {
            std::fs::write(dir.join(taken), "mine").expect("a file in the way");
            assert_eq!(free_path(&dir, stored), dir.join(next), "{taken} is there");
        }
    }
    std::fs::create_dir(dir.join("album")).expect("a folder in the way");
    assert_eq!(free_path(&dir, "album"), dir.join("album (1)"));
}
