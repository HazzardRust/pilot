//! The deck.css palette, font, springs and spacing scale (spec 2, L10), valued in `theme.json`.
//!
//! Colours are deck.css's: `color-mix(in srgb, currentColor 35%, <hue>)` is mixed here in sRGB the
//! way the browser mixes it, over the page's text colour (black on light, white on dark), and
//! `light-dark(a, b)` picks one by mode. `tests/theme.rs` reads deck.css and compares every value.

use std::sync::LazyLock;

use rune::color::{srgb_decode, srgb_encode};
use rune::{Color, Cursor, El, TextStyle, el};
use rune_kit::markdown::{Markdown, MarkdownStyle};
use serde::Deserialize;
use serde::de::IgnoredAny;

/// `#rrggbb` as the colour Rune draws (linear, from sRGB bytes).
fn hex(rgb: u32) -> Color {
    let byte = |shift: u32| srgb_decode(((rgb >> shift) & 0xff) as f32 / 255.0);
    Color {
        r: byte(16),
        g: byte(8),
        b: byte(0),
        a: 1.0,
    }
}

/// `color-mix(in srgb, <text> mix%, <hue>)`: sRGB channels mixed, as CSS does. Public for
/// `tests/theme.rs`, which holds `playground/mock.html`'s copy of it to this one.
pub fn hue_over(text: Color, hue: u32, mix: f32) -> Color {
    let encode = |c: Color| [c.r, c.g, c.b].map(srgb_encode);
    let (t, h) = (encode(text), encode(hex(hue)));
    let mix = |i: usize| srgb_decode(mix * t[i] + (1.0 - mix) * h[i]);
    Color {
        r: mix(0),
        g: mix(1),
        b: mix(2),
        a: 1.0,
    }
}

#[derive(Debug, Clone, Copy)]
pub struct By {
    pub pilot: Color,
    pub architect: Color,
    pub implementer: Color,
    pub fundamentalist: Color,
    pub qa: Color,
    pub teacher: Color,
    pub explorer: Color,
    pub auditor: Color,
    pub problem_analyst: Color,
    pub opportunity_analyst: Color,
    pub other: Color,
}

impl By {
    /// deck.css's `.who.by-<kind>`: an author read as its crew kind the way `items.mjs`
    /// `authorKind` reads it (`pilot:` and `pilot-` dropped), and that kind's colour; a name
    /// outside the crew is `other`, drawn quiet.
    pub fn of(&self, author: &str) -> (&'static str, Color) {
        let name = author.strip_prefix("pilot:").unwrap_or(author);
        let name = name.strip_prefix("pilot-").unwrap_or(name);
        match name {
            "" | "pilot" => ("pilot", self.pilot),
            "architect" => ("architect", self.architect),
            "implementer" => ("implementer", self.implementer),
            "fundamentalist" => ("fundamentalist", self.fundamentalist),
            "qa" => ("qa", self.qa),
            "teacher" => ("teacher", self.teacher),
            "explorer" => ("explorer", self.explorer),
            "auditor" => ("auditor", self.auditor),
            "problem-analyst" => ("problem-analyst", self.problem_analyst),
            "opportunity-analyst" => ("opportunity-analyst", self.opportunity_analyst),
            "lander" => ("lander", self.other),
            _ => ("other", self.other),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct States {
    pub waiting: Color,
    pub pilot: Color,
    pub resolved: Color,
    pub unacknowledged: Color,
}

#[derive(Debug, Clone, Copy)]
pub struct Accents {
    pub green: Color,
    pub yellow: Color,
    pub red: Color,
    pub blue: Color,
    /// No accent: the text colour.
    pub plain: Color,
}

#[derive(Debug, Clone, Copy)]
pub struct Usage {
    pub fine: Color,
    pub warm: Color,
    pub high: Color,
    pub critical: Color,
    pub critical_bg: Color,
}

#[derive(Debug, Clone, Copy)]
pub struct Tokens {
    pub by: By,
    pub state: States,
    pub accent: Accents,
    pub usage: Usage,
    pub rule: Color,
    pub quiet: Color,
    /// The page's text colour: black on light, white on dark.
    pub text: Color,
}

/// `theme.json`, read at build time and parsed once. A key renamed or malformed panics on the
/// first read, which `tests/theme.rs` makes before any window opens.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raw {
    hue_mix: f32,
    by: ByHue,
    state: StateHue,
    accent: AccentHex,
    usage: UsageHex,
    alpha: Alpha,
    roles: RawRoles,
    /// Read by `build.rs`: the type scales of `type_`.
    #[serde(rename = "type")]
    #[allow(dead_code)]
    type_scales: IgnoredAny,
    /// Read by `build.rs`, which turns them into the consts below.
    #[allow(dead_code)]
    motion: IgnoredAny,
    #[allow(dead_code)]
    space: IgnoredAny,
    #[allow(dead_code)]
    cols: IgnoredAny,
    #[allow(dead_code)]
    opacity: IgnoredAny,
    #[allow(dead_code)]
    radius: IgnoredAny,
    #[allow(dead_code)]
    size: IgnoredAny,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ByHue {
    pilot: Hex,
    architect: Hex,
    implementer: Hex,
    fundamentalist: Hex,
    qa: Hex,
    teacher: Hex,
    explorer: Hex,
    auditor: Hex,
    #[serde(rename = "problem-analyst")]
    problem_analyst: Hex,
    #[serde(rename = "opportunity-analyst")]
    opportunity_analyst: Hex,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StateHue {
    waiting: Hex,
    pilot: Hex,
    unacknowledged: Hex,
}

/// A colour that differs by mode.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pair {
    light: Hex,
    dark: Hex,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AccentHex {
    green: Pair,
    yellow: Pair,
    red: Pair,
    blue: Pair,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct UsageHex {
    fine: Pair,
    warm: Pair,
    high: Pair,
    critical: Pair,
    critical_bg: Pair,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Alpha {
    rule: f32,
    quiet: f32,
}

/// Which accents the roles reuse, by name, and the two tints.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawRoles {
    surface: Pair,
    tab_band: Pair,
    primary: String,
    accent: String,
    error: String,
    hover_alpha: f32,
    selection_alpha: f32,
}

/// `"#rrggbb"`.
struct Hex(u32);

impl<'de> Deserialize<'de> for Hex {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        let digits = s.strip_prefix('#').filter(|h| h.len() == 6);
        digits
            .and_then(|h| u32::from_str_radix(h, 16).ok())
            .map(Hex)
            .ok_or_else(|| serde::de::Error::custom(format!("{s} is not #rrggbb")))
    }
}

impl Pair {
    fn pick(&self, dark: bool) -> Color {
        hex(if dark { self.dark.0 } else { self.light.0 })
    }
}

static RAW: LazyLock<Raw> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../theme.json"))
        .unwrap_or_else(|e| panic!("theme.json: {e}"))
});

pub fn tokens(dark: bool) -> Tokens {
    let raw = &*RAW;
    let text = if dark { Color::WHITE } else { Color::BLACK };
    let over = |h: &Hex| hue_over(text, h.0, raw.hue_mix);
    let quiet = text.alpha(raw.alpha.quiet);
    Tokens {
        by: By {
            pilot: over(&raw.by.pilot),
            architect: over(&raw.by.architect),
            implementer: over(&raw.by.implementer),
            fundamentalist: over(&raw.by.fundamentalist),
            qa: over(&raw.by.qa),
            teacher: over(&raw.by.teacher),
            explorer: over(&raw.by.explorer),
            auditor: over(&raw.by.auditor),
            problem_analyst: over(&raw.by.problem_analyst),
            opportunity_analyst: over(&raw.by.opportunity_analyst),
            other: quiet,
        },
        state: States {
            waiting: over(&raw.state.waiting),
            pilot: over(&raw.state.pilot),
            resolved: quiet,
            unacknowledged: over(&raw.state.unacknowledged),
        },
        accent: Accents {
            green: raw.accent.green.pick(dark),
            yellow: raw.accent.yellow.pick(dark),
            red: raw.accent.red.pick(dark),
            blue: raw.accent.blue.pick(dark),
            plain: text,
        },
        usage: Usage {
            fine: raw.usage.fine.pick(dark),
            warm: raw.usage.warm.pick(dark),
            high: raw.usage.high.pick(dark),
            critical: raw.usage.critical.pick(dark),
            critical_bg: raw.usage.critical_bg.pick(dark),
        },
        rule: text.alpha(raw.alpha.rule),
        quiet,
        text,
    }
}

/// The semantic colour roles of deck/DESIGN.md §4, each one of the colours above under a role's
/// name (assumed A-R1: the palette is deck.css's until the user answers). Every role lives here so
/// a design-tool export can drive them.
#[derive(Debug, Clone, Copy)]
pub struct Roles {
    /// The system background.
    pub surface: Color,
    /// Text on it.
    pub on_surface: Color,
    /// The band the header's tabs sit on: lighter than the page in dark, darker in light, so the
    /// selected tab, in the page's colour, rises from it (rune-polish S8).
    pub tab_band: Color,
    pub primary: Color,
    pub accent: Color,
    pub error: Color,
    /// A control's hover tint: the text colour at `roles.hover_alpha`.
    pub hover: Color,
    /// Selected text's highlight: the primary at `roles.selection_alpha`.
    pub selection: Color,
}

pub fn roles(dark: bool) -> Roles {
    let t = tokens(dark);
    let r = &RAW.roles;
    let named = |name: &str| match name {
        "green" => t.accent.green,
        "yellow" => t.accent.yellow,
        "red" => t.accent.red,
        "blue" => t.accent.blue,
        other => panic!("theme.json roles: {other} is not an accent name"),
    };
    let on_surface = t.accent.plain;
    let primary = named(&r.primary);
    Roles {
        surface: r.surface.pick(dark),
        on_surface,
        tab_band: r.tab_band.pick(dark),
        primary,
        accent: named(&r.accent),
        error: named(&r.error),
        hover: on_surface.alpha(r.hover_alpha),
        selection: primary.alpha(r.selection_alpha),
    }
}

/// Corner radii, in px.
#[allow(non_upper_case_globals)]
pub mod radius {
    include!(concat!(env!("OUT_DIR"), "/radius.rs"));

    /// A pill is half its height.
    pub fn pill(height: f32) -> f32 {
        height / 2.0
    }
}

/// Opacities.
#[allow(non_upper_case_globals)]
pub mod opacity {
    include!(concat!(env!("OUT_DIR"), "/opacity.rs"));
}

/// The web page's type and no other (rune-web-parity spec 10): `TITLE` 16 semibold for a thread's title
/// and a markdown heading, `HEADER` 13 semibold, `BODY` 13 and `CAPTION` 11, each on a line 1.6 times
/// its size. `UI` and `MONO` are both deck.css's own font list, found on the computer by name, then
/// JetBrains Mono, which is bundled (`app::spec`) for a computer with none of them.
pub mod type_ {
    use rune::TextStyle;

    include!(concat!(env!("OUT_DIR"), "/type.rs"));

    /// Words the page sets in capitals (`text-transform: uppercase; letter-spacing: 0.08em`): `style`
    /// with that spacing. `theme::capitals` draws them.
    pub const fn spaced(style: TextStyle) -> TextStyle {
        style.tracking(0.08 * style.size)
    }
}

/// Fixed sizes of the side-bar layout (DESIGN.md §4b), in px.
#[allow(non_upper_case_globals)]
pub mod size {
    include!(concat!(env!("OUT_DIR"), "/size.rs"));
}

/// The label's ink on a control drawn pressed, whose fill is `state.pilot`: the page colour, since
/// the text colour on that fill is under 3:1 in both themes.
pub fn pressed_ink(dark: bool) -> Color {
    roles(dark).surface
}

/// The room a pill keeps clear inside any clip (DESIGN.md §3): its focus ring reaches 3 px past it
/// (2 px wide at 1 px offset, `control`), plus 1 so the ring's anti-aliased edge is not shaved.
pub const RING_ROOM: f32 = 4.0;

/// A control says it is clickable (DESIGN.md §3): a text-colour tint on hover, the pointer cursor,
/// the button's corner, a Tab stop and a visible keyboard focus ring. Rune eases the tint itself.
///
/// The pill rule: the ring draws outside the control, and a clip (a scroll viewport, a pane, the
/// window) cuts it, so a control keeps `RING_ROOM` clear between itself and any clip around it.
/// The clip is inset, never each button (rune-polish L4), and the ring is never pulled in by a
/// negative offset (ADR 0236).
pub fn control(el: El, dark: bool) -> El {
    let r = roles(dark);
    el.hover(r.hover)
        .focusable(true)
        .cursor(Cursor::Pointer)
        .radius(radius::button)
        .focus_ring(2.0, 1.0, r.primary)
}

/// Words the page draws in capitals: a card's kind line, a panel's heading.
pub fn capitals(words: &str, style: TextStyle) -> El {
    rune::text(words.to_uppercase()).font(type_::spaced(style))
}

/// A press that asks first, in its own place: the question, then the button that does it and the one
/// that does not, in the row `key` names. The buttons are the caller's, so each keeps its own key and press.
pub fn confirm_row(key: &str, ask: &str, yes: El, no: El, dark: bool) -> El {
    rune::row()
        .key(key)
        .gap(space::within)
        .items_center()
        .flex_wrap()
        .child(content(
            rune::text(ask)
                .key(format!("{key}-ask"))
                .font(type_::BODY)
                .color(tokens(dark).text)
                .wrap(),
            dark,
        ))
        .child(yes)
        .child(no)
}

/// A hairline: 1 px, in the rule colour, as wide as its parent.
pub fn separator(dark: bool) -> El {
    el().w_full().h(1.0).fill(tokens(dark).rule)
}

/// The side area's three line levels (the user, 2026-11-20): a pane's line spans the content
/// column, one between groups (Red / Yellow / Green) is shorter, one between items shorter still.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rule {
    /// Over a pane (Tickets, Closing reports…), across the content: 8 px in from each edge.
    Pane,
    /// Between groups in a pane (Red / Yellow / Green): 24 px in from the content's edges.
    Group,
    /// Between items (tickets, reports, notices): 48 px in.
    Item,
}

/// A hairline of `level`, centred in the column it is a child of. A pane's line sits in the pane,
/// outside its padded body, so it comes in by the body's padding to span the same content.
pub fn rule(level: Rule, dark: bool) -> El {
    let inset = match level {
        Rule::Pane => space::pad,
        Rule::Group => space::s6,
        Rule::Item => space::s8,
    };
    el().self_stretch().mx(inset).h(1.0).fill(tokens(dark).rule)
}

/// A vertical hairline: 1 px, in the rule colour, as tall as its parent.
pub fn separator_vertical(dark: bool) -> El {
    el().w(1.0).h_full().fill(tokens(dark).rule)
}

/// A list row as VS Code's side bar draws one: `size::row` tall, its text centred, indented by
/// `space::s3` and padded `space::s4` on the right.
pub fn list_row(row: El) -> El {
    row.w_full()
        .h(size::row)
        .pl(space::s3)
        .pr(space::s4)
        .items_center()
}

/// Content text is selectable, highlighted in the selection colour.
pub fn content(el: El, dark: bool) -> El {
    el.selectable(true).selection_color(roles(dark).selection)
}

/// A region with nothing in it: one quiet sentence under `key`, never a blank (DESIGN.md §5).
pub fn empty(sentence: &str, key: &str, dark: bool) -> El {
    content(
        rune::text(sentence)
            .key(key)
            .font(type_::CAPTION)
            .color(rune::tok::theme(dark).text_secondary),
        dark,
    )
}

/// Markdown content: selectable, highlighted in the selection colour. A table cell's `<br>` draws
/// as a line break, and a selection across table cells copies as a GFM table (`thread_table`). A link
/// draws in link ink; a `/thread/<id>` link (the view's titled id, A4) and this deck's own address of a
/// thread open that thread in the window, and any other goes to the browser through `Tx::open_url`, which
/// refuses every scheme past http, https and mailto. Only a source with a written link or a plain address
/// (`://`, `www.`, as rune-kit finds one) takes the handler, which turns off rune-kit's parse cache for
/// it (links-open L5).
///
/// A fenced block draws a Copy button over it (fewest-user-steps S10), which copies that block as
/// `thread_table::fences` reads it from the source; a block the source and rune-kit disagree on,
/// one not `thread_table::copyable`, an indented block, and inline code get none. Only a source
/// with a fence takes the frame, which, like the link handler, turns off rune-kit's parse cache.
///
/// Built once and kept while its source and `dark` are the same: a view run draws every message.
/// Anything else the drawing comes to depend on must join the memo's version, or it draws stale.
pub fn markdown(source: impl Into<String>, dark: bool) -> El {
    markdown_kept(source.into(), false, dark)
}

/// A card's cut of a body: each line typed on its own, a table as wide as the card with hairlines and no
/// box, as the page's, and no Copy on a fence, since the cut may have ended it.
pub fn markdown_preview(source: &str, dark: bool) -> El {
    markdown_kept(crate::thread_table::typed_breaks(source), true, dark)
}

fn markdown_kept(source: String, preview: bool, dark: bool) -> El {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let source: std::rc::Rc<str> = source.into();
    let mut hash = DefaultHasher::new();
    source.hash(&mut hash);
    let hash = hash.finish();
    // The source is in the version too, since a caller may key the element itself.
    rune::memo(format!("markdown-{hash:x}"), (hash, preview, dark), || {
        markdown_built(source, preview, dark)
    })
}

fn markdown_built(source: std::rc::Rc<str>, preview: bool, dark: bool) -> El {
    #[cfg(test)]
    tests::BUILT.with(|n| n.set(n.get() + 1));
    let drawn = crate::thread_table::draws_breaks(&source);
    let mut md = Markdown::new(drawn).selectable(true);
    if ["](", "://", "www."].iter().any(|s| source.contains(s)) {
        md = md.on_link_tx(open_link);
    }
    // A body with no fence marker pays one scan and no parse.
    let fences = match !preview && (source.contains("```") || source.contains("~~~")) {
        true => crate::thread_table::fences(&source),
        false => Vec::new(),
    };
    if !fences.is_empty() {
        md = md.code_frame(move |card, c| {
            let shown = c.source.strip_suffix('\n').unwrap_or(c.source);
            let same = |f: &&String| f.as_str() == shown && crate::thread_table::copyable(f);
            match fences.iter().find(same) {
                Some(block) => rune::col()
                    .key(format!("code-{}", c.index))
                    .gap(space::within)
                    .child(rune::row().justify_end().child(copy_button(
                        "copy",
                        block.clone(),
                        dark,
                    )))
                    .child(card),
                None => card,
            }
        });
    }
    let mut style = markdown_style(dark);
    if preview {
        style = style
            .table_full_width(true)
            .table_outline(None)
            .table_header_fill(Color::TRANSPARENT)
            .table_rules(tokens(dark).rule);
    }
    md.render(&style)
        .selection_copy(move |sel| crate::thread_table::copy(&source, sel))
}

/// A Copy button keyed `key`: a press, and only a press, puts `copied` on the clipboard as given.
pub fn copy_button(key: &str, copied: String, dark: bool) -> El {
    let ink = rune::tok::theme(dark).text;
    control(rune::row(), dark)
        .key(key)
        .role("button")
        .label("Copy")
        .help("Copy to the clipboard")
        .padding(space::pad)
        .border(1.0, tokens(dark).rule)
        .child(rune::text("Copy").font(type_::CAPTION).color(ink))
        .on_press_tx(move |_: &mut crate::app::State, tx: &mut rune::Tx| tx.copy(copied.clone()))
}

/// A thread's body or message as `markdown`, each line typed drawn as its own line, as it was posted.
pub fn markdown_as_typed(source: &str, dark: bool) -> El {
    markdown(crate::thread_table::typed_breaks(source), dark)
}

/// An item id as the store mints it: `itm_` and 12 lower-case hex digits.
fn is_item_id(id: &str) -> bool {
    id.strip_prefix("itm_").is_some_and(|hex| {
        hex.len() == 12 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    })
}

/// `url` with the characters `Tx::open_url` refuses in a path or query percent-encoded, as a browser does
/// with an address typed into it: rune-kit draws `/api/{id}` as a link, and a press on it must open.
fn escaped(url: &str) -> String {
    let host = url.find("://").map_or(url.len(), |at| at + 3);
    let tail = url[host..]
        .find(['/', '?', '#'])
        .map_or(url.len(), |at| host + at);
    let mut out = url[..tail].to_string();
    for c in url[tail..].chars() {
        match c {
            '[' | ']' | '{' | '}' | '|' | '^' | '"' | '`' | '\\' => {
                out.push_str(&format!("%{:02X}", u32::from(c)));
            }
            _ => out.push(c),
        }
    }
    out
}

/// A press on a markdown link: a thread's path, alone or after exactly the address this window talks to
/// (links-open L4), opens it here; anything else leaves the window. A window with no address of its own
/// has no own link.
fn open_link(s: &mut crate::app::State, url: &str, tx: &mut rune::Tx) {
    let deck = crate::regions::media::deck_of(s.pending.deck.clone()).ok();
    let path = deck
        .and_then(|deck| url.strip_prefix(deck.base.as_str()))
        .unwrap_or(url);
    match path.strip_prefix("/thread/").filter(|id| is_item_id(id)) {
        Some(id) => crate::regions::notifications::open_thread(s, id),
        // A link the runtime refuses (no host, a relative path) opens nothing.
        None => {
            let _ = tx.open_url(&escaped(url));
        }
    }
}

/// Rune's neutral markdown style on the deck's scales: every heading the page's one heading size (the
/// reply box's preview draws the same), the body and inline code the body (code at scale 1.0), a code
/// block the body in the mono family.
pub fn markdown_style(dark: bool) -> MarkdownStyle {
    MarkdownStyle::neutral(dark)
        .selection(roles(dark).selection)
        .link(roles(dark).primary)
        .body_font(type_::BODY)
        .heading_font(1, type_::TITLE)
        .heading_font(2, type_::TITLE)
        .heading_font(3, type_::TITLE)
        .code_block_font(type_::BODY.mono())
        .inline_code_font(1.0, type_::BODY.weight)
}

/// Springs, never durations and easings: each settles in well under 300 ms (L10).
#[allow(non_upper_case_globals)]
pub mod motion {
    use rune::Spring;

    include!(concat!(env!("OUT_DIR"), "/motion.rs"));
}

/// One scale, in px (L10): between groups is at least twice within one, and a region names a step
/// rather than a number.
#[allow(non_upper_case_globals)]
pub mod space {
    include!(concat!(env!("OUT_DIR"), "/space.rs"));

    /// A status line's three columns: the state fixed and left, the name flexible and clipped,
    /// the time fixed and right, `gap` apart (no `·`). The Status table's cells are `gap` apart.
    #[derive(Debug, Clone, Copy)]
    pub struct StatusCols {
        /// No longer read: the Status table's columns are shares (`regions::status`); kept for
        /// theme.json's and the playground's shape.
        pub slice_ch: f32,
        pub state_ch: f32,
        pub time_ch: f32,
        pub gap: f32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::State;
    use rune::{Cx, Env, Runtime, col};
    use std::cell::Cell;

    thread_local! {
        /// How many times this thread has built a markdown source.
        pub static BUILT: Cell<usize> = const { Cell::new(0) };
    }

    /// The query's repository stands in for the messages, a `|` between two; each is in a column of
    /// its own, as the regions draw them.
    fn messages(s: &State, _: &mut Cx<State>) -> El {
        let said = s.query.run.clone().unwrap_or_default();
        said.split('|').enumerate().fold(col(), |all, (i, one)| {
            all.child(col().key(format!("m-{i}")).child(markdown(one, true)))
        })
    }

    /// One body under a key of its own, as a thread's is.
    fn keyed(s: &State, _: &mut Cx<State>) -> El {
        let body = s.query.run.clone().unwrap_or_default();
        col().child(markdown(body, true).key("body"))
    }

    fn window(view: fn(&State, &mut Cx<State>) -> El, said: &str) -> Runtime<State> {
        let mut state = State::default();
        state.query.run = Some(said.into());
        let mut rt = Runtime::new(state, view, (800.0, 600.0), Env::new(true, 1.0));
        rt.frame(0.0);
        rt
    }

    fn texts(rt: &Runtime<State>) -> Vec<String> {
        rt.elements()
            .into_iter()
            .filter(|e| !e.exiting)
            .filter_map(|e| e.text)
            .collect()
    }

    #[test]
    fn markdown_is_built_again_only_when_its_source_changes() {
        let mut rt = window(messages, "first|second [link](https://example.com)");
        let built = BUILT.with(Cell::get);
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert_eq!(BUILT.with(Cell::get), built, "unchanged, built again");

        for view in [messages, keyed] {
            let mut rt = window(view, "first");
            assert_eq!(texts(&rt), ["first"]);
            rt.update(|s, _| s.query.run = Some("second".into()));
            rt.frame(1.0);
            assert_eq!(texts(&rt), ["second"], "drew stale");
        }
    }

    #[test]
    fn equal_messages_all_draw_on_every_view_run() {
        let mut rt = window(messages, "same|same|same");
        for _ in 0..3 {
            assert_eq!(texts(&rt), ["same", "same", "same"]);
            rt.invalidate();
            rt.frame(1.0 / 60.0);
        }
    }
}
