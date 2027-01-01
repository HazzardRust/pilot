//! A Run card (run-from-deck S5): the command an agent suggests, whole, with the program, arguments and folder
//! a press starts, then how the run stands. Every sentence about the run is a note the deck sent (`runCard` in
//! `deck/run-post.mjs`), so a state this Rune does not know still reads.

use rune::{Color, El, col, el, row, text, tok};
use serde::Deserialize;

use crate::act::{self, Action};
use crate::app::State;
use crate::regions::thread::{RULE, detail};
use crate::theme::{self, space, type_};

/// The keys the two presses post under, before the thread's id: one of each in flight at a time.
pub const RUN: &str = "run-command-";
pub const STOP: &str = "stop-command-";

/// What `runCard` sends. Only the command is required, so an older or newer deck's card still draws.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunCard {
    pub by: Option<String>,
    pub command: String,
    /// The program as the agent named it; none when it gave a path.
    pub name: Option<String>,
    pub program: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    pub dir: Option<String>,
    #[serde(default)]
    pub notes: Vec<String>,
    /// The deck's fingerprint of what is drawn: a press sends it back as it came.
    pub print: Option<String>,
    #[serde(default)]
    pub can_run: bool,
    #[serde(default)]
    pub can_stop: bool,
    pub state: Option<String>,
    pub code: Option<i64>,
    pub output: Option<String>,
}

/// Words in the mono face, every character of them drawn: a long word breaks where the line ends.
fn mono(words: &str, ink: Color, dark: bool) -> El {
    let font = type_::BODY.mono();
    theme::content(text(words).font(font).color(ink).wrap_anywhere(), dark)
}

/// `words` beside a rule in `ink`, as the page draws a code block.
fn block(key: &str, words: &str, ink: Color, dark: bool) -> El {
    let said = mono(words, tok::theme(dark).text, dark).key(key);
    row()
        .grow(1.0)
        .min_w(space::s0)
        .gap(space::pad)
        .child(el().w(RULE).h_full().fill(ink))
        .child(said.grow(1.0).min_w(space::s0))
}

fn button(key: &str, words: &str, press: impl Fn(&mut State) + 'static, dark: bool) -> El {
    let t = tok::theme(dark);
    theme::control(row(), dark)
        .key(key)
        .role("button")
        .label(words)
        .px(space::s5)
        .py(space::pad)
        .border(1.0, theme::tokens(dark).rule)
        .fill(t.card)
        .child(text(words).font(type_::BODY).color(t.text))
        .on_press(press)
}

/// The deck's message `said` less the fenced `output` that ends it: the card above draws that, and the message
/// carries it for the agent. Any other message is left whole.
pub fn less_output<'a>(said: &'a str, output: &str) -> &'a str {
    let fenced = format!("```\n{output}\n```");
    match said.rfind(&fenced) {
        Some(at) if !output.is_empty() => said[..at].trim_end_matches('`').trim_end(),
        _ => said,
    }
}

pub fn run_card(run: &RunCard, dark: bool) -> El {
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    let state = run.state.as_deref().unwrap_or_default();
    let ink = match state {
        "finished" => k.accent.green,
        "failed" | "not-started" | "unconfirmed" | "unknown" => k.accent.red,
        "starting" | "running" => k.accent.yellow,
        _ => k.rule,
    };

    let by = match &run.by {
        Some(by) => format!("agent {by} suggests to run:"),
        None => "an agent suggests to run:".to_string(),
    };
    let mut card = col()
        .key("run-card")
        .w_full()
        .gap(space::s4)
        .padding(space::s4)
        .border(1.0, k.rule)
        .child(mono(&by, t.text, dark))
        .child(
            row()
                .items_start()
                .gap(space::within)
                .child(block("run-command", &run.command, ink, dark))
                .child(theme::copy_button("run-copy", run.command.clone(), dark)),
        );

    let mut rows = Vec::new();
    if let Some(program) = &run.program {
        let mut value = col().child(mono(program, t.text, dark).key("run-program"));
        if let Some(name) = &run.name {
            value = value.child(mono(name, k.quiet, dark));
        }
        rows.push(("Program".to_string(), value));
    }
    if !run.args.is_empty() {
        // One to a line, so an argument holding a space reads as one.
        let lines = run.args.iter().map(|arg| mono(arg, t.text, dark));
        rows.push(("Arguments".to_string(), lines.fold(col(), El::child)));
    }
    if let Some(dir) = &run.dir {
        rows.push(("Folder".to_string(), mono(dir, t.text, dark).key("run-dir")));
    }
    if !rows.is_empty() {
        card = card.child(detail("run-with", rows, &k));
    }

    let notes = run.notes.iter().map(|said| mono(said, k.quiet, dark));
    card = card.child(notes.fold(col().key("run-notes").gap(space::within), El::child));
    if let Some(output) = run.output.as_deref().filter(|said| !said.is_empty()) {
        card = card.child(row().child(block("run-output", output, k.rule, dark)));
    }

    // A state this Rune does not know offers no Run, whatever else the deck sent.
    let print = run
        .print
        .clone()
        .filter(|_| run.can_run && state == "waiting");
    if let Some(print) = print {
        let press = move |s: &mut State| {
            if let Some(id) = s.query.id.clone() {
                let (key, print) = (format!("{RUN}{id}"), print.clone());
                act::send(&mut s.pending, &key, Action::Run { id, print });
            }
        };
        card = card.child(row().child(button("run-press", "Run", press, dark)));
    }
    if run.can_stop {
        let press = |s: &mut State| {
            if let Some(id) = s.query.id.clone() {
                let key = format!("{STOP}{id}");
                act::send(&mut s.pending, &key, Action::StopRun { id });
            }
        };
        card = card.child(row().child(button("run-stop", "Stop", press, dark)));
    }
    card
}
