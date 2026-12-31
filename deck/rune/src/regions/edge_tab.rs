//! One word tab of a window edge, as the page's rail draws it (`deck.css` `.tab > summary`): the words in
//! capitals, turned a quarter to read downward, in a box sized to them. The box itself is upright, so the
//! press, the hover tint and the focus ring are the box's and only the words are turned.
//! It stands `RING_ROOM` in from the window's edge, where its ring draws whole; a strip fills that room. The
//! right edge's tabs (`draw_right`) are the left's, mirrored.

use std::f32::consts::FRAC_PI_2;
use std::rc::Rc;

use rune::{Align, Color, Cursor, El, Span, TextStyle, col, el, rich};

use crate::app::State;
use crate::theme::{self, RING_ROOM, space, type_};

/// What a tab shows; `key` names its element.
pub struct EdgeTab<'a> {
    pub key: &'a str,
    pub label: &'a str,
    /// After the word, with room kept for two digits; `99+` past those, and the room alone at zero.
    pub count: Option<usize>,
    /// How many of them wait on the user, said after the count; none at zero.
    pub waiting: Option<usize>,
    /// A dot at the tab's head.
    pub news: bool,
    /// Filled: its panel is open, or its page is up.
    pub on: bool,
}

/// The tab as drawn: a line of words, the space either side of it, and the 1 px border.
const WIDTH: f32 = 36.0;
/// The line the words stand on, drawn across the tab.
pub const LINE: f32 = 20.0;
/// Clear at each end of the words.
const ENDS: f32 = 16.0;
/// Lengths and the words' corner are multiples of this, so the turned words land on whole device pixels,
/// where they are sharp, at 100, 125, 150, 175 and 200 %.
const STEP: f32 = 4.0;
/// The news dot's width.
const DOT: f32 = 6.0;
/// Where an edge starts under the title bar, so that it is 4 rem down the window (deck.css `--strip-top`), a
/// multiple of 4 that keeps the turned words on whole pixels.
pub const TOP: f32 = 64.0 - crate::theme::size::titlebar - space::pad;
/// The room an edge takes: a tab, and the focus ring's on its inner side.
pub const EDGE: f32 = WIDTH + RING_ROOM;

/// The page's label: its body size, letters 0.08 em apart.
pub fn words() -> TextStyle {
    let mono = type_::BODY.mono();
    TextStyle {
        tracking: 0.08 * mono.size,
        line_height: LINE,
        ..mono
    }
}

/// `label` in capitals, then its count in bold.
fn said(label: &str, count: Option<&str>) -> (String, Vec<Span>) {
    let label = label.to_uppercase();
    let Some(count) = count else {
        return (label, Vec::new());
    };
    let line = format!("{label} {count}");
    let bold = Span::new(label.len() + 1, line.len()).weight(700.0);
    (line, vec![bold])
}

/// The count and, as the page's `data-count`, how many of them wait on the user.
pub(super) fn counted(count: &str, waiting: Option<usize>) -> String {
    match waiting {
        None | Some(0) => count.to_string(),
        Some(n) => format!("{count}, {n} waiting on you"),
    }
}

/// `words` turned to read downward, `long` from end to end and `LINE` across, pinned `left` from their parent's
/// left. Upright, the line starts at the corner it turns about, which is its top right once turned.
pub fn turned(words: El, long: f32, left: f32) -> El {
    col()
        .size(long, LINE)
        .pin(Some(left + LINE), Some(space::s0), None, None)
        .origin(0.0, 0.0)
        .rotate(FRAC_PI_2)
        .child(words.w_full())
}

/// The length of a tab saying `line`: its words and the space at each end.
fn long_for(line: &str, bold: &[Span]) -> f32 {
    let long = rune::text::measure(line, bold, words(), None).0 + 2.0 * ENDS;
    (long / STEP).ceil() * STEP
}

/// A tab for the window's left edge. Its caller keeps `RING_ROOM` clear on every side of it, for the focus
/// ring; the tab's own ground reaches over that room to the window's edge.
pub fn draw(tab: &EdgeTab, on_press: impl Fn(&mut State) + 'static, dark: bool) -> El {
    let widest = tab.count.map(|_| counted("99", tab.waiting));
    let (widest, bold) = said(tab.label, widest.as_deref());
    drawn(tab, long_for(&widest, &bold), false, on_press, dark).expanded(tab.on)
}

/// A tab for the window's right edge, as long as `longest`, the longest word it can say, so a press that changes
/// its word moves nothing under it.
pub fn draw_right(
    tab: &EdgeTab,
    longest: &str,
    on_press: impl Fn(&mut State) + 'static,
    dark: bool,
) -> El {
    let long = long_for(&longest.to_uppercase(), &[]);
    drawn(tab, long, true, on_press, dark)
}

fn drawn(
    tab: &EdgeTab,
    long: f32,
    right: bool,
    on_press: impl Fn(&mut State) + 'static,
    dark: bool,
) -> El {
    let t = theme::tokens(dark);
    let shown = tab.count.filter(|&n| n > 0).map(|n| match n {
        0..=99 => counted(&n.to_string(), tab.waiting),
        _ => counted("99+", tab.waiting),
    });
    let label = match &shown {
        Some(count) => format!("{}, {count}", tab.label),
        None => tab.label.to_string(),
    };
    let ink = if tab.on || tab.news { t.text } else { t.quiet };
    let (line, bold) = said(tab.label, shown.as_deref());
    let key = tab.key;
    let edge = Some(space::s0);
    let press = Rc::new(on_press);
    let pressed = press.clone();
    // The side on the window's edge has no border, and the room beside it is `out`.
    let out = Some(-RING_ROOM);
    let (from, to, on_right, on_left) = match right {
        false => (out, edge, 1.0, 0.0),
        true => (edge, out, 0.0, 1.0),
    };
    let ground = el()
        .key(format!("{key}-ground"))
        .pin(from, edge, to, edge)
        .border_sides([1.0, on_right, 1.0, on_left], t.rule);
    let ground = if tab.on {
        ground.fill(t.text.alpha(theme::opacity::picked))
    } else {
        ground
    };
    // The room between the box and the window's edge, pressed and hovered as one with the box.
    let outer = el()
        .key(format!("{key}-outer"))
        .hover_group_shared(key)
        .w(RING_ROOM)
        .pin(out.filter(|_| !right), edge, out.filter(|_| right), edge)
        .cursor(Cursor::Pointer)
        .focusable(false)
        .role("none")
        .a11y_hidden()
        .on_press(move |s: &mut State| pressed(s));
    let tint = el()
        .pin(edge, edge, edge, edge)
        .fill(theme::roles(dark).hover)
        .group_opacity(0.0, 1.0);
    // As long as the tab, so `99+` runs into the ends and moves nothing.
    let line = rich(line, bold)
        .font(words())
        .color(ink)
        .align(Align::Center);
    let turned = turned(line, long, 2.0 * RING_ROOM).key(format!("{key}-words"));
    let dot = tab.news.then(|| {
        let left = (WIDTH - DOT) / 2.0;
        el().key(format!("{key}-news"))
            .size(DOT, DOT)
            .radius(DOT / 2.0)
            .fill(ink)
            .pin(Some(left), Some(space::s2), None, None)
    });
    theme::control(el(), dark)
        .hover(Color::TRANSPARENT)
        .hover_group_shared(key)
        .key(key)
        .size(WIDTH - RING_ROOM, long)
        .radius(0.0)
        .role("button")
        .label(label)
        .on_press(move |s: &mut State| press(s))
        .child(ground.child(tint).child(turned).children(dot))
        .child(outer)
}
