//! What the window holds ahead of a press (rune-memory spec 1, 2): every open thread, sent by the deck in
//! parts, and each home it has read. A press on a held screen draws it at once, and the deck's own answer
//! then replaces it. The fetcher adds what it read (`live`), in the order it read, so nothing older ever
//! lands over something newer. The window adds one thing: a reply just taken (`said`).

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::client::{Query, View};
use crate::regions::reply::Echo;

/// One open thread as `screen=thread` answers it: its `thread` and `reply` regions.
#[derive(Debug, Clone, Deserialize)]
pub struct Ahead {
    pub thread: Value,
    pub reply: Value,
}

/// One part of a load (`deck/view/threads.mjs` `threadsAhead`).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Part {
    /// The worker's own count; a load's first part carries the one its window asks with next.
    pub mark: String,
    /// Where the next part starts; none at the end.
    pub next: Option<u32>,
    /// Every open thread's id, on the last part alone.
    pub open: Option<Vec<String>>,
    pub threads: HashMap<String, Ahead>,
    /// The `nav` of each thread whose arrows moved while its words did not.
    pub navs: HashMap<String, Value>,
}

/// The regions of a home that the centre column draws: all a return to the same deck takes, so its
/// side panes never step back to older lists.
const CENTRE: [&str; 5] = ["tabs", "queue", "history", "thread", "reply"];

#[derive(Debug, Default)]
pub struct Held {
    threads: HashMap<String, Ahead>,
    /// The newest view of each home read, one for a deck and its Open or All.
    homes: Vec<(Query, View)>,
    /// The last reply the deck took on a thread, as it was left: how many messages it came after, and its words.
    said: HashMap<String, (usize, String)>,
}

/// Whether two asks are for one home; the ticket chosen in Status moves only a side pane.
fn same_home(a: &Query, b: &Query) -> bool {
    (&a.run, a.all) == (&b.run, b.all)
}

/// The deck a view's side panes are of; Null on the overview.
fn deck_of(view: &View) -> &Value {
    static NULL: Value = Value::Null;
    view.regions
        .get("strip")
        .map_or(&NULL, |strip| &strip["tab"]["repo"])
}

/// `thread` with arrows that go nowhere: the held ones walk the open threads, which is not the walk
/// under All.
fn without_arrows(thread: &mut Value) {
    if let Some(nav) = thread["nav"].as_object_mut() {
        nav.retain(|name, _| !["prev", "next", "position"].contains(&name.as_str()));
    }
}

impl Held {
    /// Adds what the part brings; the last part of a load names every open thread, and any other is dropped.
    pub fn land(&mut self, part: Part) {
        self.threads.extend(part.threads);
        for (id, nav) in part.navs {
            if let Some(ahead) = self.threads.get_mut(&id) {
                ahead.thread["nav"] = nav;
            }
        }
        if let Some(open) = part.open {
            let open: HashSet<String> = open.into_iter().collect();
            self.threads.retain(|id, _| open.contains(id));
            self.said.retain(|id, _| open.contains(id));
        }
    }

    pub fn holds(&self, id: &str) -> bool {
        self.threads.contains_key(id)
    }

    /// Takes the deck's answer to `query`: a home, or an open thread's words; a closed one is let go.
    pub fn keep(&mut self, query: &Query, view: &View) {
        if query.screen == "home" {
            self.homes.retain(|(home, _)| !same_home(home, query));
            self.homes.push((query.clone(), view.clone()));
        }
        let (Some(id), "thread") = (&query.id, query.screen.as_str()) else {
            return;
        };
        let region = |name: &str| view.regions.get(name).cloned().unwrap_or_default();
        let mut thread = region("thread");
        let before = self.threads.remove(id);
        // Only a closed thread carries a resolution (`deck/view/thread.mjs`).
        if !thread.is_object() || thread.get("resolution").is_some() {
            return;
        }
        if query.all {
            without_arrows(&mut thread);
            if let Some(before) = before {
                thread["nav"] = before.thread["nav"].clone();
            }
        }
        let reply = region("reply");
        self.threads.insert(id.clone(), Ahead { thread, reply });
    }

    /// The reply the deck took on thread `id` just before the user left it: a quick return still shows it,
    /// until the deck's own copy is listed. Kept apart, so a thread read before it cannot undo it.
    pub fn said(&mut self, id: &str, echo: &Echo) {
        self.said.insert(id.into(), (echo.after, echo.text.clone()));
    }

    /// Draws `query` into the view in hand, if it is held: a thread's two regions, beside the side panes
    /// already there; a home's centre, or the whole of another deck's.
    pub fn show(&self, query: &Query, view: &mut View) -> bool {
        if query.screen == "home" {
            let Some((_, home)) = self.homes.iter().find(|(home, _)| same_home(home, query)) else {
                return false;
            };
            if deck_of(home) != deck_of(view) {
                *view = home.clone();
                return true;
            }
            for name in CENTRE {
                let region = home.regions.get(name).cloned().unwrap_or_default();
                view.regions.insert(name.into(), region);
            }
            view.screen = home.screen.clone();
            return true;
        }
        let (Some(id), "thread") = (&query.id, query.screen.as_str()) else {
            return false;
        };
        let Some(mut ahead) = self.threads.get(id).cloned() else {
            return false;
        };
        if let Some((after, text)) = self.said.get(id)
            && let Some(messages) = ahead.thread["messages"].as_array_mut()
            && !messages.iter().skip(*after).any(|m| m["by"] == "you")
        {
            messages.push(json!({ "by": "you", "text": text }));
        }
        if query.all {
            without_arrows(&mut ahead.thread);
        }
        view.screen = "thread".into();
        view.regions.insert("thread".into(), ahead.thread);
        view.regions.insert("reply".into(), ahead.reply);
        true
    }
}
