//! deck-media S17 (spec 16, 17): a picture or a video opened in front of the window. A press opens it, Escape, the
//! dimmed window and Close each shut it, and a playing clip goes on through all of it.

use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::support;

use pilot_deck::act::Action;
use pilot_deck::app::{self, State};
use pilot_deck::client::{Descriptor, Query, View};
use pilot_deck::regions::media::{self, Behind};
use pilot_deck::regions::viewer;
use rune::{Env, Key, KeyEvent, Mods, Runtime};
use serde_json::{Value, json};

/// An MP4 the deck takes: `ftyp`, a `moov` whose `mvhd` says 5 s, and an `mdat` with no pictures in it.
pub fn mp4() -> Vec<u8> {
    fn part(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let size = (body.len() as u32 + 8).to_be_bytes();
        [&size[..], kind, body].concat()
    }
    let mut mvhd = vec![0; 100];
    mvhd[12..16].copy_from_slice(&1000u32.to_be_bytes());
    mvhd[16..20].copy_from_slice(&5000u32.to_be_bytes());
    [
        part(b"ftyp", b"isom\0\0\0\0isommp41"),
        part(b"moov", &part(b"mvhd", &mvhd)),
        part(b"mdat", &[7; 64]),
    ]
    .concat()
}

pub fn png() -> Vec<u8> {
    std::fs::read(support::manifest_dir().join("assets/icon.png")).expect("a png")
}

fn view_of(s: &State) -> View {
    let deck = s.pending.deck.as_ref().expect("a client");
    deck.view(&s.query).expect("the thread's view")
}

/// The window on a scratch deck's thread whose one reply carries `files`, and their descriptors.
pub fn window_with(
    files: &[(&str, Vec<u8>)],
) -> (support::Scratch, Runtime<State>, Vec<Descriptor>) {
    let deck = support::Scratch::start();
    let id = support::question(&deck, "C:/work/alpha");
    let client = Arc::new(support::client_for(&deck));
    let sent: Vec<Descriptor> = files
        .iter()
        .map(|(name, bytes)| {
            let taken = client.upload(&id, name, bytes.clone());
            taken.expect("the deck takes the file")
        })
        .collect();
    client
        .act(&Action::Reply {
            id: id.clone(),
            text: "look".into(),
            choice: None,
            files: sent.iter().map(|file| file.id.clone()).collect(),
        })
        .expect("the reply posts");
    let mut s = State {
        query: Query {
            screen: "thread".into(),
            id: Some(id),
            ..Query::default()
        },
        ..State::default()
    };
    s.pending.deck = Some(client);
    s.view = view_of(&s);
    let mut rt = Runtime::new(s, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.on_key = Some(app::key);
    rt.poll = Some(|s, _, _| media::poll(s));
    rt.frame(0.0);
    to_the_end(&mut rt);
    (deck, rt, sent)
}

/// Scrolls the thread to its end, where the reply holding the files is: a thread opens at its top.
fn to_the_end(rt: &mut Runtime<State>) {
    let id = rt.state.query.id.clone().unwrap_or_default();
    rt.update(|_, tx| tx.scroll_to_bottom_instant(format!("{}-thread-{id}", app::CENTRE)));
    rt.frame(1.0);
}

pub fn frame_until(rt: &mut Runtime<State>, what: &str, done: impl Fn(&Runtime<State>) -> bool) {
    let start = Instant::now();
    while !done(rt) {
        assert!(start.elapsed() < Duration::from_secs(10), "{what} in 10 s");
        std::thread::sleep(Duration::from_millis(20));
        rt.frame(1.0 / 60.0);
    }
}

fn press_at(rt: &mut Runtime<State>, x: f32, y: f32) {
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0);
}

pub fn press(rt: &mut Runtime<State>, key: &str) {
    // What just arrived has made the thread longer.
    rt.frame(1.0);
    to_the_end(rt);
    support::into_sight(rt, key);
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("{key} is drawn"));
    press_at(rt, x, y);
}

pub fn key(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0);
}

#[test]
fn a_press_opens_the_viewer_and_each_dismiss_closes_it() {
    let (_deck, mut rt, files) = window_with(&[("walk.png", png())]);
    let picture = format!("media-{}-open", files[0].id);
    frame_until(&mut rt, "the picture is drawn", |rt| {
        rt.find(&picture).is_some()
    });
    let thread = rt.state.query.clone();
    assert!(rt.find("viewer").is_none(), "closed until a press");

    for dismiss in ["Escape", "the dimmed window", "Close"] {
        press(&mut rt, &picture);
        assert_eq!(rt.state.regions.media.front.as_ref(), Some(&files[0]));
        assert!(rt.find(&format!("viewer-{}", files[0].id)).is_some());
        // The thread's own keys wait behind it: Left would leave the thread.
        key(&mut rt, Key::Left);
        assert!(
            rt.state.regions.media.front.is_some(),
            "Left does not close it"
        );
        match dismiss {
            "Escape" => key(&mut rt, Key::Escape),
            "Close" => press(&mut rt, "viewer-close"),
            _ => press_at(&mut rt, 20.0, 780.0),
        }
        assert_eq!(rt.state.regions.media.front, None, "{dismiss} closes it");
        assert!(rt.find("viewer").is_none(), "{dismiss} takes it down");
        assert_eq!(rt.state.query, thread, "{dismiss} leaves the thread open");
        let focused = rt.elements().into_iter().find(|el| el.focused);
        assert_eq!(
            focused.and_then(|el| el.key).as_ref(),
            Some(&picture),
            "{dismiss} gives the keyboard back"
        );
    }
}

#[test]
fn only_a_video_has_the_bigger_view_button() {
    let (_deck, mut rt, files) = window_with(&[
        ("walk.png", png()),
        ("tone.wav", support::wav(1)),
        ("clip.mp4", mp4()),
    ]);
    let bigger = |file: &Descriptor| format!("media-{}-bigger", file.id);
    frame_until(&mut rt, "the picture is drawn", |rt| {
        rt.find(&format!("media-{}-open", files[0].id)).is_some()
    });
    assert!(rt.find(&bigger(&files[0])).is_none(), "not on a picture");
    assert!(rt.find(&bigger(&files[1])).is_none(), "not on audio");
    press(&mut rt, &bigger(&files[2]));
    assert_eq!(rt.state.regions.media.front.as_ref(), Some(&files[2]));
    let key = format!("viewer-{}", files[2].id);
    assert!(rt.find(&format!("{key}-video")).is_some(), "its picture");
    assert!(rt.find(&format!("{key}-play")).is_some(), "its Play");
    assert!(
        rt.find(&format!("{key}-bigger")).is_none(),
        "already bigger"
    );
}

/// The viewer as `(what fills the screen came from, a file is in front, the screen)`.
fn stands(rt: &Runtime<State>) -> (Option<Behind>, bool, &str) {
    let media = &rt.state.regions.media;
    (media.full, media.front.is_some(), &rt.state.query.screen)
}

#[test]
fn escape_leaves_full_screen_then_the_viewer_then_the_thread() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    let id = &files[0].id;
    press(&mut rt, &format!("media-{id}-bigger"));
    press(&mut rt, &format!("viewer-{id}-full"));
    assert_eq!(stands(&rt), (Some(Behind::Viewer), true, "thread"));
    key(&mut rt, Key::Escape);
    assert_eq!(stands(&rt), (None, true, "thread"), "the viewer is back");
    key(&mut rt, Key::Escape);
    assert_eq!(stands(&rt), (None, false, "thread"), "the thread is back");
    key(&mut rt, Key::Escape);
    assert_ne!(rt.state.query.screen, "thread", "and only then it is left");
}

#[test]
fn full_screen_from_the_thread_goes_back_to_it_by_its_button_and_by_escape() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    let id = &files[0].id;
    let opener = format!("media-{id}-full");
    for leave in ["its button", "Escape"] {
        press(&mut rt, &opener);
        assert_eq!(stands(&rt), (Some(Behind::Thread), true, "thread"));
        // The mouse's Back would leave the thread with the window still filling the screen.
        rt.button_down(50.0, 400.0, rune::PointerButton::Back);
        rt.button_up(50.0, 400.0, rune::PointerButton::Back);
        rt.frame(1.0);
        assert_eq!(
            stands(&rt),
            (Some(Behind::Thread), true, "thread"),
            "Back waits"
        );
        match leave {
            "Escape" => key(&mut rt, Key::Escape),
            _ => press(&mut rt, &format!("viewer-{id}-full")),
        }
        assert_eq!(stands(&rt), (None, false, "thread"), "{leave}");
        let focused = rt.elements().into_iter().find(|el| el.focused);
        assert_eq!(
            focused.and_then(|el| el.key),
            Some(opener.clone()),
            "{leave}"
        );
    }
}

#[test]
fn a_screen_changed_under_a_full_clip_leaves_full_screen() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    press(&mut rt, &format!("media-{}-full", files[0].id));
    // As a late answer to Create does, from the window's poll.
    rt.update(|s, tx| {
        app::go(s, Query::default());
        pilot_deck::regions::viewer::settle(s, tx);
    });
    assert_eq!(stands(&rt).0, None);
}

#[test]
fn a_playing_clip_goes_on_through_open_refetch_and_close() {
    let (_deck, mut rt, files) = window_with(&[("tone.wav", support::wav(30))]);
    let file = files[0].clone();
    press(&mut rt, &format!("media-{}-play", file.id));
    frame_until(&mut rt, "the clip plays", |rt| {
        let player = rt.state.regions.media.player(&file.id);
        player.is_some_and(|player| player.time() > 0.05)
    });
    let player = |rt: &Runtime<State>| {
        let player = rt.state.regions.media.player(&file.id);
        player.expect("the player").clone()
    };
    player(&rt).set_volume(0.25);
    let mut at = player(&rt).time();
    let mut goes_on = |rt: &mut Runtime<State>, what: &str| {
        for _ in 0..5 {
            std::thread::sleep(Duration::from_millis(20));
            rt.frame(1.0 / 60.0);
            let now = player(rt).time();
            assert!(now >= at, "{what}: {now} after {at}");
            at = now;
        }
        assert!(player(rt).is_playing(), "{what}: still playing");
        assert_eq!(player(rt).volume(), 0.25, "{what}: the same player");
    };
    let (open, opener) = (file.clone(), format!("media-{}-play", file.id));
    rt.update(move |s, _| pilot_deck::regions::viewer::open(s, &open, &opener));
    goes_on(&mut rt, "opened");
    assert!(rt.find(&format!("viewer-{}-seek", file.id)).is_some());
    rt.update(|s, _| s.view = view_of(s));
    goes_on(&mut rt, "refetched");
    assert!(
        rt.state.regions.media.front.is_some(),
        "a refetch keeps it open"
    );
    key(&mut rt, Key::Escape);
    goes_on(&mut rt, "closed");
}

#[test]
fn a_clip_played_to_its_end_draws_again() {
    let (_deck, mut rt, files) = window_with(&[("tone.wav", support::wav(1))]);
    let id = files[0].id.clone();
    press(&mut rt, &format!("media-{id}-play"));
    let playing = |rt: &Runtime<State>| {
        let player = rt.state.regions.media.player(&id);
        player.is_some_and(|player| player.is_playing())
    };
    frame_until(&mut rt, "the clip plays", playing);
    rt.poll = None;
    let start = Instant::now();
    loop {
        assert!(start.elapsed() < Duration::from_secs(10), "it ends");
        std::thread::sleep(Duration::from_millis(20));
        rt.frame(1.0 / 60.0);
        let mut changed = media::poll(&mut rt.state);
        if !playing(&rt) {
            // It may have stopped just after that poll looked.
            changed |= media::poll(&mut rt.state);
            assert!(changed, "the poll that sees it stop asks for a draw");
            break;
        }
    }
    assert!(!media::poll(&mut rt.state), "and no poll after it does");
}

#[test]
fn a_picture_is_let_go_with_its_thread_and_kept_while_in_front() {
    let (deck, mut rt, files) = window_with(&[("walk.png", png())]);
    let opener = format!("media-{}-open", files[0].id);
    frame_until(&mut rt, "the picture is drawn", |rt| {
        rt.find(&opener).is_some()
    });
    press(&mut rt, &opener);
    let (thread, live) = (rt.state.view.clone(), rt.state.pending.deck.clone());
    rt.update(|s, _| s.view = View::default());
    rt.frame(1.0);
    rt.frame(1.0);
    let front = format!("viewer-{}", files[0].id);
    assert!(rt.find(&front).is_some(), "still in front");
    key(&mut rt, Key::Escape);
    rt.frame(1.0);

    // Let go, so it is asked for again; port 9 answers no deck.
    rt.state.pending.deck = Some(Arc::new(support::client_on(&deck, 9)));
    rt.state.view = thread.clone();
    let said = format!("media-{}-said", files[0].id);
    frame_until(&mut rt, "it could not be shown", |rt| {
        rt.find(&said).is_some()
    });
    rt.state.view = View::default();
    rt.frame(1.0);
    rt.state.pending.deck = live;
    rt.state.view = thread;
    frame_until(&mut rt, "opened again, it is", |rt| {
        rt.find(&opener).is_some()
    });
}

#[test]
fn a_removed_video_says_so_in_the_viewer() {
    let (deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    let file = files[0].clone();
    press(&mut rt, &format!("media-{}-bigger", file.id));
    // Cleanup takes the file while the viewer is open: its url is its path under the deck's dir.
    std::fs::remove_file(deck.dir.join(file.url.trim_start_matches('/'))).expect("the file goes");
    let key = format!("viewer-{}", file.id);
    press(&mut rt, &format!("{key}-play"));
    let says = |rt: &Runtime<State>| {
        let texts = rt.elements().into_iter().filter_map(|el| el.text);
        texts
            .filter(|text| text.ends_with("was removed when its ticket closed."))
            .count()
    };
    frame_until(&mut rt, "the thread says it", |rt| says(rt) > 0);
    assert_eq!(says(&rt), 2, "the thread and the viewer both say it");
    assert!(rt.find(&format!("{key}-video")).is_none(), "no empty box");
}

/// A thread's or chat's region, one message for each list of files: a name's end says what a file is.
fn said_with(messages: &[&[&str]]) -> Value {
    let file = |name: &&str| {
        let (stem, end) = name.split_once('.').expect("a name with an end");
        let kind = match end {
            "png" => "image/png",
            "mp4" => "video/mp4",
            _ => "audio/wav",
        };
        let id = format!("med_{:0>12}", stem);
        json!({ "id": id, "type": kind, "name": name, "bytes": 9, "url": format!("/media/itm_0123456789ab/{id}.{end}") })
    };
    let message = |files: &&[&str]| json!({ "by": "you", "at": "2026-12-31T10:00:00.000Z", "text": "look", "files": files.iter().map(file).collect::<Vec<_>>() });
    json!({ "title": "Which?", "messages": messages.iter().map(message).collect::<Vec<_>>() })
}

/// The window on a thread and a chat, `name` opened in front by the control `prefix` keys.
fn opened(thread: &[&[&str]], chat: &[&[&str]], name: &str, prefix: &str) -> Runtime<State> {
    let mut s = State::default();
    s.query.screen = "thread".into();
    s.view.regions.insert("thread".into(), said_with(thread));
    s.view.regions.insert("chat".into(), said_with(chat));
    let mut files = media::files(&s.view).into_iter();
    let file = files.find(|file| file.name == name).expect("the file");
    viewer::open(&mut s, &file, &format!("{prefix}media-{}-open", file.id));
    let mut rt = Runtime::new(s, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.on_key = Some(app::key);
    rt.frame(1.0);
    rt
}

/// The file in front, with an arrow at each side that draws one.
fn shows(rt: &Runtime<State>) -> String {
    let front = rt.state.regions.media.front.as_ref().expect("in front");
    let side = |key, sign| rt.find(key).map_or("", |_| sign);
    let (left, right) = (side("viewer-previous", "< "), side("viewer-next", " >"));
    format!("{left}{}{right}", front.name)
}

fn stepped(rt: &mut Runtime<State>, by: i32) -> String {
    rt.update(|s, _| viewer::step(s, by));
    rt.frame(1.0);
    shows(rt)
}

#[test]
fn the_arrows_walk_two_messages_in_order_past_audio_and_stop_at_the_ends() {
    let thread: &[&[&str]] = &[&["1.png", "2.wav", "3.mp4"], &["4.png"]];
    let mut rt = opened(thread, &[&["5.png"]], "1.png", "");
    assert_eq!(shows(&rt), "1.png >");
    let seen = [1, 1, 1, -1, -1, -1].map(|by| stepped(&mut rt, by));
    let there = ["< 3.mp4 >", "< 4.png", "< 4.png"];
    let back = ["< 3.mp4 >", "1.png >", "1.png >"];
    assert_eq!(seen, [there, back].concat()[..]);
    // Closing gives the keyboard to what opens the file stepped to.
    assert_eq!(stepped(&mut rt, 1), "< 3.mp4 >");
    let opener = &rt.state.regions.media.opener;
    assert_eq!(opener, "media-med_000000000003-bigger");

    let single = opened(&[&["1.png"]], &[], "1.png", "");
    assert_eq!(shows(&single), "1.png");
}

#[test]
fn a_file_opened_in_the_chat_walks_the_chat_and_one_in_both_where_it_was_opened() {
    let (thread, chat): (&[&[&str]], &[&[&str]]) =
        (&[&["1.png", "2.png"]], &[&["3.png", "2.png", "4.png"]]);
    let mut rt = opened(thread, chat, "3.png", "");
    let seen = [1, 1, -1, -1].map(|by| stepped(&mut rt, by));
    assert_eq!(seen, ["< 2.png >", "< 4.png", "< 2.png >", "3.png >"]);
    assert_eq!(shows(&opened(thread, chat, "2.png", "chat-")), "< 2.png >");
    assert_eq!(shows(&opened(thread, chat, "2.png", "")), "< 2.png");
}

#[test]
fn a_new_message_moves_nothing_and_brings_its_arrow() {
    let mut rt = opened(&[&["1.png", "2.png"]], &[], "1.png", "");
    assert_eq!(stepped(&mut rt, 1), "< 2.png");
    let more = said_with(&[&["1.png", "2.png"], &["3.png"]]);
    rt.update(|s, _| s.view.regions.insert("thread".into(), more));
    rt.frame(1.0);
    assert_eq!(shows(&rt), "< 2.png >");
    assert_eq!(stepped(&mut rt, 1), "< 3.png");
}

#[test]
fn left_and_right_step_with_a_video_s_seek_track_focused_and_with_nothing_focused() {
    let mut rt = opened(&[&["1.png", "2.mp4", "3.png"]], &[], "1.png", "");
    key(&mut rt, Key::Right);
    assert_eq!(shows(&rt), "< 2.mp4 >");
    let focused = |rt: &Runtime<State>| {
        let mut drawn = rt.elements().into_iter();
        drawn.find(|el| el.focused).and_then(|el| el.key)
    };
    let video = "viewer-med_000000000002";
    assert_eq!(focused(&rt), Some(format!("{video}-play")));
    rt.update(|_, tx| tx.focus(format!("{video}-seek"), true));
    rt.frame(1.0);
    assert_eq!(focused(&rt), Some(format!("{video}-seek")));
    key(&mut rt, Key::Right);
    assert_eq!(shows(&rt), "< 3.png");
    // Its Right is gone with the last file: the keyboard goes to the other arrow.
    assert_eq!(focused(&rt).as_deref(), Some("viewer-previous"));
    rt.update(|_, tx| tx.blur());
    rt.frame(1.0);
    key(&mut rt, Key::Left);
    assert_eq!(shows(&rt), "< 2.mp4 >");
    rt.key(KeyEvent {
        key: Key::Left,
        mods: Mods {
            alt: true,
            ..Mods::default()
        },
    });
    assert_eq!(shows(&rt), "< 2.mp4 >", "Alt+Left is the window's Back");
}

#[test]
fn a_short_window_keeps_the_controls_their_width() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    press(&mut rt, &format!("media-{}-bigger", files[0].id));
    rt.set_viewport((900.0, 300.0), 1.0);
    rt.frame(1.0);
    rt.frame(1.0);
    let video = format!("viewer-{}-video", files[0].id);
    let mut drawn = rt.elements().into_iter();
    let video = drawn.find(|el| el.key.as_deref() == Some(video.as_str()));
    // Its 123 points of height alone would make it 219 wide, and the seek track under it none.
    assert_eq!(video.expect("the video").rect[2], 480.0);
}
