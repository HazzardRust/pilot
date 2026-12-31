//! A Run card (run-from-deck S5): the command an agent suggests, whole, with the program, arguments and folder
//! a press starts, then how the run stands. Every sentence about the run is a note the deck sent (`runCard` in
//! `deck/run-post.mjs`), so a state this Rune does not know still reads.

use rune::{Color, El, col, el, row, text, tok};
use serde::Deserialize;

use crate::act::{self, Action};
use crate::app::State;
use crate::regions::thread::{RULE, detail, note};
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
fn mono(words: &str, dark: bool) -> El {
    let ink = tok::theme(dark).text;
    let font = type_::BODY.mono();
    theme::content(text(words).font(font).color(ink).wrap_anywhere(), dark)
}

/// `words` beside a rule in `ink`, as the page draws a code block.
fn block(key: &str, words: &str, ink: Color, dark: bool) -> El {
    row()
        .w_full()
        .gap(space::pad)
        .child(el().w(RULE).h_full().fill(ink))
        .child(mono(words, dark).key(key).grow(1.0).min_w(space::s0))
}

fn button(key: &str, words: &str, press: impl Fn(&mut State) + 'static, dark: bool) -> El {
    let t = tok::theme(dark);
    theme::control(row(), dark)
        .key(key)
        .role("button")
        .label(words)
        .padding(space::pad)
        .border(1.0, theme::tokens(dark).rule)
        .fill(t.card)
        .child(text(words).font(type_::CAPTION).color(t.text))
        .on_press(press)
}

pub fn run_card(run: &RunCard, dark: bool) -> El {
    let k = theme::tokens(dark);
    let state = run.state.as_deref().unwrap_or_default();
    let ink = match state {
        "finished" => k.accent.green,
        "failed" | "not-started" | "unconfirmed" => k.accent.red,
        "starting" | "running" => k.accent.yellow,
        _ => k.rule,
    };

    let by = run.by.as_deref().unwrap_or("agent");
    let mut card = col()
        .key("run-card")
        .w_full()
        .gap(space::s4)
        .padding(space::s4)
        .border(1.0, k.rule)
        .child(note(&format!("{by} suggests to run:"), k.quiet, dark))
        .child(block("run-command", &run.command, ink, dark));

    let mut rows = Vec::new();
    if let Some(program) = &run.program {
        let mut value = col().child(mono(program, dark).key("run-program"));
        if let Some(name) = &run.name {
            value = value.child(note(name, k.quiet, dark));
        }
        rows.push(("Program".to_string(), value));
    }
    if !run.args.is_empty() {
        // One to a line, so an argument holding a space reads as one.
        let lines = run.args.iter().map(|arg| mono(arg, dark));
        rows.push(("Arguments".to_string(), lines.fold(col(), El::child)));
    }
    if let Some(dir) = &run.dir {
        rows.push(("Folder".to_string(), mono(dir, dark).key("run-dir")));
    }
    if !rows.is_empty() {
        card = card.child(detail("run-with", rows, &k));
    }

    let notes = run.notes.iter().map(|said| note(said, k.text, dark));
    card = card.child(notes.fold(col().key("run-notes").gap(space::within), El::child));
    // The line end most output closes with is not drawn as an empty line.
    let output = run.output.as_deref().unwrap_or_default().trim_end();
    if !output.is_empty() {
        card = card.child(block("run-output", output, k.rule, dark));
    }

    let mut buttons = row().gap(space::within);
    // A state this Rune does not know offers no Run, whatever else the deck sent.
    if let Some(print) = run
        .print
        .clone()
        .filter(|_| run.can_run && state == "waiting")
    {
        let press = move |s: &mut State| {
            if let Some(id) = s.query.id.clone() {
                let print = print.clone();
                act::send(
                    &mut s.pending,
                    &format!("{RUN}{id}"),
                    Action::Run { id, print },
                );
            }
        };
        buttons = buttons.child(button("run-press", "Run", press, dark));
    }
    if run.can_stop {
        let press = |s: &mut State| {
            if let Some(id) = s.query.id.clone() {
                act::send(
                    &mut s.pending,
                    &format!("{STOP}{id}"),
                    Action::StopRun { id },
                );
            }
        };
        buttons = buttons.child(button("run-stop", "Stop", press, dark));
    }
    card.child(buttons.child(theme::copy_button("run-copy", run.command.clone(), dark)))
}
