//! archive-page S17 (spec 11): the archive's frame held to a 60 Hz frame at the real store's shape, and
//! its rows parsed once per view.

use std::time::{Duration, Instant};

use pilot_deck::app::State;
use pilot_deck::client::View;
use rune::{Runtime, TextEdit};

use crate::archive_filter::{Closed, archive_window, recorded, served, stamp};

/// The rows the window has built, which a windowed list keeps to the ones near its viewport.
fn mounted(rt: &Runtime<State>) -> usize {
    rt.elements()
        .into_iter()
        .filter(|e| !e.exiting)
        .filter(|e| {
            e.key
                .as_deref()
                .is_some_and(|k| k.starts_with("archive-row-"))
        })
        .count()
}

/// 10,000 rows shaped as the real store's are (S17's measurement): 1,000 closed Today, the only section
/// the view opens, and 200 a day over the 45 days before it; every row, and the deck's answer to a
/// search for "number 1" with Today's every match served.
fn real_scale() -> (serde_json::Value, serde_json::Value) {
    let titles: Vec<String> = (0..10_000).map(|i| format!("Ticket number {i}")).collect();
    let closed: Vec<Closed> = titles
        .iter()
        .enumerate()
        .map(|(i, title)| {
            // Today's between 08:00 and 12:10 UTC, so on the 20th from UTC-8 to UTC+10 (archive_filter's NOW).
            let at = if i < 1_000 {
                format!(
                    "2026-11-20T{:02}:{:02}:{:02}.000Z",
                    8 + i / 240,
                    (i / 4) % 60,
                    (i % 4) * 15
                )
            } else {
                stamp(1 + (i - 1_000) / 200, (i - 1_000) % 200)
            };
            Closed(title.as_str(), "C:/work/alpha", at)
        })
        .collect();
    let ask =
        serde_json::json!({ "q": "number 1", "open": "2026-11-20", "more": "2026-11-20:1000" });
    (recorded(&closed), served(&closed, &ask))
}

/// Spec 11's bar, a 60 Hz frame, in a release build as the window ships. A debug build is unoptimised and a
/// wall-clock bar there flakes under load, so it asserts the rebuild counts alone, no time bar.
const BAR: Option<Duration> = if cfg!(debug_assertions) {
    None
} else {
    Some(Duration::from_millis(16))
};

#[test]
fn the_archive_frame_is_as_cheap_as_homes() {
    let (every, searched) = real_scale();
    let mut rt = archive_window(every.clone());
    rt.frame(0.0);
    rt.frame(1.0 / 60.0);
    // A keystroke only asks the deck (spec 2): its frame reads no row of the view on show.
    let builds = rt.state.regions.archive.builds();
    rt.update(|s, _| s.regions.archive.search = TextEdit::new("number 1"));
    rt.frame(1.0 / 60.0);
    assert_eq!(
        rt.state.regions.archive.builds(),
        builds,
        "a keystroke's frame parsed no row"
    );
    // "number 1" is in Today's 1, 10 to 19 and 100 to 199: 111 rows. Every timed frame lands a view and
    // rebuilds the list, as the deck's answer to a keystroke does.
    for (case, region, listed) in [
        ("Today open", every, 1_000),
        ("a search's answer", searched, 111),
    ] {
        let took: Vec<Duration> = (0..3)
            .map(|_| {
                let region = region.clone();
                rt.update(move |s, _| {
                    s.view.regions.insert("archive".into(), region);
                    s.regions.archive.new_view();
                });
                let builds = rt.state.regions.archive.builds();
                let start = Instant::now();
                rt.frame(1.0 / 60.0);
                let took = start.elapsed();
                assert_eq!(
                    rt.state.regions.archive.builds(),
                    builds + 1,
                    "{case}: the timed frame rebuilt the list"
                );
                took
            })
            .collect();
        let on = mounted(&rt);
        if let Some(bar) = BAR {
            assert!(took.iter().all(|took| *took < bar), "{case}: {took:?}");
        }
        assert!(
            on > 0 && on < 100,
            "{case}: {on} rows built, only those near the viewport"
        );
        assert_eq!(
            rt.state.regions.archive.listed(),
            listed,
            "{case}: the rows the list holds"
        );
    }
}

#[test]
fn an_unchanged_view_is_not_re_parsed_per_frame() {
    let region = recorded(&[
        Closed("Alpha", "C:/work/alpha", stamp(0, 10)),
        Closed("Bravo", "C:/work/alpha", stamp(1, 10)),
    ]);
    let mut rt = archive_window(region.clone());
    rt.frame(0.0);
    let first = rt.state.regions.archive.builds();
    assert!(first >= 1, "the first frame parses the view");
    for _ in 0..2 {
        rt.invalidate();
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(
        rt.state.regions.archive.builds(),
        first,
        "two more frames, same view: no parse"
    );

    // A view the live reader brings replaces the whole `View`, as `app::poll` does.
    let view = View {
        screen: "archive".into(),
        seq: 1,
        regions: [("archive".to_string(), region)].into_iter().collect(),
    };
    rt.update(move |s, _| {
        s.view = view;
        s.regions.archive.new_view();
    });
    rt.frame(1.0 / 60.0);
    assert_eq!(
        rt.state.regions.archive.builds(),
        first + 1,
        "a new view parses again"
    );
}

/// The texts the window draws now.
fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|e| !e.exiting)
        .filter_map(|e| e.text)
        .collect()
}

/// QA3 Q1, Q2: a settled thread's body, many lines of Markdown, is one line in the list. Laid out whole it
/// cost the real store's search keys 20 to 43 ms a frame and showed `**` and table pipes raw; the whole
/// body stays in the detail. The deck's search over a field's every line is `archive-search.test.mjs`'s.
#[test]
fn a_markdown_body_is_one_line_in_the_list() {
    let body = "Built: Gate 2 lands.\n\n| spec | result |\n|---|---|\n| 1 | pass |\n\n**For you to confirm** zulu";
    let region = serde_json::json!({
        "kinds": [{ "kind": "thread", "label": "Settled threads" }],
        "days": [{ "key": "2026-11-20", "heading": "Fri 20 Nov", "open": true, "rows": [{
            "kind": "thread", "id": "itm_000000000001", "at": "2026-11-20T10:00:00.000Z", "when": "10:00",
            "title": "A settled thread",
            "fields": [{ "label": "Kind", "value": "gate2" }, { "label": "Body", "value": body, "markdown": true }]
        }] }]
    });
    let mut rt = archive_window(region);
    rt.frame(0.0);
    rt.frame(1.0 / 60.0);
    let drawn = texts(&rt);
    assert!(
        drawn.iter().any(|t| t == "Built: Gate 2 lands."),
        "the body's first line shows: {drawn:?}"
    );
    assert!(
        drawn
            .iter()
            .all(|t| !t.contains("**") && !t.contains("|---|") && !t.contains("zulu")),
        "no later line of the body is drawn in the list: {drawn:?}"
    );
}
