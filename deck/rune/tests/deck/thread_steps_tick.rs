//! fewest-user-steps S2: a human step ticked in the window app, through the deck's own `/step`
//! form route (L5), and the ticks and what is owed drawn as the deck stored them (spec 6).

use crate::support;

use pilot_deck::act::{Action, Form};
use pilot_deck::app::State;
use pilot_deck::client::Query;
use std::sync::Arc;
use std::time::{Duration, Instant};

use rune::{Env, Runtime};
use support::{client_for, item, taken, thread_only};

fn tick(id: &str, n: u32, done: bool) -> Action {
    Action::Tick {
        id: id.into(),
        n,
        done,
    }
}

/// Each step's `done` as the deck stored it: a tick's time, or nothing.
fn ticks(deck: &support::Scratch, id: &str) -> Vec<bool> {
    item(deck, id)["steps"]
        .as_array()
        .expect("its steps")
        .iter()
        .map(|step| step["done"].is_string())
        .collect()
}

#[test]
fn a_tick_press_posts_the_step() {
    let on = tick("itm_0000000000a1", 2, true);
    assert_eq!(on.route(), "/step");
    assert_eq!(
        on.fields(),
        [
            ("id", "itm_0000000000a1".to_string()),
            ("n", "2".to_string()),
            ("done", "1".to_string())
        ]
    );
    assert_eq!(
        tick("itm_0000000000a1", 2, false).fields()[2],
        ("done", "0".to_string())
    );

    // The deck takes it as the HTML page's tick, and keeps it on that step alone.
    let deck = support::Scratch::start();
    let id = support::seed_steps(&deck, "C:/work/alpha", 3);
    let client = client_for(&deck);
    taken(client.act(&tick(&id, 2, true)).expect("an answer"));
    assert_eq!(ticks(&deck, &id), [false, true, false]);
    taken(client.act(&tick(&id, 2, false)).expect("an answer"));
    assert_eq!(ticks(&deck, &id), [false, false, false], "unticked");
}

/// A 3-step thread with step 2 ticked draws step 2 ticked and `2 of 3 owed`; a press on step 1's
/// tick posts it, and the thread stays open (a tick closes nothing).
#[test]
fn a_ticked_step_draws_ticked() {
    let deck = support::Scratch::start();
    let id = support::seed_steps(&deck, "C:/work/alpha", 3);
    let client = client_for(&deck);
    taken(client.act(&tick(&id, 2, true)).expect("an answer"));
    let query = Query {
        screen: "thread".into(),
        id: Some(id.clone()),
        ..Query::default()
    };
    let view = client.view(&query).expect("the thread's view");
    let mut state = State {
        view,
        query,
        ..State::default()
    };
    state.pending.deck = Some(Arc::new(client));
    let mut rt = Runtime::new(state, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);

    let one = |rt: &Runtime<State>, key: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
            .unwrap_or_else(|| panic!("no {key}"))
    };
    let labels: Vec<Option<String>> = (1..=3)
        .map(|n| one(&rt, &format!("tick-{n}")).label)
        .collect();
    assert_eq!(
        labels,
        [
            Some("Tick step 1".to_string()),
            Some("Untick step 2".to_string()),
            Some("Tick step 3".to_string())
        ],
        "step 2 alone is ticked"
    );
    assert_eq!(one(&rt, "steps-owed").text.as_deref(), Some("2 of 3 owed"));

    let at = one(&rt, "tick-1").rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    let start = Instant::now();
    while ticks(&deck, &id) != [true, true, false] && start.elapsed() < Duration::from_secs(3) {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(
        ticks(&deck, &id),
        [true, true, false],
        "the press ticked step 1"
    );
    assert!(
        item(&deck, &id)["resolvedAt"].is_null(),
        "a tick closes nothing"
    );
}
