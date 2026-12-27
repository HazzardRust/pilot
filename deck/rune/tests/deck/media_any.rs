//! paste-files S4 (spec 4, 6; A4, A9): the window takes a url for every format the deck stores, and a press on a
//! download-only file's name saves it, while a text file's still opens its page.

use std::process::Command;

use crate::media_viewer::{frame_until, press, window_with};
use crate::support;

/// The extensions of the deck's one table, asked of the module itself.
fn deck_extensions() -> Vec<String> {
    let script =
        "import { KINDS } from './media-limits.mjs'; console.log(Object.keys(KINDS).join(' '));";
    let said = Command::new("node")
        .args(["--input-type=module", "-e", script])
        .current_dir(support::manifest_dir().join(".."))
        .output()
        .expect("node runs");
    assert!(
        said.status.success(),
        "{}",
        String::from_utf8_lossy(&said.stderr)
    );
    let said = String::from_utf8(said.stdout).expect("extensions");
    said.split_whitespace().map(str::to_string).collect()
}

#[test]
fn the_window_takes_every_extension_the_deck_stores() {
    let taken = |ext: &str| {
        let url = format!("/media/itm_0123456789ab/med_abcdef012345.{ext}");
        pilot_deck::client::is_media_url(&url)
    };
    let stored = deck_extensions();
    assert!(stored.iter().any(|ext| ext == "pdf"), "{stored:?}");
    for ext in &stored {
        assert!(taken(ext), "{ext} is stored by the deck");
    }
    for ext in ["exe", "html"] {
        assert!(!taken(ext), "{ext} is not");
    }
}

#[test]
fn a_press_on_a_name_saves_a_download_and_opens_text() {
    let pdf = b"%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n".to_vec();
    let (_deck, mut rt, files) = window_with(&[
        ("s4 paper.pdf", pdf.clone()),
        ("s4 notes.txt", b"a line\n".to_vec()),
    ]);
    let name = |at: usize| format!("media-{}-open", files[at].id);
    let saved = support::downloads_dir().join("s4 paper.pdf");
    // Named by process id, which Windows gives out again: an earlier run's file may be there.
    let _ = std::fs::remove_file(&saved);

    press(&mut rt, &name(0));
    assert_eq!(rt.take_url_requests(), Vec::<String>::new(), "no page");
    frame_until(&mut rt, "the PDF is saved", |rt| {
        saved.exists()
            && rt.elements().into_iter().any(|el| {
                el.text
                    .is_some_and(|said| said.contains("Saved to Downloads"))
            })
    });
    assert_eq!(std::fs::read(&saved).expect("the file"), pdf);

    press(&mut rt, &name(1));
    let opened = rt.take_url_requests();
    assert_eq!(opened.len(), 1, "{opened:?}");
    assert!(opened[0].ends_with(&files[1].url), "{opened:?}");
    assert!(!support::downloads_dir().join("s4 notes.txt").exists());
}
