//! A drawn markdown table, as a thread shows it (reply-markdown S7): a cell's `<br>` draws as a
//! line break, a word too long for its column wraps (status-line-tabs S5), and copying a selection that crosses table cells gives a GFM table of those cells,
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
const LINE_BREAK: char = '\u{2028}';

/// Where a long word in a cell may break: a zero-width space, taken out again on copy. rune-kit
/// clips a word wider than its column, and no column is held wider than `table_min_column`.
const WRAP: char = '\u{200B}';
/// The most characters a cell's word keeps whole, and the most a longer one runs before it may break.
const LONG_WORD: usize = 15;
const RUN: usize = 8;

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

/// Gives a long `word` of a cell, each character with its place in the source, its break places:
/// before a letter or digit that follows a separator, or a run of `RUN` of them. Never inside markup:
/// both sides must be next to each other in the source. A bare URL stays whole, or rune-kit's link
/// to it would carry the marks.
fn wrap(word: &mut Vec<(usize, char)>, linkable: bool, edits: &mut Vec<(Range<usize>, char)>) {
    let said: String = word.iter().map(|&(_, c)| c).collect();
    let url = linkable && (said.contains("://") || said.contains("www."));
    if word.len() > LONG_WORD && !url {
        let mut run = 0;
        for pair in word.windows(2) {
            let ((at, c), (next_at, next)) = (pair[0], pair[1]);
            run += 1;
            let after = matches!(c, '/' | '\\' | '_' | '-' | '.') || (run >= RUN && opens(c));
            if after && opens(next) && at + c.len_utf8() == next_at {
                edits.push((next_at..next_at, WRAP));
                run = 0;
            }
        }
    }
    word.clear();
}

/// `source` as a table draws it: each `<br>` inside a cell turned into a line separator, and each
/// long word in a cell given places to break; the rest as written, link targets and fences included.
pub fn draws_breaks(source: &str) -> String {
    // Drawn every view build: a body with no `|` holds no table and pays one scan, no parse.
    if !source.contains('|') {
        return source.to_string();
    }
    let mut edits = Vec::new();
    let mut word = Vec::new();
    let (mut in_cell, mut autolink) = (false, false);
    for (event, range) in parse(source) {
        match event {
            Event::Start(Tag::TableCell) => in_cell = true,
            Event::End(TagEnd::TableCell) => {
                wrap(&mut word, true, &mut edits);
                in_cell = false;
            }
            // An autolink's words are its target, a short reference link's its label.
            Event::Start(Tag::Link {
                link_type:
                    LinkType::Autolink
                    | LinkType::Email
                    | LinkType::Shortcut
                    | LinkType::Collapsed
                    | LinkType::ShortcutUnknown
                    | LinkType::CollapsedUnknown,
                ..
            }) => {
                wrap(&mut word, true, &mut edits);
                autolink = true;
            }
            Event::End(TagEnd::Link) => autolink = false,
            // A word may come in several events, an entity or markup among them; only whitespace,
            // code, a `<br>` and the cell's end close it, so a URL is known by all of it.
            Event::Text(text) if in_cell && !autolink && source[range.clone()] == *text => {
                for (i, c) in text.char_indices() {
                    if c.is_whitespace() {
                        wrap(&mut word, true, &mut edits);
                    } else {
                        word.push((range.start + i, c));
                    }
                }
            }
            Event::Code(code) if in_cell => {
                wrap(&mut word, true, &mut edits);
                if let Some(from) = source[range.clone()].find(&*code) {
                    for (i, c) in code.char_indices() {
                        if c.is_whitespace() {
                            wrap(&mut word, false, &mut edits);
                        } else {
                            word.push((range.start + from + i, c));
                        }
                    }
                    wrap(&mut word, false, &mut edits);
                }
            }
            Event::InlineHtml(html) if in_cell && is_br(&html) => {
                wrap(&mut word, true, &mut edits);
                edits.push((range, LINE_BREAK));
            }
            _ => {}
        }
    }
    let mut out = String::with_capacity(source.len());
    let mut from = 0;
    for (range, mark) in edits {
        out.push_str(&source[from..range.start]);
        out.push(mark);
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

/// A cell's selected `text` without the marks `draws_breaks` drew it with.
fn copied_cell(source: &str, text: &str) -> String {
    let text = text.replace(LINE_BREAK, "\n");
    // A `source` with its own zero-width space keeps it, and any drawn beside it.
    match source.contains(WRAP) {
        true => text,
        false => text.replace(WRAP, ""),
    }
}

/// What copying `sel` puts on the clipboard for a markdown drawn from `source`, or `None` for
/// the text as drawn: a selection that touches no table cell, or touches cells of a table the
/// source does not hold (rune-kit and this parser disagreeing), copies as rune-kit copies it.
/// Cells of one table copy as a GFM table of them, one cell alone as its text; the rest of the
/// selection as drawn, a blank line between blocks.
pub fn copy(source: &str, sel: &TextSelection) -> Option<String> {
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
                text: copied_cell(source, t.text()),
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
