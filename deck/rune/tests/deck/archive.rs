//! archive-page S1 (spec 1, 2, 5): the strip's Archive button opens the archive screen on a real scratch
//! deck, whose closed tickets are drawn under their day with their fields' labels.

use crate::archive_filter::{Closed, served};
use crate::support;

use rune::{Env, Runtime};
use serde_json::{Value, json};
use support::{Scratch, frame_until, id_in, live_window, tool};

use pilot_deck::app::{self, State};
use pilot_deck::client::View;

/// A ticket posted and then closed, the way the pilot posts and closes one; answers its id.
fn closed_ticket(deck: &Scratch, title: &str) -> String {
    let body = "> fix the thing\n\n1. It is done. *The test shows it.*\n\nThread itm_d2f9ed260436.";
    let id = id_in(&tool(
        deck,
        "deck_post",
        json!({ "kind": "ticket", "title": title, "body": body, "repo": "C:/work/alpha", "author": "" }),
    ));
    tool(
        deck,
        "deck_resolve",
        json!({ "id": id, "resolution": "done", "author": "" }),
    );
    id
}

fn keys(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.key)
        .collect()
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.text)
        .collect()
}

#[test]
fn the_archive_button_opens_the_closed_tickets_by_day() {
    let deck = Scratch::start();
    let ids: Vec<String> = ["First", "Second", "Third"]
        .iter()
        .map(|title| closed_ticket(&deck, &format!("The {title} ticket")))
        .collect();
    let mut rt = live_window(&deck);

    rt.frame(1.0);
    let (x, y) = rt
        .find("icon-archive")
        .expect("the Archive icon in the bar");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    assert_eq!(rt.state.query.screen, "archive");
    assert_eq!(rt.state.query.id, None);

    frame_until(&mut rt, "the archive's rows", |rt| {
        ids.iter()
            .all(|id| keys(rt).contains(&format!("archive-row-{id}")))
    });
    let drawn = keys(&rt);
    assert!(
        drawn.iter().any(|key| key.starts_with("archive-day-")),
        "a day section: {drawn:?}"
    );
    let shown = texts(&rt);
    // Other kinds (usage, memory, ...) draw rows of their own from the scratch deck's stores; only the
    // ticket kind's rows are the closed tickets, each captioned `tickets`.
    assert_eq!(
        shown.iter().filter(|text| *text == "tickets").count(),
        3,
        "exactly the three closed tickets: {shown:?}"
    );
    for label in ["Repository", "State", "Closed"] {
        assert_eq!(
            shown.iter().filter(|text| *text == label).count(),
            3,
            "each row labels its {label}: {shown:?}"
        );
    }
    assert!(
        !shown.iter().any(|text| text == "No finished threads yet."),
        "history is not drawn on the archive screen"
    );
}

/// The words drawn by the element keyed `key`.
fn words(rt: &Runtime<State>, key: &str) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key) && !element.exiting)
        .and_then(|element| element.text)
}

fn press(rt: &mut Runtime<State>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("{key} drawn"));
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
}

/// The deck's answer to the window's query landing, as `app::poll` lands one.
fn land(rt: &mut Runtime<State>, region: Value) {
    rt.update(move |s, _| {
        s.view.regions.insert("archive".into(), region);
        s.regions.archive.new_view();
    });
    rt.frame(0.0);
    rt.frame(1.0);
}

/// archive-speed S1 (spec 1; A1, L7): an older day arrives as a heading and its count; opening it asks the
/// deck for its first 100 rows, and Show more for 100 past them, each replacing the query in place.
#[test]
fn an_older_day_opens_by_asking_and_show_more_widens_it() {
    // 150 tickets closed two days before archive_filter's NOW (2026-11-20), and one closed that day.
    let titles: Vec<String> = (0..151).map(|i| format!("Ticket number {i}")).collect();
    let closed: Vec<Closed> = titles
        .iter()
        .enumerate()
        .map(|(i, title)| {
            let day = if i == 0 { 20 } else { 18 };
            let at = format!("2026-11-{day}T{:02}:{:02}:00.000Z", 8 + i / 60, i % 60);
            Closed(title.as_str(), "C:/work/alpha", at)
        })
        .collect();
    let first = served(&closed, &json!({}));
    let days = first["days"].as_array().expect("days");
    let (today, older) = (
        days[0]["key"].as_str().unwrap(),
        days[1]["key"].as_str().unwrap(),
    );
    assert_eq!(days[1]["rows"], json!([]), "a closed day serves no row");

    let mut state = State {
        view: View {
            screen: "archive".into(),
            seq: 1,
            regions: json!({ "archive": first.clone() })
                .as_object()
                .unwrap()
                .clone()
                .into(),
        },
        ..State::default()
    };
    state.query.screen = "archive".into();
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    assert_eq!(
        words(&rt, &format!("archive-count-{older}")).as_deref(),
        Some("150"),
        "the closed day's count is the view's"
    );

    press(&mut rt, &format!("archive-day-{older}"));
    assert_eq!(
        rt.state.query.archive.open,
        [today, older],
        "opening asks for its rows"
    );
    let asked = rt.state.query.clone();
    app::back(&mut rt.state);
    assert_eq!(rt.state.query, asked, "a fold leaves no step for Back");

    land(
        &mut rt,
        served(&closed, &json!({ "open": format!("{today},{older}") })),
    );
    assert_eq!(
        rt.state.regions.archive.listed(),
        101,
        "today's one and the older day's first 100"
    );
    let more = format!("archive-more-{older}");
    for _ in 0..60 {
        if rt.find(&more).is_some() {
            break;
        }
        rt.wheel(640.0, 400.0, -2000.0);
        rt.frame(0.0);
        rt.frame(1.0);
    }
    assert_eq!(words(&rt, &more).as_deref(), Some("Show more (50 left)"));
    // Built just before it is in sight: one more turn brings it there.
    rt.wheel(640.0, 400.0, -2000.0);
    rt.frame(0.0);
    rt.frame(1.0);
    press(&mut rt, &more);
    assert_eq!(
        rt.state.query.archive.more.get(older),
        Some(&200),
        "Show more asks for 100 past the 100 served"
    );
    assert_eq!(rt.state.query.archive.open, [today, older]);
    app::back(&mut rt.state);
    assert_eq!(
        rt.state.query.archive.more.get(older),
        Some(&200),
        "and leaves no step for Back"
    );

    land(
        &mut rt,
        served(
            &closed,
            &json!({ "open": format!("{today},{older}"), "more": format!("{older}:200") }),
        ),
    );
    assert_eq!(
        rt.state.regions.archive.listed(),
        151,
        "every row of both days"
    );
}
