//! A drawn markdown table, as a thread shows it (reply-markdown S7): a cell's `<br>` draws as a
//! line break, a word too long for its column or line wraps (status-line-tabs S5, S6), and copying a selection that crosses table cells gives a GFM table of those cells,
//! written from the source, so a cell copies whole with its markdown and its `<br>`.
//!
//! rune-kit drops inline HTML (`markdown/parser.rs`), and a GFM row cannot hold a newline, so a
//! cell's `<br>` reaches it as U+2028, a line separator the text engine breaks the line at. Each
//! cell is its own selectable text, under `th/c{j}` (the header) or `r{i}/c{j}` (a body row) in
//! its table (rune-kit `markdown/table.rs`); that is how a selected text is known for a cell.

use std::collections::BTreeSet;
use std::ops::Range;

use pulldown_cmark::{CodeBlockKind, Event, LinkType, Options, Parser, Tag, TagEnd};
use rune::TextSelection;

/// What a cell's `<br>` is drawn as.
const LINE_BREAK: &str = "\u{2028}";

/// Where a long word may break: a zero-width space, taken out again on copy. rune-kit clips a word
/// wider than its line, and has no setting that breaks one.
const WRAP: &str = "\u{200B}";
/// For a source that may hold its own: a word joiner tells the drawn one on copy. It stands before
/// the space, since the line breaks after it and a copy of one line must hold both or neither.
const WRAP_BESIDE_OWN: &str = "\u{2060}\u{200B}";
const JOINER: char = '\u{2060}';
/// The most characters a cell's word keeps whole, and the most a longer one runs before it may break.
const LONG_WORD: usize = 15;
const RUN: usize = 8;
/// The most a word outside a cell keeps whole, and the most between two of its separators: wider
/// than a cell, so an everyday long word still moves to the next line whole.
const LONG_PROSE: usize = 24;

/// The break mark `source` is drawn with: one its own text does not hold (an entity may write a
/// zero-width space too), or none.
fn wrap_mark(source: &str) -> &'static str {
    if !source.contains(WRAP) && !source.contains('&') {
        WRAP
    } else if !source.contains(WRAP_BESIDE_OWN) {
        WRAP_BESIDE_OWN
    } else {
        ""
    }
}

fn parse(source: &str) -> impl Iterator<Item = (Event<'_>, Range<usize>)> {
    Parser::new_ext(source, Options::ENABLE_TABLES).into_offset_iter()
}

fn is_br(html: &str) -> bool {
    let tag: String = html
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_ascii_lowercase();
    matches!(tag.as_str(), "<br>" | "<br/>")
}

/// `source` with each soft break made a hard one, so text the user typed over several lines draws
/// on them as it was posted (rune-read-receipts QA-F2); rune-kit draws a soft break as a space.
pub fn typed_breaks(source: &str) -> String {
    if !source.contains('\n') {
        return source.to_string();
    }
    let mut out = String::with_capacity(source.len() + 8);
    let mut from = 0;
    for (event, range) in parse(source) {
        if matches!(event, Event::SoftBreak) {
            // A backslash ending a line is CommonMark's hard break.
            out.push_str(&source[from..range.start]);
            out.push('\\');
            from = range.start;
        }
    }
    out.push_str(&source[from..]);
    out
}

/// Every fenced code block in `source`, in document order: its lines joined by `\n`, without the
/// fence, the info string or the trailing newline (S10, what a Copy press puts on the clipboard).
pub fn fences(source: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut open: Option<String> = None;
    for (event, _) in parse(source) {
        match event {
            Event::Start(Tag::CodeBlock(CodeBlockKind::Fenced(_))) => open = Some(String::new()),
            Event::Text(code) => {
                if let Some(block) = open.as_mut() {
                    block.push_str(&code);
                }
            }
            Event::End(TagEnd::CodeBlock) => {
                if let Some(block) = open.take() {
                    out.push(block.strip_suffix('\n').unwrap_or(&block).to_string());
                }
            }
            _ => {}
        }
    }
    out
}

/// Whether a Copy button may carry `text`: not empty, and nothing in it the user cannot see that
/// changes what a paste runs (a control other than a line end or tab, a zero-width or bidi mark,
/// a byte-order mark, a soft hyphen, a blank-drawn filler, a line or paragraph separator, a variation selector, a tag
/// character), since a block is agent-authored and pasted into a shell. The web deck's `copyable` is the same class.
pub fn copyable(text: &str) -> bool {
    !text.is_empty()
        && !text.chars().any(|c| {
            (c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
                || matches!(
                    c,
                    '\u{00AD}'
                        | '\u{034F}'
                        | '\u{061C}'
                        | '\u{115F}'
                        | '\u{1160}'
                        | '\u{17B4}'
                        | '\u{17B5}'
                        | '\u{180E}'
                        | '\u{200B}'..='\u{200F}'
                        | '\u{2028}'..='\u{202E}'
                        | '\u{2060}'..='\u{206F}'
                        | '\u{2800}'
                        | '\u{3164}'
                        | '\u{FE00}'..='\u{FE0F}'
                        | '\u{FEFF}'
                        | '\u{FFA0}'
                        | '\u{FFF9}'..='\u{FFFC}'
                        | '\u{1D173}'..='\u{1D17A}'
                        | '\u{E0000}'..='\u{E007F}'
                        | '\u{E0100}'..='\u{E01EF}'
                )
        })
}

/// A Human step's command (fewest-user-steps A8): its first code span's text, as written.
pub fn step_span(step: &str) -> Option<String> {
    parse(step)
        .find_map(|(event, _)| match event {
            Event::Code(code) => Some(code.into_string()),
            _ => None,
        })
        .filter(|span| copyable(span))
}

/// Whether a break may stand beside `c`: an ASCII letter or digit, or a letter with a case, which
/// is never a mark that belongs to the letter before it.
fn opens(c: char) -> bool {
    c.is_ascii_alphanumeric() || c.is_lowercase() || c.is_uppercase()
}

/// The word being read, each character with its place in the source, and the edits made so far.
struct Words {
    word: Vec<(usize, char)>,
    edits: Vec<(Range<usize>, &'static str)>,
    mark: &'static str,
    in_cell: bool,
}

impl Words {
    /// Adds `text`, which stands at `from` in the source; whitespace closes a word.
    fn read(&mut self, from: usize, text: &str, linkable: bool) {
        for (i, c) in text.char_indices() {
            if c.is_whitespace() {
                self.close(linkable);
            } else {
                self.word.push((from + i, c));
            }
        }
    }

    /// Ends the word and gives a long one its break places: before a letter or digit that follows a
    /// separator, and every `RUN` characters where the separators stand too far apart. Never inside
    /// markup: both sides must be next to each other in the source. A bare web address stays whole,
    /// or rune-kit's link to it would carry the marks.
    fn close(&mut self, linkable: bool) {
        let word = std::mem::take(&mut self.word);
        let (long, apart) = match self.in_cell {
            true => (LONG_WORD, RUN),
            false => (LONG_PROSE, LONG_PROSE),
        };
        if word.len() <= long {
            return;
        }
        let said: String = word.iter().map(|&(_, c)| c.to_ascii_lowercase()).collect();
        let address = ["http://", "https://", "www."];
        if linkable && address.iter().any(|a| said.contains(a)) {
            return;
        }
        let beside = |i: usize| {
            let (at, c) = word[i - 1];
            at + c.len_utf8() == word[i].0 && opens(word[i].1)
        };
        let separated =
            |i: usize| matches!(word[i - 1].1, '/' | '\\' | '_' | '-' | '.') && beside(i);
        let mut last = 0;
        for end in 1..=word.len() {
            if end < word.len() && !separated(end) {
                continue;
            }
            if end - last > apart {
                for i in last + 1..end {
                    if i - last >= RUN && opens(word[i - 1].1) && beside(i) {
                        self.edits.push((word[i].0..word[i].0, self.mark));
                        last = i;
                    }
                }
            }
            if end < word.len() {
                self.edits.push((word[end].0..word[end].0, self.mark));
                last = end;
            }
        }
    }
}

/// `source` as it is drawn: each `<br>` inside a cell turned into a line separator, and each long
/// word given places to break; the rest as written, link targets and code blocks included.
pub fn draws_breaks(source: &str) -> String {
    // Drawn every view build: a body with no cell's `<br>` and no long word pays a scan, no parse.
    let may_br = source.contains('|') && source.contains('<');
    if !may_br && source.split_whitespace().all(|w| w.len() <= LONG_WORD) {
        return source.to_string();
    }
    let mut words = Words {
        word: Vec::new(),
        edits: Vec::new(),
        mark: wrap_mark(source),
        in_cell: false,
    };
    // Where the code block, image or link whose words must stay as written ends.
    let mut whole_until = 0;
    for (event, range) in parse(source) {
        match event {
            // An autolink's words are its target, a short reference's its label.
            Event::Start(
                Tag::CodeBlock(_)
                | Tag::Image { .. }
                | Tag::Link {
                    link_type:
                        LinkType::Autolink
                        | LinkType::Email
                        | LinkType::Shortcut
                        | LinkType::Collapsed
                        | LinkType::ShortcutUnknown
                        | LinkType::CollapsedUnknown,
                    ..
                },
            ) => {
                words.close(true);
                whole_until = whole_until.max(range.end);
            }
            // A word may come in several events, markup between: an address is known by all of it.
            Event::Text(text) => {
                if range.start >= whole_until && source[range.clone()] == *text {
                    words.read(range.start, &text, true);
                }
            }
            Event::Start(Tag::Emphasis | Tag::Strong | Tag::Link { .. })
            | Event::End(TagEnd::Emphasis | TagEnd::Strong | TagEnd::Link) => {}
            Event::InlineHtml(html) if !(words.in_cell && is_br(&html)) => {}
            // Anything else ends the word before it.
            event => {
                words.close(true);
                match event {
                    Event::Start(Tag::TableCell) => words.in_cell = true,
                    Event::End(TagEnd::TableCell) => words.in_cell = false,
                    Event::InlineHtml(_) => words.edits.push((range, LINE_BREAK)),
                    // Code is a word of its own, and never an address: rune-kit links none in it.
                    Event::Code(_) if range.start >= whole_until => {
                        let span = &source[range.clone()];
                        let said = span.trim_matches('`');
                        let from = range.start + span.len() - span.trim_start_matches('`').len();
                        words.read(from, said, false);
                        words.close(false);
                    }
                    _ => {}
                }
            }
        }
    }
    let mut out = String::with_capacity(source.len());
    let mut from = 0;
    for (range, mark) in words.edits {
        out.push_str(&source[from..range.start]);
        out.push_str(mark);
        from = range.end;
    }
    out.push_str(&source[from..]);
    out
}

/// Every table in `source`, in document order: its rows (the header first), each cell its
/// markdown as written, trimmed.
fn tables(source: &str) -> Vec<Vec<Vec<String>>> {
    let mut out: Vec<Vec<Vec<String>>> = Vec::new();
    for (event, range) in parse(source) {
        match event {
            Event::Start(Tag::Table(_)) => out.push(Vec::new()),
            Event::Start(Tag::TableHead | Tag::TableRow) => {
                if let Some(table) = out.last_mut() {
                    table.push(Vec::new());
                }
            }
            Event::Start(Tag::TableCell) => {
                if let Some(row) = out.last_mut().and_then(|t| t.last_mut()) {
                    row.push(source[range].trim().to_string());
                }
            }
            _ => {}
        }
    }
    out
}

/// Where a selected text sits, from its path: in a table (the path up to its row, naming the
/// table) at `(row, column)`, the header row 0; or outside any table.
fn cell_of(path: &str) -> Option<(&str, usize, usize)> {
    let segments: Vec<&str> = path.split('/').collect();
    segments.windows(2).enumerate().find_map(|(k, pair)| {
        let row = match pair[0] {
            "th" => 0,
            r => r.strip_prefix('r')?.parse::<usize>().ok()? + 1,
        };
        let col = pair[1].strip_prefix('c')?.parse().ok()?;
        let end = segments[..k].iter().map(|s| s.len() + 1).sum::<usize>();
        Some((&path[..end.saturating_sub(1)], row, col))
    })
}

/// The cells `picked` of `table`, as a GFM table spanning their rows and columns, a cell not
/// picked left empty; its first row is the header.
fn gfm(table: &[Vec<String>], picked: &BTreeSet<(usize, usize)>) -> String {
    let rows = picked.iter().map(|c| c.0);
    let cols = picked.iter().map(|c| c.1);
    let (top, bottom) = (rows.clone().min().unwrap_or(0), rows.max().unwrap_or(0));
    let (left, right) = (cols.clone().min().unwrap_or(0), cols.max().unwrap_or(0));
    let line = |cells: Vec<&str>| format!("| {} |", cells.join(" | "));
    let mut out = Vec::new();
    for row in top..=bottom {
        let cells = (left..=right)
            .map(|col| match picked.contains(&(row, col)) {
                true => table
                    .get(row)
                    .and_then(|r| r.get(col))
                    .map_or("", String::as_str),
                false => "",
            })
            .collect();
        out.push(line(cells));
        if row == top {
            out.push(line(vec!["---"; right - left + 1]));
        }
    }
    out.join("\n")
}

enum Piece<'a> {
    Text {
        block: &'a str,
        text: String,
    },
    Cells {
        table: &'a str,
        picked: BTreeSet<(usize, usize)>,
        text: String,
    },
}

/// What copying `sel` puts on the clipboard for a markdown drawn from `source`: `across_cells`, or
/// else the text as drawn, without the break marks `draws_breaks` drew it with; `None` when that is
/// what rune-kit copies.
pub fn copy(source: &str, sel: &TextSelection) -> Option<String> {
    let mark = wrap_mark(source);
    let cells = across_cells(source, sel);
    let drawn = cells.as_deref().unwrap_or(sel.text());
    let mut text = drawn.replace(mark, "");
    // A double-click takes a word with the joiner after it and not the space.
    if mark == WRAP_BESIDE_OWN && text.contains(JOINER) && !says_joiner(source) {
        text = text.replace(JOINER, "");
    }
    (cells.is_some() || text != sel.text()).then_some(text)
}

/// Whether `source` holds a word joiner of its own, typed or as an entity.
fn says_joiner(source: &str) -> bool {
    source.contains(JOINER)
        || parse(source).any(|(event, _)| matches!(event, Event::Text(t) if t.contains(JOINER)))
}

/// What `sel` copies as, break marks and all, for a markdown drawn from `source`, or `None` for
/// the text as drawn: a selection that touches no table cell, or touches cells of a table the
/// source does not hold (rune-kit and this parser disagreeing), copies as rune-kit copies it.
/// Cells of one table copy as a GFM table of them, one cell alone as its text; the rest of the
/// selection as drawn, a blank line between blocks.
fn across_cells(source: &str, sel: &TextSelection) -> Option<String> {
    let mut order: Vec<&str> = Vec::new();
    for t in sel.texts() {
        if let Some((table, ..)) = cell_of(t.path())
            && !order.contains(&table)
        {
            order.push(table);
        }
    }
    let mut pieces: Vec<Piece> = Vec::new();
    for t in sel.texts().iter().filter(|t| t.is_selected()) {
        let Some((table, row, col)) = cell_of(t.path()) else {
            let block = t.path().split('/').next().unwrap_or("");
            pieces.push(Piece::Text {
                block,
                text: t.text().to_string(),
            });
            continue;
        };
        match pieces.last_mut() {
            Some(Piece::Cells {
                table: last,
                picked,
                ..
            }) if *last == table => {
                picked.insert((row, col));
            }
            _ => pieces.push(Piece::Cells {
                table,
                picked: BTreeSet::from([(row, col)]),
                text: t.text().replace(LINE_BREAK, "\n"),
            }),
        }
    }
    if !pieces.iter().any(|p| matches!(p, Piece::Cells { .. })) {
        return None;
    }
    let tables = tables(source);
    let mut out = String::new();
    let mut last_block: Option<&str> = None;
    for piece in &pieces {
        let (block, text) = match piece {
            Piece::Text { block, text } => (*block, text.clone()),
            Piece::Cells {
                table,
                picked,
                text,
            } => {
                let at = order.iter().position(|t| t == table)?;
                let rows = tables.get(at)?;
                let fits = picked
                    .iter()
                    .all(|&(r, c)| rows.get(r).is_some_and(|r| c < r.len()));
                if !fits {
                    return None;
                }
                (
                    *table,
                    if picked.len() == 1 {
                        text.clone()
                    } else {
                        gfm(rows, picked)
                    },
                )
            }
        };
        if let Some(last) = last_block {
            out.push_str(if last == block { "\n" } else { "\n\n" });
        }
        out.push_str(&text);
        last_block = Some(block);
    }
    Some(out)
}
