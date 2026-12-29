//! archive-page S3 (spec 4, 9; A4, A5), archive-speed S2 (spec 2): the archive's rows sort by a column,
//! filter by kind and search, all on the deck over every row, asked by the params the window sends; the
//! views are ones `deck/view/archive.mjs` itself served.

use crate::archive_bar::ScratchPrefs;
use crate::support;

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::prefs::{ArchiveSort, Column};
use rune::{Env, Runtime, TextEdit};
use serde_json::{Value, json};
use support::{ENV, Scratch, frame_until, id_in, manifest_dir, tool};

/// The clock every recorded view is computed at.
/// Noon UTC: `view_of` serves every view in UTC, so a stamp falls on its own date on any machine, and
/// 2026-11-20 is Today.
const NOW: &str = "2026-11-20T12:00:00.000Z";

static RECORDS: AtomicUsize = AtomicUsize::new(0);

/// A closed ticket for `recorded`: its title, its repository and when it closed.
pub(crate) struct Closed<'a>(pub &'a str, pub &'a str, pub String);

/// The archive region `deck/view/archive.mjs` serves at `NOW` over a store holding exactly `closed`: the
/// producer's own output, never a region typed here. Every section's every row, each section's `open` as
/// the view says unasked (archive-speed S1): these pins are of the window over the rows it holds.
pub(crate) fn recorded(closed: &[Closed]) -> Value {
    view_of(closed, None)
}

/// The archive page `deck/view/archive.mjs` serves at `NOW` for `ask`, the route's params as an object.
pub(crate) fn served(closed: &[Closed], ask: &Value) -> Value {
    view_of(closed, Some(ask))
}

fn view_of(closed: &[Closed], ask: Option<&Value>) -> Value {
    let dir = std::env::temp_dir().join(format!(
        "pilot-archive-filter-{}-{}",
        std::process::id(),
        RECORDS.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir).expect("a scratch store");
    let items: Vec<Value> = closed
        .iter()
        .enumerate()
        .map(|(i, Closed(title, repo, at))| {
            json!({ "id": format!("itm_{i:012x}"), "kind": "ticket", "title": title, "repo": repo,
                "state": "done", "postedAt": "2026-10-01T08:00:00.000Z", "resolvedAt": at })
        })
        .collect();
    std::fs::write(dir.join("deck.json"), json!({ "items": items }).to_string())
        .expect("the scratch store's deck.json");
    let script = "const { pathToFileURL } = await import('node:url'); \
        const { archiveView } = await import(pathToFileURL(process.env.ARCHIVE_VIEW).href); \
        const now = Date.parse(process.env.ARCHIVE_NOW); \
        if (process.env.ARCHIVE_ASK) { \
          const archive = JSON.parse(process.env.ARCHIVE_ASK); \
          process.stdout.write(JSON.stringify(archiveView({ screen: 'archive', archive }, now))); \
          process.exit(0); \
        } \
        const first = archiveView({ screen: 'archive' }, now); \
        const keys = first.days.map((day) => day.key); \
        const archive = { open: keys.join(','), more: keys.map((key) => `${key}:100000`).join(',') }; \
        const all = archiveView({ screen: 'archive', archive }, now); \
        all.days.forEach((day, i) => { day.open = first.days[i].open; }); \
        process.stdout.write(JSON.stringify(all));";
    let mut node = Command::new("node");
    node.args(["--input-type=module", "-e", script])
        .env("PILOT_DECK_DIR", &dir)
        .env("ARCHIVE_VIEW", manifest_dir().join("../view/archive.mjs"))
        .env("ARCHIVE_NOW", NOW)
        .env("TZ", "UTC");
    match ask {
        Some(ask) => node.env("ARCHIVE_ASK", ask.to_string()),
        None => node.env_remove("ARCHIVE_ASK"),
    };
    let out = node.output().expect("node is on PATH");
    let _ = std::fs::remove_dir_all(&dir);
    assert!(
        out.status.success(),
        "the view: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    serde_json::from_slice(&out.stdout).expect("the view's json")
}

/// Each section's served rows' titles, in the order the view serves them.
fn titles(region: &Value) -> Vec<Vec<&str>> {
    region["days"]
        .as_array()
        .expect("the region's days")
        .iter()
        .map(|d| {
            d["rows"]
                .as_array()
                .expect("a section's rows")
                .iter()
                .map(|r| r["title"].as_str().expect("a row's title"))
                .collect()
        })
        .collect()
}

/// Every section of the view asked open with all its rows, beside `ask`'s other params.
fn served_open(closed: &[Closed], ask: Value) -> Value {
    let keys = ["2026-11-20", "2026-11-19", "2026-11-18"];
    let mut ask = ask;
    ask["open"] = json!(keys.join(","));
    ask["more"] = json!(keys.map(|k| format!("{k}:1000")).join(","));
    served(closed, &ask)
}

fn closed(title: &'static str, day: u32, hour: u32) -> Closed<'static> {
    Closed(
        title,
        "C:/work/alpha",
        format!("2026-11-{day:02}T{hour:02}:00:00.000Z"),
    )
}

#[test]
fn the_deck_sorts_by_the_params_the_window_sends() {
    let rows = [
        closed("Alpha", 20, 10),
        closed("Bravo", 20, 13),
        closed("Charlie", 19, 12),
        closed("Delta", 19, 9),
        closed("Echo", 18, 11),
    ];
    assert_eq!(
        titles(&served_open(&rows, json!({ "sort": "date", "asc": "1" }))),
        [
            vec!["Echo"],
            vec!["Delta", "Charlie"],
            vec!["Alpha", "Bravo"]
        ],
    );
    assert_eq!(
        titles(&served_open(&rows, json!({}))),
        [
            vec!["Bravo", "Alpha"],
            vec!["Charlie", "Delta"],
            vec!["Echo"]
        ],
    );
    // Any other column orders inside a section and keeps every section where it was (A4).
    assert_eq!(
        titles(&served_open(&rows, json!({ "sort": "title", "asc": "1" }))),
        [
            vec!["Alpha", "Bravo"],
            vec!["Charlie", "Delta"],
            vec!["Echo"]
        ],
    );
}

#[test]
fn the_deck_searches_and_filters_by_the_params_the_window_sends() {
    let rows = [
        closed("Rework the login page", 20, 10),
        closed("Bravo", 20, 13),
        closed("Charlie", 19, 12),
        Closed("Delta", "C:/work/beta", "2026-11-19T09:00:00.000Z".into()),
        closed("Rework the login page", 18, 11),
    ];
    assert_eq!(
        titles(&served_open(&rows, json!({ "q": "LOGIN page" }))),
        [vec!["Rework the login page"], vec!["Rework the login page"]],
        "both of its rows, in the two sections that hold them"
    );
    assert_eq!(
        titles(&served_open(&rows, json!({ "q": "c:/WORK/beta" }))),
        [vec!["Delta"]],
        "a field's value is searched too"
    );
    let count = |region: &Value| {
        region["days"].as_array().map_or(0, |days| {
            days.iter()
                .map(|d| d["count"].as_u64().unwrap_or(0))
                .sum::<u64>()
        })
    };
    assert_eq!(count(&served(&rows, &json!({ "kind": "tickets" }))), 5);
    assert_eq!(count(&served(&rows, &json!({ "kind": "log" }))), 0);
}

fn keys(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.key)
        .collect()
}

/// A loopback relay in front of `deck`, counting every HTTP request a client sends through it.
fn counting_relay(deck: &Scratch) -> (u16, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a socket");
    let port = listener.local_addr().expect("an address").port();
    let (upstream, count) = (deck.port, Arc::new(AtomicUsize::new(0)));
    let counted = count.clone();
    std::thread::spawn(move || {
        for client in listener.incoming().flatten() {
            let Ok(server) = TcpStream::connect(("127.0.0.1", upstream)) else {
                continue;
            };
            let (mut up_in, mut up_out) = (
                client.try_clone().expect("a clone"),
                server.try_clone().expect("a clone"),
            );
            let (mut down_in, mut down_out) = (server, client);
            let counted = counted.clone();
            // The daemon answers only a Host naming the port it listens on (`isOwnHost`).
            let (ours, theirs) = (format!("127.0.0.1:{port}"), format!("127.0.0.1:{upstream}"));
            std::thread::spawn(move || {
                let mut buf = [0u8; 16384];
                while let Ok(n) = up_in.read(&mut buf) {
                    // A request's text, as ureq writes it; its head arrives in one read.
                    let chunk = String::from_utf8_lossy(&buf[..n]).replace(&ours, &theirs);
                    if n == 0 || up_out.write_all(chunk.as_bytes()).is_err() {
                        break;
                    }
                    let lines = buf[..n]
                        .windows(11)
                        .filter(|w| w == b" HTTP/1.1\r\n")
                        .count();
                    counted.fetch_add(lines, Ordering::SeqCst);
                }
            });
            std::thread::spawn(move || {
                let _ = std::io::copy(&mut down_in, &mut down_out);
            });
        }
    });
    (port, count)
}

#[test]
fn typing_searches_the_deck_and_back_leaves_the_archive() {
    let deck = Scratch::start();
    let body = "> fix the thing\n\n1. It is done. *The test shows it.*\n\nThread itm_d2f9ed260436.";
    let ids: Vec<String> = ["Alpha search target", "Bravo other"]
        .iter()
        .map(|title| {
            let id = id_in(&tool(
                &deck,
                "deck_post",
                json!({ "kind": "ticket", "title": title, "body": body, "repo": "C:/work/alpha", "author": "" }),
            ));
            tool(&deck, "deck_resolve", json!({ "id": id, "resolution": "done", "author": "" }));
            id
        })
        .collect();
    let (port, requests) = counting_relay(&deck);
    let mut rt = {
        let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let port = port.to_string();
        let vars = [
            ("PILOT_DECK_DIR", deck.dir.to_str().expect("a utf-8 dir")),
            ("PILOT_DECK_PORT", port.as_str()),
        ];
        // SAFETY: every test that touches the environment does it holding `ENV`.
        unsafe {
            vars.iter()
                .for_each(|(name, value)| std::env::set_var(name, value))
        };
        let made = app::app().headless_runtime((1280.0, 800.0), Env::new(true, 1.0));
        support::reset_deck_env();
        made
    };
    rt.frame(0.0);
    frame_until(&mut rt, "the first view", |rt| {
        !rt.state.view.regions.is_empty()
    });
    rt.frame(1.0);
    let (x, y) = rt
        .find("icon-archive")
        .expect("the Archive icon in the bar");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    let row = |id: &str| format!("archive-row-{id}");
    frame_until(&mut rt, "the archive's rows", |rt| {
        ids.iter().all(|id| keys(rt).contains(&row(id)))
    });
    let settle = |rt: &mut Runtime<State>| {
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(500) {
            rt.frame(1.0 / 60.0);
            std::thread::sleep(Duration::from_millis(5));
        }
    };
    settle(&mut rt);
    let before = requests.load(Ordering::SeqCst);
    assert!(before > 0, "the window reads the deck through the relay");

    let (x, y) = rt.find("archive-search").expect("a search box");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    // Two edits, as two keystrokes are.
    rt.paste("SEARCH");
    rt.frame(0.0);
    rt.paste(" target");
    rt.frame(0.0);
    // The answer comes when the machine lets it; the settle after it lets a late extra request be counted.
    frame_until(&mut rt, "the deck leaving the other row out", |rt| {
        !keys(rt).contains(&row(&ids[1]))
    });
    settle(&mut rt);

    let drawn = keys(&rt);
    assert!(drawn.contains(&row(&ids[0])), "the match stays: {drawn:?}");
    assert!(
        !drawn.contains(&row(&ids[1])),
        "the deck left the other row out: {drawn:?}"
    );
    assert_eq!(rt.state.query.archive.q, "SEARCH target");
    let asked = requests.load(Ordering::SeqCst) - before;
    assert!(
        (1..=2).contains(&asked),
        "typing asked the deck once per edit at most: {asked} requests"
    );

    // A kind's press and a sort's ask the deck too, which leaves out what the kind does not hold.
    let before = requests.load(Ordering::SeqCst);
    click(&mut rt, "archive-sort-title", 1280.0);
    click(&mut rt, "archive-kind-log", 1280.0);
    frame_until(&mut rt, "the deck keeping only the kind's rows", |rt| {
        !keys(rt).contains(&row(&ids[0]))
    });
    settle(&mut rt);
    let ask = &rt.state.query.archive;
    assert_eq!(ask.kind.as_deref(), Some("log"));
    assert_eq!(
        ask.sort,
        ArchiveSort {
            column: Column::Title,
            ascending: true
        }
    );
    let asked = requests.load(Ordering::SeqCst) - before;
    assert!(
        (1..=2).contains(&asked),
        "a sort and a kind asked once each at most: {asked} requests"
    );
    let drawn = keys(&rt);
    assert!(
        !drawn.contains(&row(&ids[0])),
        "the deck kept only the kind's rows: {drawn:?}"
    );

    rt.update(|s, _| app::back(s));
    rt.frame(0.0);
    assert_eq!(
        rt.state.query.screen, "home",
        "Back leaves the archive, not the last keystroke, kind or sort"
    );
}

/// The window on a recorded archive view, with no deck behind it.
pub(crate) fn archive_window(region: Value) -> Runtime<State> {
    archive_window_at(region, 1280.0)
}

/// [`archive_window`] `width` points wide.
fn archive_window_at(region: Value, width: f32) -> Runtime<State> {
    let mut state = State {
        view: View {
            screen: "archive".into(),
            seq: 1,
            regions: [("archive".to_string(), region)].into_iter().collect(),
        },
        ..State::default()
    };
    state.query.screen = "archive".into();
    Runtime::new(state, app::view, (width, 800.0), Env::new(true, 1.0))
}

#[test]
fn a_frame_stays_under_50_ms_at_real_scale() {
    // 10,000 rows over 50 days, 200 a day, Today's open and every other folded (A5).
    let titles: Vec<String> = (0..10_000).map(|i| format!("Ticket number {i}")).collect();
    let closed: Vec<Closed> = titles
        .iter()
        .enumerate()
        .map(|(i, title)| Closed(title.as_str(), "C:/work/alpha", stamp(i / 200, i % 200)))
        .collect();
    let region = recorded(&closed);
    assert_eq!(
        region["days"].as_array().map(|d| d
            .iter()
            .map(|d| d["rows"].as_array().map_or(0, Vec::len))
            .sum::<usize>()),
        Some(10_000)
    );
    // The deck's answer to a search and a title sort, Today's every match served.
    let searched = served(
        &closed,
        &json!({ "q": "NUMBER 1", "sort": "title", "asc": "1", "open": "2026-11-20", "more": "2026-11-20:1000" }),
    );
    let mut rt = archive_window(region.clone());
    rt.frame(0.0);
    // The bar is a release build's, as the window ships (`cargo build --release`): the gate's debug build
    // draws every row and prints its times, and `cargo test --release` holds them to 50 ms: a debug Rune,
    // its dependencies at opt-level 0, frames this view several times slower than the window that ships.
    let (build, bar) = if cfg!(debug_assertions) {
        ("debug", None)
    } else {
        ("release", Some(Duration::from_millis(50)))
    };
    // Today holds tickets 0 to 199; "number 1" is in 1, 10 to 19 and 100 to 199.
    for (case, region, drawn) in [
        ("view order", region, 200),
        ("searched and sorted", searched, 111),
    ] {
        rt.update(move |s, _| {
            s.view.regions.insert("archive".into(), region);
            s.regions.archive.new_view();
        });
        rt.frame(1.0 / 60.0);
        assert_eq!(
            rt.state.regions.archive.listed(),
            drawn,
            "{case}: Today's rows listed"
        );
        // The list builds only the rows near its viewport (S17), however many it holds.
        let built = keys(&rt)
            .iter()
            .filter(|key| key.starts_with("archive-row-"))
            .count();
        assert!(built > 0 && built < 100, "{case}: {built} rows built");
        for run in 1..=3 {
            // Each timed frame re-runs the whole view, as a keystroke's does.
            rt.invalidate();
            let start = Instant::now();
            rt.frame(1.0 / 60.0);
            let took = start.elapsed();
            println!("archive frame, {case}, run {run}: {took:?} ({build} build)");
            assert!(
                bar.is_none_or(|bar| took < bar),
                "{case}, run {run}: {took:?} ({build} build)"
            );
        }
    }
}

/// `NOW`'s day less `day` days (under 50, so November or October), at 08:00 UTC plus `minute` minutes.
pub(crate) fn stamp(day: usize, minute: usize) -> String {
    let (month, date) = if day < 20 {
        (11, 20 - day)
    } else {
        (10, 31 - (day - 20))
    };
    format!(
        "2026-{month:02}-{date:02}T{:02}:{:02}:00.000Z",
        8 + minute / 60,
        minute % 60
    )
}

/// A mouse click at the middle of `key`'s drawn rect, which must lie inside a window `width` wide.
fn click(rt: &mut Runtime<State>, key: &str, width: f32) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("{key} is drawn"));
    assert!(
        (0.0..width).contains(&x) && (0.0..800.0).contains(&y),
        "{key} is drawn at ({x}, {y}), outside the {width} x 800 window"
    );
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

#[test]
fn every_bar_control_takes_a_mouse_click() {
    // QA2: the bar's controls were reachable by key but 8 of 17 lay where the mouse could not press them.
    let region = recorded(&[closed("Alpha", 20, 10), closed("Bravo", 19, 12)]);
    let kinds: Vec<String> = region["kinds"]
        .as_array()
        .expect("the region's kinds")
        .iter()
        .map(|k| k["kind"].as_str().expect("a kind's name").to_string())
        .collect();
    assert!(
        kinds.len() >= 13,
        "every record kind has a toggle: {kinds:?}"
    );
    // A sort pressed is saved (S18): into a scratch dir, never the user's store.
    let _scratch = ScratchPrefs::new("archive-clicks");
    for width in [1280.0, 900.0] {
        let mut rt = archive_window_at(region.clone(), width);
        rt.frame(0.0);
        rt.frame(1.0 / 60.0);

        click(&mut rt, "archive-search", width);
        rt.paste("zz");
        rt.frame(1.0 / 60.0);
        assert_eq!(
            rt.state.regions.archive.search.text, "zz",
            "{width}: the click focused the search box"
        );
        rt.update(|s, _| s.regions.archive.search = TextEdit::new(""));
        rt.frame(1.0 / 60.0);

        for kind in &kinds {
            click(&mut rt, &format!("archive-kind-{kind}"), width);
            assert_eq!(
                rt.state.regions.archive.kind.as_deref(),
                Some(kind.as_str()),
                "{width}: the click on {kind}'s toggle picked it"
            );
        }
        for (name, column) in [
            ("date", Column::Date),
            ("kind", Column::Kind),
            ("title", Column::Title),
        ] {
            click(&mut rt, &format!("archive-sort-{name}"), width);
            assert_eq!(
                rt.state.prefs.archive_sort,
                ArchiveSort {
                    column,
                    ascending: true
                },
                "{width}: the click on the {name} sort set it ascending"
            );
        }
    }
}

#[test]
fn a_region_with_no_days_yet_draws_nothing() {
    // Every other screen's archive region is `{}` (deck/view/archive.mjs): until the archive's own view lands,
    // the first press must not claim the archive is empty.
    let mut rt = archive_window(json!({}));
    rt.frame(0.0);
    let drawn = keys(&rt);
    let mine: Vec<&String> = drawn.iter().filter(|k| k.starts_with("archive")).collect();
    assert_eq!(mine, ["archive"], "the region, empty: {drawn:?}");
}
