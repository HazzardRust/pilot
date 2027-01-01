//! rune-memory S2: the side panes draw only what shows and are built again only when what they show
//! changed, and a press, a drag, a scroll and a selection in one work as they did when every frame
//! built it whole.

use std::cell::Cell;
use std::process::Command;
use std::time::{Duration, UNIX_EPOCH};

use pilot_deck::act::{self, Action};
use pilot_deck::app::{self, State};
use pilot_deck::client::Regions;
use pilot_deck::regions::queue::{ago, this_minute};
use rune::runtime::ElementInfo;
use rune::{Cx, El, Env, Mods, PhysicalInput, Runtime, TextEdit};
use serde_json::{Value, json};

use crate::support::ENV;
use crate::thread::iso_at;

const FRAME: f64 = 1.0 / 60.0;
const REPO: &str = "C:/work/alpha";

thread_local! {
    static VIEWS: Cell<usize> = const { Cell::new(0) };
}

/// The app's view, counting its runs.
fn counted(s: &State, cx: &mut Cx<State>) -> El {
    VIEWS.set(VIEWS.get() + 1);
    app::view(s, cx)
}

/// `one` of each id, as the deck lists them.
fn each(ids: &[&str], one: impl Fn(&str) -> Value) -> Value {
    ids.iter().map(|id| one(id)).collect()
}

fn regions_of(regions: Value) -> Regions {
    serde_json::from_value(regions).expect("regions")
}

/// The app's window at `height`, showing `regions` in the panes `open`.
fn window(regions: Value, open: &[&str], height: f32) -> Runtime<State> {
    let mut state = State::default();
    state.query.run = Some(REPO.into());
    state.view.screen = "home".into();
    state.view.regions = regions_of(regions);
    state.prefs.open_panels = ["~"].iter().chain(open).map(|p| p.to_string()).collect();
    let folds = state.prefs.folds.entry(REPO.into()).or_default();
    folds.insert("red".into());
    let mut rt = Runtime::new(state, counted, (1280.0, height), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

fn chat(n: usize) -> Value {
    let one =
        |i| json!({ "by": "pilot", "at": "2026-11-21T11:23:00Z", "text": format!("line {i}") });
    json!({ "chat": { "id": "itm_chat", "messages": (0..n).map(one).collect::<Value>() } })
}

fn notices(ids: &[&str]) -> Value {
    let one = |id: &str| json!({ "id": id, "title": format!("Notice {id}") });
    json!({ "notifications": { "notices": each(ids, one), "open": [] } })
}

/// `notices` named by their numbers.
fn numbered(n: usize) -> Value {
    let ids: Vec<String> = (0..n).map(|i| i.to_string()).collect();
    notices(&ids.iter().map(String::as_str).collect::<Vec<_>>())
}

/// A long list builds no more than one ten times shorter, itself longer than what is built.
#[test]
fn a_long_list_builds_no_more_than_a_short_one() {
    let built = |regions, pane| window(regions, &[pane], 400.0).elements().len();

    let sizes = [60, 600];
    let chats = sizes.map(|n| built(chat(n), "chat"));
    let rows = sizes.map(|n| built(numbered(n), "notifications"));
    println!("elements for 60 and 600: chat {chats:?}, notifications {rows:?}");
    assert!(chats[1] <= chats[0], "chat {chats:?}");
    assert!(rows[1] <= rows[0], "notifications {rows:?}");
}

fn reports(ids: &[&str]) -> Value {
    let one = |id: &str| json!({ "id": id, "title": format!("Report {id}") });
    json!({ "reports": { "reports": each(ids, one) } })
}

/// One queue whose every row has both arrows, a grip, a plan's link and `switch`'s Continue.
fn tickets(ids: &[&str], switch: &str) -> Value {
    let one = |id: &str| {
        json!({ "id": id, "name": id, "switch": switch, "canMove": { "up": true, "down": true },
            "artefact": { "name": format!("Plan {id}"), "gate1": id } })
    };
    let red = json!({ "colour": "red", "label": "Red", "rows": each(ids, one) });
    json!({ "tickets": { "repo": REPO, "groups": [red] } })
}

fn merged(all: &[Value]) -> Value {
    let each = all.iter().filter_map(Value::as_object).cloned();
    Value::Object(each.flatten().collect())
}

/// A fresh view from the deck, landed as `poll` lands it.
fn land(s: &mut State, regions: Value) {
    s.view.regions.land(regions_of(regions));
}

/// The element keyed `name`, or whose text it is.
fn found(rt: &Runtime<State>, name: &str) -> Option<ElementInfo> {
    let is = |e: &ElementInfo| e.key.as_deref() == Some(name) || e.text.as_deref() == Some(name);
    rt.elements().into_iter().find(|e| is(e) && !e.exiting)
}

fn centre(rt: &Runtime<State>, name: &str) -> (f32, f32) {
    let e = found(rt, name).unwrap_or_else(|| panic!("no {name} drawn"));
    let [x, y, w, h] = e.visible;
    assert!(w > 0.0 && h > 0.0, "{name} is out of sight");
    (x + w / 2.0, y + h / 2.0)
}

fn height(rt: &Runtime<State>, key: &str) -> f32 {
    found(rt, key).unwrap_or_else(|| panic!("no {key}")).rect[3]
}

/// Only the panes a fresh view changed are built again, and a quiet poll or a drag builds none. Rune names
/// each region it builds again on stderr, so the window runs in a second process whose stderr is read.
#[test]
fn one_change_builds_one_pane_again() {
    if std::env::var_os("RUNE_REGION_MISS").is_none() {
        let ran = Command::new(std::env::current_exe().expect("this binary"))
            .args([
                "--exact",
                "draws::one_change_builds_one_pane_again",
                "--nocapture",
            ])
            .env("RUNE_REGION_MISS", "1")
            .output()
            .expect("the second process");
        let said = String::from_utf8_lossy(&ran.stderr);
        assert!(ran.status.success(), "{said}");
        let built = |step: &str| -> Vec<&str> {
            let after = said.split_once(&format!("step {step}\n")).expect(step).1;
            let lines = after.lines().take_while(|line| !line.starts_with("step "));
            lines
                .filter_map(|line| line.strip_prefix("rune-miss ")?.split(' ').next())
                .filter(|region| region.ends_with("-kept"))
                .collect()
        };
        assert_eq!(built("changed"), ["panel-reports-kept"]);
        for quiet in ["same", "idle", "drag"] {
            assert_eq!(built(quiet), [""; 0], "{quiet}");
        }
        assert_eq!(built("said"), ["panel-chat-kept"]);
        // Tickets and Notifications show the posts in flight, so they build again; the chat has no part in it.
        assert!(!built("answer").contains(&"panel-chat-kept"), "answer");
        return;
    }
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    // The chat's ages move on with the minute: none may start while this runs.
    while this_minute() != since_minute(5) {
        std::thread::sleep(Duration::from_millis(100));
    }
    let with = |listed: &[&str]| {
        merged(&[
            numbered(2),
            tickets(&["a", "b"], ""),
            reports(listed),
            chat(3),
        ])
    };
    let mut rt = window(
        with(&["a"]),
        &["notifications", "chat", "tickets", "reports"],
        1200.0,
    );
    eprintln!("step changed");
    rt.update(|s, _| land(s, with(&["b", "a"])));
    rt.frame(FRAME);
    assert!(found(&rt, "Report b").is_some(), "the new report is drawn");
    eprintln!("step same");
    rt.update(|s, _| land(s, with(&["b", "a"])));
    rt.frame(FRAME);
    eprintln!("step idle");
    for _ in 0..3 {
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
        rt.frame(FRAME);
    }
    let (x, y) = centre(&rt, "panel-tickets-border");
    rt.pointer_move(x, y);
    rt.frame(FRAME);
    eprintln!("step drag");
    rt.pointer_down(x, y);
    for step in 1..=5 {
        rt.pointer_move(x, y + step as f32);
        rt.frame(FRAME);
    }
    eprintln!("step said");
    rt.update(|s, _| land(s, merged(&[with(&["b", "a"]), chat(4)])));
    rt.frame(FRAME);
    assert!(found(&rt, "line 3").is_some(), "the new message is drawn");
    eprintln!("step answer");
    rt.update(|s, _| {
        act::send(&mut s.pending, "queue-x", Action::Close { id: "x".into() });
    });
    while rt.state.pending.is_sent("queue-x") {
        std::thread::sleep(Duration::from_millis(20));
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
        rt.frame(FRAME);
    }
    eprintln!("step end");
}

/// The start of the minute it will be in `secs` seconds.
fn since_minute(secs: u64) -> std::time::SystemTime {
    let then = std::time::SystemTime::now() + Duration::from_secs(secs);
    let past = then
        .duration_since(UNIX_EPOCH)
        .expect("a clock past 1970")
        .as_secs();
    UNIX_EPOCH + Duration::from_secs(past - past % 60)
}

/// Each drag runs the view once a move, on home and on a thread page.
#[test]
fn a_drag_runs_the_view_once_a_move() {
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let thread = json!({ "thread": {
        "title": "Which port?",
        "kindLine": { "accent": "plain", "state": "waiting for the pilot", "tone": "pilot", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": REPO },
        "body": "The body", "messages": [{ "by": "pilot", "at": "2026-11-21T11:23:00Z", "text": "a word" }],
    } });
    let home = merged(&[numbered(5), tickets(&["a", "b", "c"], ""), chat(40)]);
    for screen in ["home", "thread"] {
        for (grip, dx, dy) in [
            ("panel-tickets-border", 0.0, -2.0),
            ("ticket-b-grip", 0.0, 2.0),
            ("side-handle", 4.0, 0.0),
        ] {
            let mut rt = window(home.clone(), &["notifications", "chat", "tickets"], 1300.0);
            rt.update(|s, _| {
                s.view.screen = screen.into();
                s.query.screen = screen.into();
                if screen == "thread" {
                    land(s, merged(&[home.clone(), thread.clone()]));
                }
            });
            rt.frame(1.0);
            assert_eq!(found(&rt, "thread-head").is_some(), screen == "thread");
            let (x, y) = centre(&rt, grip);
            rt.pointer_move(x, y);
            rt.pointer_down(x, y);
            rt.frame(1.0);
            let runs = [1.0, 2.0, 3.0, 4.0, 5.0].map(|n| {
                let before = VIEWS.get();
                rt.pointer_move(x + dx * n, y + dy * n);
                rt.frame(FRAME);
                VIEWS.get() - before
            });
            assert_eq!(runs, [1; 5], "{grip} on {screen}");
        }
    }
}

/// Two panes' heights come from the press: what lands in mid-drag moves neither.
#[test]
fn a_border_lands_by_the_heights_at_the_press() {
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let with = |n: usize| merged(&[numbered(n), tickets(&["a", "b", "c"], "")]);
    let mut rt = window(with(5), &["notifications", "tickets"], 800.0);
    let panes = ["panel-notifications", "panel-tickets"];
    let [above, below] = panes.map(|pane| height(&rt, pane));
    let (x, y) = centre(&rt, "panel-tickets-border");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_move(x, y - 10.0);
    rt.frame(FRAME);
    rt.update(|s, _| land(s, with(12)));
    rt.frame(FRAME);
    rt.pointer_move(x, y - 30.0);
    rt.pointer_up(x, y - 30.0);
    rt.frame(1.0);
    assert_eq!(
        panes.map(|pane| height(&rt, pane)),
        [above - 30.0, below + 30.0]
    );
}

/// What a drop of ticket `d` just above `b` owes the deck, `landed` having come in mid-drag: the first
/// move sent, then the ticket, whether up, and the moves left.
fn dropped(landed: &[&str]) -> (bool, Option<(String, bool, u32)>) {
    let mut rt = window(tickets(&["a", "b", "c", "d"], ""), &["tickets"], 800.0);
    let (x, y) = centre(&rt, "ticket-d-grip");
    let travel =
        height(&rt, "ticket-d") / 2.0 + centre(&rt, "ticket-d").1 - centre(&rt, "ticket-b").1;
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_move(x, y - travel / 2.0);
    rt.frame(FRAME);
    rt.update(|s, _| land(s, tickets(landed, "")));
    rt.frame(1.0);
    rt.pointer_move(x, y - travel);
    rt.frame(FRAME);
    rt.pointer_up(x, y - travel);
    rt.frame(FRAME);
    let s = &rt.state;
    (
        s.pending.is_sent("ticket-d-move"),
        s.regions.tickets.owed.clone(),
    )
}

/// A ticket lands by the places read at the press (E10), so rows that come above it in mid-drag change
/// nothing, and one that has gone owes nothing.
#[test]
fn a_ticket_lands_by_the_places_at_the_press() {
    let two_up = (true, Some(("d".to_string(), true, 1)));
    assert_eq!(dropped(&["a", "b", "c", "d"]), two_up, "the list unchanged");
    assert_eq!(
        dropped(&["x", "y", "a", "b", "c", "d"]),
        two_up,
        "two rows more"
    );
    assert_eq!(dropped(&["a", "b", "c"]), (false, None), "the ticket gone");
}

/// Presses `name` as `before` drew it, `after` having landed since and no frame drawn yet: the press a
/// handler with old data would get wrong.
fn pressed(
    before: &Value,
    after: &Value,
    pane: &str,
    name: &str,
    set: impl FnOnce(&mut State),
) -> Runtime<State> {
    let mut rt = window(before.clone(), &[pane], 800.0);
    rt.update(|s, _| set(s));
    rt.frame(1.0);
    let (x, y) = centre(&rt, name);
    rt.pointer_move(x, y);
    rt.frame(FRAME);
    rt.update_if(|s, _| {
        land(s, after.clone());
        false
    });
    rt.pointer_down(x, y);
    assert!(found(&rt, name).is_some(), "{name} went before the press");
    rt.pointer_up(x, y);
    rt.frame(FRAME);
    rt
}

/// What a press did to `id`, each thing a pane's control can do.
fn done(s: &State, id: &str) -> Vec<&'static str> {
    let sent = |key: String| s.pending.is_sent(&key);
    let all = [
        ("opened", s.query.id.as_deref() == Some(id)),
        ("chosen", s.query.ticket.as_deref() == Some(id)),
        ("seen", s.prefs.seen.get(id) == Some(&3)),
        ("hidden", s.prefs.hidden_reports.contains(id)),
        ("asked", s.regions.tickets.confirming.as_deref() == Some(id)),
        ("cleared", sent(format!("clear-notice-{id}"))),
        ("moved", sent(format!("ticket-{id}-move"))),
        ("cancelled", sent(format!("ticket-{id}-cancel"))),
        ("switched", sent(format!("ticket-{id}-confirm"))),
    ];
    all.into_iter()
        .filter(|(_, did)| *did)
        .map(|(what, _)| what)
        .collect()
}

/// In every pane, with a row come above and another gone: a press on an item still there acts on it, and
/// one on the item gone does nothing.
#[test]
fn a_press_acts_on_the_item_it_shows() {
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let open = |ids: &[&str]| {
        let one = |id: &str| json!({ "id": id, "title": format!("Open {id}"), "writes": 3 });
        json!({ "notifications": { "open": each(ids, one) } })
    };
    let status = |ids: &[&str]| {
        let chip = |id: &str| json!({ "id": id, "lane": "main", "name": id });
        let row = |id: &str| {
            let to = format!("/thread/{id}");
            json!({ "slice": id, "state": "doing", "href": to, "yours": format!("Yours {id}") })
        };
        json!({ "status": { "tickets": each(ids, chip), "rows": each(ids, row) } })
    };
    let threads = |ids: &[&str]| {
        let one = |id: &str| json!({ "id": id, "title": format!("Thread {id}") });
        json!({ "chat": { "threads": each(ids, one) } })
    };
    let play = |ids: &[&str]| tickets(ids, "play");
    let pending = |ids: &[&str]| tickets(ids, "pending");

    // A pane, its data for a list of ids, a control's name (`#` its item's id, `@` its place) and what
    // it does.
    type Data<'a> = &'a dyn Fn(&[&str]) -> Value;
    let cases: [(&str, Data, &str, &str); 15] = [
        ("notifications", &notices, "Notice #", "opened"),
        ("notifications", &notices, "notice-@-clear", "cleared"),
        ("notifications", &open, "Open #", "opened"),
        ("notifications", &open, "open-@-clear", "seen"),
        ("reports", &reports, "Report #", "opened"),
        ("reports", &reports, "report-#-hide", "hidden"),
        ("status", &status, "status-ticket-@", "chosen"),
        ("status", &status, "Yours #", "opened"),
        ("tickets", &play, "ticket-#-title", "opened"),
        ("tickets", &play, "Plan #", "opened"),
        ("tickets", &play, "ticket-#-up", "moved"),
        ("tickets", &play, "ticket-#-play", "asked"),
        ("tickets", &play, "ticket-#-confirm", "switched"),
        ("tickets", &pending, "ticket-#-cancel", "cancelled"),
        ("chat", &threads, "Thread #", "opened"),
    ];
    for (pane, data, name, does) in cases {
        let (before, after) = (data(&["a", "b", "c"]), data(&["new", "b", "c"]));
        let mut done_by = vec![does];
        // An open thread opened is one seen too (rune-web-parity F68).
        done_by.extend((name == "Open #").then_some("seen"));
        for (id, at, did) in [("b", "1", done_by), ("a", "0", vec![])] {
            let name = name.replace('#', id).replace('@', at);
            let rt = pressed(&before, &after, pane, &name, |s| {
                // Confirm stands in its row once asked for.
                let asked = does == "switched";
                s.regions.tickets.confirming = asked.then(|| id.into());
            });
            assert_eq!(done(&rt.state, id), did, "{pane}: {name}");
        }
    }

    // The chat's Send goes to the chat it is drawn for, or nowhere.
    let other = json!({ "chat": { "id": "itm_other", "messages": [] } });
    for (after, there) in [(chat(3), true), (other, false)] {
        let rt = pressed(&chat(2), &after, "chat", "chat-send", |s| {
            s.regions.chat.draft = TextEdit::new("hello");
        });
        assert_eq!(rt.state.pending.is_sent("chat-send"), there, "Send");
    }
}

/// Wheels the chat's list by `dy` points at a time until `done`.
fn wheel(rt: &mut Runtime<State>, dy: f32, done: impl Fn(&Runtime<State>) -> bool) {
    let (x, y) = centre(rt, "chat-messages");
    for _ in 0..2000 {
        if done(rt) {
            rt.frame(1.0);
            return;
        }
        rt.wheel(x, y, dy);
        rt.frame(FRAME);
    }
    panic!("the wheel never got there");
}

/// `words` is drawn whole inside the list's viewport.
fn in_sight(rt: &Runtime<State>, words: &str) -> bool {
    found(rt, words).is_some_and(|e| e.visible[3] >= e.rect[3] - 0.5)
}

/// A selection from one message to another far off copies every message between, built or not.
#[test]
fn a_selection_copies_the_messages_not_built() {
    let mut rt = window(chat(200), &["chat"], 800.0);
    let (x, y) = centre(&rt, "line 199");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(FRAME);
    wheel(&mut rt, 200.0, |rt| in_sight(rt, "line 20"));
    assert!(found(&rt, "line 100").is_none(), "line 100 is built");
    let (x, y) = centre(&rt, "line 20");
    let shift = |shift| {
        PhysicalInput::Modifiers(Mods {
            shift,
            ..Mods::default()
        })
    };
    rt.physical_input(shift(true));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.physical_input(shift(false));
    rt.frame(FRAME);
    let copied = rt.selected_text().unwrap_or_default();
    for i in 21..199 {
        let line = format!("line {i}");
        assert!(
            copied.lines().any(|l| l == line),
            "{line} is not in {copied:?}"
        );
    }
}

/// A new message shows at once to a reader at the newest, and moves nothing for one reading back; the
/// draft outlives both.
#[test]
fn a_new_message_keeps_the_readers_place_and_draft() {
    let mut rt = window(chat(200), &["chat"], 800.0);
    rt.update(|s, _| s.regions.chat.draft = TextEdit::new("half a word"));
    rt.update(|s, _| land(s, chat(201)));
    rt.frame(1.0);
    assert!(in_sight(&rt, "line 200"), "the newest is followed");

    wheel(&mut rt, 200.0, |rt| in_sight(rt, "line 100"));
    let place = found(&rt, "line 100").expect("line 100").rect;
    rt.update(|s, _| land(s, chat(202)));
    rt.frame(1.0);
    assert_eq!(found(&rt, "line 100").expect("line 100").rect, place);
    assert!(found(&rt, "half a word").is_some(), "the draft is drawn");
}

/// A chat's ages are measured from the start of the minute, so they move on together once a minute.
#[test]
fn a_chats_ages_move_on_by_the_minute() {
    let minute = this_minute();
    let secs = minute
        .duration_since(UNIX_EPOCH)
        .expect("a clock past 1970");
    // A second short of 5 minutes when the minute starts, and past it for the rest of it.
    let stamp = iso_at(secs.as_secs(), 299);
    let said = json!([{ "by": "pilot", "at": stamp, "text": "a word" }]);
    let rt = window(
        json!({ "chat": { "id": "itm_chat", "messages": said } }),
        &["chat"],
        800.0,
    );
    let next = ago(&stamp, minute + Duration::from_secs(60));
    let age = if this_minute() == minute {
        "4 mins ago"
    } else {
        &next
    };
    assert_eq!(next, "5 mins ago");
    assert!(found(&rt, &format!("pilot · {age}")).is_some(), "not {age}");
}

/// A message the pilot writes between the draw and the press was never shown, so × and Mark all seen leave
/// its thread listed.
#[test]
fn a_press_marks_seen_only_what_was_drawn() {
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let open = |writes: u32| json!({ "notifications": { "open": [{ "id": "a", "title": "Open a", "writes": writes }] } });
    for name in ["open-0-clear", "notifications-mark-all"] {
        for (landed, listed) in [(3, false), (4, true)] {
            let rt = pressed(&open(3), &open(landed), "notifications", name, |_| {});
            assert_eq!(rt.state.prefs.seen.get("a"), Some(&3), "{name}: {landed}");
            assert_eq!(found(&rt, "Open a").is_some(), listed, "{name}: {landed}");
        }
    }
}
