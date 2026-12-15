//! deck-media S11: a home card closes a user thread, and keeps Teach me last. Drawn through the
//! card's own functions in a bare window, so no deck is started.

use std::cell::RefCell;

use pilot_deck::app::State;
use pilot_deck::regions::queue::{Card, card_buttons, card_close};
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
fn teach_me_is_last_on_a_rune_card() {
    let card: Card = serde_json::from_value(serde_json::json!({
        "id": "itm_q",
        "options": [
            { "label": "Teach me" },
            { "label": "4321" },
            { "label": "4322" }
        ]
    }))
    .unwrap();
    assert_eq!(card_buttons(&card), ["4321", "4322", "Teach me"]);
}
