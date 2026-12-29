//! deck-media S6 (spec 1, 15; §2a E1 E3 E5 E10 E18): files dropped on Rune's reply box. A folder, a fifth file
//! and a file already attached are refused in the window before any upload; the deck's own refusal of an upload
//! reaches the chip word for word.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::support;

use pilot_deck::app::State;
use pilot_deck::client::{Client, Refusal};
use pilot_deck::regions::Locals;
use pilot_deck::regions::media::{self, Chip, ChipState};
use rune::{Env, Runtime};
use serde_json::json;

const ITEM: &str = "itm_0123456789ab";

/// A fresh dir of this test's own under the OS temp folder.
pub fn scratch_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pilot-rune-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a scratch dir");
    dir
}

/// A stand-in deck on its own port: it records each upload's `name` and refuses it, so nothing is stored.
fn recording_deck() -> (u16, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("its address").port();
    let names = Arc::new(Mutex::new(Vec::new()));
    let seen = names.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut reader = BufReader::new(stream.try_clone().expect("a second handle"));
            let mut head = String::new();
            let _ = reader.read_line(&mut head);
            if let Some(name) = head
                .split(['?', '&', ' '])
                .find_map(|part| part.strip_prefix("name="))
            {
                seen.lock().unwrap().push(name.to_string());
            }
            // Read the whole request before answering: a socket closed with bytes unread resets on
            // Windows, and the client would see a stopped upload instead of the refusal.
            let mut length = 0;
            let mut line = String::new();
            while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                if let Some((key, value)) = line.split_once(':')
                    && key.eq_ignore_ascii_case("content-length")
                {
                    length = value.trim().parse().unwrap_or(0);
                }
                line.clear();
            }
            let _ = std::io::copy(&mut (&mut reader).take(length), &mut std::io::sink());
            let body = r#"{"error":"refused by the stand-in"}"#;
            let mut stream = stream;
            let _ = write!(
                stream,
                "HTTP/1.1 400 Bad Request\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
        }
    });
    (port, names)
}

/// A Rune client on `port` with a store dir holding a secret, read from the environment as the window reads it.
pub fn client_at(dir: &Path, port: u16) -> Client {
    std::fs::write(dir.join("deck.secret"), "a".repeat(64)).expect("a secret");
    let _held = support::ENV
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // SAFETY: every test that touches the environment does it holding `ENV`.
    unsafe {
        std::env::set_var("PILOT_DECK_DIR", dir);
        std::env::set_var("PILOT_DECK_PORT", port.to_string());
    }
    let made = Client::from_env();
    support::reset_deck_env();
    made.expect("a loopback client")
}

/// Polls the window's media until no chip of the open box is on its way up, or fails after five seconds.
fn settle(s: &mut State) {
    let start = Instant::now();
    while s
        .regions
        .reply
        .chips
        .iter()
        .any(|chip| chip.state == ChipState::Uploading)
    {
        media::poll(s);
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "uploads not answered within 5 s"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// The reply box's chips and note, as `reply::draw` names them.
fn reply_box(r: &mut Locals) -> (&mut Vec<Chip>, &mut Option<String>) {
    (&mut r.reply.chips, &mut r.reply.note)
}

fn refused(s: &State, name: &str) -> Option<String> {
    s.regions
        .reply
        .chips
        .iter()
        .find(|chip| chip.name == name)
        .and_then(|chip| match &chip.state {
            ChipState::Refused { said, .. } => Some(said.clone()),
            _ => None,
        })
}

#[test]
fn a_folder_or_a_fifth_file_is_refused_before_upload() {
    let dir = scratch_dir("media-drop-refuse");
    let (port, names) = recording_deck();
    let mut s = State::default();
    s.pending.deck = Some(Arc::new(client_at(&dir, port)));
    let folder = dir.join("shots");
    std::fs::create_dir_all(&folder).expect("a folder");
    let files: Vec<PathBuf> = (1..=5)
        .map(|n| {
            let path = dir.join(format!("f{n}.png"));
            std::fs::write(&path, [n as u8; 8]).expect("a file");
            path
        })
        .collect();

    media::drop_files(&mut s, ITEM, &[folder], reply_box);
    media::drop_files(&mut s, ITEM, &files, reply_box);
    // The note is the drop's own: the next drop starts it afresh, as the page's does.
    assert_eq!(
        s.regions.reply.note.as_deref(),
        Some("A reply takes at most 4 files.")
    );
    media::drop_files(&mut s, ITEM, &files[..1], reply_box);
    settle(&mut s);

    assert_eq!(
        refused(&s, "shots").as_deref(),
        Some("Folders can't be attached; drop the files inside.")
    );
    assert!(
        !s.regions
            .reply
            .chips
            .iter()
            .any(|chip| chip.name == "f5.png"),
        "a fifth gets no chip"
    );
    let twice: Vec<_> = s
        .regions
        .reply
        .chips
        .iter()
        .filter(|chip| chip.name == "f1.png")
        .collect();
    assert_eq!(twice.len(), 2);
    assert_eq!(
        refused(&s, "f1.png").as_deref(),
        Some("refused by the stand-in"),
        "the first f1 went up"
    );
    assert!(
        matches!(&twice[1].state, ChipState::Refused { said, .. } if said == "f1.png is already attached."),
        "the second f1 is refused in the window: {:?}",
        twice[1].state
    );
    // Give a stray request time to arrive before counting.
    std::thread::sleep(Duration::from_millis(200));
    let mut asked = names.lock().unwrap().clone();
    asked.sort();
    assert_eq!(
        asked,
        ["f1.png", "f2.png", "f3.png", "f4.png"],
        "no request for the folder, the fifth or the repeat"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn only_a_media_layout_url_is_fetched() {
    // L3: the one shape a picture's url may take; anything else is never fetched nor read.
    assert!(pilot_deck::client::is_media_url(
        "/media/itm_0123456789ab/med_abcdef012345.png"
    ));
    for url in [
        "/media/itm_0123456789ab/med_abcdef012345.exe",
        "/media/itm_0123456789ab/../../deck.secret",
        "/media/itm_0123456789ab/med_abcdef01234.png",
        "/media/itm_0123456789AB/med_abcdef012345.png",
        "http://elsewhere/media/itm_0123456789ab/med_abcdef012345.png",
        "C:/Users/me/holiday.png",
        "",
    ] {
        assert!(!pilot_deck::client::is_media_url(url), "{url} is refused");
    }
}

#[test]
fn a_refusal_from_the_deck_shows_on_the_chip() {
    // §2a E10, word for word.
    let said = "notes.png is not a PNG: its contents are not a kind the deck shows.";
    let deck = support::Scratch::start();
    let id = support::question(&deck, "C:/work/alpha");
    let client = Arc::new(support::client_for(&deck));

    let answer = client.upload(&id, "notes.png", b"plain words, not a picture".to_vec());
    assert!(
        matches!(&answer, Err(Refusal::Said(text)) if text == said),
        "{answer:?}"
    );

    let dir = scratch_dir("media-drop-415");
    let path = dir.join("notes.png");
    std::fs::write(&path, "plain words, not a picture").expect("a file");
    let mut s = State::default();
    s.pending.deck = Some(client);
    s.view
        .regions
        .insert("reply".into(), json!({ "mode": "reply", "id": id }));
    media::drop_files(&mut s, &id, &[path], reply_box);
    settle(&mut s);
    assert_eq!(refused(&s, "notes.png").as_deref(), Some(said));

    let reply_only = |s: &State, cx: &mut rune::Cx<State>| {
        let none = serde_json::Value::Null;
        pilot_deck::regions::reply::draw(
            s.view.regions.get("reply").unwrap_or(&none),
            &s.regions.reply,
            cx,
        )
    };
    let mut rt = Runtime::new(s, reply_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let drawn: Vec<String> = rt.elements().into_iter().filter_map(|e| e.text).collect();
    assert!(
        drawn.iter().any(|text| text == said),
        "the chip draws the deck's sentence: {drawn:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}
