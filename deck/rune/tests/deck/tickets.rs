//! rune-deck-ui S15 (spec 2, 3, 6c): the Tickets panel drawn from a view a real scratch deck served (L7). A
//! ticket's arrow moves it one place however fast it is pressed twice; Continue asks Confirm before it posts
//! `Switch`, and a pending switch's Cancel posts `CancelSwitch`; an opened fold is the window's prefs and
//! opens again after a restart.

use crate::support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use pilot_deck::app::{self, State};
use pilot_deck::client::{Client, Query};
use pilot_deck::prefs::Prefs;
use rune::runtime::ElementInfo;
use rune::{Env, Runtime};
use serde_json::{Value, json};
use support::{Scratch, id_in, item, read, secret, tool};

// The native spelling the server returns a repo in (portable-store S1).
const REPO: &str = r"C:\work\alpha";

/// The client and the prefs read their place from the environment, which every test here shares.
use crate::support::ENV;

/// Runs `make` with the deck's address and dir in the environment, as the window's own start reads them.
fn with_deck<T>(deck: &Scratch, make: impl FnOnce() -> T) -> T {
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let port = deck.port.to_string();
    let vars = [
        ("PILOT_DECK_DIR", deck.dir.to_str().expect("a utf-8 dir")),
        ("PILOT_DECK_PORT", port.as_str()),
    ];
    // SAFETY: every test in this binary that touches the environment holds `ENV`.
    unsafe {
        vars.iter()
            .for_each(|(name, value)| std::env::set_var(name, value))
    };
    let made = make();
    support::reset_deck_env();
    made
}

/// An open red ticket, the way the pilot posts one; answers its id.
fn ticket(deck: &Scratch, title: &str) -> String {
    let body = "> fix the thing\n\n1. It is done. *The test shows it.*\n\nThread itm_d2f9ed260436.";
    id_in(&tool(
        deck,
        "deck_post",
        json!({ "kind": "ticket", "title": title, "body": body, "repo": REPO, "author": "" }),
    ))
}

/// A live session on the repository, so a switch waits for its take rather than completing at once.
fn register_run(deck: &Scratch) {
    ureq::post(format!("{}/api/runs", deck.url))
        .header("Authorization", format!("Bearer {}", secret(deck)))
        .send_json(json!({ "repo": REPO, "pid": deck.pid }))
        .expect("the run registers");
}

fn tickets_of(deck: &Scratch) -> Vec<String> {
    read(deck, "/api/items?open=1")["items"]
        .as_array()
        .expect("items")
        .iter()
        .filter(|one| one["kind"] == "ticket" && one["repo"] == REPO)
        .map(|one| one["id"].as_str().expect("an id").to_string())
        .collect()
}

fn newest_text(deck: &Scratch, id: &str) -> Value {
    item(deck, id)["replies"]
        .as_array()
        .and_then(|replies| replies.last())
        .map_or(Value::Null, |reply| reply["text"].clone())
}

fn view_of(deck: &Scratch) -> pilot_deck::client::View {
    let query = Query {
        run: Some(REPO.into()),
        ..Query::default()
    };
    with_deck(deck, Client::from_env)
        .expect("a loopback client")
        .view(&query)
        .expect("the scratch deck's view")
}

/// The window over the repository's tab as it stands now, with `prefs` and the Tickets panel open
/// as the only pane, so the side area's height holds every row (S20, S28), drawn once.
fn drawn(deck: &Scratch, prefs: Prefs) -> Runtime<State> {
    drawn_with(deck, prefs, |_| {})
}

/// `drawn` over the deck's real tickets region after `seed` has set fields on it, so a row can carry what
/// the deck serves only once a run has been through a gate.
fn drawn_with(deck: &Scratch, mut prefs: Prefs, seed: impl FnOnce(&mut Value)) -> Runtime<State> {
    prefs.open_panels.insert("tickets".into());
    let mut view = view_of(deck);
    seed(view.regions.get_mut("tickets").expect("a tickets region"));
    let mut state = State {
        view,
        prefs,
        ..State::default()
    };
    state.pending.deck = with_deck(deck, Client::from_env).ok().map(Arc::new);
    let mut rt = Runtime::new(state, app::view, (1280.0, 4000.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

/// Prefs with the red fold open, as a user who opened it before.
fn red_open() -> Prefs {
    let mut prefs = Prefs::default();
    prefs
        .folds
        .entry(REPO.into())
        .or_default()
        .insert("red".into());
    prefs
}

fn find(rt: &Runtime<State>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key))
}

/// The deck's view now, as the live reader would bring it, drawn until its layout has settled.
fn refresh(deck: &Scratch, rt: &mut Runtime<State>) {
    let view = view_of(deck);
    rt.update(|s, _| s.view = view);
    for _ in 0..2 {
        rt.frame(1.0);
    }
}

/// Runs the window's own poll until a post has been answered.
fn settle(rt: &mut Runtime<State>) {
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut answered = false;
    while !answered {
        assert!(Instant::now() < deadline, "the post never answered");
        std::thread::sleep(Duration::from_millis(20));
        rt.update(|s, tx| answered = app::poll(s, 0.0, tx));
    }
    rt.frame(1.0 / 60.0);
}

fn press(deck: &Scratch, rt: &mut Runtime<State>, key: &str) {
    let at = find(rt, key)
        .unwrap_or_else(|| panic!("no element {key}"))
        .rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    with_deck(deck, || {
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
    });
}

#[test]
fn two_quick_presses_move_once() {
    let deck = Scratch::start();
    let [first, second, third] = ["First", "Second", "Third"].map(|title| ticket(&deck, title));
    let mut rt = drawn(&deck, red_open());

    // The second press lands before any new view: the arrow is the same one, still on the old row.
    press(&deck, &mut rt, &format!("ticket-{third}-up"));
    press(&deck, &mut rt, &format!("ticket-{third}-up"));
    settle(&mut rt);

    assert_eq!(
        tickets_of(&deck),
        [first.clone(), third.clone(), second.clone()],
        "moved one place"
    );

    // A view showing the move lifts the gate: the next press moves it again.
    refresh(&deck, &mut rt);
    press(&deck, &mut rt, &format!("ticket-{third}-up"));
    settle(&mut rt);
    assert_eq!(tickets_of(&deck), [third, first, second]);
}

#[test]
fn a_switch_takes_a_confirm() {
    let deck = Scratch::start();
    ticket(&deck, "In hand");
    let to = ticket(&deck, "Next");
    register_run(&deck);
    let mut rt = drawn(&deck, red_open());
    assert!(
        find(&rt, &format!("ticket-{to}-confirm")).is_none(),
        "no Confirm before play"
    );

    press(&deck, &mut rt, &format!("ticket-{to}-play"));
    assert!(
        find(&rt, &format!("ticket-{to}-confirm")).is_some(),
        "play shows Confirm"
    );
    assert_eq!(
        newest_text(&deck, &to),
        Value::Null,
        "play alone posts nothing"
    );

    press(&deck, &mut rt, &format!("ticket-{to}-confirm"));
    settle(&mut rt);
    assert_eq!(
        newest_text(&deck, &to),
        "Continue this ticket",
        "Confirm posts Switch"
    );

    refresh(&deck, &mut rt);
    press(&deck, &mut rt, &format!("ticket-{to}-cancel"));
    settle(&mut rt);
    assert_eq!(
        newest_text(&deck, &to),
        "switch cancelled",
        "Cancel posts CancelSwitch"
    );
}

/// The user's note: a ticket dragged by its grip, like a playlist, lands where it is dropped, by the
/// arrows' own one-place moves.
#[test]
fn a_dragged_ticket_lands_where_it_is_dropped() {
    let deck = Scratch::start();
    let [first, second, third] = ["First", "Second", "Third"].map(|title| ticket(&deck, title));
    let mut rt = drawn(&deck, red_open());
    let grip = find(&rt, &format!("ticket-{third}-grip"))
        .expect("a grip on the row")
        .rect;
    let row = |id: &str| find(&rt, &format!("ticket-{id}")).expect("a row").rect[1];
    let (x, y) = (grip[0] + grip[2] / 2.0, grip[1] + grip[3] / 2.0);
    let to = y - (row(&third) - row(&first));
    with_deck(&deck, || {
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        for step in 1..=8 {
            rt.pointer_move(x, y + (to - y) * step as f32 / 8.0);
            rt.frame(1.0 / 60.0);
        }
        rt.pointer_up(x, to);
        rt.frame(1.0 / 60.0);
    });
    settle(&mut rt);
    settle(&mut rt);
    assert_eq!(tickets_of(&deck), [third, first, second], "two places up");
}

/// The user's note: a row's state sat at another x by whether its play was there. The red queue's next
/// has no play and no up, the middle both arrows and a play, the last no down: one state column.
#[test]
fn a_rows_state_keeps_its_place_whatever_its_controls() {
    let deck = Scratch::start();
    let ids = ["Next", "Middle", "Last"].map(|title| ticket(&deck, title));
    let rt = drawn(&deck, red_open());
    let play = |id: &str| find(&rt, &format!("ticket-{id}-play")).is_some();
    assert!(!play(&ids[0]) && play(&ids[1]), "both row shapes are drawn");

    let edges: Vec<[f32; 2]> = ids
        .iter()
        .map(|id| {
            let at = find(&rt, &format!("ticket-{id}-state"))
                .unwrap_or_else(|| panic!("no state on {id}"))
                .rect;
            [at[0], at[0] + at[2]]
        })
        .collect();
    assert!(
        edges.iter().all(|edge| *edge == edges[0]),
        "one state column: {edges:?}"
    );
}

/// The user's note: a row showed its title alone. As the HTML deck's row: `next` on the queue's head,
/// the title, the state, and the spec shut under it until pressed.
#[test]
fn a_row_carries_the_pages_lines() {
    let deck = Scratch::start();
    let [head, other] = ["Head", "Other"].map(|title| ticket(&deck, title));
    let mut rt = drawn(&deck, red_open());
    let shows = |rt: &Runtime<State>, id: &str, words: &str| {
        let row = find(rt, &format!("ticket-{id}")).expect("a row").rect;
        rt.elements().into_iter().any(|e| {
            let inside = e.rect[1] >= row[1] && e.rect[1] < row[1] + row[3];
            inside && e.text.as_deref() == Some(words)
        })
    };
    assert!(
        find(&rt, &format!("ticket-{head}-next")).is_some(),
        "next on the head"
    );
    assert!(
        find(&rt, &format!("ticket-{other}-next")).is_none(),
        "and on no other row"
    );
    for words in ["Head", "planning", "spec"] {
        assert!(shows(&rt, &head, words), "the row shows {words}");
    }
    // edge-cases-in-plans A5, S6: a ticket posts unsized, so its row reads "sized at Gate 1", never a count.
    assert!(
        shows(&rt, &head, "sized at Gate 1"),
        "sized at Gate 1 before a plan"
    );
    assert!(!shows(&rt, &head, "1 slice"), "no count before Gate 1");
    assert!(
        !shows(&rt, &head, "fix the thing"),
        "the spec is served shut"
    );

    press(&deck, &mut rt, &format!("ticket-{head}-spec"));
    rt.frame(1.0 / 60.0);
    assert!(
        shows(&rt, &head, "spec") && shows(&rt, &head, "fix the thing"),
        "opened"
    );
}

/// The user's note: Red / Yellow / Green in deck.css's pastels. A queue's heading and its rows' states
/// take the queue's accent (`.ticket-queue > summary`, `.ticket-state[data-state]`), and the row in hand
/// is tinted at 14% of the waiting colour with a 3 px bar (`li.in-hand`), the others not.
#[test]
fn a_queue_wears_its_pastel() {
    let deck = Scratch::start();
    let [head, other] = ["Head", "Other"].map(|title| ticket(&deck, title));
    let rt = drawn(&deck, red_open());
    let tk = pilot_deck::theme::tokens(true);
    let ink = |key: &str| find(&rt, key).and_then(|e| e.text_color);

    assert_eq!(
        ink("tickets-fold-red-label"),
        Some(tk.accent.red),
        "heading"
    );
    assert_eq!(
        ink("tickets-fold-yellow-label"),
        Some(tk.accent.yellow),
        "every heading"
    );
    assert_eq!(
        find(&rt, "tickets-fold-red-label").and_then(|e| e.text),
        Some("RED".into()),
        "in capitals"
    );
    assert_eq!(
        ink(&format!("ticket-{other}-state")),
        Some(tk.accent.red),
        "state"
    );

    let fill = |id: &str| find(&rt, &format!("ticket-{id}")).expect("a row").fill;
    assert_eq!(fill(&head), tk.state.waiting.alpha(0.14), "in hand");
    assert!(
        find(&rt, &format!("ticket-{head}-bar")).is_some_and(|e| e.rect[2] == 3.0),
        "a 3 px bar"
    );
    assert_eq!(fill(&other).a, 0.0, "no other row");
    let text_x = |id: &str| {
        find(&rt, &format!("ticket-{id}-state"))
            .expect("a state")
            .rect[0]
    };
    assert_eq!(text_x(&head), text_x(&other), "the text where it was");
}

/// A shut queue's heading says how many of its rows wait on the user, in the page's words; none says the count alone.
#[test]
fn a_heading_says_how_many_wait_on_the_user() {
    let deck = Scratch::start();
    ticket(&deck, "Head");
    let heading = |waiting: u64| {
        let rt = drawn_with(&deck, Prefs::default(), |tickets| {
            tickets["groups"][0]["waiting"] = json!(waiting);
        });
        find(&rt, "tickets-fold-red-count").and_then(|e| e.text)
    };
    assert_eq!(heading(1), Some("1, 1 WAITING ON YOU".into()));
    assert_eq!(heading(0), Some("1".into()));
}

#[test]
fn folds_are_kept_per_deck() {
    let deck = Scratch::start();
    ticket(&deck, "Only");
    let mut rt = drawn(&deck, Prefs::default());
    assert!(
        find(&rt, "tickets-fold-green-none").is_none(),
        "a fold is served shut"
    );

    press(&deck, &mut rt, "tickets-fold-green");

    assert!(
        find(&rt, "tickets-fold-green-none").is_some(),
        "the fold opens"
    );
    assert!(rt.state.prefs.folds[REPO].contains("green"));
    let restarted = drawn(&deck, Prefs::load(&deck.dir));
    assert!(
        find(&restarted, "tickets-fold-green-none").is_some(),
        "open after a restart"
    );
    assert_eq!(
        Prefs::load(&deck.dir).folds[REPO].len(),
        1,
        "only the fold pressed is kept"
    );
}

/// Spec 3a: the head row of the red queue, seeded with what the deck serves a re-cut ticket with open
/// blocking questions, and a live run.
fn recut_head(tickets: &mut Value) {
    let row = &mut tickets["groups"][0]["rows"][0];
    row["recut"] = json!("scope grew");
    row["live"] = json!(true);
    row["questions"] = json!({ "count": 2, "blocking": 1 });
}

/// Spec 3a: re-cut and blocking are red badges. The stroke itself is not in the element tree: it is read
/// at `badge`; the ink and the corner are.
#[test]
fn recut_and_blocking_are_red_badges() {
    let deck = Scratch::start();
    let id = ticket(&deck, "Head");
    let plain = drawn(&deck, red_open());
    let rt = drawn_with(&deck, red_open(), recut_head);
    let red = pilot_deck::theme::tokens(true).accent.red;

    for part in ["recut", "blocking"] {
        let key = format!("ticket-{id}-{part}");
        assert!(find(&plain, &key).is_none(), "no {part} badge unasked");
        let badge = find(&rt, &key).unwrap_or_else(|| panic!("no {part} badge"));
        assert_eq!(badge.text_color, Some(red), "{part} in red");
        assert_eq!(badge.radius, 0.0, "{part} with the button's corner");
    }
}

/// private-run-files S10: a private plan's version is beside its artefact, as on the page.
#[test]
fn a_private_plan_shows_its_version() {
    let deck = Scratch::start();
    ticket(&deck, "Head");
    let words = |artefact: Value| {
        let rt = drawn_with(&deck, red_open(), |tickets| {
            tickets["groups"][0]["rows"][0]["artefact"] = artefact;
        });
        let shown = rt.elements().into_iter().filter_map(|e| e.text);
        shown
            .filter(|text| text.contains("architecture.md"))
            .collect::<Vec<_>>()
    };
    let private =
        json!({ "name": "plans/x/architecture.md", "gate1": "itm_1", "version": "0123456" });
    assert_eq!(words(private), ["plans/x/architecture.md at 0123456"]);
    let old = json!({ "name": "docs/design/x/architecture.md", "gate1": "itm_1" });
    assert_eq!(words(old), ["docs/design/x/architecture.md"]);
}

/// Spec 3b: a fold holding the row in hand opens itself from empty prefs, and a press leaves it open and
/// writes nothing.
#[test]
fn the_held_fold_opens_itself() {
    let deck = Scratch::start();
    let id = ticket(&deck, "Head");
    let mut rt = drawn_with(&deck, Prefs::default(), |tickets| {
        let mut row = tickets["groups"][0]["rows"][0].take();
        row["mark"] = json!("in-hand");
        tickets["groups"][0]["rows"] = json!([]);
        tickets["groups"][1]["rows"] = json!([row]);
    });
    assert!(find(&rt, &format!("ticket-{id}")).is_some(), "drawn open");

    press(&deck, &mut rt, "tickets-fold-yellow");

    assert!(
        find(&rt, &format!("ticket-{id}")).is_some(),
        "still open after a press"
    );
    assert!(rt.state.prefs.folds.is_empty(), "no fold kept for it");
}

/// Spec 3c: an open queue with no ticket says none, a shut one says nothing.
#[test]
fn an_open_empty_queue_says_none() {
    let deck = Scratch::start();
    ticket(&deck, "Head");
    let mut prefs = red_open();
    prefs
        .folds
        .entry(REPO.into())
        .or_default()
        .insert("green".into());
    let rt = drawn(&deck, prefs);

    let none = find(&rt, "tickets-fold-green-none").expect("none in the open empty fold");
    assert_eq!(none.text.as_deref(), Some("none"));
    assert!(
        find(&rt, "tickets-fold-yellow-none").is_none(),
        "none in no shut fold"
    );
}

/// Spec 3d (A6, a pin): live, state, re-cut and questions share one line, `next` sits above the title.
#[test]
fn a_rows_badges_share_one_line() {
    let deck = Scratch::start();
    let id = ticket(&deck, "Head");
    let rt = drawn_with(&deck, red_open(), |tickets| {
        recut_head(tickets);
        tickets["groups"][0]["rows"][0]["questions"]["blocking"] = json!(0);
    });
    let row = find(&rt, &format!("ticket-{id}")).expect("a row").rect;
    let y_of = |words: &str| {
        rt.elements()
            .into_iter()
            .find(|e| {
                let inside = e.rect[1] >= row[1] && e.rect[1] < row[1] + row[3];
                inside && e.text.as_deref() == Some(words)
            })
            .unwrap_or_else(|| panic!("no {words}"))
            .rect[1]
    };

    let line = y_of("live");
    for words in ["planning", "re-cut", "2 questions"] {
        assert_eq!(y_of(words), line, "{words} on the line");
    }
    assert!(y_of("next") < y_of("Head"), "next above the title");
    assert!(y_of("Head") < line, "the line under the title");
}

/// build-in-layers spec 10: a signed plan's parts are the view's words, drawn as given; an unsigned row has none.
#[test]
fn a_signed_plan_names_its_parts() {
    let deck = Scratch::start();
    let [head, other] = ["Head", "Other"].map(|title| ticket(&deck, title));
    let rt = drawn_with(&deck, red_open(), |tickets| {
        tickets["groups"][0]["rows"][0]["parts"] = json!("2 layers, 1 slice");
    });
    let parts = |id: &str| find(&rt, &format!("ticket-{id}-parts")).and_then(|e| e.text);
    assert_eq!(parts(&head).as_deref(), Some("2 layers, 1 slice"));
    assert_eq!(parts(&other), None);
}

/// self-right spec 9: a ticket built with no signed plan says so in the size's place, and a running
/// self-right is one line above the queues that nothing presses. An older deck sends no such line.
#[test]
fn a_running_fix_and_a_ticket_with_no_plan_are_said() {
    let deck = Scratch::start();
    let [head, other] = ["Head", "Other"].map(|title| ticket(&deck, title));
    let words = "Self-right: fixing gate on ann-pilot";
    let older = drawn_with(&deck, red_open(), |tickets| {
        let tickets = tickets.as_object_mut().expect("the region");
        assert!(tickets.remove("running").is_some(), "the deck sends it");
    });
    let rt = drawn_with(&deck, red_open(), |tickets| {
        tickets["groups"][0]["rows"][0]["size"] = json!("no signed plan");
        tickets["running"] = json!([{ "id": "a1b2c3d4e5f6", "line": words }]);
    });

    let label = |id: &str| {
        find(&rt, &format!("ticket-{id}-size"))
            .expect("the size")
            .text
    };
    assert_eq!(label(&head).as_deref(), Some("no signed plan"));
    assert_eq!(label(&other).as_deref(), Some("sized at Gate 1"));
    let line = find(&rt, "tickets-right-a1b2c3d4e5f6").expect("the line");
    assert_eq!(line.text.as_deref(), Some(words));
    assert_eq!(line.role, "text", "nothing to press");
    let red = find(&rt, "tickets-fold-red").expect("the red queue").rect;
    assert!(line.rect[1] < red[1], "above the queues");

    assert!(
        find(&older, &format!("ticket-{head}")).is_some(),
        "an older deck's row"
    );
}

#[test]
fn a_refused_ticket_press_says_why() {
    let deck = Scratch::start();
    let [_, second] = ["First", "Second"].map(|title| ticket(&deck, title));
    // A second deck, which has no such ticket: it refuses the move in its own words.
    let other = Scratch::start();
    let mut rt = drawn(&deck, red_open());
    let (up, refused) = (
        format!("ticket-{second}-up"),
        format!("ticket-{second}-refused"),
    );
    let ours = rt
        .state
        .pending
        .deck
        .replace(Arc::new(support::client_for(&other)));

    press(&deck, &mut rt, &up);
    settle(&mut rt);

    let why = find(&rt, &refused).expect("the reason is drawn");
    let row = find(&rt, &format!("ticket-{second}")).expect("its row");
    let words = why.text.expect("words");
    assert!(words.contains(&second), "the deck's own words: {words:?}");
    assert!(
        why.path.starts_with(&row.path),
        "under the ticket it is about"
    );

    // The next press the deck takes clears it.
    rt.update(|s, _| s.pending.deck = ours);
    press(&deck, &mut rt, &up);
    settle(&mut rt);
    let left = find(&rt, &refused).filter(|e| !e.exiting);
    assert!(left.is_none(), "still says {left:?}");
}

/// system-reminders spec 5: a waiting reminder is a row below the queues, there with no ticket too, and its press
/// opens its thread. With none, or from an older deck, no heading is drawn.
#[test]
fn a_reminder_is_listed_and_opens_its_thread() {
    let deck = Scratch::start();
    register_run(&deck);
    let none = drawn(&deck, Prefs::default());
    assert!(find(&none, "tickets-none").is_some(), "no ticket");
    assert!(find(&none, "tickets-reminders").is_none(), "no heading");

    let waiting = json!([{ "id": "itm_1", "title": "Check the landings", "when": "on 4 January" }]);
    let alone = drawn_with(&deck, Prefs::default(), |tickets| {
        tickets["reminders"] = waiting.clone();
    });
    assert!(find(&alone, "reminder-itm_1").is_some(), "with no ticket");

    ticket(&deck, "Head");
    let older = drawn_with(&deck, Prefs::default(), |tickets| {
        let tickets = tickets.as_object_mut().expect("the region");
        assert!(tickets.remove("reminders").is_some(), "the deck sends it");
    });
    assert!(find(&older, "tickets-fold-red").is_some(), "an older deck");

    let mut rt = drawn_with(&deck, Prefs::default(), |tickets| {
        tickets["reminders"] = waiting;
    });
    let green = find(&rt, "tickets-fold-green")
        .expect("the last queue")
        .rect;
    let row = find(&rt, "reminder-itm_1").expect("the row");
    assert!(row.rect[1] > green[1], "below the queues");
    let when = find(&rt, "reminder-itm_1-when").and_then(|e| e.text);
    assert_eq!(when.as_deref(), Some("on 4 January"));

    press(&deck, &mut rt, "reminder-itm_1");
    assert_eq!(rt.state.query.id.as_deref(), Some("itm_1"), "its thread");
}
