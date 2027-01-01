//! deck-media S11: a home card closes a user thread, and keeps Teach me last. Drawn through the
//! card's own functions in a bare window, so no deck is started.

use std::cell::RefCell;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use pilot_deck::app::{self, State};
use pilot_deck::client::{Query, View};
use pilot_deck::regions::media::{Chip, ChipState, Source};
use pilot_deck::regions::queue::{Card, ago, card as drawn_card, card_close};
use pilot_deck::regions::reply::{Drafts, Local, switch};
use pilot_deck::theme;
use rune::runtime::ElementInfo;
use rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use serde_json::{Value, json};

use crate::support::{Scratch, client_for, id_in, item, tool};

thread_local! {
    /// The element the bare window draws: the runtime's view is a plain `fn`, so it cannot capture.
    static DRAWN: RefCell<Option<El>> = const { RefCell::new(None) };
}

fn view(_: &State, _: &mut Cx<State>) -> El {
    DRAWN.with(|el| el.borrow().clone().expect("an element to draw"))
}

fn texts(el: Option<El>) -> Vec<String> {
    DRAWN.with(|slot| *slot.borrow_mut() = Some(el.expect("a Close for this card")));
    let mut rt = Runtime::new(State::default(), view, (800.0, 400.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.elements()
        .into_iter()
        .filter_map(|element| element.text)
        .collect()
}

fn card(id: &str, closable: bool) -> Card {
    let mut card = json!({ "id": id });
    if closable {
        card["close"] = json!({ "label": "Close", "ask": "Close this thread?", "yes": "Confirm" });
    }
    serde_json::from_value(card).expect("a card")
}

/// A user thread's card whose Close was pressed, over what the reply boxes hold.
fn asking(id: &str, drafts: &Drafts) -> Vec<String> {
    let mut asking = card(id, true);
    asking.closing = true;
    asking.unsent = drafts.holds(id);
    texts(card_close(&asking, true))
}

#[test]
fn rune_draws_close_only_when_closable() {
    assert!(card_close(&card("itm_user", true), true).is_some());
    assert!(card_close(&card("itm_question", false), true).is_none());
}

#[test]
fn a_closing_card_asks_before_it_posts() {
    let shown = asking("itm_user", &Drafts::default());
    assert!(shown.iter().any(|t| t == "Close this thread?"), "{shown:?}");
    assert!(shown.iter().any(|t| t == "Confirm"), "{shown:?}");
    assert!(!shown.iter().any(|t| t.contains("unsent")), "{shown:?}");
}

#[test]
fn an_unsent_reply_is_warned_of() {
    // A box left with words in it, kept for its thread as the window keeps it.
    let mut drafts = Drafts::default();
    let mut open = Local::default();
    open.draft.insert("half a reply");
    switch(&mut drafts, &mut open, Some("itm_user"), Some("itm_other"));

    let shown = asking("itm_user", &drafts);
    assert!(
        shown
            .iter()
            .any(|t| t.contains("Your unsent reply will be dropped.")),
        "{shown:?}"
    );
    let shown = asking("itm_other", &drafts);
    assert!(!shown.iter().any(|t| t.contains("unsent")), "{shown:?}");
}

#[test]
fn a_file_not_sent_is_warned_of_and_a_refused_one_is_not() {
    let warned = |state: ChipState| {
        let mut open = Local::default();
        open.chips.push(Chip {
            key: 1,
            item: "itm_user".into(),
            source: Source::Path("shot.png".into()),
            name: "shot.png".into(),
            size: None,
            state,
        });
        let mut drafts = Drafts::default();
        switch(&mut drafts, &mut open, Some("itm_user"), Some("itm_other"));
        let shown = asking("itm_user", &drafts);
        shown.iter().any(|t| t.contains("unsent"))
    };
    assert!(warned(ChipState::Uploading));
    let (said, retry) = ("too big".into(), false);
    assert!(!warned(ChipState::Refused { said, retry }));
}

fn teach_me_card(_: &State, cx: &mut Cx<State>) -> El {
    let card: Card = serde_json::from_value(serde_json::json!({
        "id": "itm_q",
        "options": [
            { "label": "Teach me", "quiet": true, "dashed": true },
            { "label": "4321" },
            { "label": "4322" }
        ]
    }))
    .unwrap();
    drawn_card(&card, cx)
}

#[test]
fn teach_me_is_last_on_a_rune_card() {
    let env = Env::new(true, 1.0);
    let mut rt = Runtime::new(State::default(), teach_me_card, (800.0, 400.0), env);
    rt.frame(0.0);
    let texts = rt.elements().into_iter().filter_map(|el| el.text);
    let options: Vec<String> = texts
        .filter(|t| t == "Teach me" || t.starts_with("432"))
        .collect();
    assert_eq!(options, ["4321", "4322", "Teach me"]);
}

const ID: &str = "itm_0000000000c1";
const TICKET: &str = "itm_0000000000a1";
const ASKED: &str = "itm_0000000000b1";
const RUN: &str = "C:/work/harbour-maps";

/// A card with every field the view can send, each in words found nowhere else on it.
fn full() -> Value {
    json!({
        "id": ID, "title": "Next run: Tide times", "setOff": "Tide times", "accent": "red",
        "state": "the pilot replied", "tone": "waiting", "kind": "Gate 2", "badge": "blocking",
        "at": "2026-11-19T22:48:02.883Z",
        "tab": { "code": "HARBOUR", "href": "/?run=x", "run": RUN },
        "standing": { "id": TICKET, "title": "Offline maps", "words": "paused on itm_9" },
        "owed": ["report owed", "2 of 3 owed"],
        "chainNote": [{ "text": "Typing " }, { "text": "/clear", "code": true }, { "text": " starts it." }],
        "note": "A quiet line.", "excerpt": "The **bold** body.\nIts second line.", "more": "\u{2026}",
        "asked": [[{ "text": "Which clock?", "id": ASKED }, { "text": " (no default)" }], [{ "text": "Skipped: npm ci" }]],
        "options": [
            { "label": "Yes", "recommended": true, "mark": "(recommended)" },
            { "label": "Gone", "locked": true, "sent": true },
            { "label": "Teach me", "quiet": true, "dashed": true }
        ],
        "sentMark": "\u{2014} sent", "reply": "Reply", "dismiss": "Dismiss",
        "close": { "label": "Close", "ask": "Close this thread?", "yes": "Confirm" },
        "done": true, "doneLabel": "Done"
    })
}

/// The home screen over `cards`, drawn once.
fn home(cards: Value) -> Runtime<State> {
    screen("home", json!({ "queue": { "cards": cards } }))
}

fn screen(name: &str, regions: Value) -> Runtime<State> {
    let state = State {
        view: View {
            screen: name.into(),
            seq: 1,
            regions: serde_json::from_value(regions).expect("regions"),
        },
        query: Query {
            screen: name.into(),
            ..Query::default()
        },
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (1280.0, 1000.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn words(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|e| !e.exiting)
        .filter_map(|e| e.text)
        .collect()
}

fn part(rt: &Runtime<State>, part: &str) -> Option<ElementInfo> {
    let key = format!("card-{ID}-{part}");
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key.as_str()))
}

#[track_caller]
fn press(rt: &mut Runtime<State>, name: &str) {
    let at = part(rt, name).unwrap_or_else(|| panic!("no {name}")).rect;
    // Near the left edge: a wrapped line of links opens its first.
    let (x, y) = (at[0] + at[2].min(40.0) / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

#[test]
fn the_card_draws_all_it_is_sent() {
    let shown = words(&home(json!([full()])));
    for word in [
        "the pilot replied",
        "HARBOUR",
        "Gate 2",
        "blocking",
        "Offline maps",
        "paused on itm_9",
        "report owed",
        "2 of 3 owed",
        "Next run: Tide times",
        "Typing /clear starts it.",
        "A quiet line.",
        "bold",
        "Its second line.",
        "\u{2026}",
        "Which clock? (no default)",
        "Skipped: npm ci",
        "Yes",
        "(recommended)",
        "Gone",
        "\u{2014} sent",
        "Teach me",
        "Reply",
        "Dismiss",
        "Close",
        "Done",
    ] {
        assert!(
            shown.iter().any(|text| text.contains(word)),
            "no {word:?} among {shown:?}"
        );
    }
    // The stamp reads as an age in the page's words, never as itself.
    assert!(
        shown.iter().any(|t| t.ends_with(" ago")) && !shown.iter().any(|t| t.contains("2026-11")),
        "{shown:?}"
    );
}

/// The words stand right after the ticket's standing, in the colour of what waits on the user (deck.css `.holds-up`).
#[test]
fn a_card_says_how_many_tickets_it_holds_up() {
    let mut card = full();
    card["standing"]["holdsUp"] = json!("holds up 2 tickets");
    let rt = home(json!([card]));
    let said = part(&rt, "holds-up").expect("what it holds up");
    assert_eq!(said.text.as_deref(), Some("holds up 2 tickets"));
    assert_eq!(said.text_color, Some(theme::tokens(true).state.waiting));
    let shown = words(&rt);
    let at = shown.iter().position(|t| t == "paused on itm_9");
    let at = at.expect("the standing");
    assert_eq!(shown[at + 1..at + 3], ["\u{b7}", "holds up 2 tickets"]);
}

/// What the view leaves out is not drawn: a settled card is its kind line, title and body.
#[test]
fn a_bare_card_draws_no_empty_part() {
    let rt = home(
        json!([{ "id": ID, "title": "Old", "state": "resolved", "tone": "resolved",
        "kind": "question", "settled": true, "accent": "plain" }]),
    );
    let drawn: Vec<String> = rt
        .elements()
        .into_iter()
        .filter(|e| e.parent.is_some())
        .filter_map(|e| e.key)
        .filter_map(|k| k.strip_prefix(&format!("card-{ID}-")).map(str::to_string))
        .collect();
    assert_eq!(drawn, ["title", "state", "kind", "name"]);
    let name = part(&rt, "name").expect("the title");
    assert_eq!(name.text_color, Some(theme::tokens(true).quiet));
}

#[test]
fn an_age_reads_in_the_pages_words() {
    let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_795_262_400); // 2026-11-21T12:00:00Z
    for (at, want) in [
        ("2026-11-21T11:59:01Z", "now"),
        ("2026-11-21T12:30:00Z", "now"),
        ("2026-11-21T11:59:00Z", "1 min ago"),
        ("2026-11-21T11:00:01Z", "59 mins ago"),
        ("2026-11-21T11:00:00Z", "1 hr ago"),
        ("2026-11-20T12:00:01Z", "23 hrs ago"),
        ("2026-11-20T12:00:00Z", "1 day ago"),
        ("2026-11-19T12:00:00Z", "2 days ago"),
        ("2026-10-12T12:00:00Z", "40 days ago"),
        // February, which the calendar counts into the year before.
        ("2026-02-28T12:00:00Z", "266 days ago"),
        ("2025-11-21T12:00:00Z", "1 yr ago"),
        ("yesterday", "yesterday"),
        ("2026-13-45T25:00:00Z", "2026-13-45T25:00:00Z"),
    ] {
        assert_eq!(ago(at, now), want, "{at}");
    }
}

#[test]
fn a_cards_links_open_what_they_name() {
    let thread = |rt: &Runtime<State>| (rt.state.query.screen.clone(), rt.state.query.id.clone());
    for (name, id) in [
        ("name", ID),
        ("ticket", TICKET),
        ("asked-0", ASKED),
        ("reply", ID),
    ] {
        let mut rt = home(json!([full()]));
        press(&mut rt, name);
        assert_eq!(thread(&rt), ("thread".into(), Some(id.into())), "{name}");
    }

    let mut rt = home(json!([full()]));
    press(&mut rt, "run");
    assert_eq!(thread(&rt), ("home".into(), None));
    assert_eq!(rt.state.query.run.as_deref(), Some(RUN));
}

/// Polls and frames the window until `done` holds.
fn until(rt: &mut Runtime<State>, what: &str, done: impl Fn(&Runtime<State>) -> bool) {
    let start = Instant::now();
    while !done(rt) {
        assert!(start.elapsed() < Duration::from_secs(5), "{what}");
        std::thread::sleep(Duration::from_millis(20));
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
        rt.frame(1.0 / 60.0);
    }
}

/// A question on a scratch deck, and its card drawn from `extra`'s fields with the deck to post to.
fn on_deck(deck: &Scratch, extra: Value) -> (String, Runtime<State>, Value) {
    let id = id_in(&tool(
        deck,
        "deck_post",
        json!({ "kind": "question", "title": "Which?", "body": "A or B", "repo": "C:/work/alpha",
            "author": "", "options": ["A", "B"] }),
    ));
    let mut card = extra;
    card["id"] = json!(id);
    let mut rt = home(json!([card]));
    rt.state.pending.deck = Some(Arc::new(client_for(deck)));
    (id, rt, card)
}

/// `press`, on a card whose id a deck minted.
#[track_caller]
fn press_on(rt: &mut Runtime<State>, id: &str, name: &str) {
    let key = format!("card-{id}-{name}");
    let at = find(rt, &key).unwrap_or_else(|| panic!("no {name}")).rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

fn find(rt: &Runtime<State>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
}

/// Dismiss posts the page's own route, whose refusal is the deck's words on the card, live again.
#[test]
fn dismiss_posts_and_a_refusal_is_read_on_the_card() {
    let deck = Scratch::start();
    let (id, mut rt, _) = on_deck(
        &deck,
        json!({ "title": "Which?", "at": "a", "dismiss": "Dismiss", "reply": "Reply", "sentMark": "\u{2014} sent" }),
    );
    let (dismiss, refused) = (format!("card-{id}-dismiss"), format!("card-{id}-refused"));

    press_on(&mut rt, &id, "dismiss");
    assert!(words(&rt).iter().any(|t| t == "\u{2014} sent"));
    assert!(
        !find(&rt, &dismiss).expect("still drawn").focusable,
        "spent"
    );
    assert!(
        find(&rt, &format!("card-{id}-reply"))
            .expect("Reply")
            .focusable,
        "the way in stays live"
    );

    until(&mut rt, "the refusal", |rt| find(rt, &refused).is_some());
    let said = find(&rt, &refused).and_then(|e| e.text).unwrap_or_default();
    assert!(said.contains("a kind the deck already knows"), "{said}");
    assert!(find(&rt, &dismiss).expect("Dismiss").focusable);
}

/// A gate's change of mind: this window's own mark holds the row only until the view that carries the
/// answer comes, and then the view says which buttons are live.
#[test]
fn a_sent_answer_holds_the_row_until_the_view_carries_it() {
    let deck = Scratch::start();
    let row = |a: Value, b: Value| json!([a, b]);
    let (id, mut rt, mut card) = on_deck(
        &deck,
        json!({ "at": "2026-11-19T22:48:02.883Z", "sentMark": "\u{2014} sent",
            "options": row(json!({ "label": "A" }), json!({ "label": "B" })) }),
    );
    let live = |rt: &Runtime<State>, i: usize| {
        find(rt, &format!("card-{id}-opt-{i}"))
            .expect("the option")
            .focusable
    };

    // Two fast presses, the second before the window draws again, send one request.
    let at = find(&rt, &format!("card-{id}-opt-0")).expect("A").rect;
    for _ in 0..2 {
        rt.pointer_move(at[0] + 4.0, at[1] + 4.0);
        rt.pointer_down(at[0] + 4.0, at[1] + 4.0);
        rt.pointer_up(at[0] + 4.0, at[1] + 4.0);
    }
    rt.frame(1.0 / 60.0);
    assert!(!live(&rt, 0) && !live(&rt, 1), "the whole row is spent");
    let sent = format!("reply-card-{id}");
    until(&mut rt, "the answer", |rt| !rt.state.pending.is_sent(&sent));
    assert_eq!(
        item(&deck, &id)["replies"].as_array().map(Vec::len),
        Some(1)
    );
    assert!(!live(&rt, 1), "taken, and the old view still up");

    card["at"] = json!("2026-11-19T22:49:00.000Z");
    card["options"] = row(
        json!({ "label": "A", "locked": true, "sent": true }),
        json!({ "label": "B" }),
    );
    rt.update(|s, _| {
        let queue = json!({ "cards": [card] });
        s.view.regions.insert("queue".into(), queue);
    });
    rt.frame(1.0 / 60.0);
    assert!(!live(&rt, 0) && live(&rt, 1), "the view's word now");
    assert!(words(&rt).iter().any(|t| t == "\u{2014} sent"));

    press_on(&mut rt, &id, "opt-1");
    until(&mut rt, "the second answer", |_| {
        item(&deck, &id)["replies"]
            .as_array()
            .is_some_and(|said| said.len() == 2)
    });
    let said = &item(&deck, &id)["replies"];
    assert_eq!(
        (&said[0]["text"], &said[1]["text"]),
        (&json!("A"), &json!("B"))
    );
}

fn escape(rt: &mut Runtime<State>) {
    rt.key(KeyEvent {
        key: Key::Escape,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
}

/// A hand-off's failure asks in its own sentence, where the row stood; Escape brings the row back.
#[test]
fn a_confirming_answer_asks_in_the_views_words() {
    let mut rt = home(json!([{ "id": ID, "reply": "Reply", "options": [
        { "label": "Handoff failed", "confirm": true, "ask": "Did nobody pick it up?", "yes": "Confirm" }] }]));
    press(&mut rt, "opt-0");
    let shown = words(&rt);
    assert!(
        shown.iter().any(|t| t == "Did nobody pick it up?"),
        "{shown:?}"
    );
    assert!(
        part(&rt, "reply").is_none(),
        "the step stands where the row was"
    );
    escape(&mut rt);
    assert!(part(&rt, "opt-0").is_some() && part(&rt, "reply").is_some());
    assert!(rt.state.regions.queue.sent.is_empty());
}

/// The items screen draws the same card, so its answers ask, and its Close warns, there too.
#[test]
fn a_card_on_the_items_screen_asks_too() {
    let mut card = full();
    card["options"] =
        json!([{ "label": "Sign off", "confirm": true, "ask": "Send it?", "yes": "Confirm" }]);
    let day = json!({ "key": "d", "heading": "Today", "open": true, "cards": [card] });
    let mut rt = screen("items", json!({ "history": { "days": [day], "runs": [] } }));
    press(&mut rt, "opt-0");
    assert!(words(&rt).iter().any(|t| t == "Send it?"));
    escape(&mut rt);
    press(&mut rt, "close");
    assert!(words(&rt).iter().any(|t| t == "Close this thread?"));
}

/// Close asks, and only its Confirm closes the thread.
#[test]
fn a_confirmed_close_closes_the_thread() {
    let deck = Scratch::start();
    let (id, mut rt, _) = on_deck(
        &deck,
        json!({ "close": { "label": "Close", "ask": "Close this thread?", "yes": "Confirm" } }),
    );
    press_on(&mut rt, &id, "close");
    let key = format!("reply-card-{id}");
    assert!(!rt.state.pending.is_sent(&key), "the first press only asks");
    press_on(&mut rt, &id, "close-yes");
    until(&mut rt, "the close", |_| {
        item(&deck, &id)["resolvedAt"].is_string()
    });
}

/// A link in the body is a press of its own; one to a thread opens it here.
#[test]
fn a_link_in_the_body_opens_its_address() {
    let body = format!("[the question](/thread/{ASKED})");
    let mut rt = home(json!([{ "id": ID, "title": "Which?", "excerpt": body }]));
    let at = rt
        .elements()
        .into_iter()
        .find(|e| e.text.as_deref() == Some("the question"))
        .expect("the link's words")
        .rect;
    // Just inside its first letter: the line's box may run on past its words.
    let (x, y) = (at[0] + 4.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.query.screen, "thread");
    assert_eq!(rt.state.query.id.as_deref(), Some(ASKED));
}
