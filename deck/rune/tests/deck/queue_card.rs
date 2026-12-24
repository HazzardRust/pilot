//! deck-media S11: a home card closes a user thread, and keeps Teach me last. Drawn through the
//! card's own functions in a bare window, so no deck is started.

use std::cell::RefCell;

use pilot_deck::app;
use pilot_deck::app::State;
use pilot_deck::client::View;
use pilot_deck::regions::media::{Chip, ChipState};
use pilot_deck::regions::queue::{Card, card as drawn_card, card_close};
use pilot_deck::regions::reply::{Drafts, Local, switch};
use pilot_deck::theme;
use rune::runtime::ElementInfo;
use rune::{Cx, El, Env, Runtime};
use serde_json::{Value, json};

use crate::support::{self, Scratch};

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
    serde_json::from_value(json!({
        "id": id,
        "closable": closable,
        "close": { "label": "Close", "ask": "Close this thread?", "yes": "Confirm" }
    }))
    .unwrap()
}

#[test]
fn rune_draws_close_only_when_closable() {
    let drafts = Drafts::default();
    assert!(card_close(&card("itm_user", true), &drafts, true).is_some());
    assert!(card_close(&card("itm_question", false), &drafts, true).is_none());
}

#[test]
fn a_closing_card_asks_before_it_posts() {
    let drafts = Drafts::default();
    let mut asking = card("itm_user", true);
    asking.closing = true;
    let shown = texts(card_close(&asking, &drafts, true));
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

    let mut asking = card("itm_user", true);
    asking.closing = true;
    let shown = texts(card_close(&asking, &drafts, true));
    assert!(
        shown
            .iter()
            .any(|t| t.contains("Your unsent reply will be dropped.")),
        "{shown:?}"
    );

    let mut other = card("itm_other", true);
    other.closing = true;
    let shown = texts(card_close(&other, &drafts, true));
    assert!(!shown.iter().any(|t| t.contains("unsent")), "{shown:?}");
}

#[test]
fn a_file_not_sent_is_warned_of_and_a_refused_one_is_not() {
    let warned = |state: ChipState| {
        let mut open = Local::default();
        open.chips.push(Chip {
            key: 1,
            item: "itm_user".into(),
            path: "shot.png".into(),
            name: "shot.png".into(),
            size: None,
            state,
        });
        let mut drafts = Drafts::default();
        switch(&mut drafts, &mut open, Some("itm_user"), Some("itm_other"));
        let mut asking = card("itm_user", true);
        asking.closing = true;
        let shown = texts(card_close(&asking, &drafts, true));
        shown.iter().any(|t| t.contains("unsent"))
    };
    assert!(warned(ChipState::Uploading));
    let (said, retry) = ("too big".into(), false);
    assert!(!warned(ChipState::Refused { said, retry }));
}

fn teach_me_card(_: &State, cx: &mut Cx<State>) -> El {
    let card: Card = serde_json::from_value(json!({
        "id": "itm_q",
        "options": [
            { "label": "Teach me" },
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

/// The cards the view sends, by name (`support/cards.mjs`); with a deck, their threads stored in it.
fn sent_cards(deck: Option<&Scratch>) -> Value {
    let mut node = std::process::Command::new("node");
    node.arg(support::manifest_dir().join("tests/deck/support/cards.mjs"));
    if let Some(deck) = deck {
        node.arg(&deck.dir);
    }
    let out = node.output().expect("node is on PATH");
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "cards.mjs: {said}");
    serde_json::from_slice(&out.stdout).expect("the cards as json")
}

fn one_card(_: &State, cx: &mut Cx<State>) -> El {
    let card = ONE.with(|one| one.borrow().clone());
    drawn_card(&card, cx)
}

thread_local! {
    static ONE: RefCell<Card> = RefCell::new(Card::default());
}

/// `card` alone in a bare window, through `regions::queue::card`.
fn alone(card: &Value) -> Vec<ElementInfo> {
    alone_in(card, 900.0)
}

fn alone_in(card: &Value, width: f32) -> Vec<ElementInfo> {
    ONE.with(|one| *one.borrow_mut() = serde_json::from_value(card.clone()).expect("a card"));
    let env = Env::new(true, 1.0);
    let mut rt = Runtime::new(State::default(), one_card, (width, 900.0), env);
    rt.frame(0.0);
    rt.elements()
}

#[test]
fn a_long_ticket_title_wraps_inside_a_narrow_card() {
    let mut card = sent_cards(None)["blocking"].clone();
    let title = "Show the tide times of every harbour on the chart, high water and low";
    card["ticketRef"] = json!(title);
    card["ticket"] = json!(format!("{title} in hand"));
    for element in alone_in(&card, 320.0) {
        let [x, _, w, _] = element.rect;
        // The title's hover tint reaches past its words by design; the words may not.
        let Some(said) = element.text else { continue };
        assert!(x + w <= 320.5, "{said:?} runs to {}", x + w);
    }
}

/// Every word of `value` the page's card shows, by its path: not its ids, addresses and colour names, nor
/// what shows only once a press asks for it (a confirm's question, the sent mark, drawn below).
fn words(at: &str, value: &Value, out: &mut Vec<(String, String)>) {
    const UNDRAWN: [&str; 10] = [
        "id", "href", "accent", "tone", "at", "run", "ticketId", "ask", "yes", "sentMark",
    ];
    match value {
        Value::String(word) => out.push((at.to_string(), word.clone())),
        Value::Array(all) => all.iter().for_each(|each| words(at, each, out)),
        Value::Object(all) => all
            .iter()
            .filter(|(name, _)| !UNDRAWN.contains(&name.as_str()))
            .for_each(|(name, each)| words(&format!("{at}.{name}"), each, out)),
        _ => {}
    }
}

#[test]
fn a_card_draws_every_word_the_view_sends() {
    let cards = sent_cards(None);
    let mut missing = Vec::new();
    for (name, card) in cards.as_object().expect("cards by name") {
        let drawn = alone(card)
            .into_iter()
            .filter_map(|element| element.text)
            .collect::<Vec<_>>()
            .join("\n")
            // What rune-kit pads inline code with, none of it seen.
            .replace(['\u{202f}', '\u{2066}', '\u{2069}'], "");
        let mut sent = Vec::new();
        words(name, card, &mut sent);
        assert!(sent.len() > 4, "{name} says something: {sent:?}");
        for (at, word) in sent {
            // Markdown is drawn without its marks, so it is looked for a line at a time.
            let said = word.replace('`', "");
            missing.extend(
                said.lines()
                    .filter(|line| !drawn.contains(line))
                    .map(|line| format!("{at}: {line}")),
            );
        }
        if card["at"].is_string() {
            assert!(!drawn.contains("2026-12"), "{name}: the time is an age");
        }
    }
    assert!(missing.is_empty(), "not drawn: {missing:#?}");
}

#[test]
fn a_stored_answer_is_marked_and_its_row_takes_no_press() {
    let cards = sent_cards(None);
    let card = &cards["answered"];
    let drawn = alone(card);
    let id = card["id"].as_str().unwrap();
    let find = |part: &str| {
        let key = format!("card-{id}-{part}");
        drawn.iter().find(|e| e.key.as_deref() == Some(&key))
    };
    let mark = find("opt-0-sent").and_then(|e| e.text.as_deref());
    assert_eq!(
        mark,
        card["sentMark"].as_str(),
        "the answer says it was sent"
    );
    assert!(find("opt-1-sent").is_none(), "and only the answer");
    for part in ["opt-0", "opt-1", "opt-2"] {
        assert!(!find(part).unwrap().focusable, "{part} takes no press");
    }
}

#[test]
fn an_excerpt_keeps_its_line_breaks_and_has_no_copy() {
    let drawn = alone(&sent_cards(None)["fenced"]);
    let texts: Vec<String> = drawn.into_iter().filter_map(|e| e.text).collect();
    assert!(!texts.iter().any(|t| t == "Copy"), "{texts:?}");
    assert!(
        texts.iter().any(|t| t.contains("first line\nsecond line")),
        "{texts:?}"
    );
}

#[test]
fn a_settled_or_plain_card_has_the_rules_stripe() {
    let t = theme::tokens(true);
    let mut card = sent_cards(None)["settled"].clone();
    let title = |all: &[ElementInfo]| {
        let title = all.iter().find(|e| e.text.as_deref() == Some("Long gone"));
        title.expect("the title").text_color
    };
    let settled = alone(&card);
    assert!(
        settled.iter().any(|e| e.fill == t.rule),
        "settled: quiet stripe"
    );
    assert_eq!(title(&settled), Some(t.quiet), "a settled title is quiet");
    card["settled"] = json!(false);
    card["accent"] = json!("plain");
    let plain = alone(&card);
    assert!(
        plain.iter().any(|e| e.fill == t.rule),
        "plain: the rule's grey"
    );
    assert_ne!(title(&plain), Some(t.quiet), "an open title is not");
}

/// The home screen over `cards`, posting to `deck`.
fn home(deck: &Scratch, cards: Vec<Value>) -> Runtime<State> {
    let queue = json!({ "cards": cards });
    let mut state = State {
        view: View {
            screen: "home".into(),
            seq: 1,
            regions: [("queue".to_string(), queue)].into_iter().collect(),
        },
        ..State::default()
    };
    state.pending.deck = Some(std::sync::Arc::new(support::client_for(deck)));
    let mut rt = Runtime::new(state, app::view, (1280.0, 1000.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn at(rt: &Runtime<State>, key: &str) -> ElementInfo {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no element {key}"))
}

fn click_at(rt: &mut Runtime<State>, x: f32, y: f32) {
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

fn click(rt: &mut Runtime<State>, key: &str) {
    let [x, y, w, h] = at(rt, key).rect;
    click_at(rt, x + w / 2.0, y + h / 2.0);
}

/// Waits for the press's post to be answered, as the window's own tick does.
fn settle(rt: &mut Runtime<State>) {
    let start = std::time::Instant::now();
    let mut settled = false;
    while !settled {
        assert!(start.elapsed().as_secs() < 5, "the post was never answered");
        std::thread::sleep(std::time::Duration::from_millis(20));
        rt.update(|s, tx| settled = app::poll(s, 0.0, tx));
    }
    rt.frame(1.0 / 60.0);
}

#[test]
fn a_press_in_the_kind_line_goes_where_the_pages_link_goes() {
    let deck = Scratch::start();
    let card = sent_cards(None)["blocking"].clone();
    let id = card["id"].as_str().unwrap().to_string();

    let mut rt = home(&deck, vec![card.clone()]);
    click(&mut rt, &format!("card-{id}-tab"));
    assert_eq!(
        rt.state.query.screen, "home",
        "the tab's name opens its tab"
    );
    assert_eq!(rt.state.query.run.as_deref(), card["tab"]["run"].as_str());

    let mut rt = home(&deck, vec![card.clone()]);
    let [x, y, _, h] = at(&rt, &format!("card-{id}-ticket")).rect;
    click_at(&mut rt, x + 10.0, y + h / 2.0);
    assert_eq!(rt.state.query.screen, "thread");
    assert_eq!(rt.state.query.id.as_deref(), card["ticketId"].as_str());
}

#[test]
fn a_press_on_what_a_gate_waits_on_opens_that_thread() {
    let deck = Scratch::start();
    let card = sent_cards(None)["gate"].clone();
    let mut rt = home(&deck, vec![card.clone()]);
    let key = format!("card-{}-asked-0", card["id"].as_str().unwrap());
    let [x, y, _, _] = at(&rt, &key).rect;
    // "Waits on: " is a few words wide; the first question's title follows it.
    click_at(&mut rt, x + 80.0, y + 8.0);
    assert_eq!(
        rt.state.query.id.as_deref(),
        card["asked"][0][1]["id"].as_str()
    );
}

#[test]
fn dismiss_posts_a_dismiss_and_leaves_reply_live() {
    let deck = Scratch::start();
    let card = sent_cards(Some(&deck))["unknown"].clone();
    let id = card["id"].as_str().unwrap().to_string();
    let mut rt = home(&deck, vec![card]);

    click(&mut rt, &format!("card-{id}-dismiss"));
    let dismiss = at(&rt, &format!("card-{id}-dismiss"));
    assert_eq!(dismiss.fill, theme::tokens(true).state.pilot, "shown sent");
    assert!(!dismiss.focusable, "and spent");
    settle(&mut rt);
    let stored = support::item(&deck, &id);
    assert!(
        stored["resolvedAt"].is_string(),
        "the thread is closed: {stored}"
    );

    click(&mut rt, &format!("card-{id}-reply"));
    assert_eq!(rt.state.query.id.as_deref(), Some(id.as_str()));
}
