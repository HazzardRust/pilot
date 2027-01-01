//! deck-media S6 (spec 1, 15; §2a E1 E3 E5 E10 E18): files dropped on Rune's reply box. A folder, a fifth file
//! and a file already attached are refused in the window before any upload; the deck's own refusal of an upload
//! reaches the chip word for word.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::support;

use pilot_deck::app::State;
use pilot_deck::client::{Client, Refusal};
use pilot_deck::regions::Locals;
use pilot_deck::regions::media::{self, Chip, ChipState};
use rune::{Env, Runtime};
use serde_json::json;

pub const ITEM: &str = "itm_0123456789ab";

/// A fresh dir of this test's own under the OS temp folder.
pub fn scratch_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pilot-rune-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a scratch dir");
    dir
}

/// One upload: its item, its name and its bytes.
type Upload = (String, String, Vec<u8>);

/// A stand-in deck that keeps each upload's item, name and bytes, and refuses it, or, while `down`, hangs up unanswered.
pub struct Deck {
    pub dir: PathBuf,
    pub got: Arc<Mutex<Vec<Upload>>>,
    pub down: Arc<AtomicBool>,
    pub state: State,
}

impl Drop for Deck {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

pub fn deck(name: &str) -> Deck {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("its address").port();
    let (got, down) = (
        Arc::new(Mutex::new(Vec::new())),
        Arc::<AtomicBool>::default(),
    );
    let (keep, hang_up) = (got.clone(), down.clone());
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let mut reader = BufReader::new(stream.try_clone().expect("a second handle"));
            let mut head = String::new();
            let _ = reader.read_line(&mut head);
            let query = |key: &str| {
                let mut parts = head.split(['?', '&', ' ']);
                parts
                    .find_map(|part| part.strip_prefix(key))
                    .unwrap_or("")
                    .to_string()
            };
            let (mut length, mut line) = (0, String::new());
            while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                if let Some((key, value)) = line.split_once(':')
                    && key.eq_ignore_ascii_case("content-length")
                {
                    length = value.trim().parse().unwrap_or(0);
                }
                line.clear();
            }
            let mut body = Vec::new();
            let _ = (&mut reader).take(length).read_to_end(&mut body);
            keep.lock()
                .unwrap()
                .push((query("item="), query("name="), body));
            if hang_up.load(Ordering::Relaxed) {
                continue;
            }
            let said = r#"{"error":"refused by the stand-in"}"#;
            let _ = write!(
                stream,
                "HTTP/1.1 400 Bad Request\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{said}",
                said.len()
            );
        }
    });
    let dir = scratch_dir(name);
    let mut state = State::default();
    state.pending.deck = Some(Arc::new(client_at(&dir, port)));
    Deck {
        dir,
        got,
        down,
        state,
    }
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

/// Polls until no chip of either box is on its way up, or fails after 15 seconds: longer than the client's own 5,
/// so an upload that ran out of time is answered as stopped first.
pub fn settle(s: &mut State) {
    let start = Instant::now();
    let flying = |s: &State| {
        let mut chips = s.regions.reply.chips.iter().chain(&s.regions.chat.chips);
        chips.any(|chip| chip.state == ChipState::Uploading)
    };
    while flying(s) {
        media::poll(s);
        assert!(
            start.elapsed() < Duration::from_secs(15),
            "not answered within 15 s"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// The reply box's chips and note, as `reply::draw` names them.
pub fn reply_box(r: &mut Locals) -> (&mut Vec<Chip>, &mut Option<String>) {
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
    let mut deck = deck("media-drop-refuse");
    let folder = deck.dir.join("shots");
    std::fs::create_dir_all(&folder).expect("a folder");
    let files: Vec<PathBuf> = (1..=5)
        .map(|n| {
            let path = deck.dir.join(format!("f{n}.png"));
            std::fs::write(&path, [n as u8; 8]).expect("a file");
            path
        })
        .collect();
    let s = &mut deck.state;

    media::drop_files(s, ITEM, &[folder], reply_box);
    media::drop_files(s, ITEM, &files, reply_box);
    // The note is the drop's own: the next drop starts it afresh, as the page's does.
    assert_eq!(
        s.regions.reply.note.as_deref(),
        Some("A reply takes at most 4 files.")
    );
    media::drop_files(s, ITEM, &files[..1], reply_box);
    settle(s);

    assert_eq!(
        refused(s, "shots").as_deref(),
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
        refused(s, "f1.png").as_deref(),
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
    let got = deck.got.lock().unwrap();
    let mut asked: Vec<_> = got.iter().map(|(_, name, _)| name.as_str()).collect();
    asked.sort();
    assert_eq!(
        asked,
        ["f1.png", "f2.png", "f3.png", "f4.png"],
        "no request for the folder, the fifth or the repeat"
    );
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
