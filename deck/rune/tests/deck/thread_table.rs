//! reply-markdown S7: a thread's table copies as a GFM table of the cells a drag crossed, and a
//! cell's `<br>` draws as a line break; prose selects and copies as rune-kit's own `Markdown` does.

use pilot_deck::theme;
use pilot_deck::thread_table::draws_breaks;
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use rune::runtime::ElementInfo;
use rune::{El, Env, Key, KeyEvent, Mods, Runtime};
use rune_kit::markdown::Markdown;

const DARK: bool = true;

/// Prose, a table whose first body cell holds a `<br>`, and prose again.
const SOURCE: &str = "Before the table.\n\n| head | tail |\n| --- | --- |\n| one<br>two | three |\n| **four** | five |\n\nAfter the table.\n";

/// What the window draws: `source` through the deck's `theme::markdown`, or, with `kit`, through
/// rune-kit's `Markdown` on the deck's style without the deck's wrapper (what a thread drew before S7).
struct State {
    source: &'static str,
    kit: bool,
}

fn view(s: &State, cx: &mut rune::Cx<State>) -> El {
    let dark = cx.system_dark();
    if s.kit {
        Markdown::new(s.source)
            .selectable(true)
            .render(&theme::markdown_style(dark))
    } else {
        theme::markdown(s.source, dark)
    }
}

fn deck(source: &'static str) -> Runtime<State> {
    window(State { source, kit: false })
}

fn kit(source: &'static str) -> Runtime<State> {
    window(State { source, kit: true })
}

fn window(state: State) -> Runtime<State> {
    let mut rt = Runtime::new(state, view, (600.0, 600.0), Env::new(DARK, 1.0));
    rt.frame(0.0);
    rt
}

fn tick(rt: &mut Runtime<State>) {
    rt.frame(1.0 / 60.0);
}

fn find(rt: &Runtime<State>, path_end: &str) -> ElementInfo {
    let all = rt.elements();
    all.iter()
        .find(|e| e.path.contains(path_end) && e.text.is_some())
        .cloned()
        .unwrap_or_else(|| {
            let paths: Vec<_> = all
                .iter()
                .filter(|e| e.text.is_some())
                .map(|e| &e.path)
                .collect();
            panic!("no text at {path_end}: {paths:?}")
        })
}

/// Centres of the glyphs drawn inside the text whose path ends `path_end`, top to bottom, left to right.
fn glyphs(rt: &Runtime<State>, path_end: &str) -> Vec<(f32, f32)> {
    let e = find(rt, path_end);
    let mut out: Vec<(f32, f32)> = rt
        .instances
        .iter()
        .filter(|i| i.params[1] == rune::render::KIND_GLYPH)
        .map(|i| (i.rect[0] + i.rect[2] / 2.0, i.rect[1] + i.rect[3] / 2.0))
        .filter(|&(x, y)| {
            x >= e.rect[0]
                && x <= e.rect[0] + e.rect[2]
                && y >= e.rect[1]
                && y <= e.rect[1] + e.rect[3]
        })
        .collect();
    out.sort_by(|a, b| {
        ((a.1 / 5.0).round(), a.0)
            .partial_cmp(&((b.1 / 5.0).round(), b.0))
            .expect("finite")
    });
    assert!(!out.is_empty(), "no glyphs drawn at {path_end}");
    out
}

fn drag(rt: &mut Runtime<State>, (x0, y0): (f32, f32), (x1, y1): (f32, f32)) {
    rt.pointer_move(x0, y0);
    rt.pointer_down(x0, y0);
    tick(rt);
    for k in 1..=6 {
        let f = k as f32 / 6.0;
        rt.pointer_move(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
        tick(rt);
    }
    rt.pointer_up(x1, y1);
    tick(rt);
}

/// Drags from `from` to `to` and returns what Cmd+C put on the clipboard.
fn copy(rt: &mut Runtime<State>, from: (f32, f32), to: (f32, f32)) -> String {
    drag(rt, from, to);
    copied(rt).expect("a copy on the clipboard")
}

/// What Cmd+C puts on an empty clipboard for the selection there is: nothing for a drawn mark alone.
fn copied(rt: &mut Runtime<State>) -> Option<String> {
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    rt.key(KeyEvent {
        key: Key::Command('c'),
        mods: Mods {
            cmd: true,
            ..Mods::default()
        },
    });
    tick(rt);
    clipboard.text().map(|t| t.to_string())
}

fn after(g: (f32, f32)) -> (f32, f32) {
    (g.0 + 2.0, g.1)
}

fn before(g: (f32, f32)) -> (f32, f32) {
    (g.0 - 2.0, g.1)
}

/// The tables in `md`, as GFM parses them: rows of cells, each cell its text with inline HTML
/// kept as written (`one<br>two`) and emphasis markers dropped.
fn tables(md: &str) -> Vec<Vec<Vec<String>>> {
    let mut out: Vec<Vec<Vec<String>>> = Vec::new();
    let mut in_cell = false;
    for event in Parser::new_ext(md, Options::ENABLE_TABLES) {
        match event {
            Event::Start(Tag::Table(_)) => out.push(Vec::new()),
            Event::Start(Tag::TableHead | Tag::TableRow) => {
                out.last_mut().expect("a table").push(Vec::new())
            }
            Event::Start(Tag::TableCell) => {
                in_cell = true;
                out.last_mut()
                    .and_then(|t| t.last_mut())
                    .expect("a row")
                    .push(String::new())
            }
            Event::End(TagEnd::TableCell) => in_cell = false,
            Event::Text(t) | Event::Code(t) | Event::InlineHtml(t) if in_cell => {
                let cell = out
                    .last_mut()
                    .and_then(|t| t.last_mut())
                    .and_then(|r| r.last_mut());
                cell.expect("a cell").push_str(&t);
            }
            _ => {}
        }
    }
    out
}

#[test]
#[ignore = "B1 open: rune 7cba77c takes a partial range in the end texts of a selection across texts \
            (runtime/selection/selectable.rs:291, :301); whole-cell needs rune's select_whole, a later slice"]
fn a_drag_over_a_table_selects_whole_cells_in_row_order() {
    let mut rt = deck(SOURCE);
    let tail = glyphs(&rt, "th/c1");
    let one = glyphs(&rt, "r0/c0");
    drag(&mut rt, tail[1], one[1]);
    let selection = rt.selection().expect("a selection");
    let cells: Vec<_> = selection
        .texts()
        .iter()
        .filter(|t| t.is_selected())
        .map(|t| (t.path().to_string(), t.is_whole()))
        .collect();
    assert_eq!(cells.len(), 2, "{cells:?}");
    assert!(
        cells[0].0.contains("th/c1") && cells[1].0.contains("r0/c0"),
        "{cells:?}"
    );
    assert!(
        cells.iter().all(|(_, whole)| *whole),
        "a cell partly selected: {cells:?}"
    );
}

#[test]
fn copying_a_drag_across_cells_gives_a_gfm_table_of_those_cells() {
    let mut rt = deck(SOURCE);
    let tail = glyphs(&rt, "th/c1");
    let one = glyphs(&rt, "r0/c0");
    let copied = copy(&mut rt, tail[1], one[1]);
    assert_eq!(
        tables(&copied),
        vec![vec![
            vec![String::new(), "tail".to_string()],
            vec!["one<br>two".to_string(), String::new()],
        ]],
        "copied {copied:?}"
    );
}

#[test]
fn copying_a_drag_over_the_whole_table_gives_the_table() {
    let mut rt = deck(SOURCE);
    let head = glyphs(&rt, "th/c0");
    let five = glyphs(&rt, "r1/c1");
    let copied = copy(&mut rt, before(head[0]), after(*five.last().expect("five")));
    assert_eq!(tables(&copied), tables(SOURCE), "copied {copied:?}");
    // The cells as written, their markdown kept: `tables` above reads past emphasis.
    assert!(
        copied.contains("| **four** |") && copied.contains("| one<br>two |"),
        "copied {copied:?}"
    );
}

/// Two tables with prose between: each cell two letters, so a drag can start inside one.
const TWO: &str = "| aa | bb |\n| --- | --- |\n| cc | dd |\n\nBetween.\n\n| ee | ff |\n| --- | --- |\n| gg | hh |\n";

#[test]
fn a_drag_inside_the_second_table_copies_its_cells() {
    let mut rt = deck(TWO);
    let ff = glyphs(&rt, "b2/th/c1");
    let gg = glyphs(&rt, "b2/r0/c0");
    // From the middle of the first `f`, so the second is selected and the first is not.
    let copied = copy(&mut rt, ff[0], gg[1]);
    assert_eq!(copied, "|  | ff |\n| --- | --- |\n| gg |  |");
}

#[test]
fn a_drag_from_one_table_into_the_next_copies_two_tables_and_the_prose() {
    let mut rt = deck(TWO);
    let cc = glyphs(&rt, "b0/r0/c0");
    let ff = glyphs(&rt, "b2/th/c1");
    let copied = copy(&mut rt, before(cc[0]), after(ff[1]));
    assert_eq!(
        copied,
        "| cc | dd |\n| --- | --- |\n\nBetween.\n\n| ee | ff |\n| --- | --- |"
    );
}

#[test]
fn a_drag_inside_one_cell_copies_its_text_with_the_break_as_a_newline() {
    let mut rt = deck(SOURCE);
    let one = glyphs(&rt, "r0/c0");
    // Glyphs o n e t w o: the line separator draws none, so [4] is the `w`.
    let copied = copy(&mut rt, before(one[0]), after(one[4]));
    assert_eq!(copied, "one\ntw");
}

#[test]
fn a_drag_over_prose_only_copies_as_rune_kit_does() {
    let src = "First **bold** line.\n\nSecond line, after it.\n";
    let mut copies = Vec::new();
    for mut rt in [deck(src), kit(src)] {
        let first = glyphs(&rt, "b0");
        let second = glyphs(&rt, "b1");
        copies.push(copy(&mut rt, first[2], second[4]));
    }
    assert_eq!(copies[0], copies[1]);
    assert!(copies[0].contains("bold"), "{copies:?}");
}

#[test]
fn a_cells_br_draws_as_a_line_break() {
    let rt = deck("| h | i |\n| --- | --- |\n| a<br>b | c |\n");
    let cell = glyphs(&rt, "r0/c0");
    assert_eq!(cell.len(), 2, "a and b: {cell:?}");
    assert!(
        cell[1].1 - cell[0].1 > 5.0,
        "b sits on the line under a, not beside it: {cell:?}"
    );
}

/// QA's live finding: a drag from prose into a table's last cell painted the cell between them not
/// at all; the copy still holds every cell the drag crossed, the end cell whole.
#[test]
fn a_drag_from_prose_into_the_last_cell_copies_every_cell_between() {
    let src = "**bold** see table:\n\n| Name | Size |\n| --- | --- |\n| a<br>b | x \\| y |\n";
    let mut rt = deck(src);
    let bold = glyphs(&rt, "b0");
    let x = glyphs(&rt, "r0/c1");
    let copied = copy(&mut rt, bold[1], after(x[0]));
    assert_eq!(
        copied,
        "old see table:\n\n| Name | Size |\n| --- | --- |\n| a<br>b | x \\| y |"
    );
}

#[test]
fn a_br_outside_a_table_draws_as_rune_kit_draws_it() {
    let src = "one<br>two\n";
    let text = |rt: &Runtime<State>| find(rt, "b0").text;
    assert_eq!(text(&deck(src)), text(&kit(src)));
}

const PATH: &str = "C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt";

/// A path too long for its column, plain and as inline code (status-line-tabs S5).
const LONG: &str = "| what | where |\n| --- | --- |\n| plain | C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt |\n| code | `C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt` |\n";

/// Just inside the start of the first line and the end of the last of the text at `path_end`, and
/// its height. By its box: a path's `_` and `.` sit too low for `glyphs` to order by line.
fn ends(rt: &Runtime<State>, path_end: &str) -> ((f32, f32), (f32, f32), f32) {
    let [x, y, w, h] = find(rt, path_end).rect;
    ((x + 1.0, y + 10.0), (x + w - 1.0, y + h - 10.0), h)
}

#[test]
fn a_wrapped_path_copies_as_it_was_written() {
    for row in ["r0", "r1"] {
        let mut rt = deck(LONG);
        let (from, to, height) = ends(&rt, &format!("{row}/c1"));
        assert!(height >= 40.0, "{row}: the path wraps");
        assert_eq!(copy(&mut rt, from, to), PATH, "{row}");
    }
}

#[test]
fn a_drag_across_wrapped_cells_copies_no_break_marks() {
    let mut rt = deck(LONG);
    let (from, to) = (ends(&rt, "r0/c0").0, ends(&rt, "r1/c1").1);
    let copied = copy(&mut rt, from, to);
    assert!(copied.contains(PATH), "{copied:?}");
    assert!(!copied.contains('\u{200B}'), "{copied:?}");
}

/// Break marks stay out of whatever makes a link: a bare URL (an entity in it too), an autolink and
/// a reference link's label. A path in another alphabet gets them.
#[test]
fn a_cells_links_get_no_break_marks() {
    let cell = |said: &str| {
        format!(
            "| a |\n| --- |\n| {said} |\n\n[a_rather_long_reference_label]: https://example.com\n"
        )
    };
    for said in [
        "https://example.com/a_very_long_folder_name/report",
        "<https://example.com/a_very_long_folder_name/report>",
        "https://example.com/?first=1&amp;second_parameter_name=2",
        "[a_rather_long_reference_label]",
        "[a_rather_long_reference_label][]",
    ] {
        assert_eq!(draws_breaks(&cell(said)), cell(said), "{said}");
    }
    let cyrillic = cell("C:\\данные\\оченьдлинноеимяпапкибезпробелов");
    assert!(draws_breaks(&cyrillic).contains('\u{200B}'), "{cyrillic}");
}

/// What dragging over the whole text at `path_end` of `source` copies; the text wraps.
fn copy_all(source: &'static str, path_end: &str) -> String {
    let mut rt = deck(source);
    let (from, to, height) = ends(&rt, path_end);
    assert!(height >= 40.0, "{path_end} of {source:?} wraps");
    copy(&mut rt, from, to)
}

/// Outside a table too (status-line-tabs S6): plain, in inline code, with bold inside.
#[test]
fn a_wrapped_path_in_prose_copies_as_it_was_written() {
    for source in [
        "C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt\n",
        "`C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt`\n",
        "C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-**one**\\and_one_more_folder_name_here\\report.txt\n",
    ] {
        assert_eq!(copy_all(source, "b0"), PATH, "{source}");
    }
}

/// Every part of a wrapped path a drag can take, its ends beside a break or not.
#[test]
fn a_part_of_a_wrapped_path_copies_without_break_marks() {
    // The second holds a zero-width space of its own, and none in the path.
    for (source, block) in [
        (
            "C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt\n",
            "b0",
        ),
        (
            "a\u{200B}b\n\nC:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt\n",
            "b1",
        ),
        (
            "R&amp;D\n\nC:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt\n",
            "b1",
        ),
    ] {
        let mut rt = deck(source);
        let (from, to, _) = ends(&rt, block);
        // The whole first line, and the whole last one: a break mark stands at the end of a line.
        for (a, b) in [(from, (to.0, from.1)), ((from.0, to.1), to)] {
            let copied = copy(&mut rt, a, b);
            assert!(PATH.contains(&copied), "{copied:?} from {a:?} to {b:?}");
        }
        for step in 1..60 {
            let x = from.0 + 7.0 * step as f32;
            for (a, b) in [(from, (x, from.1)), ((x, from.1), to)] {
                let copied = copy(&mut rt, a, b);
                assert!(PATH.contains(&copied), "{copied:?} from {a:?} to {b:?}");
            }
        }
    }
}

/// A double-click takes a word and maybe half of the mark beside it: on a path's first and last line.
#[test]
fn a_double_click_in_a_wrapped_path_copies_no_break_marks() {
    let own = PATH.replacen("made_up", "made\u{200B}_up", 1);
    let joiner = "R&amp;D a&#8288;b";
    for (first, path) in [("Plain", PATH), (joiner, PATH), ("Its own", &own)] {
        let cell = format!("| what | where |\n| --- | --- |\n| it | {path} |\n");
        let mut rt = deck(format!("{first}\n\n{path}\n\n{cell}").leak());
        for block in ["b1", "r0/c1"] {
            let (from, to, _) = ends(&rt, block);
            for y in [from.1, to.1] {
                for step in 0..((to.0 - from.0) / 6.0) as usize {
                    let at = (from.0 + 6.0 * step as f32, y);
                    rt.frame(1.0); // so the next click is a first one
                    for _ in 0..2 {
                        rt.pointer_down(at.0, at.1);
                        rt.pointer_up(at.0, at.1);
                    }
                    assert!(rt.selected_text().is_some(), "a word at {at:?}");
                    let said = copied(&mut rt).unwrap_or_default();
                    assert!(path.contains(&said), "{first}, {block}: {said:?} at {at:?}");
                }
            }
        }
    }
}

/// A list's markers and the blank lines between blocks copy as rune-kit copies them.
#[test]
fn a_wrapped_list_copies_as_rune_kit_copies_it() {
    let src = "Words first.\n\n- C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\report.txt\n- short\n\nLast.\n";
    let copies = [deck(src), kit(src)].map(|mut rt| {
        let (first, last) = (glyphs(&rt, "b0"), glyphs(&rt, "b2"));
        copy(
            &mut rt,
            before(first[0]),
            after(*last.last().expect("Last.")),
        )
    });
    assert_eq!(copies[0], copies[1]);
}

/// A zero-width space the source holds itself is copied, and no other, from one cell and from prose.
#[test]
fn a_sources_own_zero_width_space_is_copied_alone() {
    let own = "C:\\work\\a_made_up_folder_name\\another_made\u{200B}_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt";
    let cell = "| what | where |\n| --- | --- |\n| own | C:\\work\\a_made_up_folder_name\\another_made\u{200B}_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt |\n";
    assert_eq!(copy_all(cell, "r0/c1"), own);
    let prose = "C:\\work\\a_made_up_folder_name\\another_made\u{200B}_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt\n";
    assert_eq!(copy_all(prose, "b0"), own);
    // Written as an entity, the source holds no such character but the text does.
    let entity = "C:\\work\\a_made_up_folder_name\\another_made&#8203;_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt\n";
    assert_eq!(copy_all(entity, "b0"), own);
    // The space elsewhere, a path without one.
    let beside = "a\u{200B}b\n\n| what | where |\n| --- | --- |\n| plain | C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\last-one\\and_one_more_folder_name_here\\report.txt |\n";
    assert_eq!(copy_all(beside, "r0/c1"), PATH);
    // A word joiner of its own, half of the mark drawn beside an `&`, stays too.
    let joined = PATH.replacen("made_up", "made\u{2060}_up", 1);
    for said in [joined.clone(), joined.replace('\u{2060}', "&#8288;")] {
        assert_eq!(copy_all(format!("&amp;\n\n{said}\n").leak(), "b1"), joined);
    }
}

/// Outside a table: what makes a link, code blocks, image labels and words of everyday length are
/// drawn from the source as it is.
#[test]
fn links_code_blocks_and_short_words_get_no_break_marks() {
    let label = "\n\n[a_rather_long_reference_label_of_many_words]: https://example.com/a_very_long_folder_name\n";
    for said in [
        "See https://example.com/a_very_long_folder_name/another_long_folder/report now.",
        "**https://example.com/a_very_long_folder_name/another_long_folder/report**",
        "www.example.com/a_very_long_folder_name/another_long_folder/report",
        "<https://example.com/a_very_long_folder_name/another_long_folder/report>",
        "https://example.com/a_long_folder/?first=1&amp;second_parameter_name=2",
        "[a_rather_long_reference_label_of_many_words]",
        "[a_rather_long_reference_label_of_many_words][]",
        "[short][a_rather_long_reference_label_of_many_words]",
        "[short](https://example.com/a_very_long_folder_name/another_long_folder/report)",
        "![a_rather_long_reference_label_of_many_words]",
        "```\nC:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\report.txt\n```",
        "    C:\\work\\a_made_up_folder_name\\another_made_up_folder_name\\report.txt",
        "An internationalization of counterrevolutionaries in thread_table.rs",
    ] {
        let source = format!("{said}{label}");
        assert_eq!(draws_breaks(&source), source, "{said}");
    }
}
