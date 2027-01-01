//! handoff-rate S1 (spec 1): the Hand-offs rail icon opens a pane that lists the view's day rows, drawn by
//! its own arm rather than the layout's fallback to the reports list, and a region that does not parse
//! draws as none. The press saves the window's prefs, so it runs on a scratch deck directory.

use crate::archive_bar::ScratchPrefs;

use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use rune::{Env, Runtime};
use serde_json::{Value, json};

fn frame(regions: Value) -> Runtime<State> {
    let view = View {
        screen: "home".into(),
        seq: 1,
        regions: regions
            .as_object()
            .expect("an object of regions")
            .clone()
            .into(),
    };
    let mut rt = Runtime::new(
        State {
            view,
            ..State::default()
        },
        app::view,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    rt
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.text)
        .collect()
}

fn press(rt: &mut Runtime<State>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("{key} is drawn"));
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    rt.frame(1.0);
}

/// The region as `rateOf` shapes it: two days, newest first, the totals and the crew hand-offs per ticket.
fn rate() -> Value {
    json!({
        "days": [
            { "day": "2026-12-05", "posted": 4, "completed": 1, "failed": 1, "letgo": 1, "open": 1, "crew": 3 },
            { "day": "2026-12-04", "posted": 2, "completed": 2, "failed": 0, "letgo": 0, "open": 0, "crew": 2 },
        ],
        "totals": { "posted": 6, "completed": 3, "failed": 1, "letgo": 1, "open": 1, "crew": 5 },
        "tickets": [
            { "ticket": "itm_aaaa00000001", "crew": 2 },
            { "ticket": "itm_bbbb00000002", "crew": 1 },
        ],
    })
}

#[test]
fn the_handoff_rate_icon_opens_a_pane_of_day_rows() {
    let _scratch = ScratchPrefs::new("handoff-rate");
    let mut rt = frame(json!({
        "handoffRate": rate(),
        "reports": { "reports": [ { "id": "itm_0000000000r1", "title": "A closing report", "href": "/thread/itm_0000000000r1", "at": null } ] },
    }));
    assert_eq!(
        height(&rt, "panel-handoffs-body"),
        0.0,
        "shut before the press"
    );

    press(&mut rt, "edge-handoffs");

    assert!(height(&rt, "panel-handoffs-body") > 0.0, "the pane opened");
    assert!(
        height(&rt, "handoffs-day-2026-12-05") > 0.0,
        "the newer day is a row"
    );
    assert!(
        height(&rt, "handoffs-day-2026-12-04") > 0.0,
        "the older day is a row"
    );
    let shown = texts(&rt);
    for want in [
        "HAND-OFFS",
        "12-05",
        "12-04",
        "Sent",
        "Idle",
        "All",
        "6",
        // The All row's crew is the totals', not the tickets' sum (3): a crew hand-off with no ticket counts too.
        "5",
    ] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    for key in [
        "handoffs-ticket-itm_aaaa00000001",
        "handoffs-ticket-itm_bbbb00000002",
    ] {
        assert!(height(&rt, key) > 0.0, "{key} is a row");
    }
    for want in ["Crew", "Ticket", "itm_aaaa00000001", "itm_bbbb00000002"] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    // The Reports pane is shut and builds none of its contents, so a reports list here would be the
    // layout's fallback arm drawing it in the Hand-offs pane.
    let lists = rt
        .elements()
        .into_iter()
        .filter(|e| !e.exiting && e.key.as_deref() == Some("reports"))
        .count();
    assert_eq!(lists, 0, "the Hand-offs pane drew the reports list");
}

/// `key`'s height once its motion settles.
fn height(rt: &Runtime<State>, key: &str) -> f32 {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .map(|e| e.target[3])
        .unwrap_or_else(|| panic!("no {key} drawn"))
}

#[test]
fn the_panel_lists_each_handoff_with_its_figure_and_marks_the_early_one() {
    let _scratch = ScratchPrefs::new("handoff-rate-list");
    let mut region = rate();
    region["handoffs"] = json!([
        { "id": "itm_h0000000001", "kind": "pilot", "at": "2026-12-05T10:00:00.000Z", "when": "12-05 20:00", "outcome": "completed", "tokens": 231000, "early": false },
        { "id": "itm_h0000000002", "kind": "pilot", "at": "2026-12-05T09:00:00.000Z", "when": "12-05 19:00", "outcome": "open", "tokens": 100000, "early": true },
        { "id": "itm_h0000000003", "kind": "pilot", "at": "2026-12-04T09:00:00.000Z", "when": "12-04 19:00", "outcome": "letgo", "tokens": null, "early": false },
        { "id": "itm_h0000000004", "kind": "crew", "at": "2026-12-04T08:00:00.000Z", "when": "12-04 18:00", "outcome": null, "tokens": 240000, "early": false },
    ]);
    let mut rt = frame(json!({ "handoffRate": region }));

    press(&mut rt, "edge-handoffs");

    for key in [
        "handoffs-row-itm_h0000000001",
        "handoffs-row-itm_h0000000002",
        "handoffs-row-itm_h0000000003",
        "handoffs-row-itm_h0000000004",
    ] {
        assert!(height(&rt, key) > 0.0, "{key} is a row");
    }
    let shown = texts(&rt);
    // Each row names when it was posted, and says its outcome in the table's words.
    for want in ["231,000", "100,000", "–", "12-05 20:00"] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    assert!(
        !shown.iter().any(|t| t == "letgo" || t == "completed"),
        "a raw outcome key is drawn: {shown:?}"
    );
    // Crew heads the day table and the ticket table; a third is the crew row, which has no outcome.
    assert_eq!(
        shown.iter().filter(|t| *t == "Crew").count(),
        3,
        "the crew row says Crew: {shown:?}"
    );
    assert_eq!(
        shown.iter().filter(|t| *t == "early").count(),
        1,
        "only the row under the mark says early: {shown:?}"
    );
}

#[test]
fn a_bad_handoff_rate_region_draws_no_handoffs() {
    let _scratch = ScratchPrefs::new("handoff-rate-bad");
    let mut rt = frame(json!({ "handoffRate": { "days": "not a list" } }));

    press(&mut rt, "edge-handoffs");

    assert!(
        texts(&rt).iter().any(|t| t == "no hand-offs"),
        "{:?}",
        texts(&rt)
    );
}
