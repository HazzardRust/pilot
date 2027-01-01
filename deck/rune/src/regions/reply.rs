//! The reply box (spec 3, 5, 6c): the text area, the thread's options as `deck/view/reply.mjs` lists
//! them, a verdict's confirm in place, Reopen on a closed thread, Dismiss, and the deck's refusal in
//! its own words. Its `Local` holds the half-typed draft, which a live refresh of the view never
//! touches (spec 4), and which only a reply the deck took empties (ADR 0096). The draft lives in
//! memory alone: nothing here writes it to disk.

use std::time::SystemTime;

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, Key, ScrollSpec, TextEdit, Tx, col, el, row, text, text_input};
use serde::Deserialize;

use crate::act::{self, Acted, Action};
use crate::app::State;
use crate::regions::media::{self, Chip};
use crate::regions::queue::ago;
use crate::regions::thread::note;
use crate::table::Table;
use crate::theme::{self, space};

/// The `act::send` key of the box's one press that is out.
const SEND: &str = "reply-press";

/// A style's line in points: its own, or Rune's default of 1.25 × its size.
pub(crate) fn line_height(style: rune::TextStyle) -> f32 {
    if style.line_height > 0.0 {
        style.line_height
    } else {
        1.25 * style.size
    }
}

/// One option the user can press, as `replyView` lists it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Opt {
    pub label: String,
    pub confirm: bool,
    /// The page draws it disabled: the thread already holds a press. Drawn disabled; it posts nothing.
    /// No default: a view without it fails the parse and draws nothing, rather than unlocked.
    pub locked: bool,
    /// The pilot's recommended answer: drawn with the page's quiet "(recommended)" mark. No default either.
    pub recommended: bool,
    /// What its confirm asks, in the page's words; an older view sends none.
    #[serde(default)]
    pub ask: Option<String>,
    /// The deck's own offer beside the pilot's answers (`teach`, `assume`), drawn dashed.
    #[serde(default)]
    pub offer: Option<String>,
    /// The press the thread holds, marked as on the page.
    #[serde(default)]
    pub sent: bool,
}

/// The dash of an offered option's border, on and off.
const DASH: f32 = 3.0;

/// The page's words over the box, and in it while it is empty.
#[derive(Debug, Default, Deserialize)]
struct Prompt {
    label: String,
    placeholder: String,
}

/// Close beside Reply, where the page draws it (a question, a user thread).
#[derive(Debug, Deserialize)]
struct CloseOpt {
    confirm: bool,
    ask: Option<String>,
}

/// What Close is called in the box: the label its ask and its out press carry.
const CLOSE: &str = "Close";

/// Where a walkthrough's screenshots stand: `ready`, `taking` since a press, or `unfinished`.
#[derive(Debug, Deserialize)]
struct Pictures {
    state: String,
    #[serde(default)]
    since: Option<String>,
}

/// The screenshots button's words, and the label its out press carries.
const PICTURES: &str = "Get screenshots for me";

#[derive(Debug, Default, Deserialize)]
struct Reply {
    mode: String,
    /// The thread this box is drawn for: every press posts here, never to a thread moved to since.
    id: String,
    #[serde(default)]
    prompt: Option<Prompt>,
    #[serde(default)]
    options: Vec<Opt>,
    #[serde(default)]
    dismiss: bool,
    #[serde(default)]
    close: Option<CloseOpt>,
    #[serde(default)]
    pictures: Option<Pictures>,
}

#[derive(Debug, Default)]
pub struct Local {
    /// The first prose part: everything before the first table (L10).
    pub draft: TextEdit,
    /// Each grid and the prose part after it, in order (L10). Only `text()` joins them.
    pub tables: Vec<(Table, TextEdit)>,
    /// The verdict option whose confirm is showing.
    pub confirming: Option<String>,
    /// The thread's folded steps are open: kept here, as the box's state is, for as long as the thread shows.
    pub steps_open: bool,
    /// The deck's own words for the last press it refused.
    pub refused: Option<String>,
    /// The press that is out: drawn pressed until the deck answers, and no second press posts.
    pub sent: Option<String>,
    /// The thread the showing confirm was asked on: its Confirm posts there or nowhere.
    asked_on: Option<String>,
    /// The showing confirm is Close's, not an option's that happens to be called "Close".
    closing: bool,
    /// The text the press that is out carried: a taken answer empties the box only while it holds this.
    posted: Option<String>,
    /// Where an edit to a grid removed since its frame lands: in no part of the reply.
    spare: TextEdit,
    /// The last Reply, drawn in the thread until the deck's copy is listed there (A4). A refusal
    /// or a box of another thread drops it from the screen too.
    sending: Option<Echo>,
    /// The files dropped on the box, in the order dropped (deck-media spec 1).
    pub chips: Vec<Chip>,
    /// The note under the chips: a fifth file was not taken (E3).
    pub note: Option<String>,
    /// The chips the press that is out carried: a taken answer clears these, and a chip dropped
    /// since waits for the next reply (E6).
    posted_files: Vec<u64>,
}

/// A sent Reply as the thread draws it at once, before the deck answers (spec 4a, A4).
#[derive(Debug)]
pub struct Echo {
    pub text: String,
    /// How many messages the thread listed when it was sent: the deck's copy is a `you` one past them.
    pub after: usize,
}

/// What a right-click on a cell offers, acting at that cell (S5, Obsidian's way).
#[derive(Debug, Clone, Copy)]
enum Control {
    AddRow,
    RemoveRow,
    AddCol,
    RemoveCol,
    Delete,
}

/// The cell menu's items: what each does, its title and its id, in the order shown.
const MENU: [(Control, &str, &str); 5] = [
    (Control::AddRow, "Add row below", "add-row"),
    (Control::RemoveRow, "Delete row", "delete-row"),
    (Control::AddCol, "Add column right", "add-col"),
    (Control::RemoveCol, "Delete column", "delete-col"),
    (Control::Delete, "Delete table", "delete-table"),
];

/// The cell menu: the header row is never deleted, nor the last column, so those items are off.
fn cell_menu(r: usize, cols: usize) -> rune::PopupMenu {
    let mut menu = rune::PopupMenu::new();
    for (control, title, id) in MENU {
        let enabled = match control {
            Control::RemoveRow => r > 0,
            Control::RemoveCol => cols > 1,
            _ => true,
        };
        if matches!(control, Control::Delete) {
            menu = menu.separator();
        }
        menu = menu.item(rune::PopupItem::new(id, title).enabled(enabled));
    }
    menu
}

/// The chord that sends a box's words, as the Reply and Send hovers name it (spec 13).
pub const SEND_HINT: &str = "Ctrl+Enter";

/// Whether `ev` is the send chord (spec 11, L6): Enter with Ctrl, no Alt or Shift. Windows sets
/// `ctrl` and `cmd` together for the Control key (rune `mods_from_keys`); either one counts, so
/// macOS's Command sends too.
pub fn sends(ev: &rune::KeyEvent) -> bool {
    let m = ev.mods;
    matches!(ev.key, Key::Enter) && (m.ctrl || m.cmd) && !m.alt && !m.shift
}

/// The send chord's whole rule: true when `ev` is the chord, and `send` runs unless the key is a
/// held repeat, so a refused message kept in its box is not posted again.
pub fn send_chord(
    s: &mut State,
    ev: &rune::KeyEvent,
    tx: &Tx,
    send: impl FnOnce(&mut State),
) -> bool {
    sends(ev) && {
        if !tx.key_repeat() {
            send(s);
        }
        true
    }
}

/// The key of grid `t`'s cell at row `r`, column `c` (L12).
fn cell_key(t: usize, r: usize, c: usize) -> String {
    format!("cell-{t}-{r}-{c}")
}

/// The key of prose part `p` (`Local::prose_mut`): `reply-text`, then `reply-text-<p>`.
fn prose_key(p: usize) -> String {
    match p {
        0 => "reply-text".to_string(),
        _ => format!("reply-text-{p}"),
    }
}

impl Local {
    /// What the box holds as one reply: the prose parts and each table's GFM in order, one blank line
    /// between a table and the text beside it (L10, L11). The one join of the draft: every press reads it.
    pub fn text(&self) -> String {
        let mut out = self.draft.text.clone();
        for (table, prose) in &self.tables {
            if !out.is_empty() {
                out.push_str("\n\n");
            }
            out.push_str(&table.markdown());
            if !prose.text.is_empty() {
                out.push_str("\n\n");
                out.push_str(&prose.text);
            }
        }
        out
    }

    /// Nothing typed anywhere: every prose part and every cell blank, so an empty grid is no reply.
    fn blank(&self) -> bool {
        let empty = |edit: &TextEdit| edit.text.trim().is_empty();
        empty(&self.draft)
            && self.tables.iter().all(|(table, prose)| {
                let (rows, cols) = table.size();
                empty(prose) && (0..rows).all(|r| (0..cols).all(|c| empty(table.cell(r, c))))
            })
    }

    /// The Table button: a 2 × 2 grid at the caret of the prose part holding it (the first when none
    /// does), which splits there; the text after the caret becomes the grid's prose part (S5). A line
    /// break beside the caret is the grid's own, so none is left at the cut.
    pub fn insert_table(&mut self) {
        self.insert();
    }

    /// `insert_table`, returning the new grid's index for the caret to go to.
    fn insert(&mut self) -> usize {
        // The caret in a cell of grid t: the new grid goes straight after it, an empty prose part
        // between, and grid t's prose part follows the new grid.
        if let Some(t) = (0..self.tables.len()).find(|&t| self.caret_cell(t).is_some()) {
            let tail = std::mem::take(&mut self.tables[t].1);
            self.tables.insert(t + 1, (Table::new(2, 2), tail));
            return t + 1;
        }
        let after = self
            .tables
            .iter()
            .position(|(_, prose)| prose.focused)
            .map_or(0, |i| i + 1);
        let prose = self.prose_mut(after);
        // The caret may sit off a char boundary; `text[caret..]` would panic there.
        prose.sync_invariants();
        let caret = prose.focus.min(prose.text.len());
        let (head, tail) = prose.text.split_at(caret);
        let head = head.strip_suffix('\n').unwrap_or(head).to_string();
        let tail = tail.strip_prefix('\n').unwrap_or(tail).to_string();
        prose.replace_text(head);
        self.tables
            .insert(after, (Table::new(2, 2), TextEdit::new(tail)));
        after
    }

    /// The field a drawn cell or prose part edits: `cell` `None` for grid `t`'s prose part. A grid
    /// emptied since the frame was drawn (a taken reply) edits `spare`, never another part.
    fn part(&mut self, t: usize, cell: Option<(usize, usize)>) -> &mut TextEdit {
        let Some((table, prose)) = self.tables.get_mut(t) else {
            return &mut self.spare;
        };
        match cell {
            None => prose,
            Some((r, c)) if r < table.size().0 && c < table.size().1 => table.cell_mut(r, c),
            Some(_) => &mut self.spare,
        }
    }

    /// Prose part `p`: 0 the draft, `p` the one after grid `p - 1` (L10).
    fn prose_mut(&mut self, p: usize) -> &mut TextEdit {
        match p.checked_sub(1) {
            Some(t) => &mut self.tables[t].1,
            None => &mut self.draft,
        }
    }

    /// The key of the prose part before grid `t`, its caret put at its end.
    fn prose_before(&mut self, t: usize) -> String {
        let prose = self.prose_mut(t);
        prose.set_caret(prose.text.len());
        prose_key(t)
    }

    /// Up, Down, Return or Tab in grid `t`'s cell (r, c): the key the caret goes to. Up from the
    /// header and Down from the last row leave for the prose beside the grid; Return moves down a
    /// row, adding one under the last (spec 11); Tab moves to the next cell, and in the last cell
    /// adds a row and moves into it (S5, Obsidian's way). `None` leaves the key to the field.
    fn step(&mut self, t: usize, (r, c): (usize, usize), key: &Key) -> Option<String> {
        let (rows, cols) = self.tables.get(t)?.0.size();
        if r >= rows || c >= cols {
            return None;
        }
        match key {
            Key::Tab if c + 1 < cols => Some(cell_key(t, r, c + 1)),
            Key::Tab => {
                if r + 1 >= rows {
                    self.tables[t].0.add_row(r);
                }
                Some(cell_key(t, r + 1, 0))
            }
            Key::Up if r == 0 => Some(self.prose_before(t)),
            Key::Up => Some(cell_key(t, r - 1, c)),
            Key::Down if r + 1 >= rows => {
                self.prose_mut(t + 1).set_caret(0);
                Some(prose_key(t + 1))
            }
            Key::Down => Some(cell_key(t, r + 1, c)),
            Key::Enter => {
                if r + 1 >= rows {
                    self.tables[t].0.add_row(r);
                }
                Some(cell_key(t, r + 1, c))
            }
            _ => None,
        }
    }

    /// The cell of grid `t` holding the caret.
    fn caret_cell(&self, t: usize) -> Option<(usize, usize)> {
        let table = &self.tables.get(t)?.0;
        let (rows, cols) = table.size();
        (0..rows)
            .flat_map(|r| (0..cols).map(move |c| (r, c)))
            .find(|&(r, c)| table.cell(r, c).focused)
    }

    /// A cell menu item picked on grid `t`'s cell (r, c) (S5): the key the caret
    /// goes to, a cell of the grid, or the prose before it once the grid is deleted and the prose
    /// joined. A grid or cell gone since the frame was drawn changes nothing.
    fn reshape(&mut self, t: usize, (r, c): (usize, usize), control: Control) -> Option<String> {
        let table = &mut self.tables.get_mut(t)?.0;
        let (rows, cols) = table.size();
        if r >= rows || c >= cols {
            return None;
        }
        match control {
            Control::AddRow => table.add_row(r),
            Control::AddCol => table.add_col(c),
            Control::RemoveRow => table.remove_row(r),
            Control::RemoveCol => table.remove_col(c),
            Control::Delete => {
                let (_, after) = self.tables.remove(t);
                let before = self.prose_mut(t);
                let join = before.text.len();
                let joined = match (before.text.is_empty(), after.text.is_empty()) {
                    (false, false) => format!("{}\n{}", before.text, after.text),
                    _ => format!("{}{}", before.text, after.text),
                };
                before.replace_text(joined);
                before.set_caret(join);
                return Some(prose_key(t));
            }
        }
        let (rows, cols) = table.size();
        Some(cell_key(t, r.min(rows - 1), c.min(cols - 1)))
    }

    /// The one way a press leaves the box: it is out until `acted`, and nothing else posts meanwhile.
    fn out(&mut self, label: &str, action: Action) -> Option<Action> {
        self.escape();
        self.sent = Some(label.to_string());
        (self.posted, self.posted_files) = match &action {
            Action::Reply { text, .. } => (
                Some(text.clone()),
                self.taken().map(|(key, _)| key).collect(),
            ),
            _ => (None, Vec::new()),
        };
        Some(action)
    }

    /// The chips the deck has taken, each with its media id: what a reply sent now carries.
    fn taken(&self) -> impl Iterator<Item = (u64, String)> + '_ {
        media::taken(&self.chips)
    }

    /// The media ids a reply sent now carries (`files=`).
    fn files(&self) -> Vec<String> {
        self.taken().map(|(_, id)| id).collect()
    }

    /// How many chips are taken and how many still on the way up: Send waits on the second (E6).
    pub fn uploads(&self) -> (usize, usize) {
        media::uploads(&self.chips)
    }

    /// An option pressed: a locked one posts nothing; a confirming one asks first and posts on its
    /// Confirm; any other posts, with what the box holds as its text.
    pub fn press(&mut self, id: &str, option: &Opt) -> Option<Action> {
        if self.sent.is_some() || option.locked || self.uploads().1 > 0 {
            return None;
        }
        let armed = !self.closing
            && self.confirming.as_deref() == Some(option.label.as_str())
            && self.asked_on.as_deref() == Some(id);
        if option.confirm && !armed {
            // A showing Close ask is taken back: this ask is the option's own.
            self.escape();
            self.confirming = Some(option.label.clone());
            self.asked_on = Some(id.to_string());
            return None;
        }
        let action = Action::Reply {
            id: id.to_string(),
            text: self.text(),
            choice: Some(option.label.clone()),
            files: self.files(),
        };
        self.out(&option.label, action)
    }

    /// The showing confirm's Confirm: posts the option it asked about, once.
    pub fn confirm(&mut self, id: &str) -> Option<Action> {
        // A confirm asked on another thread is not this one's: it is taken back, and nothing posts.
        if self.asked_on.as_deref() != Some(id) {
            self.escape();
            return None;
        }
        if self.closing {
            return self.close(id, true);
        }
        let label = self.confirming.clone()?;
        self.press(
            id,
            &Opt {
                label,
                confirm: true,
                locked: false,
                recommended: false,
                ask: None,
                offer: None,
                sent: false,
            },
        )
    }

    /// Escape: the confirm is taken back. False when none was showing, so the key goes on.
    pub fn escape(&mut self) -> bool {
        self.asked_on = None;
        self.closing = false;
        self.confirming.take().is_some()
    }

    /// Close pressed: with `confirm` it asks first and posts on its Confirm, as the page's does. It
    /// carries no text: the box keeps whatever it holds.
    pub fn close(&mut self, id: &str, confirm: bool) -> Option<Action> {
        if self.sent.is_some() {
            return None;
        }
        let armed = self.closing && self.asked_on.as_deref() == Some(id);
        if confirm && !armed {
            self.escape();
            self.confirming = Some(CLOSE.to_string());
            self.asked_on = Some(id.to_string());
            self.closing = true;
            return None;
        }
        self.out(CLOSE, Action::Close { id: id.to_string() })
    }

    /// Reply: the typed text and the taken files; an empty box with no file sends nothing, as the
    /// page's required field does, and nothing sends while a file is on its way up (E6, E17).
    pub fn send(&mut self, id: &str) -> Option<Action> {
        let (taken, flying) = self.uploads();
        if self.sent.is_some() || flying > 0 || (self.blank() && taken == 0) {
            return None;
        }
        let text = self.text();
        self.sending = Some(Echo {
            text: text.clone(),
            after: 0,
        });
        let action = Action::Reply {
            id: id.to_string(),
            text,
            choice: None,
            files: self.files(),
        };
        self.out("Reply", action)
    }

    /// The sent Reply the thread draws until its view lists the deck's copy (spec 4a).
    pub fn echo(&self) -> Option<&Echo> {
        self.sending.as_ref()
    }

    /// A one-press write with no text of its own: Reopen, Dismiss.
    fn plain(&mut self, label: &str, action: Action) -> Option<Action> {
        if self.sent.is_some() {
            return None;
        }
        self.out(label, action)
    }

    /// "Get screenshots for me" pressed: one press posts once, and the box keeps whatever it holds.
    pub fn pictures(&mut self, id: &str) -> Option<Action> {
        self.plain(PICTURES, Action::Pictures { id: id.to_string() })
    }

    /// The deck's answer. Taken empties the box only while it still holds the text that was posted, so
    /// words typed since, or beside a Close, stay; refused keeps every typed word beside the reason.
    pub fn acted(&mut self, acted: Acted) {
        self.settle(match acted {
            Acted::Taken { .. } => None,
            Acted::Refused { reason } => Some(reason),
        });
    }

    /// `acted` on what `act::refusal` made of the answer: none when the deck took it.
    fn settle(&mut self, refused: Option<String>) {
        self.sent = None;
        let posted = self.posted.take();
        let files = std::mem::take(&mut self.posted_files);
        match refused {
            None => {
                if posted.as_deref() == Some(self.text().as_str()) {
                    self.draft.replace_text("");
                    self.tables.clear();
                }
                // The files the reply carried go with it; one dropped since stays for the next (E6).
                self.chips.retain(|chip| !files.contains(&chip.key));
                self.note = None;
                self.refused = None;
            }
            // A refused Reply is withdrawn from the thread; its words stay in the box. A refused
            // Close or option leaves a taken Reply's echo to the deck's copy.
            Some(reason) => {
                if posted.is_some() {
                    self.sending = None;
                }
                self.refused = Some(reason);
            }
        }
    }
}

/// How many threads' drafts the window keeps (A10).
const KEPT: usize = 20;

/// Each thread's own box while another is open, for the session only (spec 14, A10): oldest
/// touched first, at most `KEPT`, the oldest dropped first. Memory alone, never disk.
#[derive(Debug, Default)]
pub struct Drafts(Vec<(String, Local)>);

impl Drafts {
    /// Whether thread `id`'s box was left holding words or files not yet sent.
    pub fn holds(&self, id: &str) -> bool {
        let unsent = |local: &Local| !local.blank() || local.chips.iter().any(Chip::held);
        self.0.iter().any(|(at, local)| at == id && unsent(local))
    }

    /// The box left with its press still out: the deck's answer is that box's, not the open one's
    /// (`act::send` holds one press of the box at a time).
    pub fn out(&mut self) -> Option<&mut Local> {
        self.0
            .iter_mut()
            .map(|(_, local)| local)
            .find(|local| local.sent.is_some())
    }

    /// Every kept box: an upload's answer finds its chip in the box it was dropped on.
    pub fn locals_mut(&mut self) -> impl Iterator<Item = &mut Local> {
        self.0.iter_mut().map(|(_, local)| local)
    }
}

/// Moving from thread `from` to thread `to`: the open box is kept for `from` unless it holds
/// nothing, and `to`'s kept box, if any, comes back; otherwise `to` starts empty. An ask showing on
/// the box left is taken back: it belonged to that visit.
pub fn switch(drafts: &mut Drafts, local: &mut Local, from: Option<&str>, to: Option<&str>) {
    if from == to {
        return;
    }
    let mut left = std::mem::take(local);
    if let Some(from) = from {
        drafts.0.retain(|(id, _)| id != from);
        left.escape();
        if !left.blank() || left.sent.is_some() || !left.chips.is_empty() {
            drafts.0.push((from.to_string(), left));
            if drafts.0.len() > KEPT {
                drafts.0.remove(0);
            }
        }
    }
    if let Some(at) = to.and_then(|to| drafts.0.iter().position(|(id, _)| id == to)) {
        *local = drafts.0.remove(at).1;
    }
}

/// The press's answer, from the window's poll: an error reaching the deck reads as a refusal in its
/// own words, so the draft stays.
pub fn answered(local: &mut Local, key: &str, refused: Option<String>) {
    if key == SEND {
        local.settle(refused);
    }
}

/// Posts `action` through `act::send`, so the press draws in its own frame (spec 6c).
fn post(s: &mut State, action: Option<Action>) {
    if let Some(action) = action {
        act::send(&mut s.pending, SEND, action);
    }
}

/// Reply pressed, by the button or by Ctrl+Enter in any part of the box: the one path a typed
/// reply is posted by. The echo counts as landed once a `you` message is past those listed now.
fn send_now(s: &mut State, id: &str) {
    let action = s.regions.reply.send(id);
    if let (Some(_), Some(echo)) = (&action, &mut s.regions.reply.sending) {
        echo.after = crate::regions::thread::listed(s.view.regions.get("thread"));
    }
    post(s, action);
}

/// A press-shaped label on `fill`.
fn button(label: &str, key: String, ink: Color, fill: Color) -> El {
    row()
        .key(key)
        .role("button")
        .label(label)
        .px(space::s5)
        .py(space::pad)
        .fill(fill)
        .child(text(label).font(type_::BODY).color(ink))
}

/// Every button is the page's: its ink and a hairline, never a fill unless pressed in. The press that
/// is out draws `pressed` in the frame of its press, before the deck answers (spec 6c).
fn face(label: &str, key: String, pressed: bool, dark: bool) -> El {
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    let (ink, fill) = if pressed {
        (theme::pressed_ink(dark), k.state.pilot)
    } else {
        (t.text, Color::TRANSPARENT)
    };
    theme::control(button(label, key, ink, fill).border(1.0, k.rule), dark)
}

/// "Get screenshots for me" on an open walkthrough, in the words of the page's `renderPicturesForm`, or
/// none when the view lists no `pictures` (E18). The thread draws it, under its body as the page does.
pub fn pictures(v: &serde_json::Value, local: &Local, dark: bool) -> Option<El> {
    let Reply { id, pictures, .. } = Reply::deserialize(v).ok()?;
    let Pictures { state, since } = pictures?;
    let taking = state == "taking";
    let (label, said) = match state.as_str() {
        "taking" => {
            let age = ago(since.as_deref()?, SystemTime::now());
            let said = format!("Started {age}. Stops after 10 minutes at most.");
            ("Getting screenshots", said)
        }
        "unfinished" => (PICTURES, "The last try did not finish.".to_string()),
        _ => (
            PICTURES,
            "An agent does the steps it safely can. This doesn't sign anything.".to_string(),
        ),
    };
    let pressed = local.sent.as_deref() == Some(PICTURES);
    let button = face(label, "pictures".into(), pressed, dark);
    let button = if taking {
        button.disabled(true)
    } else {
        button.on_press(move |s: &mut State| {
            let action = s.regions.reply.pictures(&id);
            post(s, action);
        })
    };
    let mut note = note(&said, theme::tokens(dark).quiet, dark).key("pictures-note");
    if let (true, Some(since)) = (taking, &since) {
        note = note.help(since.as_str());
    }
    Some(
        col()
            .items_start()
            .gap(space::within)
            .child(button)
            .child(note),
    )
}

/// A field of the box editing `edit` in `font`: its markdown painted over it, never written into
/// it (L2), in the page's hairline at the button's corner.
fn field(edit: &TextEdit, font: rune::TextStyle, dark: bool) -> El {
    bare_field(edit, font, dark)
        .radius(theme::radius::button)
        .border(1.0, theme::tokens(dark).rule)
}

/// A field with no box of its own: a table cell, which the grid's outline and rules hold.
fn bare_field(edit: &TextEdit, font: rune::TextStyle, dark: bool) -> El {
    text_input(edit, font)
        .decorations(crate::preview::spans(edit, dark))
        .padding(space::pad)
}

pub fn draw(v: &serde_json::Value, local: &Local, cx: &mut Cx<State>) -> El {
    // No reply slot on this screen, an archived thread, or a view it cannot read: nothing.
    let Ok(reply) = Reply::deserialize(v) else {
        return el();
    };
    let dark = cx.system_dark();
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    let btn = |label: &str, key: String, pressed: bool| face(label, key, pressed, dark);
    let pressed = |label: &str| local.sent.as_deref() == Some(label);
    let id = reply.id;
    let drop_at = id.clone();

    if reply.mode == "reopen" {
        // Reopen at its own width, a button rather than a bar across the column (rune-polish S11).
        let mut closed = col()
            .key("reply")
            .items_start()
            .gap(space::within)
            .child(theme::separator(dark))
            .child(btn("Reopen", "reopen".into(), pressed("Reopen")).on_press(
                move |s: &mut State| {
                    let action = s
                        .regions
                        .reply
                        .plain("Reopen", Action::Reopen { id: id.clone() });
                    post(s, action);
                },
            ));
        // The words typed before the thread closed, read-only under Reopen, so they are not
        // thought lost; Reopen's view draws the box holding them again (A11).
        if !local.blank() {
            closed = closed.child(
                theme::content(
                    text(local.text()).font(type_::BODY).color(k.quiet).wrap(),
                    dark,
                )
                .key("reply-kept"),
            );
        }
        return closed;
    }
    if reply.mode != "reply" {
        return el();
    }

    // A confirm in place of the row that asked, as the page's: its sentence, Confirm, and the way back.
    let ask = |row: &str, key: &str, words: String| {
        let at = id.clone();
        let yes = btn("Confirm", key.into(), false).on_press(move |s: &mut State| {
            let action = s.regions.reply.confirm(&at);
            post(s, action);
        });
        let no = btn("Cancel", format!("{key}-cancel"), false).on_press(|s: &mut State| {
            s.regions.reply.escape();
        });
        theme::confirm_row(row, &words, yes, no, dark)
    };
    let row_of = |key: &str| row().key(key).gap(space::within).items_center().flex_wrap();
    // An option locked since its ask (a refresh brought another surface's press) asks nothing.
    let asking = reply.options.iter().find(|option| {
        !local.closing
            && !option.locked
            && local.confirming.as_deref() == Some(option.label.as_str())
    });
    let options = if let Some(option) = asking {
        let words = option
            .ask
            .clone()
            .unwrap_or_else(|| format!("Send “{}”?", option.label));
        ask("reply-options", "confirm", words)
    } else {
        let mut options = row_of("reply-options");
        for (i, option) in reply.options.iter().cloned().enumerate() {
            let label = option.label.clone();
            // A locked option takes no press but is drawn as Close is, never greyed (the user's note).
            let mut face = btn(&label, format!("option-{i}"), pressed(&label));
            // What the deck offers beside the pilot's answers is dashed, as on the page.
            if option.offer.is_some() {
                face = face.border_dash(DASH, DASH);
            }
            if option.recommended {
                face = face.gap(space::within).child(
                    text("(recommended)")
                        .key(format!("option-{i}-recommended"))
                        .font(type_::BODY)
                        .color(k.quiet),
                );
            }
            if option.sent {
                face = face
                    .gap(space::within)
                    .fill(t.text.alpha(theme::opacity::picked))
                    .child(text("— sent").font(type_::BODY).color(k.quiet));
            }
            face = if option.locked {
                face.disabled(true)
            } else {
                let at = id.clone();
                face.on_press(move |s: &mut State| {
                    let action = s.regions.reply.press(&at, &option);
                    post(s, action);
                })
            };
            options = options.child(face);
        }
        options
    };

    let (at, typed_at) = (id.clone(), id.clone());
    // The page's order: the options, then Send with Close beside it, then Dismiss, each row its own.
    // While a file is on its way up, Reply says how far along it is and takes no press (E6).
    let (taken, flying) = local.uploads();
    let reply_button = {
        let label = if flying > 0 {
            format!("Uploading {} of {}…", taken + 1, taken + flying)
        } else {
            // The user, 2026-12-29: "rename that button from reply to send". Its action stays "Reply".
            "Send".to_string()
        };
        btn(&label, "send".into(), pressed("Reply"))
            .help(format!("Send ({SEND_HINT})"))
            .disabled(flying > 0)
            // Still a Tab stop during an upload, as the chat's Send is; `Local::send` refuses the press.
            .focusable(true)
            .on_press(move |s: &mut State| send_now(s, &at))
    };
    // Ctrl+Enter in a prose part is Reply pressed; any other key is the editor's.
    let chord = |id: String| {
        move |s: &mut State, ev: &rune::KeyEvent, tx: &mut Tx| {
            send_chord(s, ev, tx, |s| send_now(s, &id))
        }
    };
    // A paste into any field of the box attaches what the clipboard holds of files, a long text or a lone picture.
    let pasted = |id: String| {
        move |s: &mut State, content: &rune::ClipboardContent, _: &mut Tx| {
            media::paste(s, &id, content, |r| (&mut r.reply.chips, &mut r.reply.note))
        }
    };
    let send = match &reply.close {
        Some(close) if local.closing => {
            let words = close.ask.as_deref().unwrap_or("Close this thread?");
            ask("reply-send", "close-confirm", words.to_string())
        }
        close => {
            let mut send = row_of("reply-send").child(reply_button);
            if let Some(close) = close {
                let (confirm, at) = (close.confirm, id.clone());
                send = send.child(btn(CLOSE, "close".into(), pressed(CLOSE)).on_press(
                    move |s: &mut State| {
                        let action = s.regions.reply.close(&at, confirm);
                        post(s, action);
                    },
                ));
            }
            send
        }
    };
    // Table, a group of its own in a row under the rest (the user, 2026-11-24), out of the
    // Tab order and never taking focus, so the prose part holding the caret still holds it when the
    // press lands (A5, A6); the caret then goes to the first cell.
    let insert = row().key("reply-insert").gap(space::pad).child(
        btn("Table", "table".into(), false)
            .focusable(false)
            .preserve_focus_on_press(true)
            .on_press_tx(|s: &mut State, tx: &mut Tx| {
                let t = s.regions.reply.insert();
                tx.focus(cell_key(t, 0, 0), false);
            }),
    );
    let dismiss = reply.dismiss.then(|| {
        row().child(
            btn("Dismiss", "dismiss".into(), pressed("Dismiss")).on_press(move |s: &mut State| {
                let action = s
                    .regions
                    .reply
                    .plain("Dismiss", Action::DismissItem { id: id.clone() });
                post(s, action);
            }),
        )
    });

    // The page's words over the box and in it; an older view sends none (E7).
    let Prompt { label, placeholder } = reply.prompt.unwrap_or_default();
    let box_ = col()
        .key("reply")
        .gap(space::within)
        .on_key(|s: &mut State, ev: &rune::KeyEvent, _: &mut Tx| {
            matches!(ev.key, Key::Escape) && s.regions.reply.escape()
        })
        // Files dropped anywhere on the box attach to this thread's reply (deck-media spec 1).
        .on_drop_files(
            move |s: &mut State, paths: &[std::path::PathBuf], _: &mut Tx| {
                media::drop_files(s, &drop_at, paths, |r| {
                    (&mut r.reply.chips, &mut r.reply.note)
                })
            },
        )
        // The page's hairline above the box (deck.css:225).
        .child(theme::separator(dark));
    // What is typed, which alone scrolls once the box is as tall as `app::center` lets it be (E3); inset by
    // the ring's room, which its clip would cut, and out by as much, so it lines up with the rest.
    let mut fields = col()
        .key("reply-fields")
        .shrink()
        .min_h(space::s0)
        .mx(-theme::RING_ROOM)
        .padding(theme::RING_ROOM)
        .gap(space::within)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .children((!label.is_empty()).then(|| {
            theme::content(text(&label).font(type_::BODY).color(k.quiet).wrap(), dark)
                .key("reply-label")
        }))
        .child(
            field(&local.draft, type_::BODY, dark)
                .key(prose_key(0))
                .label(if label.is_empty() { "Reply" } else { &label })
                .placeholder(placeholder, k.quiet)
                .on_edit(|s: &mut State| &mut s.regions.reply.draft)
                .on_input_key(chord(typed_at.clone()))
                .on_input_paste(pasted(typed_at.clone()))
                // Plain Return makes a line, as Shift+Return does; Reply is pressed or Ctrl+Return
                // typed (the user, 2026-11-24: "just normal enter"; rune's `text_input` doc).
                .on_submit(|s: &mut State, _: &mut Tx| s.regions.reply.draft.insert("\n"))
                // Five lines tall to start, and growing past them; a word longer than the box
                // breaks at its width (the user, 2026-11-21).
                .wrap_anywhere()
                .min_h(5.0 * line_height(type_::BODY) + 2.0 * space::pad),
        );
    // Each grid, then the prose part after it (L10): one field per cell, never pipes.
    // The header row as the thread's rendered table draws one (L5): its weight at body size, on
    // its header fill (rune-kit `MarkdownStyle::from_kit`'s `table_head_fill`).
    let head = rune::TextStyle {
        weight: type_::HEADER.weight,
        ..type_::BODY
    };
    // The whole grid as the thread draws a table (the user, 2026-11-24: "why cant we just render
    // the actual table?"): a hairline outline at a 6 pt corner, the header on its fill, a hairline
    // between rows, cells side by side with no box of their own (`from_kit`'s `table_outline`,
    // `table_head_fill`, `table_rule`). The outline takes layout room so the header's fill sits
    // inside it, and nothing clips the grid, so a cell's focus ring is drawn whole at its edges.
    const RADIUS: f32 = 6.0;
    const HAIR: f32 = 0.5;
    let kit = rune_kit::Kit::neutral(dark);
    let (head_fill, rule) = (kit.c.layer_01, kit.c.border_muted);
    let inner = RADIUS - HAIR;
    for (t, (table, prose)) in local.tables.iter().enumerate() {
        let (rows, cols) = table.size();
        let mut grid = col()
            .key(format!("table-{t}"))
            .border(HAIR, rule)
            .border_layout()
            .radius(RADIUS);
        for r in 0..rows {
            if r > 0 {
                // A hairline as tall as its own top border, so the region spaces nothing by hand.
                grid = grid.child(
                    el().key(format!("grid-{t}-rule-{r}"))
                        .w_full()
                        .border_sides([HAIR, 0.0, 0.0, 0.0], rule)
                        .border_layout()
                        .a11y_hidden(),
                );
            }
            let mut line = row().key(format!("grid-{t}-row-{r}"));
            if r == 0 {
                let low = if rows == 1 { inner } else { 0.0 };
                line = line.fill(head_fill).clip_corners([inner, inner, low, low]);
            }
            for c in 0..cols {
                let font = if r == 0 { head } else { type_::BODY };
                let cell_at = typed_at.clone();
                // Rendered once the caret leaves, as a prose line off the caret (A8).
                // Multi-line, so Shift+Return breaks a line in the cell (S5); the keys that move
                // between cells are taken here, before the editor sees them.
                let cell = bare_field(table.cell(r, c), font, dark)
                    .key(cell_key(t, r, c))
                    .label(format!("Table cell, row {}, column {}", r + 1, c + 1))
                    .on_edit(move |s: &mut State| s.regions.reply.part(t, Some((r, c))))
                    .on_input_paste(pasted(typed_at.clone()))
                    .on_input_key(move |s: &mut State, ev: &rune::KeyEvent, tx: &mut Tx| {
                        // Ctrl+Return sends from a cell too; plain Return still steps (S5).
                        if send_chord(s, ev, tx, |s| send_now(s, &cell_at)) {
                            return true;
                        }
                        let plain = ev.mods == rune::Mods::default();
                        let shift_only = ev.mods
                            == rune::Mods {
                                shift: true,
                                ..rune::Mods::default()
                            };
                        let reply = &mut s.regions.reply;
                        // Up and Down leave the cell only from its first or last line.
                        let edge = |reply: &mut Local, up: bool| {
                            let edit = reply.part(t, Some((r, c)));
                            // The caret may sit off a char boundary; slicing there would panic.
                            edit.sync_invariants();
                            let caret = edit.focus.min(edit.text.len());
                            match up {
                                true => !edit.text[..caret].contains('\n'),
                                false => !edit.text[caret..].contains('\n'),
                            }
                        };
                        let to = match ev.key {
                            Key::Up if plain && edge(reply, true) => reply.step(t, (r, c), &ev.key),
                            Key::Down if plain && edge(reply, false) => {
                                reply.step(t, (r, c), &ev.key)
                            }
                            Key::Enter | Key::Tab if plain => reply.step(t, (r, c), &ev.key),
                            // Shift+Tab goes back a cell; from the first, Rune's own focus order.
                            Key::Tab if shift_only && c > 0 => Some(cell_key(t, r, c - 1)),
                            Key::Tab if shift_only && r > 0 => Some(cell_key(t, r - 1, cols - 1)),
                            _ => None,
                        };
                        to.map(|key| tx.focus(key, false)).is_some()
                    })
                    // Return in a cell stays in the grid: it never presses Reply.
                    .on_submit(move |s: &mut State, tx: &mut Tx| {
                        if let Some(key) = s.regions.reply.step(t, (r, c), &Key::Enter) {
                            tx.focus(key, false);
                        }
                    })
                    // Right-click: the cell menu, acting at this cell (S5).
                    .on_secondary_press(
                        move |_: &mut State, at: rune::PointerPress, tx: &mut Tx| {
                            tx.popup_menu(
                                cell_menu(r, cols),
                                at,
                                move |s: &mut State, picked: Option<&str>, tx: &mut Tx| {
                                    let control = MENU
                                        .iter()
                                        .find(|(_, _, id)| Some(*id) == picked)
                                        .map(|&(control, _, _)| control);
                                    if let Some(key) =
                                        control.and_then(|k| s.regions.reply.reshape(t, (r, c), k))
                                    {
                                        tx.focus(key, false);
                                    }
                                },
                            );
                        },
                    )
                    .grow(1.0)
                    .min_w(space::s0);
                // A hairline between columns, as between rows (the user, 2026-11-24: "they just
                // need dividers. just line like the rows do").
                if c > 0 {
                    line = line.child(
                        el().key(format!("grid-{t}-col-{r}-{c}"))
                            .self_stretch()
                            .border_sides([0.0, 0.0, 0.0, HAIR], rule)
                            .border_layout()
                            .a11y_hidden(),
                    );
                }
                line = line.child(cell);
            }
            grid = grid.child(line);
        }
        fields = fields.child(grid).child(
            field(prose, type_::BODY, dark)
                .key(prose_key(t + 1))
                .label("Reply, after the table")
                .on_edit(move |s: &mut State| s.regions.reply.part(t, None))
                .on_input_key(chord(typed_at.clone()))
                .on_input_paste(pasted(typed_at.clone()))
                .on_submit(move |s: &mut State, _: &mut Tx| {
                    s.regions.reply.part(t, None).insert("\n")
                })
                .wrap_anywhere(),
        );
    }
    // The chips under the box, as the page draws them under its textarea (deck-media §2a).
    let chips = (!local.chips.is_empty() || local.note.is_some())
        .then(|| media::chips_el(&local.chips, local.note.as_deref(), dark));
    let mut below = col().gap(space::within);
    // The deck's refusal sits right above Reply, where the press was, not under the box, past the
    // window's foot at 800 px (QA, 2026-11-30).
    if let Some(reason) = &local.refused {
        below = below.child(
            text(reason)
                .key("refused")
                .font(type_::BODY)
                .color(k.accent.red),
        );
    }
    if reply.options.is_empty() {
        below = below.child(send);
    } else {
        below = below.child(options).child(send);
    }
    box_.child(fields)
        .child(media::chips_over(chips, below.children(dismiss)))
        .child(insert)
}
