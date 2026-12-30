//! The window's right edge, the page's right strip (`renderEverything`, `deck/ui/render-strip.mjs`) as sideways
//! word tabs: the Open/All toggle, Create, Start or Resume and Close on an ended tab, Weekly alerts, and the
//! deck's pause. Create, Start and Close ask in a box beside their tab; the rest act at once. Every press posts
//! the form the page's control posts (`DeckAction`); the repository is the view's, never built here, and no
//! process is started from Rust: Start asks the daemon, which owns the start and its guard.

use std::time::SystemTime;

use rune::{Align, Cx, El, ScrollSpec, Side, TextEdit, col, el, row, text, text_input};
use serde::Deserialize;

use crate::act::{self, Acted, Pending};
use crate::act_deck::DeckAction;
use crate::app::{State, go};
use crate::client::{Query, Result};
use crate::regions::edge_tab::{self, EDGE, EdgeTab, LINE};
use crate::regions::notifications::open_thread;
use crate::regions::queue::ago;
use crate::theme::{self, space, type_};

/// The confirm-in-place a Start or a Close press is showing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ask {
    Start,
    Close,
}

/// The deck's own words for the last press it refused, said beside `tab`, the key of the one pressed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refused {
    pub tab: &'static str,
    pub words: String,
}

/// What the edge is asking or saying, in a box beside one tab; closed by Escape or a press outside it.
#[derive(Debug, Default)]
pub struct Local {
    /// Create's name, while Create is open.
    pub naming: Option<TextEdit>,
    /// Create's second step: the name is checked and the confirm is showing.
    pub sure: bool,
    /// On the overview, which of the numbered decks the confirm has chosen.
    pub repo: usize,
    pub asking: Option<Ask>,
    pub refused: Option<Refused>,
    /// The page a Close was sent from, until the deck answers: the one page a Close taken leaves.
    pub closing: Option<Query>,
}

#[derive(Debug, Deserialize)]
struct Tab {
    repo: String,
    code: String,
}

#[derive(Debug, Deserialize)]
struct Choice {
    repo: String,
    label: String,
}

#[derive(Debug, Default, Deserialize)]
struct Create {
    #[serde(default)]
    repos: Option<Vec<Choice>>,
}

#[derive(Debug, Deserialize)]
struct Alerts {
    weekly: bool,
}

#[derive(Debug, Deserialize)]
struct Pause {
    at: String,
}

/// `stripView`'s answer. A thread's page has the toggle alone (`layout::strips`), so the rest may be absent.
#[derive(Debug, Deserialize)]
struct Strip {
    all: bool,
    #[serde(default)]
    tab: Option<Tab>,
    #[serde(default)]
    create: Option<Create>,
    #[serde(default)]
    start: Option<String>,
    #[serde(default)]
    close: bool,
    /// None on a thread, and the pause with it.
    #[serde(default)]
    alerts: Option<Alerts>,
    #[serde(default)]
    pause: Option<Pause>,
}

impl Strip {
    /// What the ended tab's session control says, when the deck offers one.
    fn verb(&self) -> Option<&'static str> {
        match self.start.as_deref()? {
            "resume" => Some("Resume"),
            "start" => Some("Start"),
            _ => None,
        }
    }

    /// Whether the edge draws the tab `key` here.
    fn has(&self, key: &str) -> bool {
        match key {
            CREATE => self.create.is_some(),
            START => self.tab.is_some() && self.verb().is_some(),
            CLOSE => self.tab.is_some() && self.close,
            ALERTS | PAUSE => self.alerts.is_some(),
            _ => true,
        }
    }
}

/// The name as the daemon takes it (`THREAD_NAME`, `deck/store-runs.mjs`): trimmed, then 1 to 60
/// letters, digits, spaces, `_` or `-`. Never looser: what passes here the daemon takes.
pub fn checked(name: &str) -> Option<&str> {
    let name = name.trim();
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '-');
    (!name.is_empty() && name.len() <= 60 && name.chars().all(plain)).then_some(name)
}

impl Local {
    fn name(&self) -> Option<&str> {
        self.naming.as_ref().and_then(|edit| checked(&edit.text))
    }

    pub fn can_next(&self) -> bool {
        self.name().is_some()
    }

    /// Next: the confirm shows only for a name the daemon would take.
    pub fn next(&mut self) {
        self.sure = self.can_next();
    }

    /// The confirm's Create: the `Create` the page's form posts, once the name has passed Next.
    pub fn confirm(&self, repo: &str) -> Option<DeckAction> {
        let name = self.name().filter(|_| self.sure)?;
        Some(DeckAction::Create {
            name: name.to_string(),
            repo: repo.to_string(),
        })
    }
}

/// The box closes, and what was half done in it goes; a refusal still waiting for its tab stays.
fn shut(s: &mut State) {
    let local = std::mem::take(&mut s.regions.strip);
    s.regions.strip = Local {
        refused: local.refused,
        closing: local.closing,
        ..Local::default()
    };
}

/// Cancel, Escape, or a press outside the box beside `tab`: it closes, with the refusal it said.
fn cancel(tab: &'static str) -> impl Fn(&mut State) {
    move |s| {
        shut(s);
        refuse(s, tab, None);
    }
}

/// What the deck said to the last press of `tab`: another tab's refusal stays until there is a newer one.
fn refuse(s: &mut State, tab: &'static str, words: Option<String>) {
    let refused = &mut s.regions.strip.refused;
    if words.is_some() || refused.as_ref().is_some_and(|old| old.tab == tab) {
        *refused = words.map(|words| Refused { tab, words });
    }
}

/// Open/All: the page's toggle link, the same screen with `all` flipped.
pub fn toggle(s: &mut State) {
    shut(s);
    let query = Query {
        all: !s.query.all,
        ..s.query.clone()
    };
    go(s, query);
}

/// The tabs' keys, which are the `act::send` keys of their writes too, but for Create, whose box posts.
const TOGGLE: &str = "edge-toggle";
const CREATE: &str = "edge-create";
const START: &str = "edge-start";
const CLOSE: &str = "edge-close";
const ALERTS: &str = "edge-alerts";
const PAUSE: &str = "edge-pause";
const CONFIRM: &str = "strip-confirm";

fn session_key(ask: Ask) -> &'static str {
    match ask {
        Ask::Start => START,
        Ask::Close => CLOSE,
    }
}

/// Create's confirm: posts through `act::send`; the answer comes back through `answered`.
pub fn create(s: &mut State, repo: &str) {
    if let Some(action) = s.regions.strip.confirm(repo) {
        act::send(&mut s.pending, CONFIRM, action);
    }
}

/// The Confirm of Start's or Close's question. A Start the daemon refuses lands with its reason in the Location
/// (`landRefusal`), said in `answered` in its words; a Close taken lands on the overview, as the page's does.
fn session(s: &mut State, ask: Ask, repo: &str) {
    cancel(session_key(ask))(s);
    let action = match ask {
        Ask::Start => DeckAction::StartSession { repo: repo.into() },
        Ask::Close => {
            s.regions.strip.closing = Some(s.query.clone());
            DeckAction::RemoveDeck { repo: repo.into() }
        }
    };
    act::send(&mut s.pending, session_key(ask), action);
}

/// The deck's answer to a write sent from here. Create taken: the new thread is the next screen;
/// refused, the name stays with the deck's words under it. A Close taken goes to the overview, unless the user has
/// opened another page since.
pub fn answered(s: &mut State, key: &str, acted: &Result<Acted>) {
    let session = [Ask::Start, Ask::Close];
    if let Some(ask) = session.into_iter().find(|ask| session_key(*ask) == key) {
        let words = match acted {
            Ok(taken @ Acted::Taken { .. }) => taken.param("sessionRefused"),
            _ => act::refusal(acted),
        };
        let taken = words.is_none();
        refuse(s, session_key(ask), words);
        if ask == Ask::Close {
            // Neither Open/All nor what the archive lists is another page.
            let (all, archive) = (s.query.all, s.query.archive.clone());
            let from = s.regions.strip.closing.take();
            let same = |from| {
                Query {
                    all,
                    archive,
                    ..from
                } == s.query
            };
            if taken && from.is_some_and(same) {
                go(s, Query::default());
            }
        }
        return;
    }
    match (key, acted) {
        (CONFIRM, Ok(Acted::Taken { location })) => {
            cancel(CREATE)(s);
            // An item id is `itm_` and hex; anything else in the Location opens nothing.
            let id = location.strip_prefix("/thread/").filter(|id| {
                !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
            });
            if let Some(id) = id {
                open_thread(s, id);
            }
        }
        (CONFIRM, _) => refuse(s, CREATE, act::refusal(acted)),
        (ALERTS, _) => refuse(s, ALERTS, act::refusal(acted)),
        (PAUSE, _) => refuse(s, PAUSE, act::refusal(acted)),
        _ => {}
    }
}

/// The page's gutter between the column and the edge, where a paused deck says since when.
const GUTTER: f32 = space::panels;
/// The box a tab opens beside it (deck.css `form.confirm`, 18 rem).
const BOX: f32 = 288.0;

/// A press inside the box, dressed as the page's: its ink and a hairline, tinted when it is the choice made.
fn button(label: &str, key: &str, picked: bool, off: bool, dark: bool) -> El {
    let ink = theme::tokens(dark).text;
    let tint = if picked { theme::opacity::picked } else { 0.0 };
    let face = row()
        .key(key)
        .role("button")
        .label(label)
        .px(space::s4)
        .py(space::s2)
        .items_center()
        .fill(ink.alpha(tint))
        .border(1.0, theme::tokens(dark).rule)
        .child(text(label).font(type_::BODY).color(ink));
    if off {
        face.opacity(theme::opacity::disabled).disabled(true)
    } else {
        theme::control(face, dark)
    }
}

/// The right edge, and the box beside the tab that is asking or was refused.
pub fn draw(v: &serde_json::Value, local: &Local, pending: &Pending, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let edge = col()
        .key("edge-right")
        .w(GUTTER + EDGE)
        .h_full()
        .min_h(space::s0)
        .pl(GUTTER + theme::RING_ROOM)
        .pt(edge_tab::TOP)
        // The page's 0.4 rem, on the grid the turned words are sharp on.
        .gap(space::s3)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .scroll_margin(theme::RING_ROOM);
    // No strip on this screen, or a view it cannot read: an empty edge, rather than taking the window down.
    let Ok(strip) = Strip::deserialize(v) else {
        return edge;
    };
    let edge = tabs(&strip, local, pending, dark)
        .into_iter()
        .fold(edge, El::child)
        // Padding is no part of what scrolls, so the last ring's room is an element.
        .child(el().h(theme::RING_ROOM));
    // A sibling of the edge, since a scrolling part clips what it holds.
    row()
        .h_full()
        .child(edge)
        .children(beside(&strip, local, pending, dark))
}

/// The edge's tabs, top to bottom in the page's order.
fn tabs(strip: &Strip, local: &Local, pending: &Pending, dark: bool) -> Vec<El> {
    // A tab whose write is out takes no press until the deck answers.
    let tab = |key: &'static str, label: &str, longest: &str, on: bool, press: fn(&mut State)| {
        let tab = EdgeTab {
            key,
            label,
            count: None,
            waiting: None,
            news: false,
            on,
        };
        let press = move |s: &mut State| {
            if !s.pending.is_sent(key) {
                press(s);
            }
        };
        let tab = edge_tab::draw_right(&tab, longest, press, dark);
        if pending.is_sent(key) {
            tab.disabled(true).opacity(theme::opacity::disabled)
        } else {
            tab
        }
    };
    let (word, says) = if strip.all {
        ("All", "List only what is waiting on you")
    } else {
        ("Open", "Also list what this page has settled")
    };
    let mut all = vec![tab(TOGGLE, word, "Open", strip.all, toggle).help(says)];
    if strip.has(CREATE) {
        let on = local.naming.is_some();
        let create = tab(CREATE, "Create", "Create", on, |s| {
            // The name field takes focus as it shows.
            let mut edit = TextEdit::default();
            edit.focused = true;
            shut(s);
            s.regions.strip.naming = Some(edit);
        });
        all.push(create.expanded(on));
    }
    if let (Some(verb), Some(_)) = (strip.verb(), &strip.tab) {
        let on = local.asking == Some(Ask::Start);
        all.push(
            tab(session_key(Ask::Start), verb, "Resume", on, |s| {
                ask(s, Ask::Start)
            })
            .expanded(on),
        );
    }
    if strip.has(CLOSE) {
        let on = local.asking == Some(Ask::Close);
        all.push(
            tab(session_key(Ask::Close), "Close", "Close", on, |s| {
                ask(s, Ask::Close)
            })
            .expanded(on),
        );
    }
    let Some(Alerts { weekly }) = strip.alerts else {
        return all;
    };
    let (label, flip): (_, fn(&mut State)) = if weekly {
        ("Weekly alerts on", |s| {
            send(s, ALERTS, DeckAction::Alerts { weekly: false })
        })
    } else {
        ("Weekly alerts off", |s| {
            send(s, ALERTS, DeckAction::Alerts { weekly: true })
        })
    };
    all.push(
        tab(ALERTS, label, "Weekly alerts off", weekly, flip)
            .role("switch")
            .checked(weekly)
            .help("Warn agents at 95% of the weekly limit"),
    );
    // The button names what its press does, and is filled while the deck is paused.
    let paused = strip.pause.as_ref();
    let (label, says, flip): (_, _, fn(&mut State)) = if paused.is_some() {
        (
            "Resume deck",
            "Let the deck push the pilot to take work again",
            |s| {
                send(s, PAUSE, DeckAction::Pause { on: false });
            },
        )
    } else {
        (
            "Pause deck",
            "Stop pushing the pilot to take work, in every repository",
            |s| {
                send(s, PAUSE, DeckAction::Pause { on: true });
            },
        )
    };
    let pause = tab(PAUSE, label, "Resume deck", paused.is_some(), flip).help(says);
    // Since when, read down the gutter and ending level with its tab, so it covers no card.
    let since = paused.map(|pause| {
        let said = format!("Deck paused since {}", ago(&pause.at, SystemTime::now()));
        let long = rune::text::measure(&said, &[], type_::BODY, None).0.ceil();
        let ink = theme::tokens(dark).text;
        let words = text(said).font(type_::BODY).color(ink);
        el().key("edge-paused")
            .size(LINE, long)
            .pin(Some(-LINE - space::s2), None, None, Some(space::s0))
            .child(edge_tab::turned(words, long, space::s0))
    });
    all.push(col().child(pause).children(since));
    all
}

/// Start's or Close's tab: asks, or takes the ask back.
fn ask(s: &mut State, ask: Ask) {
    let asking = s.regions.strip.asking != Some(ask);
    shut(s);
    s.regions.strip.asking = asking.then_some(ask);
}

/// A setting's press, taken at once: the live reader brings the new state, `answered` a refusal.
fn send(s: &mut State, key: &'static str, action: DeckAction) {
    shut(s);
    act::send(&mut s.pending, key, action);
}

/// The box beside one tab: Create's two steps, Start's or Close's question, or why the deck refused. None while
/// that tab is not drawn: the box would show nowhere, and still take every press.
fn beside(strip: &Strip, local: &Local, pending: &Pending, dark: bool) -> Option<El> {
    let k = theme::tokens(dark);
    let said = |refused: &Refused| {
        text(&refused.words)
            .key("strip-refused")
            .role("alert")
            .font(type_::BODY)
            .color(k.state.waiting)
            .w_full()
            .wrap()
    };
    let asking = local.asking.filter(|ask| strip.has(session_key(*ask)));
    let (at, asks) = if strip.create.is_some() && local.naming.is_some() {
        (CREATE, create_box(strip, local, pending, dark))
    } else if let (Some(ask), Some(tab)) = (asking, &strip.tab) {
        (session_key(ask), Some(session_box(strip, tab, ask, dark)))
    } else {
        (local.refused.as_ref()?.tab, None)
    };
    // Another tab's refusal is said once this box has closed.
    let refused = local.refused.as_ref().filter(|refused| refused.tab == at);
    strip.has(at).then(|| {
        col()
            .key("strip-box")
            .items_stretch()
            .w(BOX)
            .gap(space::s3)
            .padding(space::s3)
            // The page's own fill, so nothing under it shows through.
            .fill(theme::roles(dark).surface)
            .border(1.0, k.rule)
            .children(asks)
            .children(refused.map(said))
            .anchored(at, Side::Left, Align::Start, space::s0)
            .modal(true, cancel(at))
            .focus_return(at)
    })
}

/// Create's name and Next, then the question that names the deck, or on the overview asks which.
fn create_box(strip: &Strip, local: &Local, pending: &Pending, dark: bool) -> Option<El> {
    let edit = local.naming.as_ref()?;
    let quit = || button("Cancel", "strip-cancel", false, false, dark).on_press(cancel(CREATE));
    if !local.sure {
        let ready = local.can_next();
        let mut next = button("Next", "strip-next", false, !ready, dark);
        if ready {
            next = next.on_press(|s: &mut State| s.regions.strip.next());
        }
        let name = text_input(edit, type_::BODY)
            .key("strip-name")
            .label("Thread name")
            .placeholder("Name the thread", theme::tokens(dark).quiet)
            .on_edit(|s: &mut State| s.regions.strip.naming.get_or_insert_with(TextEdit::default))
            .on_submit(|s: &mut State, _| s.regions.strip.next())
            .padding(space::pad)
            .border(1.0, theme::tokens(dark).rule);
        let presses = row().gap(space::s3).child(next).child(quit());
        return Some(
            col()
                .items_stretch()
                .gap(space::s3)
                .child(name)
                .child(presses),
        );
    }
    let repos = strip.create.as_ref().and_then(|c| c.repos.as_deref());
    let repos = repos.unwrap_or_default();
    let (target, on) = match &strip.tab {
        Some(tab) => (Some(&tab.repo), format!("on {}?", tab.code)),
        None => (
            repos.get(local.repo).map(|choice| &choice.repo),
            "on which deck?".into(),
        ),
    };
    let busy = pending.is_sent(CONFIRM);
    let mut create = button("Create", CONFIRM, false, busy || target.is_none(), dark);
    if let (Some(repo), false) = (target.cloned(), busy) {
        create = create.on_press(move |s: &mut State| self::create(s, &repo));
    }
    let name = local.name().unwrap_or_default();
    let choices = repos.iter().enumerate().map(|(i, choice)| {
        button(
            &choice.label,
            &format!("strip-repo-{i}"),
            i == local.repo,
            false,
            dark,
        )
        .on_press(move |s: &mut State| s.regions.strip.repo = i)
    });
    let question = format!("Open “{name}” {on}");
    Some(
        col()
            .items_stretch()
            .gap(space::s3)
            .child(theme::confirm_row(
                "strip-sure",
                &question,
                create,
                quit(),
                dark,
            ))
            .children(choices),
    )
}

/// The page's words for Start, Resume and Close, then Confirm.
fn session_box(strip: &Strip, tab: &Tab, ask: Ask, dark: bool) -> El {
    let (verb, what) = match ask {
        Ask::Start => (
            strip.verb().unwrap_or("Start"),
            "A terminal window opens running the pilot.",
        ),
        Ask::Close => (
            "Close",
            "Its open items are archived and its tab leaves the strip; nothing is deleted, and they still list under Everything.",
        ),
    };
    let repo = tab.repo.clone();
    let yes = button("Confirm", "strip-session-confirm", false, false, dark)
        .on_press(move |s: &mut State| session(s, ask, &repo));
    let no =
        button("Cancel", "strip-cancel", false, false, dark).on_press(cancel(session_key(ask)));
    let question = format!("{verb} {}? {what}", tab.code);
    theme::confirm_row("strip-sure", &question, yes, no, dark)
}
