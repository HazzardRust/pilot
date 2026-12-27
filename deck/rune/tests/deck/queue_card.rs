//! deck-media S11: a home card closes a user thread, and keeps Teach me last. Drawn through the
//! card's own functions in a bare window, so no deck is started.

use std::cell::RefCell;

use pilot_deck::app::State;
use pilot_deck::regions::media::{Chip, ChipState, Source};
use pilot_deck::regions::queue::{Card, card as drawn_card, card_close};
use pilot_deck::regions::reply::{Drafts, Local, switch};
use rune::{Cx, El, Env, Runtime};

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
    Card {
        id: id.into(),
        closable,
        ..Card::default()
    }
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
            source: Source::Path("shot.png".into()),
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
    let card: Card = serde_json::from_value(serde_json::json!({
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
