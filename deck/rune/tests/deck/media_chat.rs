//! deck-media S21 (spec 1, 3; §2a E3 E5 E6 E17 E18): the chat draws its messages' files and takes dropped ones, on
//! a scratch deck's own chat thread, in the whole window.

use std::path::PathBuf;
use std::sync::Arc;

use crate::chat::{a_deck_with_a_chat, chat_id, ctrl_enter, view_of};
use crate::media_viewer::{frame_until, key, mp4, png, press};
use crate::support;

use pilot_deck::act::Action;
use pilot_deck::app::{self, State};
use pilot_deck::client::{Descriptor, Query};
use pilot_deck::regions::media::{self, ChipState};
use rune::{Env, Ime, Key, Runtime};

/// The window on a scratch deck whose chat holds one message of `files` under `text`, at home or on the chat's own
/// thread, and what the test needs to say more: the chat's id and the files.
struct Window {
    deck: support::Scratch,
    rt: Runtime<State>,
    chat: String,
    files: Vec<Descriptor>,
}

fn window(files: &[(&str, Vec<u8>)], on_its_thread: bool) -> Window {
    let deck = support::Scratch::start();
    let repo = a_deck_with_a_chat(&deck);
    let client = Arc::new(support::client_for(&deck));
    let chat = chat_id(&view_of(&client, &repo));
    let upload = |(name, bytes): &(&str, Vec<u8>)| {
        let taken = client.upload(&chat, name, bytes.clone());
        taken.expect("the deck takes the file")
    };
    let files: Vec<Descriptor> = files.iter().map(upload).collect();
    if !files.is_empty() {
        let said = Action::Reply {
            id: chat.clone(),
            text: "look at these".into(),
            choice: None,
            files: files.iter().map(|file| file.id.clone()).collect(),
        };
        client.act(&said).expect("the message posts");
    }
    let mut s = State {
        query: Query {
            run: Some(repo),
            ..Query::default()
        },
        ..State::default()
    };
    if on_its_thread {
        s.query.screen = "thread".into();
        s.query.id = Some(chat.clone());
    }
    s.view = client.view(&s.query).expect("the view");
    s.pending.deck = Some(client);
    let mut rt = Runtime::new(s, app::view, (1280.0, 1600.0), Env::new(true, 1.0));
    rt.poll = Some(app::poll);
    rt.frame(0.0);
    rt.frame(1.0);
    Window {
        deck,
        rt,
        chat,
        files,
    }
}

fn rect(rt: &Runtime<State>, key: &str) -> [f32; 4] {
    let mut drawn = rt.elements().into_iter();
    let el = drawn.find(|el| el.key.as_deref() == Some(key));
    el.unwrap_or_else(|| panic!("{key} is drawn")).rect
}

fn count(rt: &Runtime<State>, key: &str) -> usize {
    let drawn = rt.elements().into_iter();
    drawn.filter(|el| el.key.as_deref() == Some(key)).count()
}

fn says(rt: &Runtime<State>, words: &str) -> bool {
    let mut drawn = rt.elements().into_iter().filter_map(|el| el.text);
    drawn.any(|text| text.contains(words))
}

/// Drops `paths` in the middle of the chat's own box.
fn drop_on_chat(rt: &mut Runtime<State>, paths: &[PathBuf]) {
    let at = rt.find("chat-draft").expect("the chat's box");
    rt.drop_files(paths.to_vec(), Some(at));
    rt.frame(1.0);
    rt.frame(1.0);
}

fn file(w: &Window, name: &str) -> PathBuf {
    let path = w.deck.dir.join(name);
    std::fs::write(&path, png()).expect("a file");
    path
}

fn uploaded(rt: &mut Runtime<State>) {
    frame_until(rt, "the uploads are answered", |rt| {
        let mut chips = rt.state.regions.chat.chips.iter();
        chips.all(|chip| chip.state != ChipState::Uploading)
    });
}

fn sent(rt: &mut Runtime<State>) {
    assert!(rt.state.regions.chat.sending(), "Send posts");
    frame_until(rt, "the send is answered", |rt| {
        !rt.state.regions.chat.sending()
    });
    assert_eq!(rt.state.regions.chat.refused, None);
}

/// The media ids of the files on the deck's chat, asked for afresh.
fn sent_files(w: &Window) -> Vec<String> {
    let deck = w.rt.state.pending.deck.as_ref().expect("a client");
    let view = deck.view(&w.rt.state.query).expect("the view");
    media::files(&view)
        .into_iter()
        .map(|file| file.id)
        .collect()
}

#[test]
fn a_chat_message_draws_its_files() {
    let Window { rt, files, .. } = &mut window(&[("walk.png", png()), ("clip.mp4", mp4())], false);
    let (picture, clip) = (
        format!("media-{}", files[0].id),
        format!("media-{}", files[1].id),
    );
    frame_until(rt, "the picture is drawn", |rt| rt.find(&picture).is_some());
    rt.frame(1.0);
    assert!(says(rt, "walk.png (") && says(rt, "clip.mp4 ("));

    // The clip's box fits the narrow pane, with no blank room kept under it.
    let [px, _, pw, _] = rect(rt, "panel-chat");
    let [x, y, w, h] = rect(rt, &format!("{clip}-video"));
    assert!(x >= px && x + w <= px + pw, "{w} wide in {pw}");
    assert!((w / h - 16.0 / 9.0).abs() < 0.02, "{w} by {h}");
    let controls = rect(rt, &format!("{clip}-play"));
    assert!(y > rect(rt, &picture)[1]);
    let under = controls[1] - (y + h);
    assert!(under < 50.0, "{under} between the box and its controls");
    let [_, top, _, tall] = rect(rt, &clip);
    let name = rect(rt, &format!("{clip}-download"));
    let blank = top + tall - (name[1] + name[3]);
    assert!(blank < 10.0, "{blank} blank under the name");
}

#[test]
fn a_long_log_name_leaves_its_download_in_the_chat() {
    let name = "a server log with a very long name, taken on 2026-12-23.log";
    let Window { rt, files, .. } = &mut window(&[(name, b"one line\n".to_vec())], false);
    let [px, _, pw, _] = rect(rt, "chat");
    let [x, _, w, _] = rect(rt, &format!("media-{}-download", files[0].id));
    assert!(x + w <= px + pw, "{x} + {w} in {px} + {pw}");
}

/// A 600 by 100 picture: a GIF's screen of that size with one pixel drawn on it.
fn wide() -> Vec<u8> {
    [
        &b"GIF89a\x58\x02\x64\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff"[..],
        b"\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02\x44\x01\x00\x3b",
    ]
    .concat()
}

#[test]
fn a_picture_wider_than_the_chat_is_drawn_whole() {
    let Window { rt, files, .. } = &mut window(&[("wide.gif", wide())], false);
    let picture = format!("media-{}", files[0].id);
    frame_until(rt, "the picture is drawn", |rt| {
        rt.find(&format!("{picture}-open")).is_some()
    });
    rt.frame(1.0);
    let [px, _, pw, _] = rect(rt, "panel-chat");
    let [x, _, w, h] = rect(rt, &picture);
    assert!(x >= px && x + w <= px + pw, "{w} wide in {pw}");
    assert!((w / h - 6.0).abs() < 0.1, "{w} by {h}");
    let [_, _, _, room] = rect(rt, &format!("{picture}-open"));
    assert!((room - h).abs() < 1.0, "{room} kept for {h}");
}

#[test]
fn a_clip_also_in_the_open_thread_is_drawn_once() {
    let Window { rt, files, .. } = &mut window(&[("clip.mp4", mp4())], true);
    let id = &files[0].id;
    assert_eq!(count(rt, &format!("media-{id}-video")), 1, "the thread's");
    let held = format!("chat-media-{id}-video");
    let [_, _, w, h] = rect(rt, &held);
    assert!(w > 0.0 && h > 0.0, "the chat holds its room");
    // Once the thread is left the chat draws it.
    rt.update(|s, _| {
        s.view.regions.remove("thread");
    });
    rt.frame(1.0);
    rt.frame(1.0);
    assert_eq!(count(rt, &held), 0);
    assert_eq!(count(rt, &format!("media-{id}-video")), 1, "the chat's");
}

#[test]
fn a_chat_picture_is_fetched_once_and_kept_while_the_chat_is_drawn() {
    let Window {
        deck, rt, files, ..
    } = &mut window(&[("walk.png", png())], false);
    let picture = format!("media-{}-open", files[0].id);
    let drawn = |rt: &Runtime<State>| rt.find(&picture).is_some();
    frame_until(rt, "the picture is drawn", drawn);

    // Port 9 answers no deck: a second fetch would say the picture could not be shown.
    rt.state.pending.deck = Some(Arc::new(support::client_on(deck, 9)));
    for _ in 0..20 {
        std::thread::sleep(std::time::Duration::from_millis(20));
        rt.frame(1.0 / 60.0);
        assert!(drawn(rt), "kept across polls");
    }
    // Folded away, nobody sees it: let go, and asked for again when the chat is back.
    rt.state.prefs.folded_panels.insert("chat".into());
    rt.frame(1.0);
    rt.state.prefs.folded_panels.remove("chat");
    let said = format!("media-{}-said", files[0].id);
    frame_until(rt, "it is asked for again", |rt| rt.find(&said).is_some());
}

#[test]
fn a_chat_clip_plays_on_until_the_chat_is_folded() {
    let Window { rt, files, .. } = &mut window(&[("tone.wav", support::wav(30))], false);
    let id = files[0].id.clone();
    press(rt, &format!("media-{id}-play"));
    let playing = |rt: &Runtime<State>| {
        let player = rt.state.regions.media.player(&id);
        player.is_some_and(|player| player.is_playing() && player.time() > 0.05)
    };
    frame_until(rt, "the clip plays", playing);
    for _ in 0..5 {
        rt.frame(1.0 / 60.0);
        assert!(playing(rt), "a poll leaves it playing");
    }
    rt.state.prefs.folded_panels.insert("chat".into());
    rt.frame(1.0);
    assert!(!playing(rt), "nobody can reach its Pause");
}

/// The kept chat follows its clip: while it plays, once it is paused, and on a seek while it stands still.
#[test]
fn a_chat_clips_time_is_drawn_as_it_moves() {
    let Window { rt, files, .. } = &mut window(&[("tone.wav", support::wav(30))], false);
    let clip = format!("media-{}", files[0].id);
    press(rt, &format!("{clip}-play"));
    frame_until(rt, "a second played", |rt| says(rt, "0:01 / 0:30"));
    press(rt, &format!("{clip}-play"));
    let play = |rt: &Runtime<State>| {
        let mut drawn = rt.elements().into_iter();
        drawn.any(|el| {
            el.key.as_ref() == Some(&format!("{clip}-play")) && el.label.as_deref() == Some("Play")
        })
    };
    frame_until(rt, "Play is offered again", play);
    press(rt, &format!("{clip}-seek"));
    assert!(says(rt, "0:15 / 0:30"), "the seek is drawn at once");
    // The second key moves neither the focus nor the pointer, so only the clip's time is new.
    for time in ["0:20 / 0:30", "0:25 / 0:30"] {
        key(rt, Key::Right);
        assert!(says(rt, time), "{time} is drawn");
    }
}

/// What is typed in the kept chat's box is drawn at once.
#[test]
fn a_draft_typed_in_the_chat_is_drawn() {
    let Window { rt, .. } = &mut window(&[], false);
    press(rt, "chat-draft");
    rt.ime(Ime::Commit("hey".into()));
    rt.frame(1.0 / 60.0);
    assert!(says(rt, "hey"), "the draft is drawn");
}

#[test]
fn a_clips_controls_and_a_chips_buttons_fit_the_narrow_pane() {
    let mut w = window(
        &[("tone.wav", support::wav(30)), ("clip.mp4", mp4())],
        false,
    );
    let [px, _, pw, _] = rect(&w.rt, "chat");
    let inside = |rt: &Runtime<State>, key: &str| {
        let [x, _, wide, _] = rect(rt, key);
        assert!(x >= px && x + wide <= px + pw, "{key}: {x} + {wide}");
        wide
    };
    inside(&w.rt, &format!("media-{}-bigger", w.files[1].id));
    let tone = format!("media-{}", w.files[0].id);
    // The two clips are taller than the chat, which starts at its newest line: the first one's Play is a scroll up.
    let [x, y, wide, tall] = rect(&w.rt, "chat-messages");
    w.rt.wheel(x + wide / 2.0, y + tall / 2.0, 500.0);
    w.rt.frame(1.0);
    let play = rect(&w.rt, &format!("{tone}-play"));
    assert!(play[1] >= y && play[1] + play[3] <= y + tall, "{play:?}");
    press(&mut w.rt, &format!("{tone}-play"));
    let volume = format!("{tone}-volume");
    let id = w.files[0].id.clone();
    frame_until(&mut w.rt, "it plays", |rt| {
        rt.state.regions.media.player(&id).is_some()
    });
    inside(&w.rt, &volume);
    let seek = inside(&w.rt, &format!("{tone}-seek"));
    assert!(seek > 40.0, "{seek} to seek in");

    let long = file(&w, "a screenshot with a long name, taken on 2026-12-23.png");
    let folder = w.deck.dir.join("shots");
    std::fs::create_dir_all(&folder).expect("a folder");
    drop_on_chat(&mut w.rt, &[long, folder]);
    let chips = w.rt.state.regions.chat.chips.iter();
    for key in chips.map(|chip| chip.key).collect::<Vec<_>>() {
        inside(&w.rt, &format!("chip-{key}-remove"));
    }
    let refused = w.rt.state.regions.chat.chips[1].key;
    inside(&w.rt, &format!("chip-{refused}-why"));
}

#[test]
fn the_chat_box_takes_dropped_files() {
    let mut w = window(&[], false);
    let folder = w.deck.dir.join("shots");
    std::fs::create_dir_all(&folder).expect("a folder");
    let files: Vec<PathBuf> = (1..=5).map(|n| file(&w, &format!("f{n}.png"))).collect();

    drop_on_chat(&mut w.rt, &[folder]);
    assert!(says(
        &w.rt,
        "Folders can't be attached; drop the files inside."
    ));
    drop_on_chat(&mut w.rt, &files);
    assert!(says(&w.rt, "A reply takes at most 4 files."));
    assert!(!says(&w.rt, "f5.png"), "a fifth gets no chip");
    drop_on_chat(&mut w.rt, &files[..1]);
    assert!(says(&w.rt, "f1.png is already attached."));
    assert!(
        w.rt.state.regions.reply.chips.is_empty(),
        "not the reply box's"
    );

    uploaded(&mut w.rt);
    let ids: Vec<String> = media::taken(&w.rt.state.regions.chat.chips)
        .map(|(_, id)| id)
        .collect();
    assert_eq!(ids.len(), 4);
    w.rt.state.regions.chat.draft = rune::TextEdit::new("look");
    w.rt.frame(1.0);
    press(&mut w.rt, "chat-send");
    sent(&mut w.rt);
    assert_eq!(sent_files(&w), ids);
    let left = w.rt.state.regions.chat.chips.iter();
    let left: Vec<&str> = left.map(|chip| chip.name.as_str()).collect();
    // What was refused stays with its reason, as on the reply box.
    assert_eq!(left, ["shots", "f1.png"]);
}

#[test]
fn files_alone_are_sent() {
    let mut w = window(&[], false);
    let first = file(&w, "first.png");
    drop_on_chat(&mut w.rt, &[first]);
    uploaded(&mut w.rt);
    // The real upload is answered too soon to press Send during it, so its state is put back for one press.
    let chip = &mut w.rt.state.regions.chat.chips[0];
    let taken = std::mem::replace(&mut chip.state, ChipState::Uploading);
    press(&mut w.rt, "chat-send");
    assert!(!w.rt.state.regions.chat.sending(), "Send waits for it");
    assert!(says(&w.rt, "Uploading 1 of 1…"));
    // Nor by the keys, with words in the box: the message would leave its file behind.
    w.rt.state.regions.chat.draft = rune::TextEdit::new("look");
    press(&mut w.rt, "chat-draft");
    ctrl_enter(&mut w.rt);
    assert!(!w.rt.state.regions.chat.sending(), "Ctrl+Enter waits too");
    w.rt.state.regions.chat.draft.clear();
    w.rt.state.regions.chat.chips[0].state = taken;

    press(&mut w.rt, "chat-send");
    // Dropped while the send is out: it waits for the next message.
    let late = file(&w, "late.png");
    let id = w.chat.clone();
    media::drop_files(&mut w.rt.state, &id, &[late], |r| {
        let note = r.chat.notes.entry(id.clone()).or_default();
        (&mut r.chat.chips, note)
    });
    sent(&mut w.rt);
    assert_eq!(sent_files(&w).len(), 1);
    let left = w.rt.state.regions.chat.chips.iter();
    let left: Vec<&str> = left.map(|chip| chip.name.as_str()).collect();
    assert_eq!(left, ["late.png"]);
}

#[test]
fn a_file_dropped_on_one_decks_chat_is_not_sent_to_anothers() {
    let mut w = window(&[], false);
    let first = file(&w, "first.png");
    drop_on_chat(&mut w.rt, &[first]);
    uploaded(&mut w.rt);
    let chat = w.rt.state.view.regions["chat"].clone();
    let mut other = chat.clone();
    other["id"] = "itm_0000000000a1".into();
    let shows = |rt: &mut Runtime<State>, chat: serde_json::Value| {
        rt.update(|s, _| {
            s.view.regions.insert("chat".into(), chat);
        });
        rt.frame(1.0);
    };
    shows(&mut w.rt, other);
    w.rt.frame(1.0);
    assert!(!says(&w.rt, "first.png"), "not this chat's");
    press(&mut w.rt, "chat-send");
    assert!(!w.rt.state.regions.chat.sending(), "nothing to send here");
    shows(&mut w.rt, chat);
    w.rt.frame(1.0);
    assert!(says(&w.rt, "first.png"), "back with its own chat");
}

#[test]
fn a_note_stays_with_the_chat_it_was_raised_on() {
    const NOTE: &str = "A reply takes at most 4 files.";
    let mut w = window(&[], false);
    let files: Vec<PathBuf> = (1..=5).map(|n| file(&w, &format!("f{n}.png"))).collect();
    let chat = w.rt.state.view.regions["chat"].clone();
    let mut other = chat.clone();
    other["id"] = "itm_0000000000a1".into();
    let shows = |rt: &mut Runtime<State>, chat: serde_json::Value| {
        rt.update(|s, _| {
            s.view.regions.insert("chat".into(), chat);
        });
        rt.frame(1.0);
        rt.frame(1.0);
    };
    shows(&mut w.rt, other.clone());
    drop_on_chat(&mut w.rt, &files[..1]);
    shows(&mut w.rt, chat.clone());
    drop_on_chat(&mut w.rt, &files);
    assert!(says(&w.rt, NOTE));
    shows(&mut w.rt, other);
    assert!(says(&w.rt, "f1.png"), "the other chat's own chip");
    assert!(!says(&w.rt, NOTE), "not the other chat's note");
    drop_on_chat(&mut w.rt, &files[1..2]);
    shows(&mut w.rt, chat);
    assert!(says(&w.rt, NOTE), "back with its own chat");
}

#[test]
fn closing_the_viewer_gives_focus_back_to_the_chats_button() {
    let Window { rt, files, .. } = &mut window(&[("clip.mp4", mp4())], true);
    let bigger = format!("chat-media-{}-bigger", files[0].id);
    press(rt, &bigger);
    assert!(rt.state.regions.media.front.is_some(), "it opens");
    key(rt, Key::Escape);
    rt.frame(1.0);
    assert!(rt.state.regions.media.front.is_none(), "it closes");
    let focused = rt.elements().into_iter().find(|el| el.focused);
    assert_eq!(focused.and_then(|el| el.key), Some(bigger));
}
