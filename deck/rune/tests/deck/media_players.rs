//! deck-media S7 (spec 3, 15; §2a E10, E11): Rune's players. A clip's player is kept by media id across view
//! refetches, its controls' arithmetic clamps to the clip, and a clip the window cannot show offers the thread
//! in the browser with no secret in the link.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::media_viewer::{self, frame_until, mp4, press, window_with};
use crate::support::{self, wav};

use pilot_deck::act::Action;
use pilot_deck::app::State;
use pilot_deck::client::{Descriptor, Query};
use pilot_deck::regions::media::{self, seek_to, step_seek};
use rune::{Env, Key, KeyEvent, Mods, Player, Runtime};

fn scratch_file(name: &str, bytes: &[u8]) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pilot-rune-players-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("a scratch dir");
    let path = dir.join(name);
    std::fs::write(&path, bytes).expect("a scratch file");
    path
}

/// A question thread on a scratch deck with one reply carrying `name`: the deck, the thread's id and the
/// window's state with the thread's view.
fn thread_with_clip(name: &str, bytes: Vec<u8>) -> (support::Scratch, String, Descriptor, State) {
    let deck = support::Scratch::start();
    let id = support::question(&deck, "C:/work/alpha");
    let client = Arc::new(support::client_for(&deck));
    let file = client
        .upload(&id, name, bytes)
        .expect("the deck takes the clip");
    client
        .act(&Action::Reply {
            id: id.clone(),
            text: "the recording".into(),
            choice: None,
            files: vec![file.id.clone()],
        })
        .expect("the reply posts");
    let mut s = State::default();
    s.pending.deck = Some(client);
    s.view = view_of(&s, &id);
    (deck, id, file, s)
}

fn view_of(s: &State, id: &str) -> pilot_deck::client::View {
    let query = Query {
        screen: "thread".into(),
        id: Some(id.to_string()),
        ..Query::default()
    };
    s.pending
        .deck
        .as_ref()
        .expect("a client")
        .view(&query)
        .expect("the thread's view")
}

fn poll_until(s: &mut State, what: &str, done: impl Fn(&State) -> bool) {
    let start = Instant::now();
    while !done(s) {
        media::poll(s);
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "{what} within 10 s"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_refetch_keeps_the_same_player() {
    let (_deck, id, file, mut s) = thread_with_clip("tone.wav", wav(4));
    media::poll(&mut s);
    assert!(
        s.regions.media.player(&file.id).is_none(),
        "nothing loads until play (E11)"
    );

    media::play(&mut s, &file);
    poll_until(&mut s, "the clip is fetched", |s| {
        s.regions.media.player(&file.id).is_some()
    });
    let first = s.regions.media.player(&file.id).expect("a player").clone();
    first.set_volume(0.25);

    for _ in 0..2 {
        s.view = view_of(&s, &id);
        media::poll(&mut s);
    }
    let kept = s.regions.media.player(&file.id).expect("still a player");
    // A player made afresh would start at full volume.
    assert_eq!(kept.volume(), 0.25, "the same player across two refetches");
}

#[test]
fn a_dropped_clip_leaves_no_copy() {
    // N5: the copy Play fetched goes with its player, at the latest when the window closes.
    let (_deck, _id, file, mut s) = thread_with_clip("tone.wav", wav(1));
    media::play(&mut s, &file);
    poll_until(&mut s, "the clip is fetched", |s| {
        s.regions.media.player(&file.id).is_some()
    });
    // The dir's name is not to be guessed, so the copy is looked for in every window's.
    let name = file.url.rsplit('/').next().expect("a file name");
    let dirs = std::fs::read_dir(std::env::temp_dir()).expect("the temp folder");
    let copy = dirs
        .flatten()
        .filter(|dir| {
            dir.file_name()
                .to_string_lossy()
                .starts_with("pilot-deck-media-")
        })
        .map(|dir| dir.path().join(name))
        .find(|copy| copy.exists())
        .expect("Play fetched a copy");

    media::forget_clips(&mut s);
    assert!(
        s.regions.media.player(&file.id).is_none(),
        "the player went"
    );
    assert!(!copy.exists(), "{} is deleted", copy.display());
}

#[test]
fn a_clip_that_failed_is_tried_again_when_its_thread_is_opened_again() {
    let (deck, id, file, mut s) = thread_with_clip("tone.wav", wav(1));
    let live = s.pending.deck.clone();
    // Port 9 (discard) answers no deck, so the fetch fails other than 404.
    s.pending.deck = Some(Arc::new(support::client_on(&deck, 9)));
    media::play(&mut s, &file);
    poll_until(&mut s, "the clip is broken", |s| {
        s.regions.media.is_broken(&file.id)
    });
    s.view = pilot_deck::client::View::default();
    media::poll(&mut s);
    s.pending.deck = live;
    s.view = view_of(&s, &id);
    media::poll(&mut s);
    assert!(!s.regions.media.is_broken(&file.id));
    media::play(&mut s, &file);
    poll_until(&mut s, "the clip plays", |s| {
        s.regions.media.player(&file.id).is_some()
    });
}

/// A 40-minute clip of the window's own making, opened as the window opens a fetched one.
fn forty_minutes() -> Player {
    let path: &Path = &scratch_file("forty.wav", &wav(40 * 60));
    let player = Player::audio(path);
    assert_eq!(
        player.duration().map(f64::round),
        Some(2400.0),
        "a 40 min clip"
    );
    player
}

#[test]
fn seek_arithmetic_clamps() {
    // A headless runtime on this thread gives the clip its clock.
    let _rt = Runtime::new(
        (),
        |_: &(), _: &mut rune::Cx<()>| rune::el(),
        (100.0, 100.0),
        Env::new(true, 1.0),
    );
    let player = forty_minutes();
    seek_to(&player, 1.2);
    assert_eq!(player.time().round(), 2400.0, "past the end is the end");
    seek_to(&player, -0.5);
    assert_eq!(player.time().round(), 0.0, "before the start is the start");
    seek_to(&player, 0.5);
    assert_eq!(player.time().round(), 1200.0, "the middle");

    player.seek(180.0);
    step_seek(&player, 10);
    assert_eq!(player.time().round(), 240.0, "PageUp at 3:00 is 4:00");
    step_seek(&player, -1);
    assert_eq!(player.time().round(), 235.0, "Left is 5 s back");
    player.seek(2398.0);
    step_seek(&player, 10);
    assert_eq!(
        player.time().round(),
        2400.0,
        "a step past the end stops at it"
    );
}

#[test]
fn a_player_offers_no_speed() {
    // Spec 3 as narrowed by the user at Gate 2: play, seek and volume, no speed chips.
    let (_deck, _id, file, mut s) = thread_with_clip("tone.wav", wav(1));
    media::play(&mut s, &file);
    poll_until(&mut s, "the clip is fetched", |s| {
        s.regions.media.player(&file.id).is_some()
    });
    let mut rt = Runtime::new(
        s,
        support::thread_only,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    let key = format!("media-{}", file.id);
    for part in ["play", "seek", "volume"] {
        assert!(
            rt.find(&format!("{key}-{part}")).is_some(),
            "the player has {part}"
        );
    }
    assert!(
        rt.find(&format!("{key}-speed-0")).is_none(),
        "no speed chip"
    );
}

#[test]
fn a_clip_muted_before_its_first_play_plays_silent_and_a_press_on_the_picture_plays_it() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    let key = |part: &str| format!("media-{}-{part}", files[0].id);
    let says = |rt: &Runtime<State>, words: &str| {
        let mut drawn = rt.elements().into_iter().filter_map(|el| el.text);
        drawn.any(|text| text == words)
    };
    assert!(says(&rt, "0:00 / 0:00"), "its time, before any Play");
    press(&mut rt, &key("mute"));
    assert!(rt.state.regions.media.player(&files[0].id).is_none());
    // Down on the volume before it, which reads 0: still silent, not a step under the volume it had.
    rt.set_tab_visits_controls(true);
    let shift = Mods {
        shift: true,
        ..Mods::default()
    };
    rt.key(KeyEvent {
        key: Key::Tab,
        mods: shift,
    });
    rt.frame(1.0);
    media_viewer::key(&mut rt, Key::Down);
    press(&mut rt, &key("video"));
    frame_until(&mut rt, "the press fetched it", |rt| {
        let player = rt.state.regions.media.player(&files[0].id);
        player.is_some_and(|player| player.muted() || player.volume() == 0.0)
    });
}

/// The window goes out of sight or comes back, and polls, as it does on that wake.
fn seen(rt: &mut Runtime<State>, seen: bool) {
    media::seen(&mut rt.state, seen);
    media::poll(&mut rt.state);
}

fn plays(rt: &Runtime<State>, file: &Descriptor) -> bool {
    let player = rt.state.regions.media.player(&file.id);
    player.is_some_and(|player| player.is_playing())
}

/// Presses Play on `file` and polls until it plays, with no draw: a draw would open the test's MP4, which holds
/// no picture, and fail it.
fn play_undrawn(rt: &mut Runtime<State>, file: &Descriptor) {
    media::play(&mut rt.state, file);
    let start = Instant::now();
    while !plays(rt, file) {
        assert!(start.elapsed() < Duration::from_secs(10), "it plays");
        std::thread::sleep(Duration::from_millis(20));
        media::poll(&mut rt.state);
    }
}

#[test]
fn out_of_sight_a_playing_video_waits_and_a_sound_plays_on() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4()), ("tone.wav", wav(30))]);
    let plays = |rt: &Runtime<State>, file: usize| plays(rt, &files[file]);
    for file in &files {
        play_undrawn(&mut rt, file);
    }
    seen(&mut rt, false);
    assert!(!plays(&rt, 0), "the video waits");
    assert!(plays(&rt, 1), "the sound plays on");
    seen(&mut rt, true);
    assert!(plays(&rt, 0) && plays(&rt, 1), "the video plays on");
}

#[test]
fn a_video_paused_by_hand_stays_paused_when_the_window_comes_back() {
    let (_deck, mut rt, files) = window_with(&[("clip.mp4", mp4())]);
    play_undrawn(&mut rt, &files[0]);
    // Held once and back, so an old hold cannot start it again.
    seen(&mut rt, false);
    seen(&mut rt, true);
    media::play(&mut rt.state, &files[0]);
    assert!(!plays(&rt, &files[0]), "paused by hand");
    seen(&mut rt, false);
    seen(&mut rt, true);
    assert!(!plays(&rt, &files[0]), "still paused");
}

#[test]
fn a_log_opens_at_its_own_address_and_downloads() {
    let (deck, mut rt, files) = window_with(&[("server.log", b"one line\n".to_vec())]);
    let key = |part: &str| format!("media-{}-{part}", files[0].id);
    assert!(rt.find(&key("download")).is_some());
    press(&mut rt, &key("open"));
    assert_eq!(
        rt.take_url_requests(),
        [format!("{}{}", deck.url, files[0].url)],
        "the file, with no secret in the link"
    );
}

#[test]
fn a_clip_that_cannot_be_shown_opens_the_thread_without_the_key() {
    // §2a E10: the broken box's "Open in browser" names the thread's page, never `/open?key=`.
    let (deck, id, file, mut s) = thread_with_clip("tone.wav", wav(1));
    // A deck that hangs up: the clip's fetch fails other than 404.
    let gone = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
    let dead = gone.local_addr().expect("its address").port();
    drop(gone);
    s.pending.deck = Some(Arc::new(support::client_on(&deck, dead)));
    media::play(&mut s, &file);
    poll_until(&mut s, "the clip is broken", |s| {
        s.regions.media.is_broken(&file.id)
    });

    let mut rt = Runtime::new(
        s,
        support::thread_only,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    let key = format!("media-{}-browser", file.id);
    let (x, y) = rt.find(&key).expect("the broken box offers the browser");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    let secret = support::secret(&deck);
    let asked = rt.take_url_requests();
    assert_eq!(asked, [format!("http://127.0.0.1:{dead}/thread/{id}")]);
    assert!(
        !asked[0].contains(&secret) && !asked[0].contains("key"),
        "no secret in {}",
        asked[0]
    );
}
