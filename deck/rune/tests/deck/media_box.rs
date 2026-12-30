//! deck-media S18 (spec 18, 21): a file that will not load keeps the room it had, so nothing under it moves, and a
//! press on its download symbol saves it. Downloads land in `support::downloads_dir`, never the user's own.

use crate::media_viewer::{frame_until, mp4, png, press, window_with};
use crate::support;

use pilot_deck::app::State;
use pilot_deck::client::Descriptor;
use rune::Runtime;

fn rect(rt: &Runtime<State>, key: &str) -> [f32; 4] {
    let el = rt
        .elements()
        .into_iter()
        .find(|el| el.key.as_deref() == Some(key));
    el.unwrap_or_else(|| panic!("{key} is drawn")).rect
}

fn height(rt: &Runtime<State>, key: &str) -> f32 {
    rect(rt, key)[3]
}

fn says(rt: &Runtime<State>, words: &str) -> bool {
    rt.elements()
        .into_iter()
        .any(|el| el.text.is_some_and(|text| text.contains(words)))
}

/// Cleanup takes `file`: its url is its path under the deck's dir.
fn remove(deck: &support::Scratch, file: &Descriptor) {
    std::fs::remove_file(deck.dir.join(file.url.trim_start_matches('/'))).expect("the file goes");
}

#[test]
fn a_file_that_will_not_load_keeps_its_box() {
    let bad_png = [&png()[..64], &[0; 64]].concat();
    let (deck, mut rt, files) = window_with(&[
        ("bad.png", bad_png),
        ("bad.mp4", mp4()),
        ("gone.mp4", mp4()),
    ]);
    remove(&deck, &files[2]);
    // Tall enough to show all three at once.
    rt.set_viewport((1280.0, 2400.0), 1.0);
    rt.frame(1.0);
    let key = |at: usize| format!("media-{}", files[at].id);
    let before = [0, 1, 2].map(|at| height(&rt, &key(at)));
    for (at, said) in [
        (0, "bad.png could not be shown."),
        (1, "bad.mp4 could not be shown."),
        (2, "was removed when its ticket closed."),
    ] {
        if at > 0 {
            press(&mut rt, &format!("{}-play", key(at)));
        }
        // On every frame on the way too: a box that jumps and comes back moves the page as well.
        frame_until(&mut rt, said, |rt| {
            assert_eq!(height(rt, &key(at)), before[at], "{said}");
            says(rt, said)
        });
    }
    // There but unplayable keeps its download; removed has nothing to save.
    assert!(rt.find(&format!("{}-download", key(1))).is_some());
    assert!(rt.find(&format!("{}-download", key(2))).is_none());
}

#[test]
fn a_video_has_its_box_from_the_start_and_says_why_inside_it() {
    let (_deck, mut rt, files) = window_with(&[("bad.mp4", mp4())]);
    let key = |part: &str| format!("media-{}-{part}", files[0].id);
    let before = rect(&rt, &key("video"));
    assert_eq!(before[2..], [480.0, 270.0]);
    let whole = rect(&rt, &format!("media-{}", files[0].id));
    let name = rect(&rt, &key("download"));
    let under = whole[1] + whole[3] - (name[1] + name[3]);
    assert!(under < 10.0, "{under} blank under the name");
    // Its controls lie on its foot from the start, as wide as it.
    let [x, y, w, h] = rect(&rt, &key("bar"));
    assert_eq!([x, w], [before[0], before[2]]);
    assert!((y + h - (before[1] + before[3])).abs() < 1.0, "{y} + {h}");
    press(&mut rt, &key("play"));
    frame_until(&mut rt, "it says so", |rt| rt.find(&key("said")).is_some());
    let said = rect(&rt, &key("said"));
    assert_eq!(said[2..], before[2..], "the same box");
    let [x, y, w, h] = rect(&rt, &key("browser"));
    assert!(
        x >= said[0] && y >= said[1],
        "Open in browser is in the box"
    );
    assert!(x + w <= said[0] + said[2] && y + h <= said[1] + said[3]);
}

#[test]
fn a_narrow_pane_has_a_narrower_box_of_the_same_shape() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    // At 420 the panes leave the thread 15 px, too little for any box.
    rt.set_viewport((600.0, 800.0), 1.0);
    rt.frame(1.0);
    rt.frame(1.0);
    let [x, _, w, h] = rect(&rt, &format!("media-{}-video", files[0].id));
    let [left, _, pane, _] = rect(&rt, "thread");
    assert!(w > 0.0 && w < 420.0, "{w} wide");
    assert!(
        x >= left && x + w <= left + pane,
        "{x} + {w} in {left} + {pane}"
    );
    assert!((w / h - 16.0 / 9.0).abs() < 0.02, "{w} by {h}");
}

#[test]
fn a_video_that_fails_in_the_viewer_keeps_its_box() {
    let (_deck, mut rt, files) = window_with(&[("bad.mp4", mp4())]);
    press(&mut rt, &format!("media-{}-bigger", files[0].id));
    let before = height(&rt, "viewer-card");
    press(&mut rt, &format!("viewer-{}-play", files[0].id));
    let said = format!("viewer-{}-said", files[0].id);
    frame_until(&mut rt, "the viewer says it", |rt| {
        assert_eq!(height(rt, "viewer-card"), before);
        rt.find(&said).is_some()
    });
}

#[test]
fn a_press_saves_the_file() {
    let (deck, mut rt, files) = window_with(&[("s18 tone.wav", support::wav(1))]);
    let symbol = format!("media-{}-download", files[0].id);
    let drawn = rt.elements().into_iter();
    let label = drawn
        .filter(|el| el.key.as_ref() == Some(&symbol))
        .find_map(|el| el.label);
    assert_eq!(label.as_deref(), Some("Download s18 tone.wav"));

    let dir = support::downloads_dir();
    // Named by process id, which Windows gives out again: an earlier run's files may be there.
    // Only this test's own: another's download may be in the folder now.
    let names = ["s18 tone.wav", "s18 tone (1).wav"];
    for saved in names {
        let _ = std::fs::remove_file(dir.join(saved));
    }
    for saved in names {
        press(&mut rt, &symbol);
        frame_until(&mut rt, saved, |rt| {
            dir.join(saved).exists() && says(rt, "Saved to Downloads")
        });
        let served = support::get(&deck, &files[0].url)
            .body_mut()
            .read_to_vec()
            .expect("the served bytes");
        assert_eq!(std::fs::read(dir.join(saved)).expect("the file"), served);
    }
    remove(&deck, &files[0]);
    press(&mut rt, &symbol);
    frame_until(&mut rt, "the reason", |rt| {
        says(rt, "Not saved: it was removed when its ticket closed.")
    });
    let left = std::fs::read_dir(&dir).expect("the folder").flatten();
    let left = left.filter(|at| at.file_name().to_string_lossy().starts_with("s18"));
    assert_eq!(left.count(), 2, "no part file and no empty one");
}
