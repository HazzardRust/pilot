//! rune-deck-ui S2: the window follows a scratch deck's `/events`, says when the daemon is gone,
//! and comes back when it returns, refetching one whole view each time.

use crate::support;

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use pilot_deck::app::{self, State};
use pilot_deck::client::{Client, Query};
use pilot_deck::live::{self, Feed};
use rune::{App, Env, Runtime, TextEdit};
use support::Scratch;

/// ADR 0121: one budget for the file, from the reader's own limits: its longest backoff (the most a
/// returning daemon waits for the next try) plus one request at the client's own 5 s limit.
const BUDGET: Duration = Duration::from_millis(2000 + 5000);

/// The client reads its address from the environment, which every test in this binary shares.
use crate::support::ENV;

/// Runs `make` with the deck's address in the environment, as the window's own start reads it.
fn with_deck<T>(dir: &str, port: u16, make: impl FnOnce() -> T) -> T {
    let _held = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let port = port.to_string();
    let vars = [("PILOT_DECK_DIR", dir), ("PILOT_DECK_PORT", port.as_str())];
    // SAFETY: every test in this binary that touches the environment holds `ENV`.
    unsafe {
        vars.iter()
            .for_each(|(name, value)| std::env::set_var(name, value))
    };
    let made = make();
    support::reset_deck_env();
    made
}

/// The window as `main` opens it, headless: `State::load`, then `setup` starting the reader.
fn window(dir: &str, port: u16) -> Runtime<State> {
    let mut rt = with_deck(dir, port, || {
        App::new(app::spec()).headless_runtime((1280.0, 800.0), Env::new(true, 1.0))
    });
    rt.frame(0.0);
    rt
}

/// Frames the window until `done` holds, or fails naming `what` once the budget is spent.
fn frame_until(
    rt: &mut Runtime<State>,
    what: &str,
    done: impl Fn(&Runtime<State>) -> bool,
) -> Duration {
    let start = Instant::now();
    loop {
        rt.frame(1.0 / 60.0);
        if done(rt) {
            return start.elapsed();
        }
        assert!(
            start.elapsed() < BUDGET,
            "{what} not within {BUDGET:?}; down {}, seq {}",
            rt.state.down,
            rt.state.view.seq
        );
        std::thread::yield_now();
    }
}

/// What the window shows: an element animating out (the banner leaving) is no longer shown.
fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.text)
        .collect()
}

/// A store dir the test owns, holding only the secret a deck answers to, as a restarted daemon's
/// store keeps the secret it had.
struct Keys(PathBuf);

impl Keys {
    fn new(name: &str) -> Keys {
        let dir = std::env::temp_dir().join(format!("pilot-live-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a temp dir");
        Keys(dir)
    }

    fn take(&self, deck: &Scratch) {
        std::fs::copy(deck.dir.join("deck.secret"), self.0.join("deck.secret"))
            .expect("the scratch deck's secret");
    }

    fn dir(&self) -> &str {
        self.0.to_str().expect("a utf-8 temp path")
    }
}

impl Drop for Keys {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_post_shows_without_input() {
    let deck = Scratch::start();
    let mut rt = window(deck.dir.to_str().unwrap(), deck.port);
    assert!(!texts(&rt).iter().any(|text| text == "beta"));

    // A post bumps no `seq` (only a reply does), so the new tab is what shows it arrived.
    deck.post("Which port?", "C:/work/beta");

    let took = frame_until(&mut rt, "the post's tab", |rt| {
        texts(rt).iter().any(|text| text == "beta")
    });
    eprintln!("a post shows without input: {took:?}");
}

#[test]
fn a_refresh_keeps_the_users_place() {
    let deck = Scratch::start();
    let mut rt = window(deck.dir.to_str().unwrap(), deck.port);
    rt.update(|s, _| s.regions.reply.draft = TextEdit::new("half a repl"));

    deck.post("Which port?", "C:/work/beta");
    frame_until(&mut rt, "the refresh", |rt| {
        texts(rt).iter().any(|text| text == "beta")
    });

    assert_eq!(rt.state.regions.reply.draft, TextEdit::new("half a repl"));
}

#[test]
fn a_stopped_daemon_is_said_and_a_restarted_one_comes_back() {
    let keys = Keys::new("restart");
    let deck = Scratch::start();
    keys.take(&deck);
    let port = deck.port;
    let mut rt = window(keys.dir(), port);
    assert!(!rt.state.down, "the deck was up when the window opened");

    drop(deck);
    let took = frame_until(&mut rt, "deck not running", |rt| {
        rt.state.down && texts(rt).iter().any(|text| text == "deck not running")
    });
    eprintln!("a stopped daemon is said: {took:?}");

    let back = Scratch::start_on(Some(port));
    keys.take(&back);
    back.post("Back again?", "C:/work/gamma");
    let took = frame_until(&mut rt, "the view back", |rt| {
        !rt.state.down && texts(rt).iter().any(|text| text == "gamma")
    });
    eprintln!("a restarted daemon comes back: {took:?}");
    assert!(!texts(&rt).iter().any(|text| text == "deck not running"));
}

#[test]
fn a_heartbeat_refreshes_every_region_from_one_view() {
    let deck = Scratch::start();
    let client = with_deck(deck.dir.to_str().unwrap(), deck.port, Client::from_env)
        .expect("a loopback client");
    let (woke, wakes) = mpsc::channel();
    let inbox = live::start(
        client,
        Query::default(),
        Arc::new(move || {
            let _ = woke.send(());
        }),
    );
    let next_view = || {
        let start = Instant::now();
        loop {
            let left = BUDGET
                .checked_sub(start.elapsed())
                .expect("a view within the budget");
            wakes.recv_timeout(left).expect("a view within the budget");
            match inbox.take() {
                Some(Feed::View(view)) => return (view, start.elapsed()),
                Some(Feed::Down) => panic!("the scratch deck read as down"),
                None => {}
            }
        }
    };
    // The reader's first view comes once it is listening, so the heartbeat is heard.
    let (first, _) = next_view();

    deck.heartbeat("agent-live-1", "C:/work/alpha");
    let (view, took) = next_view();
    eprintln!("a heartbeat refreshes: {took:?}");

    // A heartbeat writes no store, so the same seq comes back, every region in the one view.
    assert_eq!(view.seq, first.seq);
    let mut regions: Vec<&str> = view.regions.keys().map(String::as_str).collect();
    regions.sort_unstable();
    assert_eq!(
        regions,
        [
            "agents",
            "archive",
            "archiveDetail",
            "chat",
            "graph",
            "handoffRate",
            "history",
            "notifications",
            "queue",
            "reply",
            "reports",
            "status",
            "strip",
            "tabs",
            "thread",
            "tickets",
            "usage"
        ]
    );
}

/// Presses the control keyed `key`, as a pointer does.
fn press(rt: &mut Runtime<State>, key: &str) {
    let at = rt
        .elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no element {key}"))
        .rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

/// A port that refuses every request with a 503 at once, and when each `/events` connect reached it. A
/// closed port will not do: Windows takes 2 s to refuse one, which hides when the reader sleeps.
fn refusing_deck() -> (u16, mpsc::Receiver<Instant>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("its address").port();
    let (reached, connects) = mpsc::channel();
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let at = Instant::now();
            let head: Vec<String> = BufReader::new(&stream)
                .lines()
                .map_while(Result::ok)
                .take_while(|line| !line.is_empty())
                .collect();
            if head.first().is_some_and(|line| line.contains("/events")) {
                let _ = reached.send(at);
            }
            let _ = stream.write_all(
                b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
        }
    });
    (port, connects)
}

#[test]
fn retry_reconnects_without_waiting_out_the_backoff() {
    let keys = Keys::new("retry");
    std::fs::write(keys.0.join("deck.secret"), "a".repeat(64)).expect("a secret");
    let (port, connects) = refusing_deck();
    let mut rt = window(keys.dir(), port);
    frame_until(&mut rt, "deck not running", |rt| rt.state.down);
    // One refused connect per backoff: after the last of these the reader sleeps its longest wait.
    let mut slept_from = Instant::now();
    for _ in live::BACKOFF {
        slept_from = connects.recv_timeout(BUDGET).expect("a connect");
    }

    press(&mut rt, "retry");

    let next = connects
        .recv_timeout(BUDGET)
        .expect("a connect after Retry");
    // Timed connect to connect, so neither a daemon's start nor its first view counts (S11): with the
    // sleep left whole, the next connect cannot come before the backoff has passed.
    let took = next - slept_from;
    let longest = live::BACKOFF[live::BACKOFF.len() - 1];
    eprintln!("retry reconnects: {took:?}");
    assert!(
        took < longest,
        "Retry waited {took:?}, the backoff's length"
    );
}

#[test]
fn a_deck_down_at_first_load_claims_no_empty_regions() {
    let keys = Keys::new("blind");
    std::fs::write(keys.0.join("deck.secret"), "qa").expect("a secret");
    // A port nothing listens on: bound, then let go.
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .expect("a free port")
        .port();
    let mut rt = window(keys.dir(), port);
    frame_until(&mut rt, "deck not running", |rt| {
        rt.state.down && texts(rt).iter().any(|text| text == "deck not running")
    });

    let shown = texts(&rt);
    for claim in [
        "Nothing is waiting on you.",
        "No finished threads yet.",
        "no tickets",
        "No chat open.",
    ] {
        assert!(
            !shown.iter().any(|text| text == claim),
            "down at first load, yet: {claim}"
        );
    }
}

/// rune-polish S3: the speed rows in `dir`'s `rune-speed.jsonl`, one JSON object per line.
fn speed_rows(dir: &std::path::Path) -> Vec<serde_json::Value> {
    std::fs::read_to_string(dir.join("rune-speed.jsonl"))
        .unwrap_or_default()
        .lines()
        .map(|line| serde_json::from_str(line).expect("each line one JSON object"))
        .collect()
}

#[test]
fn ten_presses_ten_rows() {
    use pilot_deck::act::{self, Action};
    let deck = Scratch::start();
    let id = support::id_in(&support::tool(
        &deck,
        "deck_post",
        serde_json::json!({ "kind": "question", "title": "Speed?", "body": "Say", "repo": "speed", "author": "" }),
    ));
    let mut rt = support::live_window(&deck);
    rt.state.pending.deck = Some(Arc::new(support::client_for(&deck)));
    for n in 1..=10 {
        let reply = Action::Reply {
            id: id.clone(),
            text: format!("press {n}"),
            choice: None,
            files: Vec::new(),
        };
        assert!(act::send(
            &mut rt.state.pending,
            &format!("speed-{n}"),
            reply
        ));
        // A row waits on its view for 10 s at most, so 12 s is past any row's write.
        let start = Instant::now();
        while speed_rows(&deck.dir).len() < n {
            rt.frame(1.0 / 60.0);
            assert!(
                start.elapsed() < Duration::from_secs(12),
                "press {n} left no row"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    let rows = speed_rows(&deck.dir);
    assert_eq!(rows.len(), 10, "{rows:?}");
    for row in &rows {
        assert_eq!(
            row["action"], "/reply",
            "the post's path, never its body or id: {row}"
        );
        assert!(row["at"].is_string(), "{row}");
        for field in ["postMs", "viewMs", "healthMs", "storeBytes", "storeItems"] {
            assert!(row[field].is_u64(), "{field} set in {row}");
        }
        assert!(row["storeItems"].as_u64() >= Some(1), "{row}");
        let text = row.to_string();
        assert!(!text.contains(&id) && !text.contains("press "), "{text}");
    }
}

/// QA-B1: a deck that answers `/api/health` without `store` (one that predates the field) still
/// timed the probe, so the row keeps `healthMs` and leaves only the store's size null.
#[test]
fn a_health_answer_without_store_keeps_its_time() {
    use pilot_deck::speed;
    use std::io::{Read, Write};
    // The real daemon's answer, less the field an older deck lacks.
    let deck = Scratch::start();
    let mut body = support::read(&deck, "/api/health");
    body.as_object_mut()
        .expect("a health object")
        .remove("store");
    let body = body.to_string();
    drop(deck);

    let older = std::net::TcpListener::bind("127.0.0.1:0").expect("a loopback port");
    let port = older.local_addr().expect("its address").port();
    let serve = std::thread::spawn(move || {
        let (mut conn, _) = older.accept().expect("the probe's connection");
        let mut asked = Vec::new();
        let mut buf = [0u8; 1024];
        while !asked.windows(4).any(|w| w == b"\r\n\r\n") {
            let n = conn.read(&mut buf).expect("the request");
            if n == 0 {
                break;
            }
            asked.extend_from_slice(&buf[..n]);
        }
        let answer = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        conn.write_all(answer.as_bytes()).expect("the answer");
    });

    let dir = std::env::temp_dir().join(format!("pilot-speed-nostore-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a temp dir");
    let client = with_deck(dir.to_str().expect("a utf-8 dir"), port, Client::from_env)
        .expect("a loopback client");
    let id = speed::pressed("/reply");
    speed::probe(id, Arc::new(client));
    speed::answered(id);
    serve.join().expect("the older deck answered");
    let start = Instant::now();
    while speed_rows(&dir).is_empty() {
        speed::viewed(&dir);
        assert!(start.elapsed() < Duration::from_secs(5), "no row written");
        std::thread::sleep(Duration::from_millis(5));
    }
    let row = &speed_rows(&dir)[0];
    assert!(row["healthMs"].is_u64(), "the probe's time kept: {row}");
    assert!(
        row["storeBytes"].is_null() && row["storeItems"].is_null(),
        "{row}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// archive-speed S5: a burst of `changed` costs one fetch in flight and at most one queued.
#[test]
fn many_marks_are_one_take() {
    let dirty = live::Dirty::default();
    for _ in 0..16 {
        dirty.mark();
    }
    assert!(dirty.take(Duration::ZERO), "the burst is one fetch");
    assert!(
        !dirty.take(Duration::from_millis(20)),
        "and only one: nothing came after it"
    );
}

#[test]
fn a_mark_during_a_fetch_is_one_more_fetch() {
    let dirty = Arc::new(live::Dirty::default());
    dirty.mark();
    assert!(dirty.take(Duration::ZERO), "the first fetch starts");
    // The fetch is held while 16 more changes land on another thread.
    let marker = dirty.clone();
    std::thread::spawn(move || (0..16).for_each(|_| marker.mark()))
        .join()
        .unwrap();
    assert!(dirty.take(Duration::ZERO), "one more after the held fetch");
    assert!(
        !dirty.take(Duration::from_millis(20)),
        "exactly one more, never one per change"
    );
}

/// archive-speed S5, end to end through `live::start`: a burst of `changed` costs the reader far
/// fewer views than changes. The exact "at most two" is timing-bound here (each heartbeat is its
/// own request), so it is pinned by the `Dirty` tests above.
#[test]
fn a_burst_of_changes_is_far_fewer_views_than_changes() {
    let deck = Scratch::start();
    let client = with_deck(deck.dir.to_str().unwrap(), deck.port, Client::from_env)
        .expect("a loopback client");
    let (woke, wakes) = mpsc::channel();
    let _inbox = live::start(
        client,
        Query::default(),
        Arc::new(move || {
            let _ = woke.send(());
        }),
    );
    wakes.recv_timeout(BUDGET).expect("the first view");
    // Whatever the start still owes lands before the burst, so only the burst's views are counted.
    while wakes.recv_timeout(Duration::from_millis(500)).is_ok() {}

    // Sixteen agents' first heartbeats at once, each a `changed`.
    let (url, secret) = (deck.url.clone(), support::secret(&deck));
    let burst: Vec<_> = (0..16)
        .map(|n| {
            let (url, secret) = (url.clone(), secret.clone());
            std::thread::spawn(move || {
                let beat = serde_json::json!({ "agentId": format!("agent-burst-{n}"), "agentType": "Explore", "cwd": "C:/work/alpha" });
                ureq::post(format!("{url}/api/agents"))
                    .header("Authorization", format!("Bearer {secret}"))
                    .send_json(beat)
                    .expect("the scratch deck takes the heartbeat");
            })
        })
        .collect();
    burst.into_iter().for_each(|beat| beat.join().unwrap());
    wakes.recv_timeout(BUDGET).expect("the burst is fetched");
    // Every view the burst owes, counted until a second passes with none (or past one per change).
    let mut views = 1;
    while views <= 16 && wakes.recv_timeout(Duration::from_secs(1)).is_ok() {
        views += 1;
    }
    assert!(views <= 8, "{views} views for 16 changes");
}

#[test]
fn the_file_stays_bounded() {
    use pilot_deck::speed::{Row, write_row};
    let dir = std::env::temp_dir().join(format!("pilot-speed-bound-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("a temp dir");
    let row = Row {
        at: "2026-12-03T00:00:00.000Z".into(),
        action: "/reply".into(),
        post_ms: 12,
        view_ms: None,
        health_ms: Some(3),
        store_bytes: Some(100),
        store_items: Some(2),
    };
    let full = vec![b'x'; 1024 * 1024];
    std::fs::write(dir.join("rune-speed.jsonl"), &full).expect("a 1 MB log");
    write_row(&dir, &row).expect("the append");
    assert_eq!(
        std::fs::read(dir.join("rune-speed.1.jsonl"))
            .expect("the rotated log")
            .len(),
        full.len(),
        "the full log moved aside whole"
    );
    let rows = speed_rows(&dir);
    assert_eq!(rows.len(), 1, "the new log holds only the new row");
    assert_eq!(
        rows[0],
        serde_json::json!({ "at": "2026-12-03T00:00:00.000Z", "action": "/reply", "postMs": 12, "viewMs": null, "healthMs": 3, "storeBytes": 100, "storeItems": 2 })
    );
    // Below the bound the next row is appended, not rotated.
    write_row(&dir, &row).expect("the second append");
    assert_eq!(speed_rows(&dir).len(), 2);
    let _ = std::fs::remove_dir_all(&dir);
}
