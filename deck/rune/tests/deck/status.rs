//! rune-deck-ui S12: the Status region draws a recorded view's rows, and choosing a ticket sets the
//! query and takes the next view's rows. The press runs against a scratch daemon, never 4321.

use crate::support;
use crate::thread::iso_at;

use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::regions::queue::this_minute;
use pilot_deck::regions::status;
use rune::{Env, Runtime};
use serde_json::{Value, json};

fn view_with(status: Value) -> View {
    View {
        screen: "home".into(),
        seq: 99,
        regions: [("status".to_string(), status)].into_iter().collect(),
    }
}

/// What the daemon's view carries for a record with two held lanes, `chosen` marking one.
fn two_lanes(chosen: &str) -> Value {
    let rows = if chosen == "yellow" {
        json!([{ "slice": "S1 the yellow slice", "state": "implementing", "branch": "slice/s1", "pr": 7, "after": [] }])
    } else {
        json!([{ "slice": "S1 the green slice", "state": "merged", "after": [] }])
    };
    json!({
        "tickets": [
            { "id": "itm_y", "name": "Build the kettle", "lane": "implementing", "chosen": chosen == "yellow" },
            { "id": "itm_g", "name": "Ship the kettle", "lane": "concluding", "chosen": chosen == "green" },
        ],
        "rows": rows,
    })
}

fn frame(state: State) -> Runtime<State> {
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

/// Presses each deck's name on the overview, which serves its section shut.
fn open_sections(rt: &mut Runtime<State>) {
    for g in 0.. {
        let Some((x, y)) = rt.find(&format!("status-group-{g}-heading")) else {
            return;
        };
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0);
        rt.frame(1.0);
    }
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.text)
        .collect()
}

#[test]
fn the_table_and_selector_are_the_views() {
    let rt = frame(State {
        view: view_with(two_lanes("yellow")),
        ..State::default()
    });

    let shown = texts(&rt);
    for want in [
        "implementing · Build the kettle",
        "concluding · Ship the kettle",
        "S1 the yellow slice",
        "implementing",
        "PART",
        "STATE",
        "YOURS",
    ] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    assert!(!shown.iter().any(|t| t.contains("green slice")));
    // The page's table has no branch or PR cell (the user: "copy what the html did").
    assert!(
        !shown.iter().any(|t| t == "slice/s1" || t == "#7"),
        "{shown:?}"
    );
}

#[test]
fn the_selector_reads_lane_and_title_one_per_line_a_bar_on_the_chosen() {
    let rt = frame(State {
        view: view_with(two_lanes("green")),
        ..State::default()
    });
    let rect = |key: &str| {
        rt.elements()
            .into_iter()
            .filter(|e| !e.exiting)
            .find(|e| e.key.as_deref() == Some(key))
            .unwrap_or_else(|| panic!("{key} is drawn"))
            .rect
    };
    let (first, second) = (rect("status-ticket-0"), rect("status-ticket-1"));
    assert!(
        first[1] + first[3] <= second[1] + 0.5,
        "one ticket per line: {first:?} {second:?}"
    );
    let bars: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|e| !e.exiting)
        .filter(|e| {
            e.key
                .as_deref()
                .is_some_and(|k| k.starts_with("status-ticket-") && k.ends_with("-bar"))
        })
        .collect();
    assert_eq!(bars.len(), 1, "one bar");
    let bar = bars[0].rect;
    assert!((bar[2] - 2.0).abs() < 0.01, "the bar is 2 px wide: {bar:?}");
    assert!(
        bar[1] >= second[1] - 0.5 && bar[1] + bar[3] <= second[1] + second[3] + 0.5,
        "the bar is beside the chosen ticket: {bar:?} {second:?}"
    );
    assert!(bar[0] <= second[0] + 0.5, "at its left: {bar:?} {second:?}");
}

#[test]
fn the_table_is_headed_by_its_name_and_how_long_ago_it_started() {
    let minute = this_minute()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("a clock past 1970");
    let mut status = two_lanes("yellow");
    status["heading"] = json!("kettle");
    // A minute past 8 days, so a minute that turns while this runs changes no word.
    status["started"] = json!(iso_at(minute.as_secs(), 8 * 86_400 + 60));
    let rt = frame(State {
        view: view_with(status),
        ..State::default()
    });

    let shown = texts(&rt);
    for want in ["kettle", " · started 8 days ago"] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    let y = |key: &str| rt.find(key).unwrap_or_else(|| panic!("{key} is drawn")).1;
    assert!(
        y("status-ticket-0") < y("status-heading-name")
            && y("status-heading-name") < y("status-row-0-slice"),
        "selector, heading, then the table, as the page orders them"
    );
    assert!(
        frame(State {
            view: view_with(two_lanes("yellow")),
            ..State::default()
        })
        .find("status-heading-name")
        .is_none(),
        "no heading in the view, none drawn"
    );
}

/// The pane alone, as wide as the window is, as the left rail holds it.
fn pane_at(width: f32, status: Value) -> Runtime<State> {
    fn view(s: &State, cx: &mut rune::Cx<State>) -> rune::El {
        rune::col().w_full().child(status::draw(
            s.view.regions.get("status").unwrap_or(&Value::Null),
            Vec::new(),
            &s.regions.status,
            cx,
        ))
    }
    let state = State {
        view: view_with(status),
        ..State::default()
    };
    let mut rt = Runtime::new(state, view, (width, 600.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn rect_of(rt: &Runtime<State>, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .unwrap_or_else(|| panic!("no {key} drawn"))
        .rect
}

/// The named line is whole at 400 px and shorter, inside the pane, at 170.
fn assert_cut_when_narrow(status: Value, key: &str) {
    let whole = rect_of(&pane_at(400.0, status.clone()), key);
    let narrow = rect_of(&pane_at(170.0, status), key);
    assert!(
        narrow[2] < whole[2] - 1.0,
        "{key} cut at 170 px: {narrow:?} against whole {whole:?}"
    );
    assert!(
        narrow[0] + narrow[2] <= 170.5,
        "{key} inside the pane: {narrow:?}"
    );
}

#[test]
fn the_feature_line_is_cut_in_a_narrow_pane_and_whole_in_a_wide_one() {
    let mut status = two_lanes("yellow");
    status["heading"] = json!("Fundamentalist judges extensibility");
    assert_cut_when_narrow(status, "status-heading-name");
}

#[test]
fn a_ticket_line_is_cut_in_a_narrow_pane_and_whole_in_a_wide_one() {
    let mut status = two_lanes("yellow");
    status["tickets"][0]["name"] = json!("Fundamentalist judges extensibility");
    assert_cut_when_narrow(status, "status-ticket-0-label");
}

#[test]
fn each_table_is_drawn_under_its_tabs_name() {
    // The overview's view (S22): no single table, one group per tab.
    let mut rt = frame(State {
        view: view_with(json!({
            "tickets": [],
            "rows": [],
            "groups": [
                { "tab": "alpha deck", "tickets": [], "rows": [
                    { "slice": "S1 the yellow slice", "state": "implementing", "branch": "slice/s1", "pr": 7, "after": [] },
                ] },
                { "tab": "bravo deck", "tickets": [], "rows": [
                    { "slice": "S1 brew", "state": "merged", "after": [] },
                    { "slice": "S2 pour", "state": "doing", "after": ["S1 brew"] },
                ] },
            ],
        })),
        ..State::default()
    });

    let shut = texts(&rt);
    assert!(shut.iter().any(|t| t == "BRAVO DECK"), "{shut:?}");
    assert!(!shut.iter().any(|t| t.contains("S1")), "shut on arrival");
    open_sections(&mut rt);
    let shown = texts(&rt);
    for want in [
        "ALPHA DECK",
        "S1 the yellow slice",
        "BRAVO DECK",
        "S1 brew",
        "S2 pour",
        "merged",
        "doing",
    ] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    let at = |want: &str| shown.iter().position(|t| t == want).unwrap();
    assert!(
        at("ALPHA DECK") < at("S1 the yellow slice")
            && at("S1 the yellow slice") < at("BRAVO DECK")
            && at("BRAVO DECK") < at("S1 brew"),
        "each tab's name heads its own rows: {shown:?}"
    );
}

#[test]
fn a_long_state_stays_in_its_column_and_the_cells_never_overlap() {
    let rt = frame(State {
        view: view_with(json!({
            "tickets": [],
            "rows": [
                { "slice": "S1 a slice with a rather long name indeed", "state": "waiting on the co-pilot's review of the diff", "branch": "slice/s1", "pr": 7, "href": "/thread/itm_y", "after": [] },
                { "slice": "S2 short", "state": "merged", "after": [] },
            ],
        })),
        ..State::default()
    });

    let rect = |key: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(key))
            .unwrap_or_else(|| panic!("{key} is drawn"))
            .rect
    };
    for i in 0..2 {
        let (slice, state) = (
            rect(&format!("status-row-{i}-slice")),
            rect(&format!("status-row-{i}-state")),
        );
        assert!(
            slice[0] + slice[2] <= state[0] + 0.5,
            "row {i}: the state starts after the slice ends: {slice:?} {state:?}"
        );
    }
    let (state, yours) = (rect("status-row-0-state"), rect("status-row-0-yours"));
    assert!(state[0] + state[2] <= yours[0] + 0.5, "{state:?} {yours:?}");
    let state = rect("status-row-0-state");
    assert!(
        state[2] <= rect("status-row-1-state")[2] + 0.5,
        "the state is one width"
    );
}

#[test]
fn the_state_column_starts_at_one_x_whatever_the_other_cells_hold() {
    let rt = frame(State {
        view: view_with(json!({
            "tickets": [],
            "rows": [
                { "slice": "S1", "state": "integrated at 8c4cc3a", "branch": "slice/rune-deck-ui-s1b", "after": [] },
                { "slice": "S10", "state": "integrated at c79b105", "branch": "slice/rune-deck-ui-s10", "pr": 7, "href": "/thread/itm_y", "after": [] },
                { "slice": "S2", "state": "merged", "after": [] },
            ],
        })),
        ..State::default()
    });
    let x = |key: String| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(key.as_str()))
            .unwrap_or_else(|| panic!("{key} is drawn"))
            .rect[0]
    };
    let first = x("status-row-0-state".into());
    for i in 1..3 {
        let at = x(format!("status-row-{i}-state"));
        assert!(
            (at - first).abs() < 0.5,
            "row {i}'s state at {at}, row 0's at {first}"
        );
    }
}

#[test]
fn a_url_in_state_opens_the_browser() {
    // The view's range (`deck/view/status.mjs`): the trailing stop is outside it.
    let rows = json!({ "rows": [{ "slice": "S1 the slice", "state": "walkthrough on http://localhost:3260/jobs.", "links": [{ "start": 15, "end": 41 }], "after": [] }] });
    let mut rt = frame(State {
        view: view_with(rows),
        ..State::default()
    });
    rt.frame(1.0);
    assert!(
        texts(&rt)
            .iter()
            .any(|t| t == "walkthrough on http://localhost:3260/jobs."),
        "the State cell still reads as posted"
    );

    let (x, y) = rt
        .find("http://localhost:3260/jobs")
        .expect("the URL is a link, the trailing stop outside it");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);

    assert_eq!(rt.take_url_requests(), ["http://localhost:3260/jobs"]);
    assert_eq!(
        rt.state.query.screen, "home",
        "the window stays where it was"
    );
}

#[test]
fn a_range_off_the_text_draws_no_link() {
    // The window draws only ranges that cut the text it was given: the URL's own (byte 3, after
    // "é ") opens; any other draws nothing and never panics.
    let press = |links: Value| {
        let rows = json!({ "rows": [{ "slice": "S1", "state": "é http://x", "links": links, "after": [] }] });
        let mut rt = frame(State {
            view: view_with(rows),
            ..State::default()
        });
        rt.frame(1.0);
        assert!(
            texts(&rt).iter().any(|t| t == "é http://x"),
            "the cell reads as posted"
        );
        if let Some((x, y)) = rt.find("http://x") {
            rt.pointer_move(x, y);
            rt.pointer_down(x, y);
            rt.pointer_up(x, y);
            rt.frame(0.0);
        }
        rt.take_url_requests()
    };
    assert_eq!(press(json!([{ "start": 3, "end": 11 }])), ["http://x"]);
    // Inside "é", past the end, reversed and empty.
    let off = json!([{ "start": 1, "end": 3 }, { "start": 3, "end": 99 }, { "start": 11, "end": 3 }, { "start": 3, "end": 3 }]);
    assert!(press(off).is_empty());
}

#[test]
fn the_held_ticket_says_so_on_its_deck_and_under_its_group() {
    let count = |status: Value| {
        let mut rt = frame(State {
            view: view_with(status),
            ..State::default()
        });
        open_sections(&mut rt);
        texts(&rt)
            .iter()
            .filter(|t| *t == "no parts table yet")
            .count()
    };
    assert_eq!(
        count(json!({ "tickets": [], "rows": [], "held": true })),
        1,
        "on the deck"
    );
    assert_eq!(
        count(json!({ "tickets": [], "rows": [], "groups": [
            { "tab": "alpha deck", "tickets": [], "rows": [], "held": true },
            { "tab": "bravo deck", "tickets": [], "rows": [{ "slice": "S1 brew", "state": "merged", "after": [] }] },
        ] })),
        1,
        "under the held deck's group only"
    );
    assert_eq!(count(two_lanes("yellow")), 0, "a ticket with a record");
}

#[test]
fn a_view_with_no_status_draws_nothing_of_it() {
    let rt = frame(State {
        view: view_with(Value::Null),
        ..State::default()
    });

    assert!(texts(&rt).iter().all(|t| !t.contains("slice")));
}

/// The title is wider than its column: it wraps, so its middle is on the panel and a press there lands.
#[test]
fn pressing_yours_opens_the_thread_it_links() {
    let rows = json!({ "rows": [{ "slice": "S1 the slice", "state": "review", "href": "/thread/itm_00000000y1", "yours": "Which port should the preview listen on?", "kind": "question", "after": [] }] });
    let mut rt = frame(State {
        view: view_with(rows),
        ..State::default()
    });
    rt.frame(1.0);
    assert!(
        texts(&rt)
            .iter()
            .any(|t| t == "Which port should the preview listen on?"),
        "Yours reads the thread's title"
    );

    let (x, y) = rt
        .find("status-row-0-yours")
        .expect("the yours link is drawn");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);

    assert_eq!(rt.state.query.screen, "thread");
    assert_eq!(rt.state.query.id.as_deref(), Some("itm_00000000y1"));
}

#[test]
fn a_yours_link_not_to_a_thread_opens_nothing() {
    for href in ["/thread/", "/items"] {
        let rows = json!({ "rows": [{ "slice": "S1 the slice", "state": "review", "href": href, "after": [] }] });
        let mut rt = frame(State {
            view: view_with(rows),
            ..State::default()
        });
        rt.frame(1.0);

        let (x, y) = rt
            .find("status-row-0-yours")
            .expect("the yours mark is drawn");
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(0.0);

        assert_eq!(rt.state.query.screen, "home", "{href} opens nothing");
    }
}

#[test]
fn choosing_a_ticket_sets_the_query_without_reading_on_the_ui_thread() {
    let mut state = State {
        view: view_with(two_lanes("yellow")),
        ..State::default()
    };

    status::choose(&mut state, "itm_g");

    assert_eq!(state.query.ticket.as_deref(), Some("itm_g"));
    // The view stays the last one read until the live reader's next lands.
    assert_eq!(state.view.seq, 99);
}

#[test]
fn pressing_a_ticket_in_the_window_draws_the_scratch_decks_view_for_it() {
    let deck = support::Scratch::start();
    let mut rt = support::live_window(&deck);
    rt.update(|s, _| s.view = view_with(two_lanes("yellow")));
    rt.frame(0.0);
    assert!(texts(&rt).iter().any(|t| t == "S1 the yellow slice"));

    let (x, y) = rt
        .find("status-ticket-1")
        .expect("the concluding ticket is drawn");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);

    assert_eq!(rt.state.query.ticket.as_deref(), Some("itm_g"));
    support::frame_until(&mut rt, "the live read for the ticket", |rt| {
        rt.state.view.seq != 99
    });
    rt.frame(0.0);
    let shown = texts(&rt);
    assert!(
        !shown.iter().any(|t| t == "S1 the yellow slice"),
        "the recorded rows are gone, the scratch deck's view is drawn: {shown:?}"
    );
}

/// run-facts S2 (spec 3): what the tools recorded, as the view worded it: a part's age and reason
/// under its state, and the note, the quiet agent and the red check under the table.
#[test]
fn the_facts_are_drawn_as_the_view_words_them() {
    let table = json!({
        "tickets": [],
        "rows": [
            { "slice": "S1 boil", "state": "implementing", "detail": "12 mins ago", "after": [] },
            { "slice": "S2 pour", "state": "planned", "detail": "30 mins ago · waits for S1 (implementing)", "after": [] },
            { "slice": "S3 serve", "state": "planned", "after": [] },
        ],
        "facts": [
            "Note: the lid first (3 mins ago)",
            "implementer S1: started 20 mins ago, last heard 14 mins ago, no stop recorded",
        ],
    });
    let mut group = table.clone();
    group["tab"] = json!("kettle");
    for status in [
        table,
        json!({ "tickets": [], "rows": [], "groups": [group] }),
    ] {
        let mut rt = frame(State {
            view: view_with(status),
            ..State::default()
        });
        open_sections(&mut rt);
        let shown = texts(&rt);
        for want in [
            "12 mins ago",
            "30 mins ago · waits for S1 (implementing)",
            "Note: the lid first (3 mins ago)",
            "implementer S1: started 20 mins ago, last heard 14 mins ago, no stop recorded",
        ] {
            assert_eq!(
                shown.iter().filter(|t| *t == want).count(),
                1,
                "{want:?} in {shown:?}"
            );
        }
    }
}
