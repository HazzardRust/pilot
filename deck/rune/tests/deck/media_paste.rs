//! paste-files S3 (spec 1, 2, 3, 7; §2.1 E2 E3 E7 E19): Ctrl+V in Rune's reply box and chat takes files, a long
//! text or a lone picture as the drop's own chips, and a file over 50 MB is refused unread. Each paste is driven
//! by `paste_content` or `media::paste`; the clipboard itself is never touched.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::media_drop::{client_at, scratch_dir};
use crate::media_viewer::{key, png, press, window_with};
use crate::{chat, support};

use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::regions::Locals;
use pilot_deck::regions::media::{self, Chip, ChipState, LONG_TEXT, MAX_BYTES};
use rune::clipboard::ClipboardImage;
use rune::{ClipboardContent, Env, Key, Runtime};
use serde_json::json;

const ITEM: &str = "itm_0123456789ab";
const CHAT: &str = "itm_ba9876543210";

/// One upload: its item, its name and its bytes.
type Upload = (String, String, Vec<u8>);

/// A stand-in deck that keeps each upload's item, name and bytes, and refuses it, or, while `down`, hangs up unanswered.
struct Deck {
    dir: PathBuf,
    got: Arc<Mutex<Vec<Upload>>>,
    down: Arc<AtomicBool>,
    state: State,
}

impl Drop for Deck {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn deck(name: &str) -> Deck {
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

/// Polls until no chip of either box is on its way up, or fails after five seconds.
fn settle(s: &mut State) {
    let start = Instant::now();
    let flying = |s: &State| {
        let mut chips = s.regions.reply.chips.iter().chain(&s.regions.chat.chips);
        chips.any(|chip| chip.state == ChipState::Uploading)
    };
    while flying(s) {
        media::poll(s);
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "not answered within 5 s"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn reply_box(r: &mut Locals) -> (&mut Vec<Chip>, &mut Option<String>) {
    (&mut r.reply.chips, &mut r.reply.note)
}

fn paste(s: &mut State, content: &ClipboardContent) -> bool {
    media::paste(s, ITEM, content, reply_box)
}

fn picture() -> ClipboardImage {
    ClipboardImage::from_png(png()).expect("a png")
}

fn names(chips: &[Chip]) -> Vec<&str> {
    chips.iter().map(|chip| chip.name.as_str()).collect()
}

#[test]
fn files_win_then_text_then_a_lone_picture() {
    let mut deck = deck("media-paste-order");
    let files: Vec<PathBuf> = ["a.log", "b.log"].map(|name| deck.dir.join(name)).into();
    for path in &files {
        std::fs::write(path, "words").expect("a file");
    }
    let s = &mut deck.state;

    // Copied cells: their text beside a picture of them (E2). Nothing copied: the field's own.
    let cells = ClipboardContent::new("a\tb").with_image(picture());
    assert!(!paste(s, &cells));
    assert!(!paste(s, &ClipboardContent::default()));
    assert!(s.regions.reply.chips.is_empty());

    // Some systems put a copied file's name beside it as text.
    let copied = ClipboardContent::new("a.log").with_files(files);
    assert!(paste(s, &copied.with_image(picture())));
    assert_eq!(names(&s.regions.reply.chips), ["a.log", "b.log"]);
    let alone = ClipboardContent::default().with_image(picture());
    assert!(paste(s, &alone) && paste(s, &alone));
    settle(s);
    assert_eq!(
        names(&s.regions.reply.chips)[2..],
        ["pasted-image-1.png", "pasted-image-2.png"]
    );
    let got = deck.got.lock().unwrap();
    let sent = got.iter().find(|(_, name, _)| name == "pasted-image-1.png");
    assert!(sent.is_some_and(|(item, _, body)| item == ITEM && *body == png()));
}

#[test]
fn a_text_over_4096_bytes_becomes_a_file() {
    let mut deck = deck("media-paste-long");
    // Two bytes a letter: the limit counts bytes, not characters.
    let at_most = "é".repeat(LONG_TEXT / 2);
    assert_eq!(at_most.len(), 4096);
    assert!(!paste(
        &mut deck.state,
        &ClipboardContent::new(at_most.as_str())
    ));
    let over = format!("{at_most}x");
    assert!(paste(
        &mut deck.state,
        &ClipboardContent::new(over.as_str())
    ));
    settle(&mut deck.state);
    assert_eq!(
        names(&deck.state.regions.reply.chips),
        ["pasted-text-1.txt"]
    );
    assert_eq!(deck.got.lock().unwrap()[0].2, over.as_bytes());
}

#[test]
fn every_box_takes_a_paste_as_its_own_chip() {
    let mut deck = deck("media-paste-boxes");
    let mut state = std::mem::take(&mut deck.state);
    let reply = json!({ "mode": "reply", "id": ITEM, "options": [], "dismiss": false });
    let chat = json!({ "id": CHAT, "messages": [], "threads": [] });
    state.view = View {
        screen: "home".into(),
        seq: 1,
        regions: [("reply".to_string(), reply), ("chat".to_string(), chat)]
            .into_iter()
            .collect(),
    };
    state.regions.reply.insert_table();
    let mut rt = Runtime::new(state, app::view, (1280.0, 1600.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let alone = ClipboardContent::default().with_image(picture());
    let fields = ["reply-text", "reply-text-1", "cell-0-0-0", "chat-draft"];
    for (at, field) in fields.into_iter().enumerate() {
        press(&mut rt, field);
        // Short text stays the field's.
        rt.paste_content(ClipboardContent::new("words"));
        rt.frame(0.0);
        rt.paste_content(alone.clone());
        rt.frame(0.0);
        let r = &rt.state.regions;
        let held = (r.reply.chips.len(), r.chat.chips.len());
        assert_eq!(held, if at < 3 { (at + 1, 0) } else { (3, 1) }, "{field}");
    }
    let r = &rt.state.regions;
    assert!(r.reply.chips.iter().all(|chip| chip.item == ITEM));
    assert_eq!(r.chat.chips[0].item, CHAT);
    assert_eq!(r.chat.chips[0].name, "pasted-image-1.png");
    assert_eq!(r.chat.draft.text.as_str(), "words");
    assert_eq!(r.reply.draft.text.as_str(), "words");
    settle(&mut rt.state);
}

#[test]
fn a_paste_is_refused_as_a_drop_is() {
    let mut said = Vec::new();
    for pasted in [false, true] {
        let mut deck = deck(&format!("media-paste-refuse-{pasted}"));
        let folder = deck.dir.join("shots");
        std::fs::create_dir_all(&folder).expect("a folder");
        let files: Vec<PathBuf> = (1..=5)
            .map(|n| deck.dir.join(format!("f{n}.log")))
            .collect();
        for path in &files {
            std::fs::write(path, "words").expect("a file");
        }
        let s = &mut deck.state;
        let mut notes = Vec::new();
        for paths in [vec![folder], files.clone(), files[..1].to_vec()] {
            if pasted {
                assert!(paste(s, &ClipboardContent::default().with_files(paths)));
            } else {
                media::drop_files(s, ITEM, &paths, reply_box);
            }
            notes.push(s.regions.reply.note.clone());
        }
        let chips: Vec<_> = s
            .regions
            .reply
            .chips
            .iter()
            .map(|chip| (chip.name.clone(), chip.size, chip.state.clone()))
            .collect();
        // A picture and a long text count as files too, and say so (A11).
        if pasted {
            let long = ClipboardContent::new("x".repeat(LONG_TEXT + 1));
            assert!(paste(s, &long));
            assert_eq!(s.regions.reply.note.as_deref(), Some(media::TOO_MANY));
            assert_eq!(s.regions.reply.chips.len(), chips.len());
        }
        settle(s);
        said.push((notes, chips));
    }
    let refused = |said: &str| ChipState::Refused {
        said: said.into(),
        retry: false,
    };
    let (notes, chips) = &said[0];
    assert_eq!(notes[1].as_deref(), Some("A reply takes at most 4 files."));
    assert_eq!(
        chips[0].2,
        refused("Folders can't be attached; drop the files inside.")
    );
    assert_eq!(chips[5].2, refused("f1.log is already attached."));
    assert_eq!(chips.len(), 6, "a fifth gets no chip");
    assert_eq!(said[0], said[1]);
}

#[test]
fn a_file_over_50_mb_is_refused_unread() {
    let mut deck = deck("media-paste-size");
    let made = |name: &str, bytes: u64| {
        let path = deck.dir.join(name);
        let file = std::fs::File::create(&path).expect("a file");
        file.set_len(bytes).expect("its length");
        path
    };
    let over = made("film.bin", MAX_BYTES + 1);
    let s = &mut deck.state;
    media::drop_files(s, ITEM, std::slice::from_ref(&over), reply_box);
    assert!(paste(s, &ClipboardContent::default().with_files([over])));
    for chip in &s.regions.reply.chips {
        let said = "film.bin is 50 MB. Files can be at most 50 MB.".to_string();
        assert_eq!(chip.state, ChipState::Refused { said, retry: false });
    }
    assert_eq!(s.regions.reply.chips.len(), 2);
    // Give a stray request time to arrive before counting.
    std::thread::sleep(Duration::from_millis(200));
    assert!(deck.got.lock().unwrap().is_empty());
}

#[test]
fn retry_sends_a_stopped_picture_again() {
    let mut deck = deck("media-paste-retry");
    deck.down.store(true, Ordering::Relaxed);
    let s = &mut deck.state;
    assert!(paste(s, &ClipboardContent::default().with_image(picture())));
    settle(s);
    let chip = &s.regions.reply.chips[0];
    let said = "Upload of pasted-image-1.png stopped.".to_string();
    assert_eq!(chip.state, ChipState::Refused { said, retry: true });
    let key = chip.key;

    deck.down.store(false, Ordering::Relaxed);
    media::retry(s, key);
    settle(s);
    let got = deck.got.lock().unwrap();
    assert_eq!(got.len(), 2);
    assert!(got[0].2 == png() && got[1] == got[0]);
}

/// With a picture attached, Tab from `field` is `send` and Remove comes later, drawn above it. With a second on its
/// way up, Tab, Enter does nothing; once that lands, Enter on the button still focused sends both to `id`, and Tab,
/// Enter while that send is out does nothing.
fn tab_enter_sends(
    rt: &mut Runtime<State>,
    deck: &support::Scratch,
    id: &str,
    field: &str,
    send: &str,
) {
    let focused = |rt: &Runtime<State>| {
        let at = rt.elements().into_iter().find(|e| e.focused);
        at.and_then(|e| e.key).unwrap_or_default()
    };
    let paste_into = |rt: &mut Runtime<State>| {
        press(rt, field);
        rt.paste_content(ClipboardContent::default().with_image(picture()));
        rt.frame(0.0);
    };
    let land = |rt: &mut Runtime<State>| {
        rt.update(|s, _| settle(s));
        rt.frame(1.0);
    };
    let states = |rt: &Runtime<State>| -> Vec<ChipState> {
        let r = &rt.state.regions;
        let chips = r.reply.chips.iter().chain(&r.chat.chips);
        chips.map(|chip| chip.state.clone()).collect()
    };
    // Uploads land only when the test says so.
    rt.poll = None;

    paste_into(rt);
    land(rt);
    let r = &rt.state.regions;
    let chip = r.reply.chips.iter().chain(&r.chat.chips).next();
    let remove = format!("chip-{}-remove", chip.expect("a chip").key);
    // Both boxes' button reads Send.
    let button = rt
        .elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(send));
    assert_eq!(button.and_then(|e| e.label).as_deref(), Some("Send"));
    let y = |key: &str| rt.find(key).unwrap_or_else(|| panic!("{key} is drawn")).1;
    assert!(y(field) < y(&remove) && y(&remove) < y(send), "{field}");
    key(rt, Key::Tab);
    assert_eq!(focused(rt), send, "the first Tab from {field}");
    let later = (0..8).any(|_| {
        key(rt, Key::Tab);
        focused(rt) == remove
    });
    assert!(later, "Tab goes on to Remove from {field}");

    paste_into(rt);
    key(rt, Key::Tab);
    assert_eq!(focused(rt), send, "Tab from {field} during an upload");
    key(rt, Key::Enter);
    let held = states(rt);
    assert_eq!(held.len(), 2, "Enter removes nothing");
    assert_eq!(held[1], ChipState::Uploading);
    let r = &rt.state.regions;
    assert!(r.reply.echo().is_none() && !r.chat.sending(), "nor sends");
    land(rt);
    assert_eq!(focused(rt), send, "focus stays as the upload lands");
    key(rt, Key::Enter);

    // The send is out until the poll below: Tab, Enter still finds the button, and removes nothing.
    press(rt, field);
    key(rt, Key::Tab);
    assert_eq!(focused(rt), send, "Tab from {field} while it sends");
    key(rt, Key::Enter);
    let r = &rt.state.regions;
    assert!(r.reply.sent.is_some() || r.chat.sending(), "still out");
    assert_eq!(states(rt).len(), 2, "Enter removes nothing");

    let start = Instant::now();
    let sent = || {
        let item = support::item(deck, id);
        let last = item["replies"].as_array().and_then(|all| all.last());
        let files = last.and_then(|reply| reply["fileLines"].as_str());
        files.is_some_and(|lines| ["-1.png", "-2.png"].iter().all(|name| lines.contains(name)))
    };
    while !sent() {
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "{field}: not sent"
        );
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn tab_then_enter_sends_the_reply_with_its_file() {
    // The last field of the box is the draft, or the part after a table.
    for field in ["reply-text", "reply-text-1"] {
        let (deck, mut rt, _) = window_with(&[]);
        if field == "reply-text-1" {
            rt.update(|s, _| {
                s.regions.reply.insert_table();
            });
            rt.frame(0.0);
        }
        let id = rt.state.query.id.clone().expect("the open thread");
        tab_enter_sends(&mut rt, &deck, &id, field, "send");
    }
}

#[test]
fn tab_then_enter_sends_the_chat_message_with_its_file() {
    let deck = support::Scratch::start();
    let repo = chat::a_deck_with_a_chat(&deck);
    let client = support::client_for(&deck);
    let view = chat::view_of(&client, &repo);
    let id = chat::chat_id(&view);
    let mut state = State {
        view,
        ..State::default()
    };
    state.pending.deck = Some(Arc::new(client));
    // The whole window: `app::view` is what makes Enter press a focused button.
    let mut rt = Runtime::new(state, app::view, (1280.0, 1600.0), Env::new(true, 1.0));
    rt.frame(0.0);
    tab_enter_sends(&mut rt, &deck, &id, "chat-draft", "chat-send");
}
