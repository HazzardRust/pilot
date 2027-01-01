//! rune-deck-ui S9: the reply box's own state, `reply::Local` (spec 3, 5, 6c). A verdict's option takes
//! two presses, a refused reply keeps its words (the ADR 0096 bug), and a taken one empties the box.

use crate::support;

use pilot_deck::act::{Acted, Action};
use pilot_deck::regions::reply::{Local, Opt};
use rune::TextEdit;

const ID: &str = "itm_000000000001";

fn sign_off() -> Opt {
    Opt {
        label: "Sign off".into(),
        confirm: true,
        locked: false,
        recommended: false,
        ask: None,
        offer: None,
        sent: false,
    }
}

fn typed(words: &str) -> Local {
    let mut local = Local::default();
    local.draft = TextEdit::new(words);
    local
}

fn reply(text: &str, choice: Option<&str>) -> Action {
    Action::Reply {
        id: ID.into(),
        text: text.into(),
        choice: choice.map(str::to_string),
        files: Vec::new(),
    }
}

#[test]
fn a_confirm_takes_two_presses() {
    let mut local = typed("all good");

    // The first press asks, and posts nothing.
    assert_eq!(local.press(ID, &sign_off()), None);
    assert_eq!(local.confirming.as_deref(), Some("Sign off"));

    // Escape takes the ask back; the next press asks again.
    assert!(local.escape());
    assert_eq!(local.confirming, None);
    assert_eq!(local.press(ID, &sign_off()), None);

    // Confirm posts, once: a second Confirm while it is out posts nothing.
    assert_eq!(local.confirm(ID), Some(reply("all good", Some("Sign off"))));
    assert_eq!(local.confirming, None);
    assert_eq!(local.sent.as_deref(), Some("Sign off"));
    assert_eq!(local.confirm(ID), None);
    assert_eq!(local.press(ID, &sign_off()), None);
    assert_eq!(local.confirming, None);
}

#[test]
fn a_confirm_asked_on_one_thread_posts_nothing_on_another() {
    let mut local = typed("");
    assert_eq!(local.press(ID, &sign_off()), None);
    // The user moves to another thread with the same option: its Confirm is not the first one's.
    let other = "itm_000000000002";
    assert_eq!(local.confirm(other), None);
    assert_eq!(local.confirming, None);
    assert_eq!(local.press(ID, &sign_off()), None);
    assert_eq!(local.press(other, &sign_off()), None);
    assert_eq!(local.sent, None);
}

#[test]
fn an_option_with_no_confirm_posts_on_one_press() {
    let mut local = typed("");
    let yes = Opt {
        label: "Yes".into(),
        confirm: false,
        locked: false,
        recommended: false,
        ask: None,
        offer: None,
        sent: false,
    };
    assert_eq!(local.press(ID, &yes), Some(reply("", Some("Yes"))));
    assert_eq!(local.confirming, None);
}

#[test]
fn a_locked_option_posts_nothing_and_asks_nothing() {
    let mut local = typed("");
    let signed = Opt {
        locked: true,
        ..sign_off()
    };
    assert_eq!(local.press(ID, &signed), None);
    assert_eq!(local.confirming, None);
    assert_eq!(local.confirm(ID), None);
    assert_eq!(local.sent, None);
}

#[test]
fn close_takes_two_presses_and_posts_a_close() {
    let mut local = typed("a note that is not the close");
    assert_eq!(local.close(ID, true), None);
    assert_eq!(local.confirming.as_deref(), Some("Close"));
    assert_eq!(local.confirm(ID), Some(Action::Close { id: ID.into() }));
    assert_eq!(local.sent.as_deref(), Some("Close"));
    // A close taken is not the box's text taken: the words stay.
    local.acted(Acted::Taken {
        location: format!("/thread/{ID}"),
    });
    assert_eq!(local.draft.text, "a note that is not the close");
}

#[test]
fn an_option_asked_over_a_showing_close_asks_for_itself() {
    let mut local = typed("");
    assert_eq!(local.close(ID, true), None);
    assert_eq!(local.press(ID, &sign_off()), None);
    assert_eq!(local.confirming.as_deref(), Some("Sign off"));
    // The Confirm now posts the option, never the Close it replaced.
    assert_eq!(local.confirm(ID), Some(reply("", Some("Sign off"))));
}

#[test]
fn an_option_locked_after_its_ask_posts_nothing() {
    let mut local = typed("");
    assert_eq!(local.press(ID, &sign_off()), None);
    let signed = Opt {
        locked: true,
        ..sign_off()
    };
    assert_eq!(local.press(ID, &signed), None);
    assert_eq!(local.sent, None);
}

#[test]
fn a_taken_reply_keeps_what_was_typed_after_it() {
    let mut local = typed("done");
    assert!(local.send(ID).is_some());
    local.draft = TextEdit::new("done, and one more thing");
    local.acted(Acted::Taken {
        location: format!("/thread/{ID}"),
    });
    assert_eq!(local.draft.text, "done, and one more thing");
}

#[test]
fn an_empty_box_sends_nothing() {
    let mut local = typed("   ");
    assert_eq!(local.send(ID), None);
    assert_eq!(local.sent, None);
}

#[test]
fn a_refused_reply_keeps_its_words() {
    let mut local = typed("half a thought, typed with care");
    assert_eq!(
        local.send(ID),
        Some(reply("half a thought, typed with care", None))
    );
    local.acted(Acted::Refused {
        reason: "Sign off needs the deck's own page.".into(),
    });
    assert_eq!(local.draft.text, "half a thought, typed with care");
    assert_eq!(
        local.refused.as_deref(),
        Some("Sign off needs the deck's own page.")
    );
    // Out of flight again: the user can press once more.
    assert_eq!(local.sent, None);
}

#[test]
fn a_sent_reply_empties_the_box() {
    let mut local = typed("done");
    local.refused = Some("an earlier refusal".into());
    assert!(local.send(ID).is_some());
    local.acted(Acted::Taken {
        location: format!("/thread/{ID}"),
    });
    assert_eq!(local.draft.text, "");
    assert_eq!(local.refused, None);
    assert_eq!(local.sent, None);
}

/// reply-markdown spec 3: the preview styles by decoration only, so what is sent is the typed
/// text byte for byte, after the caret has moved and the lines have re-rendered.
#[test]
fn the_sent_text_is_the_typed_text() {
    let typed_text = "**a**\n# b";
    let mut local = typed(typed_text);
    local.draft.focused = true;
    local.draft.set_caret(typed_text.len());
    pilot_deck::preview::spans(&local.draft, false);
    local.draft.set_caret(0);
    pilot_deck::preview::spans(&local.draft, false);
    assert_eq!(local.send(ID), Some(reply(typed_text, None)));
}

/// reply-markdown spec 4: a link in the draft renders as the thread draws one, and a press on it
/// only moves the caret: no opener, no post.
#[test]
fn a_link_renders_as_a_link_and_is_never_followed() {
    // 0 `[`, 1 `t`, 2..16 `](https://e.x)`, 16 `\n`, 17 `x`.
    let draft = "[t](https://e.x)\nx";
    let mut caret_below = TextEdit::new(draft);
    caret_below.focused = true;
    caret_below.set_caret(17);
    let spans = pilot_deck::preview::spans(&caret_below, true);
    let kit = rune_kit::Kit::neutral(true);
    let (accent, underline) = (kit.c.text_accent, kit.alpha(kit.c.text_accent, 0.4));
    let quiet = pilot_deck::theme::tokens(true).quiet;
    let over = |at: std::ops::Range<u32>| {
        spans
            .iter()
            .find(|s| s.start == at.start && s.end == at.end)
    };
    assert!(
        over(1..2).is_some_and(|s| s.color == Some(accent) && s.underline == Some(underline)),
        "t in the link colour, underlined: {spans:?}"
    );
    for marker in [0..1, 2..16] {
        assert!(
            over(marker.clone()).is_some_and(|s| s.color == Some(quiet)),
            "quiet {marker:?}: {spans:?}"
        );
    }

    let mut rt = box_drawn(typed(draft));
    let field = at(&rt, "reply-text");
    let (x, y) = (
        field.rect[0] + pilot_deck::theme::space::pad + 5.0,
        field.rect[1] + pilot_deck::theme::space::pad + 6.0,
    );
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    rt.update(|s, _| {
        let reply = &s.regions.reply;
        assert!(
            (1..=2).contains(&reply.draft.focus),
            "the press landed on t: caret at {}",
            reply.draft.focus
        );
        assert_eq!(reply.draft.text, draft, "the draft is unchanged");
        assert!(!s.pending.is_sent("reply-press"), "nothing posted");
        assert_eq!(reply.sent, None);
        assert_eq!(reply.confirming, None);
    });
}

#[test]
fn the_recommended_option_draws_the_pages_quiet_mark() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::View;

    let option = |label: &str, recommended: bool| serde_json::json!({ "label": label, "confirm": false, "locked": false, "recommended": recommended });
    let reply = serde_json::json!({ "mode": "reply", "id": ID, "options": [option("Yes", false), option("No", true)] });
    let state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [("reply".to_string(), reply)].into_iter().collect(),
        },
        query: pilot_deck::client::Query {
            screen: "thread".into(),
            ..Default::default()
        },
        ..State::default()
    };
    let mut rt = rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
    rt.frame(0.0);

    let marks: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|element| element.text.as_deref() == Some("(recommended)"))
        .collect();
    assert_eq!(marks.len(), 1, "one mark, on the recommended option");
    assert_eq!(marks[0].key.as_deref(), Some("option-1-recommended"));
    assert_eq!(
        marks[0].text_color,
        Some(pilot_deck::theme::tokens(true).quiet)
    );
}

/// A thread drawn with a next arrow to `next`, as `deck/view/thread.mjs` shapes the region.
fn thread_with_next(next: &str) -> serde_json::Value {
    serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "", "state": "", "tone": "", "kind": "question", "at": "", "owner": "" },
        "nav": { "next": { "id": next } },
        "body": "",
    })
}

#[test]
fn moving_to_another_thread_gives_it_a_box_of_its_own() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::{Query, View};

    let other = "itm_000000000002";
    let mut state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [
                ("thread".to_string(), thread_with_next(other)),
                (
                    "reply".to_string(),
                    serde_json::json!({ "mode": "reply", "id": ID, "options": [] }),
                ),
            ]
            .into_iter()
            .collect(),
        },
        query: Query {
            screen: "thread".into(),
            id: Some(ID.into()),
            ..Query::default()
        },
        ..State::default()
    };
    // Words for this thread, an ask showing on it, a refusal and a press out.
    state.regions.reply = typed("for the first thread only");
    assert_eq!(state.regions.reply.press(ID, &sign_off()), None);
    state.regions.reply.refused = Some("an earlier refusal".into());
    state.regions.reply.sent = Some("Reply".into());
    let mut rt = rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
    rt.frame(0.0);

    let next = rt
        .elements()
        .into_iter()
        .find(|element| element.text.as_deref() == Some("›"))
        .expect("the next arrow is drawn");
    let (x, y) = (
        next.rect[0] + next.rect[2] / 2.0,
        next.rect[1] + next.rect[3] / 2.0,
    );
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);

    // Until the next thread's view arrives no box is drawn, so nothing is typed into the first's.
    assert!(
        !rt.elements()
            .iter()
            .any(|element| !element.exiting && element.key.as_deref() == Some("reply-text"))
    );
    rt.update(|s, _| {
        assert_eq!(
            s.query.id.as_deref(),
            Some(other),
            "the arrow moved the thread"
        );
        let reply = &mut s.regions.reply;
        assert_eq!(reply.draft.text, "", "the first thread's words stay behind");
        assert_eq!(reply.confirming, None);
        assert_eq!(reply.refused, None);
        assert_eq!(reply.sent, None);
        // Its Confirm, pressed now, posts nothing on the new thread.
        assert_eq!(reply.confirm(other), None);
    });
}

/// Presses the first element `matches` picks, at its centre, and draws the next frame.
fn click(
    rt: &mut rune::Runtime<pilot_deck::app::State>,
    matches: impl Fn(&rune::runtime::ElementInfo) -> bool,
) {
    let at = rt
        .elements()
        .into_iter()
        .find(|element| matches(element))
        .expect("drawn")
        .rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

#[test]
fn a_press_on_a_view_not_yet_refreshed_posts_to_the_thread_it_shows() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::{Query, View};

    let deck = support::Scratch::start();
    let (shown, next) = (
        support::question(&deck, "C:/work/alpha"),
        support::question(&deck, "C:/work/alpha"),
    );
    let option = serde_json::json!({ "label": "A", "confirm": false, "locked": false, "recommended": false });
    let reply = serde_json::json!({ "mode": "reply", "id": shown, "options": [option] });
    let state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [("reply".to_string(), reply)].into_iter().collect(),
        },
        // The query has moved on to the next thread, and a view read for the first one has landed
        // after it (a refetch already under way when the arrow was pressed).
        query: Query {
            screen: "thread".into(),
            id: Some(next.clone()),
            ..Query::default()
        },
        ..State::default()
    };
    let mut rt = rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
    rt.frame(0.0);
    let held = support::ENV
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // SAFETY: every test that touches the environment holds `support::ENV`.
    unsafe {
        std::env::set_var("PILOT_DECK_DIR", &deck.dir);
        std::env::set_var("PILOT_DECK_PORT", deck.port.to_string());
    }
    click(&mut rt, |element| {
        element.key.as_deref() == Some("option-0")
    });
    let start = std::time::Instant::now();
    let replies = |id: &str| {
        support::item(&deck, id)["replies"]
            .as_array()
            .map_or(0, Vec::len)
    };
    while replies(&shown) + replies(&next) == 0
        && start.elapsed() < std::time::Duration::from_secs(3)
    {
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    support::reset_deck_env();
    drop(held);

    assert_eq!(
        (replies(&shown), replies(&next)),
        (1, 0),
        "the press posts to the thread drawn, not the one moved to"
    );
}

// rune-polish S5: a half-typed reply is kept per thread for the session (spec 14, A10, A11).

/// A thread id of its own for each `n`.
fn thread(n: usize) -> String {
    format!("itm_{n:012x}")
}

#[test]
fn a_draft_survives_leaving_and_closing() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::{Query, View};
    use pilot_deck::regions::reply::{Drafts, switch};

    let (a, b) = (thread(0xa), thread(0xb));
    let mut drafts = Drafts::default();
    let mut local = typed("half a thought");
    // Open B: B's box is its own and empty; back to A: A's words.
    switch(&mut drafts, &mut local, Some(&a), Some(&b));
    assert_eq!(local.draft.text, "", "B starts empty");
    local.draft = TextEdit::new("for B");
    switch(&mut drafts, &mut local, Some(&b), Some(&a));
    assert_eq!(local.draft.text, "half a thought");
    switch(&mut drafts, &mut local, Some(&a), Some(&b));
    assert_eq!(local.draft.text, "for B");
    switch(&mut drafts, &mut local, Some(&b), Some(&a));

    // A closes: its kept words are drawn under Reopen, read-only; Reopen's view brings back the box
    // holding them.
    let closed = |mode: &str, local: Local| {
        let reply = serde_json::json!({ "mode": mode, "id": a, "options": [] });
        let mut state = State {
            view: View {
                screen: "thread".into(),
                seq: 1,
                regions: [("reply".to_string(), reply)].into_iter().collect(),
            },
            query: Query {
                screen: "thread".into(),
                id: Some(a.clone()),
                ..Query::default()
            },
            ..State::default()
        };
        state.regions.reply = local;
        let mut rt =
            rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
        rt.frame(1.0);
        rt
    };
    let mut rt = closed("reopen", local);
    let reopen = at(&rt, "reopen").rect;
    let kept = at(&rt, "reply-kept");
    assert_eq!(kept.text.as_deref(), Some("half a thought"));
    assert!(!kept.focusable, "the kept draft is read-only");
    assert!(kept.rect[1] >= reopen[1] + reopen[3], "drawn under Reopen");
    let local = std::mem::take(&mut rt.state.regions.reply);
    let rt = closed("reply", local);
    assert_eq!(
        at(&rt, "reply-text").text.as_deref(),
        Some("half a thought")
    );

    // A sent reply the deck took leaves A empty, even when its answer lands while B is open.
    let mut local = typed("sent");
    assert!(local.send(&a).is_some());
    switch(&mut drafts, &mut local, Some(&a), Some(&b));
    let out = drafts.out().expect("A's press is out");
    out.acted(Acted::Taken {
        location: format!("/thread/{a}"),
    });
    assert_eq!(drafts.out().map(|l| l.draft.text.clone()), None, "settled");
    switch(&mut drafts, &mut local, Some(&b), Some(&a));
    assert_eq!(local.draft.text, "");
    assert_eq!(local.sent, None, "A takes a press again");
}

/// spec 14: a press still out when its thread is left is answered on that thread's kept box by the
/// window's poll, and the box now open is left alone.
#[test]
fn a_left_threads_answer_lands_on_its_own_box() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::{Client, Query};
    use std::time::{Duration, Instant};

    let (a, b) = (thread(0xa), thread(0xb));
    let on = |id: &str| Query {
        screen: "thread".into(),
        id: Some(id.to_string()),
        ..Query::default()
    };
    // A deck that is not there: the post fails, and that failure is the answer the poll routes.
    let gone = std::net::TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .expect("a free port")
        .port()
        .to_string();
    let dir = std::env::temp_dir();
    let deck = {
        let _held = support::ENV
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let vars = [
            ("PILOT_DECK_PORT", gone.as_str()),
            ("PILOT_DECK_DIR", dir.to_str().expect("a utf-8 dir")),
        ];
        // SAFETY: every test in this binary that touches the environment holds `ENV`.
        unsafe { vars.iter().for_each(|(k, v)| std::env::set_var(k, v)) };
        let deck = Client::from_env();
        support::reset_deck_env();
        deck.expect("a client for the gone deck")
    };
    let mut state = State {
        query: on(&a),
        ..State::default()
    };
    state.pending.deck = Some(std::sync::Arc::new(deck));
    state.regions.reply = typed("sent from A");
    let mut rt = rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
    rt.update(|s, _| {
        let action = s.regions.reply.send(&a).expect("A's reply to post");
        // The reply box's own press key (`reply::SEND`).
        assert!(pilot_deck::act::send(&mut s.pending, "reply-press", action));
        app::go(s, on(&b));
    });
    assert_eq!(
        rt.state.regions.reply.sent, None,
        "B's box has no press out"
    );

    let deadline = Instant::now() + Duration::from_secs(20);
    let mut answered = false;
    while !answered {
        assert!(Instant::now() < deadline, "the post never answered");
        std::thread::sleep(Duration::from_millis(20));
        rt.update(|s, tx| answered = app::poll(s, 0.0, tx));
    }
    assert_eq!(
        rt.state.regions.reply.refused, None,
        "B's box took A's answer"
    );
    rt.update(|s, _| app::go(s, on(&a)));
    let back = &rt.state.regions.reply;
    assert_eq!(back.sent, None, "A's press is settled");
    assert!(back.refused.is_some(), "A shows its post's failure");
    assert_eq!(
        back.draft.text, "sent from A",
        "a failed post keeps A's words"
    );
}

#[test]
fn the_oldest_draft_goes_first() {
    use pilot_deck::regions::reply::{Drafts, switch};

    let mut drafts = Drafts::default();
    let mut keep = |n: usize| {
        let mut local = typed(&format!("draft {n}"));
        switch(&mut drafts, &mut local, Some(&thread(n)), None);
    };
    for n in 0..20 {
        keep(n);
    }
    // Thread 0 visited again: now the most recently touched, so the 21st drops thread 1.
    let mut local = Local::default();
    switch(&mut drafts, &mut local, None, Some(&thread(0)));
    switch(&mut drafts, &mut local, Some(&thread(0)), None);
    let mut keep = |n: usize| {
        let mut local = typed(&format!("draft {n}"));
        switch(&mut drafts, &mut local, Some(&thread(n)), None);
    };
    keep(20);
    let mut kept = Vec::new();
    for n in 0..21 {
        let mut local = Local::default();
        switch(&mut drafts, &mut local, None, Some(&thread(n)));
        if !local.draft.text.is_empty() {
            assert_eq!(local.draft.text, format!("draft {n}"));
            kept.push(n);
        }
    }
    let newest: Vec<usize> = std::iter::once(0).chain(2..21).collect();
    assert_eq!(kept, newest, "the 20 most recently touched");
}

/// A reply box drawn with two options, Close and Dismiss, in the dark window.
fn box_drawn(local: Local) -> rune::Runtime<pilot_deck::app::State> {
    box_with(local, &["Yes", "No"], true)
}

/// A reply box with `labels` for options and Close, Dismiss on `dismiss`, in the dark window.
fn box_with(local: Local, labels: &[&str], dismiss: bool) -> rune::Runtime<pilot_deck::app::State> {
    box_of(local, labels, dismiss, false)
}

/// `box_with`, its options `locked` as an answered thread's are.
fn box_of(
    local: Local,
    labels: &[&str],
    dismiss: bool,
    locked: bool,
) -> rune::Runtime<pilot_deck::app::State> {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::View;

    let option = |label: &str| serde_json::json!({ "label": label, "confirm": false, "locked": locked, "recommended": false });
    let options: Vec<_> = labels.iter().map(|label| option(label)).collect();
    let reply = serde_json::json!({
        "mode": "reply", "id": ID, "options": options,
        "close": { "confirm": true, "ask": "Close it? The pilot goes on." }, "dismiss": dismiss,
    });
    let mut state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [("reply".to_string(), reply)].into_iter().collect(),
        },
        query: pilot_deck::client::Query {
            screen: "thread".into(),
            ..Default::default()
        },
        ..State::default()
    };
    state.regions.reply = local;
    let mut rt = rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
    rt.frame(1.0);
    rt
}

fn at(rt: &rune::Runtime<pilot_deck::app::State>, key: &str) -> rune::runtime::ElementInfo {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no {key} drawn"))
}

/// The light window draws the draft in the page's ink, black on light (deck.css), never Rune's white.
#[test]
fn the_light_window_draws_the_draft_in_its_ink() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::View;

    let reply = serde_json::json!({ "mode": "reply", "id": ID, "options": [] });
    let mut state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [("reply".to_string(), reply)].into_iter().collect(),
        },
        query: pilot_deck::client::Query {
            screen: "thread".into(),
            ..Default::default()
        },
        ..State::default()
    };
    state.regions.reply = typed("words");
    let mut rt = rune::Runtime::new(
        state,
        app::view,
        (1280.0, 800.0),
        rune::Env::new(false, 1.0),
    );
    rt.frame(1.0);
    assert_eq!(at(&rt, "reply-text").text_color, Some(rune::Color::BLACK));
}

/// rune-web-parity spec 3: under the input, the page's rows at the box's left edge: the options, then Send with
/// Close beside it, then Dismiss, every button in one dress.
#[test]
fn reply_layout() {
    let rt = box_drawn(Local::default());
    let input = at(&rt, "reply-text");
    assert_eq!(input.radius, pilot_deck::theme::radius::button);

    let rows = ["reply-text", "option-0", "send", "dismiss", "table"].map(|key| at(&rt, key).rect);
    for pair in rows.windows(2) {
        assert!(
            pair[0][1] + pair[0][3] <= pair[1][1],
            "one row under the other: {rows:?}"
        );
        assert!(
            (pair[0][0] - pair[1][0]).abs() < 1.5,
            "one left edge: {rows:?}"
        );
    }
    let (send, close) = (at(&rt, "send"), at(&rt, "close"));
    assert_eq!(send.rect[1], close.rect[1], "Close is on Send's row");
    assert!(send.rect[0] + send.rect[2] < close.rect[0], "to its right");
    for key in ["close", "dismiss", "option-0", "option-1"] {
        let e = at(&rt, key);
        assert_eq!(
            (e.fill, e.text_color),
            (send.fill, send.text_color),
            "{key} is dressed as Send"
        );
    }
}

/// The user's note: an answered thread's options are drawn as Close is, not greyed; they still take
/// no press (`a_locked_option_posts_nothing_and_asks_nothing`).
#[test]
fn a_locked_option_is_drawn_as_close() {
    let rt = box_of(Local::default(), &["Yes", "No"], true, true);
    let close = at(&rt, "close");
    for key in ["option-0", "option-1", "dismiss"] {
        let e = at(&rt, key);
        assert_eq!(e.opacity, close.opacity, "{key} is dimmed");
        assert_eq!(
            e.text_color, close.text_color,
            "{key} is not inked as Close"
        );
    }
}

/// Tab from the box goes through the rows as drawn, the first option first, as on the page.
#[test]
fn tab_from_the_box_reaches_the_first_option() {
    let mut rt = box_drawn(Local::default());
    let field = at(&rt, "reply-text");
    let (x, y) = (field.rect[0] + 4.0, field.rect[1] + field.rect[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    rt.key(rune::KeyEvent {
        key: rune::Key::Tab,
        mods: rune::Mods::default(),
    });
    rt.frame(1.0 / 60.0);
    let focused = rt
        .elements()
        .into_iter()
        .find(|e| e.focused)
        .and_then(|e| e.key);
    assert_eq!(focused.as_deref(), Some("option-0"));
}

/// The page's confirm: the sentence, Confirm and the way back take the row that asked, in the words the view sent.
#[test]
fn inline_confirm() {
    let draw = |confirming: bool| {
        let mut local = Local::default();
        if confirming {
            assert_eq!(local.close(ID, true), None);
        }
        box_drawn(local)
    };
    let mut rt = draw(true);
    let has = |rt: &rune::Runtime<pilot_deck::app::State>, key: &str| {
        rt.elements()
            .iter()
            .any(|e| e.key.as_deref() == Some(key) && !e.exiting)
    };
    assert!(
        !has(&rt, "send") && !has(&rt, "close"),
        "the row gives way to its question"
    );
    assert!(has(&rt, "option-0"), "the options stay");
    assert_eq!(shown(&rt, "Close it? The pilot goes on."), 1);
    let (yes, was) = (at(&rt, "close-confirm").rect, at(&draw(false), "send").rect);
    assert!(
        (yes[1] - was[1]).abs() < 8.0,
        "on the row Send was on: {yes:?} {was:?}"
    );

    let (x, y) = rt.find("close-confirm-cancel").expect("the way back");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0);
    assert!(has(&rt, "send") && has(&rt, "close") && !has(&rt, "close-confirm"));
}

/// The user, 2026-11-21: the reply box "start with more lines, like 5, rather than just the
/// singular line", and "when i type an extremely long word it forgets to wrap".
#[test]
fn the_box_starts_five_lines_tall_and_wraps_a_long_word() {
    use pilot_deck::theme::{space, type_};
    let line = if type_::BODY.line_height > 0.0 {
        type_::BODY.line_height
    } else {
        1.25 * type_::BODY.size
    };
    let five = 5.0 * line + 2.0 * space::pad;
    let empty = at(&box_drawn(Local::default()), "reply-text").rect;
    assert!(
        (empty[3] - five).abs() < 1.0,
        "the empty box is {} tall, not five lines ({five})",
        empty[3]
    );

    let word = "a".repeat(1200);
    let long = at(&box_drawn(typed(&word)), "reply-text").rect;
    assert!(
        long[2] <= empty[2] + 0.5,
        "the word widened the box to {}, past {}",
        long[2],
        empty[2]
    );
    assert!(
        long[3] > five + line,
        "the word did not wrap: the box is {} tall",
        long[3]
    );
}

/// The walkthrough of 2026-11-21: the thread's kind line is the page's, its parts a middle dot
/// apart, and `‹ code ›` sits on the centre of the line.
#[test]
fn the_kind_line_is_dotted_and_the_pager_centred() {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::View;

    let thread = serde_json::json!({
        "title": "A thread", "body": "Words.",
        "kindLine": { "accent": "blue", "state": "not picked up yet", "tone": "waiting",
            "kind": "question", "at": "2026-11-20T11:20:00Z", "owner": "pilot" },
        "nav": { "prev": { "id": "itm_a" }, "code": "D1", "next": { "id": "itm_b" }, "position": "1/4" },
    });
    let state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [("thread".to_string(), thread)].into_iter().collect(),
        },
        query: pilot_deck::client::Query {
            screen: "thread".into(),
            ..Default::default()
        },
        ..State::default()
    };
    // Longer than its half, the line wraps and the pager keeps the centre, as the page's does.
    let mut rt = rune::Runtime::new(state, app::view, (1280.0, 800.0), rune::Env::new(true, 1.0));
    for t in [0.0, 1.0, 2.0] {
        rt.frame(t);
    }

    let kind = at(&rt, "kind");
    let all = rt.elements();
    let dots = all
        .iter()
        .filter(|e| e.text.as_deref() == Some("·"))
        .filter(|e| e.parent.is_some_and(|p| all[p].path == kind.path))
        .count();
    assert_eq!(dots, 3, "state · kind · time · owner");

    let (nav, line) = (at(&rt, "nav"), at(&rt, "thread-head"));
    let middle = |r: [f32; 4]| r[0] + r[2] / 2.0;
    assert!(
        (middle(nav.rect) - middle(line.rect)).abs() < 1.0,
        "the pager at {} is not on the line's centre {}",
        middle(nav.rect),
        middle(line.rect)
    );
}

/// A thread with `you` messages saying `said`, each, as `deck/view/thread.mjs` shapes the region.
fn thread_saying(said: &[&str]) -> serde_json::Value {
    let messages: Vec<_> = said
        .iter()
        .map(|text| serde_json::json!({ "by": "you", "at": "2026-11-30T10:00:00Z", "text": text }))
        .collect();
    serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "", "state": "", "tone": "", "kind": "question", "at": "", "owner": "" },
        "nav": {},
        "body": "",
        "messages": messages,
    })
}

/// A thread with one earlier `you` message and its box holding `words`, Reply pressed against a deck
/// that takes the post and never answers (`holding`), and the frame after the press drawn.
fn replied(
    words: &str,
    deck: &support::Scratch,
    holding: &std::net::TcpListener,
) -> rune::Runtime<pilot_deck::app::State> {
    let mut rt = holding_box(typed(words), deck, holding);
    click(&mut rt, |element| element.key.as_deref() == Some("send"));
    rt
}

/// `replied`'s window before any press: the box holds `local`, the deck takes a post and never answers.
fn holding_box(
    local: Local,
    deck: &support::Scratch,
    holding: &std::net::TcpListener,
) -> rune::Runtime<pilot_deck::app::State> {
    use pilot_deck::app::{self, State};
    use pilot_deck::client::View;

    let reply = serde_json::json!({ "mode": "reply", "id": ID, "options": [] });
    let mut state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [
                ("thread".to_string(), thread_saying(&["earlier"])),
                ("reply".to_string(), reply),
            ]
            .into_iter()
            .collect(),
        },
        query: pilot_deck::client::Query {
            screen: "thread".into(),
            ..Default::default()
        },
        ..State::default()
    };
    let port = holding.local_addr().expect("an address").port();
    state.pending.deck = Some(std::sync::Arc::new(support::client_on(deck, port)));
    state.regions.reply = local;
    let mut rt = rune::Runtime::new(
        state,
        app::view,
        (1280.0, 2000.0),
        rune::Env::new(true, 1.0),
    );
    rt.frame(1.0);
    rt
}

/// `holding_box`'s window on a walkthrough whose view lists `pictures`, or an older deck's that lists none.
fn walkthrough(
    pictures: serde_json::Value,
    deck: &support::Scratch,
    holding: &std::net::TcpListener,
) -> rune::Runtime<pilot_deck::app::State> {
    let mut rt = holding_box(typed("half a note"), deck, holding);
    let mut reply = serde_json::json!({ "mode": "reply", "id": ID, "options": [] });
    if !pictures.is_null() {
        reply["pictures"] = pictures;
    }
    rt.state.view.regions.insert("reply".into(), reply);
    rt.invalidate();
    rt.frame(1.0 / 60.0);
    rt
}

#[test]
fn the_screenshots_button_posts_its_id_once() {
    use std::io::Read;
    use std::time::{Duration, Instant};

    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let ready = serde_json::json!({ "state": "ready" });
    let mut rt = walkthrough(ready, &deck, &holding);
    let button = |e: &rune::runtime::ElementInfo| e.key.as_deref() == Some("pictures");
    click(&mut rt, button);
    click(&mut rt, button);

    // Every post that comes in, up to a second past the first; the speed row's own reads are not posts.
    let (mut posts, mut held) = (Vec::new(), Vec::new());
    let mut until = Instant::now() + Duration::from_secs(10);
    holding.set_nonblocking(true).expect("a poll");
    while Instant::now() < until {
        let Ok((mut stream, _)) = holding.accept() else {
            std::thread::sleep(Duration::from_millis(10));
            continue;
        };
        stream.set_nonblocking(false).expect("a blocking read");
        stream
            .set_read_timeout(Some(Duration::from_millis(300)))
            .expect("a timeout");
        let mut sent = Vec::new();
        // Ends at the timeout, since the client waits for its answer; what came before it is kept.
        let _ = stream.read_to_end(&mut sent);
        let sent = String::from_utf8_lossy(&sent).into_owned();
        if sent.starts_with("POST ") {
            posts.push(sent);
            until = until.min(Instant::now() + Duration::from_secs(1));
        }
        held.push(stream);
    }
    assert_eq!(posts.len(), 1, "two presses, one post: {posts:?}");
    assert!(posts[0].starts_with("POST /pictures "), "{}", posts[0]);
    assert!(posts[0].ends_with(&format!("\r\n\r\nid={ID}")));
    assert_eq!(rt.state.regions.reply.text(), "half a note");
}

#[test]
fn the_screenshots_button_says_where_they_stand() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let drawn = |pictures| walkthrough(pictures, &deck, &holding);
    let since = "2026-11-30T10:00:00Z";

    let ready = drawn(serde_json::json!({ "state": "ready" }));
    assert_eq!(shown(&ready, "Get screenshots for me"), 1);
    let said = "An agent does the steps it safely can. This doesn't sign anything.";
    assert_eq!(shown(&ready, said), 1);

    let mut taking = drawn(serde_json::json!({ "state": "taking", "since": since }));
    assert_eq!(shown(&taking, "Getting screenshots"), 1);
    let note = at(&taking, "pictures-note").text.expect("words");
    assert!(
        note.starts_with("Started ") && note.ends_with(" ago. Stops after 10 minutes at most."),
        "{note}"
    );
    click(&mut taking, |e| e.key.as_deref() == Some("pictures"));
    assert_eq!(taking.state.regions.reply.sent, None);

    let unfinished = drawn(serde_json::json!({ "state": "unfinished", "since": since }));
    assert_eq!(shown(&unfinished, "Get screenshots for me"), 1);
    assert_eq!(shown(&unfinished, "The last try did not finish."), 1);

    // An older deck says nothing of screenshots, so there is no button (E18).
    let older = drawn(serde_json::Value::Null);
    assert!(
        !older
            .elements()
            .iter()
            .any(|e| e.key.as_deref() == Some("pictures"))
    );
}

/// Ctrl+Enter as Windows reports it: winit's control key sets `ctrl`, and `cmd` with it off macOS
/// (rune `window/keys.rs` `map_mods`, `input/key_table.rs` `mods_from_keys`).
fn chord(key: rune::Key, ctrl: bool, shift: bool, alt: bool) -> rune::KeyEvent {
    rune::KeyEvent {
        key,
        mods: rune::Mods {
            ctrl,
            cmd: ctrl,
            shift,
            alt,
            ..rune::Mods::default()
        },
    }
}

/// Focuses the field keyed `key`, presses `ev` there, and draws the next frame.
fn key_in(rt: &mut rune::Runtime<pilot_deck::app::State>, key: &str, ev: rune::KeyEvent) {
    click(rt, |element| element.key.as_deref() == Some(key));
    rt.key(ev);
    rt.frame(1.0 / 60.0);
}

/// How many drawn elements of the thread, the box aside, hold exactly `words`.
fn shown(rt: &rune::Runtime<pilot_deck::app::State>, words: &str) -> usize {
    rt.elements()
        .iter()
        .filter(|e| !e.exiting && e.text.as_deref() == Some(words))
        .filter(|e| e.key.as_deref() != Some("reply-text"))
        .count()
}

/// Whether an element keyed `echo` is drawn.
fn echo_drawn(rt: &rune::Runtime<pilot_deck::app::State>) -> bool {
    rt.elements()
        .iter()
        .any(|e| !e.exiting && e.key.as_deref() == Some("echo"))
}

#[test]
fn the_sent_text_is_in_the_first_frame_after_the_press() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let rt = replied("port 4400", &deck, &holding);

    assert!(
        rt.state.pending.is_sent("reply-press"),
        "the post is out, unanswered"
    );
    assert_eq!(at(&rt, "echo").text.as_deref(), Some("port 4400"));
    assert!(
        at(&rt, "echo-sending")
            .text
            .as_deref()
            .is_some_and(|mark| mark.contains("sending")),
        "the echo is marked sending"
    );
    let (echo, earlier) = (at(&rt, "echo-message"), at(&rt, "message-0"));
    assert!(
        echo.rect[1] > earlier.rect[1],
        "the echo is the thread's last message"
    );
}

#[test]
fn the_decks_copy_replaces_the_echo() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let mut rt = replied("port 4400", &deck, &holding);

    // A feed whose thread does not list the reply yet keeps the echo.
    rt.update(|s, _| {
        s.view
            .regions
            .insert("thread".into(), thread_saying(&["earlier"]));
    });
    rt.frame(2.0);
    assert_eq!(at(&rt, "echo").text.as_deref(), Some("port 4400"));

    // The deck's copy arrives: the echo goes, and the words show once, as the deck's message.
    rt.update(|s, _| {
        s.view
            .regions
            .insert("thread".into(), thread_saying(&["earlier", "port 4400"]));
    });
    rt.frame(3.0);
    assert!(!echo_drawn(&rt), "no echo drawn beside the deck's copy");
    assert_eq!(
        shown(&rt, "port 4400"),
        1,
        "the reply shows once, not twice"
    );
}

#[test]
fn only_reply_echoes() {
    let yes = Opt {
        label: "Yes".into(),
        confirm: false,
        locked: false,
        recommended: false,
        ask: None,
        offer: None,
        sent: false,
    };
    let mut local = typed("with an option");
    assert!(local.press(ID, &yes).is_some());
    assert!(local.echo().is_none(), "a one-click option");
    let mut local = typed("beside a Close");
    assert!(local.close(ID, false).is_some());
    assert!(local.echo().is_none(), "Close");
}

#[test]
fn a_refused_close_keeps_a_taken_replys_echo() {
    let mut local = typed("port 4400");
    assert!(local.send(ID).is_some());
    local.acted(Acted::Taken {
        location: format!("/thread/{ID}"),
    });
    // The deck took the Reply; its copy is not in the thread's view yet when a Close is refused.
    assert!(local.close(ID, false).is_some());
    local.acted(Acted::Refused {
        reason: "the thread is closed".into(),
    });
    assert_eq!(local.echo().map(|e| e.text.as_str()), Some("port 4400"));
}

#[test]
fn a_refused_send_withdraws_the_echo() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let mut rt = replied("port 4400", &deck, &holding);
    assert!(echo_drawn(&rt), "the echo is drawn before the refusal");

    rt.update(|s, _| {
        s.regions.reply.acted(Acted::Refused {
            reason: "the thread is closed".into(),
        })
    });
    rt.frame(2.0);
    assert!(
        !echo_drawn(&rt),
        "the refused reply is withdrawn from the thread"
    );
    assert_eq!(
        rt.state.regions.reply.draft.text, "port 4400",
        "the words stay in the box"
    );
    assert_eq!(
        at(&rt, "refused").text.as_deref(),
        Some("the thread is closed")
    );
    // QA at 800 px, 2026-11-30: the reason was drawn under the box, out of sight; it sits above Reply.
    assert!(
        at(&rt, "refused").rect[1] < at(&rt, "reply-send").rect[1],
        "the reason is above Reply's row"
    );
}

/// rune-read-receipts S5, spec 11: Ctrl+Enter in the box is Reply pressed: one post out, the words
/// drawn at once as the echo, and the deck's copy replacing it, so they show once.
#[test]
fn ctrl_enter_replies() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let mut rt = holding_box(typed("port 4400"), &deck, &holding);
    key_in(
        &mut rt,
        "reply-text",
        chord(rune::Key::Enter, true, false, false),
    );

    assert!(rt.state.pending.is_sent("reply-press"), "the post is out");
    assert_eq!(rt.state.regions.reply.sent.as_deref(), Some("Reply"));
    assert_eq!(
        rt.state.regions.reply.draft.text, "port 4400",
        "no line typed"
    );
    assert_eq!(at(&rt, "echo").text.as_deref(), Some("port 4400"));
    // A second Ctrl+Enter while the first is out posts nothing more.
    rt.key(chord(rune::Key::Enter, true, false, false));
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.regions.reply.draft.text, "port 4400");

    // The deck's copy lands past the one message listed at the press: the echo goes.
    rt.update(|s, _| {
        s.view
            .regions
            .insert("thread".into(), thread_saying(&["earlier", "port 4400"]));
    });
    rt.frame(3.0);
    assert!(!echo_drawn(&rt), "no echo beside the deck's copy");
    assert_eq!(shown(&rt, "port 4400"), 1, "the reply shows once");
}

/// Ctrl+Enter sends from every part of the box: the prose after a table, and a table's cell.
#[test]
fn ctrl_enter_replies_from_a_cell_and_the_prose_after_a_table() {
    for part in ["reply-text-1", "cell-0-1-0"] {
        let deck = support::Scratch::start();
        let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
        let mut local = typed("before");
        local.insert_table();
        let mut rt = holding_box(local, &deck, &holding);
        key_in(&mut rt, part, chord(rune::Key::Enter, true, false, false));
        assert!(
            rt.state.pending.is_sent("reply-press"),
            "Ctrl+Enter in {part} posts"
        );
    }
}

/// Spec 12: plain Enter makes a line in the box and posts nothing; nor do Shift or Alt with Ctrl.
#[test]
fn enter_breaks_a_line_in_the_thread() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let mut rt = holding_box(typed("one"), &deck, &holding);
    key_in(
        &mut rt,
        "reply-text",
        chord(rune::Key::Enter, false, false, false),
    );
    assert!(
        !rt.state.pending.is_sent("reply-press"),
        "Enter posts nothing"
    );
    assert!(
        rt.state.regions.reply.draft.text.contains('\n'),
        "Enter makes a line: {:?}",
        rt.state.regions.reply.draft.text
    );
    for (shift, alt) in [(true, false), (false, true)] {
        rt.key(chord(rune::Key::Enter, true, shift, alt));
        rt.frame(1.0 / 60.0);
        assert!(
            !rt.state.pending.is_sent("reply-press"),
            "Ctrl+Enter with shift {shift} alt {alt} posts nothing"
        );
    }
}

/// Spec 13: Reply's hover names the chord.
#[test]
fn the_hover_says_so() {
    let rt = box_drawn(Local::default());
    assert_eq!(at(&rt, "send").help.as_deref(), Some("Send (Ctrl+Enter)"));
}

/// A held Ctrl+Enter's repeats send nothing: only the press does, so a refused reply kept in the box
/// is not posted again while the keys stay down.
#[test]
fn a_held_ctrl_enter_repeats_nothing() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let mut rt = holding_box(typed("port 4400"), &deck, &holding);
    click(&mut rt, |element| {
        element.key.as_deref() == Some("reply-text")
    });
    rt.repeat_key(chord(rune::Key::Enter, true, false, false));
    rt.frame(1.0 / 60.0);
    assert!(
        !rt.state.pending.is_sent("reply-press"),
        "a repeat posts nothing"
    );
}

/// A blank box sends nothing on Ctrl+Enter, as Reply pressed on it does.
#[test]
fn ctrl_enter_on_a_blank_box_sends_nothing() {
    let deck = support::Scratch::start();
    let holding = std::net::TcpListener::bind("127.0.0.1:0").expect("a socket");
    let mut rt = holding_box(typed("  \n "), &deck, &holding);
    key_in(
        &mut rt,
        "reply-text",
        chord(rune::Key::Enter, true, false, false),
    );
    assert!(!rt.state.pending.is_sent("reply-press"));
}
