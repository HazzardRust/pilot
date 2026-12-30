//! rune-web-parity S2: what the web deck's pages show and Rune does not (spec 8, 12; A10).
//!
//! `tests/parity/fixture.mjs` seeds one scratch deck with a thread of every kind and state and hands back each page as
//! the deck served it. Rune draws the same view, every control pressed, and what the page has and no Rune drawing
//! of that view holds is a `Gap`. A gap is on its screen's list in `tests/parity/` with the part that clears it, or
//! the reason it stays; an unlisted gap fails, and so does a listed one that is gone.
//!
//! It misses a difference in place, order or space, a word Rune draws elsewhere in the same view, and what a page's
//! own scripts add after it is served, all but its times.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use pilot_deck::app::{self, State};
use pilot_deck::client::{Client, Query, View};
use rune::accesskit::{Action, ActionData};
use rune::{ElementInfo, Env, Runtime};
use serde_json::Value;

use crate::support;

const SCREENS: [&str; 4] = ["frame", "home", "thread", "panes"];

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Gap {
    pub screen: String,
    pub what: Seen,
}

/// A visible text, a control's name, a form's route.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Seen {
    Words(String),
    Press(String),
    Post(String),
}

/// As an exceptions file writes it.
impl fmt::Display for Seen {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Seen::Words(words) => write!(f, "words: {words}"),
            Seen::Press(name) => write!(f, "press: {name}"),
            Seen::Post(route) => write!(f, "post: {route}"),
        }
    }
}

/// The web page of the fixture less Rune's drawing of the same view, over every view of the fixture.
pub fn gaps(screen: &str) -> Vec<Gap> {
    gaps_with(screen, str::to_string)
}

/// `gaps`, each page changed by `edit` first.
fn gaps_with(screen: &str, edit: impl Fn(&str) -> String) -> Vec<Gap> {
    let found = gaps_by_view(screen, edit).into_keys();
    found
        .map(|what| Gap {
            screen: screen.to_string(),
            what,
        })
        .collect()
}

/// Each gap and the views it is in.
fn gaps_by_view(screen: &str, edit: impl Fn(&str) -> String) -> BTreeMap<Seen, BTreeSet<&str>> {
    let deck = &*DECK;
    assert!(
        deck.missing.is_empty(),
        "tests/parity/fixture.mjs seeds no thread of kind {}",
        deck.missing.join(", ")
    );
    let mut found: BTreeMap<Seen, BTreeSet<&str>> = BTreeMap::new();
    for view in &deck.views {
        for (place, what) in page(&edit(&view.html), view.screen) {
            if place == screen && !view.rune.has(&what) {
                found.entry(what).or_default().insert(&view.name);
            }
        }
    }
    found
}

// ── The web page ──────────────────────────────────────────────────────────────────────────────

const VOID: [&str; 9] = [
    "br", "col", "hr", "img", "input", "link", "meta", "source", "wbr",
];

/// The attributes of an open tag, their entities read.
fn attributes(tag: &str) -> BTreeMap<String, String> {
    let mut all = BTreeMap::new();
    let mut rest = tag;
    while let Some(at) = rest.find(|c: char| !c.is_whitespace() && c != '/') {
        rest = &rest[at..];
        let end = rest
            .find(|c: char| c.is_whitespace() || c == '=')
            .unwrap_or(rest.len());
        let name = rest[..end].to_lowercase();
        rest = &rest[end..];
        let mut value = "";
        if let Some(after) = rest.strip_prefix('=') {
            if let Some(quote) = after.chars().next().filter(|c| matches!(c, '"' | '\'')) {
                let close = after[1..].find(quote).expect("a closed attribute") + 1;
                value = &after[1..close];
                rest = &after[close + 1..];
            } else {
                let close = after.find(char::is_whitespace).unwrap_or(after.len());
                value = &after[..close];
                rest = &after[close..];
            }
        }
        all.insert(name, unescaped(value));
    }
    all
}

fn unescaped(html: &str) -> String {
    let mut out = String::new();
    let mut rest = html;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let end = rest.find(';').filter(|end| *end <= 9);
        let read = end.and_then(|end| {
            let name = &rest[1..end];
            let code = |digits: &str, base| u32::from_str_radix(digits, base).ok();
            match name {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "nbsp" => Some(' '),
                "uarr" => Some('↑'),
                "darr" => Some('↓'),
                _ => name
                    .strip_prefix("#x")
                    .and_then(|hex| code(hex, 16))
                    .or_else(|| name.strip_prefix('#').and_then(|n| code(n, 10)))
                    .and_then(char::from_u32),
            }
        });
        match (read, end) {
            (Some(c), Some(end)) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            _ => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out + rest
}

/// One open element: its tag, the screen its content belongs to, and, for a control, its own name and the words in it.
struct Open {
    tag: String,
    place: &'static str,
    control: Option<(Option<String>, String)>,
}

/// Everything `html` shows, each with the screen it belongs to. `main` is what the middle of this page is, `home` or
/// `thread`. A hidden part counts: the page shows it on a press, and Rune's was pressed too.
fn page(html: &str, main: &'static str) -> Vec<(&'static str, Seen)> {
    let mut seen = Vec::new();
    let mut open: Vec<Open> = Vec::new();
    let labels = labels(html);
    let mut rest = html;
    while !rest.is_empty() {
        let place = open.last().map_or("frame", |o| o.place);
        if let Some(after) = rest.strip_prefix("<!--") {
            rest = after.split_once("-->").map_or("", |(_, rest)| rest);
        } else if let Some(after) = rest.strip_prefix("</") {
            let (tag, after) = after.split_once('>').expect("a closed tag");
            rest = after;
            // A tag its parent's end closes (`<li>`, `<p>`) goes with it; an end with no start is dropped.
            if let Some(at) = open.iter().rposition(|o| o.tag == tag.trim()) {
                for closed in open.drain(at..) {
                    if let Some((named, inside)) = closed.control {
                        let name = named.unwrap_or(inside);
                        seen.push((closed.place, Seen::Press(tidy(&name))));
                    }
                }
            }
        } else if rest.starts_with("<!") {
            rest = rest.split_once('>').expect("a closed doctype").1;
        } else if let Some(after) = rest.strip_prefix('<') {
            let end = tag_end(after);
            let (inside, after) = (&after[..end], &after[end + 1..]);
            rest = after;
            let (tag, attrs) = inside
                .split_once(char::is_whitespace)
                .unwrap_or((inside.trim_end_matches('/'), ""));
            if matches!(tag, "head" | "style" | "script" | "template") {
                let close = format!("</{tag}>");
                rest = rest.split_once(close.as_str()).expect("its end tag").1;
                continue;
            }
            let attrs = attributes(attrs);
            let attr = |name: &str| attrs.get(name).cloned();
            let has = |class: &str| {
                attr("class").is_some_and(|all| all.split_whitespace().any(|c| c == class))
            };
            let place = match tag {
                "main" => main,
                "header" if main == "thread" => "thread",
                "aside" if has("left") => "panes",
                "h1" | "header" | "nav" if main != "thread" => "frame",
                "p" if has("usage") => "frame",
                _ => place,
            };
            if tag == "form" && attr("method").as_deref() == Some("post") {
                let route = attr("action").expect("a form's route");
                seen.push((place, Seen::Post(route)));
            }
            let named = attr("aria-label").or_else(|| attr("title"));
            if matches!(tag, "input" | "textarea" | "select") {
                if attr("type").as_deref() != Some("hidden") {
                    let labelled = attr("id").and_then(|id| labels.get(&id).cloned());
                    let words = named.clone().or(labelled).or_else(|| attr("placeholder"));
                    // A field with no words is still one the page has, so it goes by its `name`.
                    let name = words.or_else(|| attr("name")).unwrap_or_default();
                    seen.push((place, Seen::Press(tidy(&name))));
                }
                seen.extend(attr("placeholder").map(|words| (place, Seen::Words(tidy(&words)))));
            }
            // Drawn by deck.css as `content: attr(data-count)`; and a picture's words.
            for words in ["data-count", "alt"].into_iter().filter_map(attr) {
                seen.push((place, Seen::Words(tidy(&words))));
            }
            if !VOID.contains(&tag) && !inside.ends_with('/') {
                let control = matches!(tag, "a" | "button" | "summary");
                open.push(Open {
                    tag: tag.to_string(),
                    place,
                    control: control.then(|| (named, String::new())),
                });
            }
        } else {
            let end = rest.find('<').unwrap_or(rest.len());
            let words = unescaped(&rest[..end]);
            rest = &rest[end..];
            let control = open.iter_mut().rev().find_map(|o| o.control.as_mut());
            // The words of a control with no other name are its name; under any other they are words like the rest.
            let is_name = matches!(&control, Some((None, _)));
            if let Some((_, inside)) = control {
                inside.push(' ');
                inside.push_str(&words);
            }
            if !is_name {
                // The page's own mark between two facts of one line, which Rune may draw as two texts.
                let facts = words.split('·').map(|fact| Seen::Words(tidy(fact)));
                seen.extend(facts.map(|fact| (place, fact)));
            }
        }
    }
    // Punctuation between two words is not a word; a control with no words keeps its sign.
    seen.retain(|(_, what)| !matches!(what, Seen::Words(words) if plain(words).is_empty()));
    seen
}

/// Where the open tag `after` starts ends: the first `>` outside a quoted value.
fn tag_end(after: &str) -> usize {
    let mut quote = None;
    for (at, c) in after.char_indices() {
        match (quote, c) {
            (None, '>') => return at,
            (None, '"' | '\'') => quote = Some(c),
            (Some(q), _) if q == c => quote = None,
            _ => {}
        }
    }
    panic!("a tag with no end: {}", &after[..after.len().min(80)]);
}

/// The words of each `<label for>`, by the id it names.
fn labels(html: &str) -> BTreeMap<String, String> {
    html.split("<label for=\"")
        .skip(1)
        .filter_map(|after| {
            let (id, after) = after.split_once('"')?;
            let words = after.split_once('>')?.1.split_once("</label>")?.0;
            Some((id.to_string(), unescaped(words)))
        })
        .collect()
}

fn tidy(words: &str) -> String {
    words.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Words as the two are compared: no case, and a mark between them the same as a space.
fn plain(words: &str) -> String {
    let lower = words.to_lowercase();
    lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

// ── Rune's drawing ────────────────────────────────────────────────────────────────────────────

/// All Rune drew of one view, over every press.
#[derive(Default)]
struct Drawn {
    texts: BTreeSet<String>,
    controls: BTreeSet<String>,
    posts: BTreeSet<String>,
}

impl Drawn {
    fn has(&self, what: &Seen) -> bool {
        // One long line, so words the page holds in one element and Rune in two neighbours still match.
        let holds = |all: &str, words: &str| format!(" {all} ").contains(&format!(" {words} "));
        match what {
            Seen::Words(words) => {
                let words = plain(words);
                self.texts.iter().any(|text| holds(text, &words))
            }
            // Every word of the name, in any order, on one control.
            Seen::Press(name) if name.is_empty() => false,
            Seen::Press(name) => {
                let words = plain(name);
                self.controls.iter().any(|control| {
                    if words.is_empty() {
                        return control.contains(name.as_str());
                    }
                    let control = plain(control);
                    words.split(' ').all(|word| holds(&control, word))
                })
            }
            Seen::Post(route) => self.posts.contains(route),
        }
    }

    /// Adds what the window shows now; answers the key of each control that can be pressed or filled, and
    /// whether it is a text field.
    fn see(&mut self, rt: &Runtime<State>) -> BTreeMap<String, bool> {
        let all: Vec<ElementInfo> = rt.elements().into_iter().filter(|e| !e.exiting).collect();
        let said = |e: &ElementInfo| {
            [&e.text, &e.label, &e.help]
                .into_iter()
                .flatten()
                .cloned()
                .collect::<Vec<_>>()
                .join(" ")
        };
        let words: Vec<String> = all.iter().map(said).collect();
        // A label or a hint is not in sight, but for a picture's words and an empty field's.
        let shown = all.iter().filter_map(|e| {
            let named = matches!(e.role, "image" | "textbox" | "textfield" | "textarea");
            e.text.as_deref().or(e.label.as_deref().filter(|_| named))
        });
        self.texts
            .insert(plain(&shown.collect::<Vec<_>>().join(" ")));
        // An empty field shows its hint, which only the accessibility tree holds.
        let tree = rt.accessibility_tree();
        let hints = tree.nodes.iter().filter_map(|(_, n)| n.placeholder());
        self.texts.extend(hints.map(plain));
        let mut keys = BTreeMap::new();
        for (at, e) in all.iter().enumerate() {
            let field = matches!(e.role, "textbox" | "textfield" | "textarea");
            let pressable = matches!(e.role, "button" | "link" | "tab" | "checkbox" | "switch");
            if let (Some(key), true) = (&e.key, e.focusable) {
                keys.insert(key.clone(), field);
            }
            // The thread's column takes the focus too, and as a control its name would be every word in it.
            if !(field || pressable) {
                continue;
            }
            let under = format!("{}/", e.path);
            let name: Vec<&str> = all
                .iter()
                .zip(&words)
                .enumerate()
                .filter(|(i, (each, _))| *i == at || each.path.starts_with(&under))
                .map(|(_, (_, words))| words.as_str())
                .collect();
            self.controls.insert(name.join(" "));
        }
        keys
    }
}

/// Past any view's own number of presses: one that makes a new key on every press would never end.
const PRESSES: usize = 2000;
/// Past any answer of the `Recorder`'s: one still on its way then never comes, and the test says so.
const ANSWERED: Duration = Duration::from_secs(60);

/// Every control of one view pressed, each from the window as it was when the control came up.
struct Pressing<'a> {
    view: &'a View,
    query: &'a Query,
    deck: &'a Arc<Client>,
    drawn: Drawn,
    presses: usize,
}

type Keys = BTreeMap<String, bool>;

impl Pressing<'_> {
    /// A new window with the controls of `path` pressed in turn, and what it then holds.
    fn at(&mut self, path: &[String]) -> (Runtime<State>, Keys) {
        let mut state = State {
            view: self.view.clone(),
            query: self.query.clone(),
            ..State::default()
        };
        state.pending.deck = Some(self.deck.clone());
        // Tall, so a list that builds only what is in sight builds all of it.
        let mut rt = Runtime::new(state, app::view, (1600.0, 6000.0), Env::new(true, 1.0));
        rt.use_clipboard(&rune::clipboard::memory());
        rt.frame(0.0);
        let mut keys = self.filled(&mut rt, &Keys::new());
        for key in path {
            keys = self.press(&mut rt, key, &keys);
        }
        (rt, keys)
    }

    /// What `rt` holds, each field that was not in `before` given words, since Send and Create want some.
    fn filled(&mut self, rt: &mut Runtime<State>, before: &Keys) -> Keys {
        let keys = self.drawn.see(rt);
        let fields = keys
            .iter()
            .filter(|(key, field)| **field && !before.contains_key(*key));
        for (key, _) in fields {
            let words = ActionData::Value("parity".into());
            rt.accessibility_action(key, Action::SetValue, Some(words));
            rt.frame(1.0);
        }
        self.drawn.see(rt)
    }

    fn press(&mut self, rt: &mut Runtime<State>, key: &str, before: &Keys) -> Keys {
        self.presses += 1;
        assert!(self.presses < PRESSES, "still pressing at {key}");
        rt.accessibility_action(key, Action::Click, None);
        for _ in 0..2 {
            rt.frame(1.0);
            rt.update(|s, tx| {
                app::poll(s, 0.0, tx);
            });
        }
        // What Rune then draws follows the deck's answer, which comes on a thread of its own for a file or a post.
        let asked = Instant::now();
        while rt.state.regions.media.is_waiting() || rt.state.pending.is_waiting() {
            assert!(asked.elapsed() < ANSWERED, "no answer after {key}");
            std::thread::sleep(Duration::from_millis(5));
            rt.update(|s, tx| {
                app::poll(s, 0.0, tx);
            });
        }
        rt.frame(1.0);
        self.filled(rt, before)
    }

    /// Presses each control that `path` brought up, `known` being those that were there before it, and then what
    /// each of them brings up.
    fn under(&mut self, path: &[String], known: &BTreeSet<String>) {
        let (mut rt, here) = self.at(path);
        let mut all = known.clone();
        all.extend(here.keys().cloned());
        for key in here.keys().filter(|key| !known.contains(*key)) {
            let after = self.press(&mut rt, key, &here);
            let left = rt.state.query != *self.query;
            let came = after.keys().any(|key| !here.contains_key(key));
            if !left && after.keys().any(|key| !all.contains(key)) {
                self.under(&[path, std::slice::from_ref(key)].concat(), &all);
            }
            // A press that took a control away spoils the window for the next, and so does a box, which takes them all.
            if left || came || here.keys().any(|key| !after.contains_key(key)) {
                rt = self.at(path).0;
            }
        }
    }
}

fn drawn(view: &View, query: &Query, posts: &Recorder) -> Drawn {
    let mut pressing = Pressing {
        view,
        query,
        deck: &posts.client,
        drawn: Drawn::default(),
        presses: 0,
    };
    pressing.under(&[], &BTreeSet::new());
    let mut drawn = pressing.drawn;
    drawn.posts = posts.routes.lock().expect("the routes").clone();
    drawn
}

// ── The deck ──────────────────────────────────────────────────────────────────────────────────

/// A server on loopback that takes every post as the deck would and keeps its route, so a press changes nothing.
struct Recorder {
    client: Arc<Client>,
    routes: Arc<Mutex<BTreeSet<String>>>,
}

impl Recorder {
    fn start(deck: &support::Scratch) -> Recorder {
        let server = TcpListener::bind("127.0.0.1:0").expect("a loopback port");
        let port = server.local_addr().expect("its address").port();
        let routes = Arc::new(Mutex::new(BTreeSet::new()));
        let kept = routes.clone();
        // Ends with the test program: `incoming` never does.
        std::thread::spawn(move || {
            for stream in server.incoming() {
                // A client that hangs up mid-request has posted nothing.
                let _ = stream.and_then(|stream| answer(stream, &kept));
            }
        });
        Recorder {
            client: Arc::new(support::client_on(deck, port)),
            routes,
        }
    }
}

/// Reads one request and answers it, a post's route kept first: a window that has its answer finds the route there.
fn answer(mut stream: TcpStream, routes: &Mutex<BTreeSet<String>>) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut first = String::new();
    reader.read_line(&mut first)?;
    let mut length = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':')
            && name.eq_ignore_ascii_case("content-length")
        {
            length = value.trim().parse().unwrap_or(0);
        }
    }
    std::io::copy(&mut reader.take(length), &mut std::io::sink())?;
    let post = first.strip_prefix("POST ");
    if let Some(route) = post.and_then(|p| p.split([' ', '?']).next()) {
        let mut routes = routes.lock().expect("the routes");
        routes.insert(route.to_string());
    }
    let status = if post.is_some() {
        "303 See Other\r\nLocation: /"
    } else {
        // Later than a window is read, so a reading that does not wait for its files is always caught.
        std::thread::sleep(Duration::from_millis(250));
        "404 Not Found"
    };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    )
}

struct Seeded {
    missing: Vec<String>,
    views: Vec<Both>,
}

/// One view: the page the web deck serves, and what Rune draws of it.
struct Both {
    name: String,
    screen: &'static str,
    html: String,
    rune: Drawn,
}

/// `fixture.mjs`, once it has seeded the deck: a view's name in, the web deck's page of it out.
struct Pages {
    ask: ChildStdin,
    said: BufReader<ChildStdout>,
}

impl Pages {
    fn line(&mut self) -> Value {
        let mut line = String::new();
        self.said.read_line(&mut line).expect("fixture.mjs's line");
        serde_json::from_str(&line).expect("fixture.mjs prints json, its error is above")
    }

    fn page(&mut self, view: &str) -> String {
        writeln!(self.ask, "{view}").expect("fixture.mjs listens");
        words(&self.line())
    }

    /// Both clients' reading of one view, the page the same before and after Rune's, so the deck held still between.
    fn both(&mut self, name: &str, client: &Client, query: &Query) -> (String, View) {
        let mut before = self.page(name);
        for _ in 0..20 {
            let rune = client.view(query).expect("the deck's view");
            let after = self.page(name);
            if after == before {
                return (after, rune);
            }
            before = after;
        }
        panic!("the page of {name} never stood still");
    }
}

fn words(v: &Value) -> String {
    v.as_str().expect("a string").to_string()
}

static DECK: LazyLock<Seeded> = LazyLock::new(seeded);

fn seeded() -> Seeded {
    let deck = support::Scratch::start();
    let mut node = Command::new("node")
        .arg(support::manifest_dir().join("tests/parity/fixture.mjs"))
        .arg(&deck.dir)
        .arg(&deck.url)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("node is on PATH");
    let mut pages = Pages {
        ask: node.stdin.take().expect("its stdin"),
        said: BufReader::new(node.stdout.take().expect("its stdout")),
    };
    let said = pages.line();
    let list = |name: &str| said[name].as_array().expect("a list").clone();
    let client = support::client_for(&deck);
    let views: Vec<_> = list("views")
        .into_iter()
        .map(|view| {
            let ask = &view["rune"];
            let part = |name: &str| ask[name].as_str().map(str::to_string);
            let query = Query {
                screen: words(&ask["screen"]),
                run: part("run"),
                id: part("id"),
                all: ask["all"] == true,
                ..Query::default()
            };
            let name = words(&view["name"]);
            let (html, rune) = pages.both(&name, &client, &query);
            // Made here: a scratch deck stays on the thread that started it.
            let posts = Recorder::start(&deck);
            (name, html, query, rune, posts)
        })
        .collect();
    // Its stdin closed, it ends.
    drop(pages);
    node.wait().expect("fixture.mjs ends");
    let next = Mutex::new(views.into_iter());
    let done = Mutex::new(Vec::new());
    // A press may save the window's prefs where the environment says, and every test shares that.
    let held = support::ENV
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // SAFETY: every test that touches the environment holds `support::ENV`.
    unsafe { std::env::set_var("PILOT_DECK_DIR", &deck.dir) };
    std::thread::scope(|threads| {
        for _ in 0..std::thread::available_parallelism().map_or(4, |n| n.get().min(8)) {
            threads.spawn(|| {
                loop {
                    let view = next.lock().expect("the views").next();
                    let Some((name, html, query, view, posts)) = view else {
                        break;
                    };
                    let both = Both {
                        screen: if query.screen == "thread" {
                            "thread"
                        } else {
                            "home"
                        },
                        rune: drawn(&view, &query, &posts),
                        name,
                        html,
                    };
                    done.lock().expect("the drawings").push(both);
                }
            });
        }
    });
    support::reset_deck_env();
    drop(held);
    Seeded {
        missing: list("missing").iter().map(words).collect(),
        views: done.into_inner().expect("the drawings"),
    }
}

// ── The lists ─────────────────────────────────────────────────────────────────────────────────

/// `tests/parity/<screen>.json`: each gap that may be there, and why.
fn listed(screen: &str) -> Vec<String> {
    let path = support::manifest_dir().join(format!("tests/parity/{screen}.json"));
    let text = std::fs::read_to_string(&path).expect("an exceptions file");
    let all: Vec<BTreeMap<String, String>> = serde_json::from_str(&text).expect("a list");
    all.into_iter()
        .map(|each| {
            let what = each.get("what").expect("a `what`");
            let why = each.get("why").expect("a `why`");
            assert!(!why.trim().is_empty(), "{screen}.json: {what} has no why");
            what.clone()
        })
        .collect()
}

/// What is wrong between a screen's gaps and its list; empty when they are the same.
fn unsettled(gaps: &[Gap], listed: &[String]) -> Vec<String> {
    let found: BTreeSet<String> = gaps.iter().map(|gap| gap.what.to_string()).collect();
    let mut wrong: Vec<String> = found
        .iter()
        .filter(|what| !listed.contains(what))
        .map(|what| format!("Rune lacks {what}"))
        .collect();
    wrong.extend(
        listed
            .iter()
            .filter(|what| !found.contains(*what))
            .map(|what| format!("take off the list, no longer a gap: {what}")),
    );
    wrong
}

#[test]
fn every_gap_is_listed_and_every_listed_gap_is_there() {
    let mut wrong = Vec::new();
    for screen in SCREENS {
        let views = gaps_by_view(screen, str::to_string);
        for each in unsettled(&gaps(screen), &listed(screen)) {
            let of = views
                .iter()
                .find(|(what, _)| each.ends_with(&format!(" {what}")));
            let of = of.map_or(String::new(), |(_, views)| format!(" (in {views:?})"));
            wrong.push(format!("{screen}: {each}{of}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_field_added_to_the_web_page_is_caught() {
    const ADDED: &str = r#"<p>Depth at low water</p><button>Sound the horn</button><button title="Raise the anchor">Slip the moorings</button><form method="post" action="/horn"></form><input name="fathoms" />"#;
    for (screen, at) in [
        ("frame", "</nav>"),
        ("home", "</main>"),
        ("thread", "</main>"),
        ("panes", "</aside>"),
    ] {
        let before = gaps(screen);
        let mut after = gaps_with(screen, |html| html.replacen(at, &format!("{ADDED}{at}"), 1));
        after.retain(|gap| !before.contains(gap));
        let names: Vec<String> = after.iter().map(|gap| gap.what.to_string()).collect();
        assert_eq!(
            names,
            [
                "words: Depth at low water",
                "words: Slip the moorings",
                "press: Raise the anchor",
                "press: Sound the horn",
                "press: fathoms",
                "post: /horn"
            ],
            "{screen}"
        );
    }

    // Words of one thread, on that thread alone: Rune draws both there, and no control of its own holds them.
    let before = gaps("thread");
    let mut after = gaps_with("thread", |html| {
        if !html.contains("Red buoys flash") {
            return html.to_string();
        }
        html.replacen("</main>", "<button>Buoys flash</button></main>", 1)
    });
    after.retain(|gap| !before.contains(gap));
    let names: Vec<String> = after.iter().map(|gap| gap.what.to_string()).collect();
    assert_eq!(names, ["press: Buoys flash"]);
}

#[test]
fn a_gap_that_is_gone_must_leave_its_list() {
    for screen in SCREENS {
        let gaps = gaps(screen);
        let mut listed: Vec<String> = gaps.iter().map(|gap| gap.what.to_string()).collect();
        assert_eq!(unsettled(&gaps, &listed), Vec::<String>::new());
        // The first text of this screen's pages that Rune draws too.
        let words = DECK.views.iter().flat_map(|v| page(&v.html, v.screen));
        let drawn = words
            .filter(|(place, what)| *place == screen && matches!(what, Seen::Words(_)))
            .map(|(_, what)| what.to_string())
            .find(|what| !listed.contains(what))
            .expect("a text both clients show");
        listed.push(drawn.clone());
        assert_eq!(
            unsettled(&gaps, &listed),
            [format!("take off the list, no longer a gap: {drawn}")]
        );
    }
}
