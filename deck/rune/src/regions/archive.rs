//! The archive screen's list (archive-page L11; archive-speed L3, L7): `deck/view/archive.mjs` searches,
//! filters and sorts every row and serves each section's heading and count of matches and the rows of the
//! open ones; this file only draws them. Each day folds as history's do, the open one by the view's word,
//! and a fold, Show more, a keystroke in the search box, a kind or a sort asks the deck again through
//! [`requery`]; a row shows its kind, local time, title and `label: value` fields, and a press asks for
//! that row's detail on the same screen (`&id=`), which never opens a thread.

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::{BTreeMap, HashSet};

use rune::tok;
use rune::{Cx, El, GrowthSpec, TextEdit, col, row, text, text_input};
use serde::Deserialize;
use serde_json::Value;

use crate::app::{State, go};
use crate::client::{ArchiveAsk, Query};
use crate::prefs::{ArchiveSort, Column};
use crate::regions::notifications::keep;
use crate::theme::{self, space, type_};

/// This window's folds (day key to open, over the view's own `open`), which ask the deck for an opened
/// section's rows, and its search and kind filter, which with the column sort the prefs keep (S18) the
/// deck applies ([`poll`] asks it).
#[derive(Debug, Default)]
pub struct Local {
    pub folded: BTreeMap<String, bool>,
    pub search: TextEdit,
    pub kind: Option<String>,
    /// What the list shows, kept between frames (S17); `draw` brings it up to date.
    list: RefCell<List>,
}

impl Local {
    /// The rows of the list's open sections, built or not.
    pub fn listed(&self) -> usize {
        let list = self.list.borrow();
        list.items
            .iter()
            .filter(|item| matches!(item, Item::Row { .. }))
            .count()
    }

    /// How many times the view's sections have been read: once per view.
    pub fn builds(&self) -> usize {
        self.list.borrow().builds
    }

    /// The view was replaced: the next frame builds the list again.
    pub fn new_view(&mut self) {
        self.list.get_mut().built = false;
    }
}

/// The list as places in the view (S17): rebuilt only when the view changes, so a frame over the same
/// view parses none of its rows, and its items laid out again only when a fold changes. The rows
/// themselves stay in the view; a row is read from it when it is built.
#[derive(Debug, Default)]
struct List {
    built: bool,
    /// Each section shown, in order: its place in the view's `days`, and its kept rows' places in that
    /// day's `rows`, in the order shown.
    sections: Vec<(usize, Vec<usize>)>,
    builds: usize,
    /// The folds `items` was laid out with, and the build it was laid out over.
    folds: Option<(usize, BTreeMap<String, bool>)>,
    items: Vec<Item>,
    /// Each item's key, unique; `layouts` changes whenever they do.
    keys: Vec<String>,
    layouts: usize,
    /// The kinds the view lists, for the bar's toggles, and the kind column's width in `ch`: the longest
    /// kind name among them (S19).
    kinds: Vec<Kind>,
    kind_ch: usize,
}

/// One item of the list: a section's heading (spaced from the section above unless `first`, from its
/// rows while it shows some), or one of an open section's rows (spaced from the next unless `last`).
#[derive(Debug, Clone, Copy)]
enum Item {
    Day {
        section: usize,
        first: bool,
        open: bool,
        rows: bool,
    },
    Row {
        section: usize,
        row: usize,
        last: bool,
    },
    /// An open section's Show more, under its rows while the view holds more of it than it served.
    More { section: usize },
}

impl List {
    /// Brings the list up to `v` and `local`'s folds; `Err` when `v` cannot be read. `app::poll` calls
    /// [`Local::new_view`] on every view it lands.
    fn update(&mut self, v: &Value, local: &Local) -> Result<(), serde_json::Error> {
        if !self.built {
            self.kinds = v
                .get("kinds")
                .map_or(Ok(vec![]), Vec::<Kind>::deserialize)?;
            self.sections = sections(v)?;
            self.kind_ch = self
                .kinds
                .iter()
                .map(|k| k.kind.chars().count())
                .max()
                .unwrap_or(0);
            self.builds += 1;
            self.built = true;
        }
        if self
            .folds
            .as_ref()
            .is_none_or(|(built, folds)| *built != self.builds || *folds != local.folded)
        {
            self.lay_out(v, &local.folded);
            self.folds = Some((self.builds, local.folded.clone()));
        }
        Ok(())
    }

    fn lay_out(&mut self, v: &Value, folded: &BTreeMap<String, bool>) {
        let days = &v["days"];
        let (mut items, mut keys, mut taken) = (vec![], vec![], HashSet::new());
        let mut key = |words: String| {
            // A key repeated in the view would take the list down; a repeat is told apart instead.
            let mut unique = words.clone();
            let mut n = 1;
            while !taken.insert(unique.clone()) {
                n += 1;
                unique = format!("{words}~{n}");
            }
            keys.push(unique);
        };
        for (section, (d, rows)) in self.sections.iter().enumerate() {
            let day = &days[*d];
            let day_key = day["key"].as_str().unwrap_or_default();
            let open = folded
                .get(day_key)
                .copied()
                .unwrap_or_else(|| day["open"].as_bool().unwrap_or(false));
            let shown = if open { rows.len() } else { 0 };
            items.push(Item::Day {
                section,
                first: section == 0,
                open,
                rows: shown > 0,
            });
            key(format!("archive-section-{day_key}"));
            for (row, r) in rows.iter().take(shown).enumerate() {
                items.push(Item::Row {
                    section,
                    row,
                    last: row + 1 == shown,
                });
                let id = day["rows"][*r]["id"].as_str().unwrap_or_default();
                key(format!("archive-item-{id}"));
            }
            // Only a section the view served open: one opened here waits for its rows first.
            if open && day["open"].as_bool() == Some(true) && day["more"].as_u64().unwrap_or(0) > 0
            {
                items.push(Item::More { section });
                key(format!("archive-item-more-{day_key}"));
            }
        }
        self.items = items;
        self.keys = keys;
        self.layouts += 1;
    }
}

/// Every section of `v` with every row it serves, as places in it, in the view's own order: the deck has
/// already searched, filtered and sorted them (L3). `Err` when a row cannot be read, so no part of a list
/// that cannot be read is drawn.
fn sections(v: &Value) -> Result<Vec<(usize, Vec<usize>)>, serde_json::Error> {
    let days = v["days"].as_array().map_or(&[][..], Vec::as_slice);
    days.iter()
        .enumerate()
        .map(|(d, day)| {
            // A section with no `rows` serves none, as a closed one's empty list does.
            let rows = day
                .get("rows")
                .map_or(Ok(vec![]), Vec::<Row>::deserialize)?;
            Ok((d, (0..rows.len()).collect()))
        })
        .collect()
}

// Every string borrows the view's own (A5): a frame reads 10,000 rows without copying one, which an
// owned `String` per string cost a release build about 20 ms of the 50 ms bar.

/// One `label: value` of a row, as the view wrote it.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Field<'a> {
    pub label: &'a str,
    pub value: &'a str,
    /// A Markdown body (spec 6): the list shows its first line only, the detail all of it (QA3 Q1, Q2).
    pub markdown: bool,
}

impl Field<'_> {
    /// What the list draws: a Markdown body's first non-blank line, any other value whole.
    fn shown(&self) -> &str {
        if !self.markdown {
            return self.value;
        }
        self.value
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or_default()
    }
}

/// One archive row: its kind, id, ISO stamp `at`, local time `when`, title and fields.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Row<'a> {
    pub kind: &'a str,
    pub id: &'a str,
    #[serde(borrow)]
    pub at: Option<&'a str>,
    pub when: &'a str,
    pub title: &'a str,
    #[serde(borrow)]
    pub fields: Vec<Field<'a>>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
struct Kind {
    kind: String,
    label: String,
}

/// Asks the deck again, from `app::poll` at the start of each frame, when the archive list's search box,
/// kind or sort no longer says what the query asks (spec 2, L7): a keystroke, a kind's or a sort's press
/// is one [`requery`], through the single-flight ask with no timer, and no step for Back.
pub fn poll(s: &mut State) {
    if s.query.screen != "archive" || s.query.id.is_some() {
        return;
    }
    let local = &s.regions.archive;
    let (q, kind, sort) = (local.search.text.trim(), &local.kind, s.prefs.archive_sort);
    let ask = &s.query.archive;
    if ask.q == q && ask.kind == *kind && ask.sort == sort {
        return;
    }
    let query = Query {
        archive: ArchiveAsk {
            q: q.to_string(),
            kind: kind.clone(),
            sort,
            ..ask.clone()
        },
        ..s.query.clone()
    };
    requery(s, query);
}

/// The one way the archive asks the deck again (L7): folds, Show more, search, kind and sort replace the
/// query in place, so they ask live but leave no step for Back to walk through.
pub fn requery(s: &mut State, query: Query) {
    if query == s.query {
        return;
    }
    if let Some(live) = &s.live {
        live.ask(&query);
    }
    s.query = query;
}

/// The sections open in this window: each of the view's whose fold says so, or the view's own word
/// where the window has not folded it; and each one opened here that a search left out of the view, so
/// it is open again when the search is cleared.
fn open_sections(s: &State) -> Vec<String> {
    let folded = &s.regions.archive.folded;
    let days = s
        .view
        .regions
        .get("archive")
        .and_then(|v| v["days"].as_array());
    let shown: Vec<&str> = days
        .into_iter()
        .flatten()
        .filter_map(|day| day["key"].as_str())
        .collect();
    let in_view = days.into_iter().flatten().filter_map(|day| {
        let key = day["key"].as_str()?;
        let open =
            (folded.get(key).copied()).unwrap_or_else(|| day["open"].as_bool().unwrap_or(false));
        open.then(|| key.to_string())
    });
    let elsewhere = folded
        .iter()
        .filter(|(key, open)| **open && !shown.contains(&key.as_str()))
        .map(|(key, _)| key.clone());
    in_view.chain(elsewhere).collect()
}

/// The query with the archive asking for `open_sections` and `more`.
fn asking(s: &State, more: BTreeMap<String, u32>) -> Query {
    Query {
        archive: ArchiveAsk {
            open: open_sections(s),
            more,
            ..s.query.archive.clone()
        },
        ..s.query.clone()
    }
}

/// A heading's press: the section folds or opens here at once, and the deck is asked for its rows.
fn fold(s: &mut State, key: &str, open: bool) {
    s.regions.archive.folded.insert(key.to_string(), open);
    let query = asking(s, s.query.archive.more.clone());
    requery(s, query);
}

/// Show more's press: the section asks for `WINDOW` rows past the ones it was served.
fn show_more(s: &mut State, key: &str, served: usize) {
    let mut more = s.query.archive.more.clone();
    more.insert(key.to_string(), (served + WINDOW) as u32);
    let query = asking(s, more);
    requery(s, query);
}

/// How many more rows one Show more asks for (`deck/archive-page.mjs` `WINDOW`).
const WINDOW: usize = 100;

/// A row's press: the same screen, asking for its detail.
fn ask(s: &mut State, id: &str) {
    let query = Query {
        screen: "archive".into(),
        id: Some(id.into()),
        ..s.query.clone()
    };
    go(s, query);
}

/// One caption `ch`, the advance the deck's fixed columns are measured in (`queue`, `layout`).
pub(crate) fn ch() -> f32 {
    type_::CAPTION.size * crate::layout::ADVANCE
}

/// The time column's width in `ch`: the view's local `HH:MM`.
const TIME_CH: f32 = 5.0;

/// A row as fixed columns (S19): its kind `kind_ch` wide and its time `TIME_CH` wide, so every row's title
/// starts at one x, and its fields wrapping under the title, never under the kind.
fn archive_row(r: &Row, kind_ch: usize, dark: bool) -> El {
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let caption = |words: &str| text(words).font(type_::CAPTION).color(t.quiet);
    // Keyed apart from `archive-row-`, whose keys are one per row.
    let part = |name: &str| format!("archive-col-{name}-{}", r.id);
    let column = |words: &str, name: &str, width: f32| {
        caption(words).key(part(name)).truncate().w(width * ch())
    };
    let fields = r.fields.iter().fold(
        row()
            .key(part("fields"))
            .w_full()
            .flex_wrap()
            // A wrapped line sits `within` under the last, as the lines of one field do.
            .gaps(space::within, space::between),
        |out, f| {
            // A value longer than the line wraps under the title's x rather than running past the row; a
            // Markdown body's one line is cut at the row's edge instead.
            let value = text(f.shown()).font(type_::CAPTION).color(ui.text).shrink();
            let value = if f.markdown {
                value.truncate()
            } else {
                value.wrap_anywhere()
            };
            out.child(
                row()
                    .shrink()
                    .gap(space::within)
                    .child(caption(f.label))
                    .child(theme::content(value, dark)),
            )
        },
    );
    let body = col()
        .grow(1.0)
        .min_w(space::s0)
        .gap(space::within)
        .child(theme::content(
            text(r.title)
                .key(part("title"))
                .font(type_::BODY)
                .color(ui.text)
                .w_full()
                // A path or other unbroken token breaks inside itself rather than run past the row.
                .wrap_anywhere(),
            dark,
        ))
        .child(fields);
    let id = r.id.to_string();
    theme::control(row(), dark)
        .key(format!("archive-row-{}", r.id))
        .role("button")
        .w_full()
        .gap(space::between)
        .child(column(r.kind, "kind", kind_ch as f32))
        .child(column(r.when, "time", TIME_CH))
        .child(body)
        .on_press(move |s: &mut State| ask(s, &id))
}

/// A section's heading over `count` kept rows, starting at the rows' kind column with its count right after
/// it: its words fold or open it.
fn heading(day: &Value, count: usize, open: bool, dark: bool) -> El {
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let day_key = day["key"].as_str().unwrap_or_default();
    let key = day_key.to_string();
    row()
        .w_full()
        .gap(space::within)
        .child(
            theme::control(text(day["heading"].as_str().unwrap_or_default()), dark)
                .key(format!("archive-day-{day_key}"))
                .role("button")
                .font(type_::CAPTION)
                .color(ui.text)
                .on_press(move |s: &mut State| fold(s, &key, !open)),
        )
        .child(theme::content(
            text(count.to_string())
                .key(format!("archive-count-{day_key}"))
                .font(type_::CAPTION)
                .color(t.quiet),
            dark,
        ))
}

/// An open section's Show more, naming how many rows the view holds past the ones it served.
fn more_button(day: &Value, dark: bool) -> El {
    let key = day["key"].as_str().unwrap_or_default().to_string();
    let served = day["rows"].as_array().map_or(0, Vec::len);
    let left = day["more"].as_u64().unwrap_or(0);
    theme::control(text(format!("Show more ({left} left)")), dark)
        .key(format!("archive-more-{key}"))
        .role("button")
        .font(type_::CAPTION)
        .color(theme::tokens(dark).quiet)
        .on_press(move |s: &mut State| show_more(s, &key, served))
}

/// The list's item `i`, read from the view as it is built: only the items near the viewport are
/// (`El::virtual_rows`). The spacing is the sections' as they were drawn whole: `pad` inside a
/// section, `between` from one section to the next.
fn item(s: &State, i: usize, dark: bool) -> El {
    let list = s.regions.archive.list.borrow();
    let none = Value::Null;
    let days = s.view.regions.get("archive").map_or(&none, |v| &v["days"]);
    match list.items.get(i).copied() {
        Some(Item::Day {
            section,
            first,
            open,
            rows,
        }) => {
            let (d, served) = &list.sections[section];
            // The view counts every row of the section that matches its ask, served or not.
            let count = days[*d]["count"]
                .as_u64()
                .map_or(served.len(), |n| n as usize);
            heading(&days[*d], count, open, dark)
                .pt(if first { 0.0 } else { space::between })
                .pb(if rows { space::pad } else { 0.0 })
        }
        Some(Item::Row { section, row, last }) => {
            let (d, kept) = &list.sections[section];
            match Row::deserialize(&days[*d]["rows"][kept[row]]) {
                Ok(r) => col()
                    .w_full()
                    .gap(space::pad)
                    .pb(if last { 0.0 } else { space::pad })
                    .child(archive_row(&r, list.kind_ch, dark))
                    .child(theme::separator(dark)),
                Err(_) => col(),
            }
        }
        Some(Item::More { section }) => {
            let day = &days[list.sections[section].0];
            // In a row of its own: the list keys each item's outermost element.
            row().w_full().pt(space::pad).child(more_button(day, dark))
        }
        None => col(),
    }
}

/// One toggle of the bar above the list, drawn in the text colour while `on`.
fn toggle(words: String, key: String, on: bool, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let ink = if on {
        tok::theme(dark).text
    } else {
        theme::tokens(dark).quiet
    };
    // Cut with an ellipsis only where the centre is narrower than the toggle (fix c).
    theme::control(text(words), dark)
        .key(key)
        .role("button")
        .font(type_::CAPTION)
        .color(ink)
        .shrink()
        .truncate()
}

/// The bar as labelled groups in a fixed order (S19): the search box across the bar, then `Sort` with a
/// toggle per column, then `Kinds` with a toggle per kind. The column sorted by is on, its arrow its order:
/// pressed again it flips, and another column starts ascending. The sort is kept in the prefs, so the
/// window opens on it again (S18).
fn bar(kinds: &[Kind], local: &Local, sort: ArchiveSort, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    // Last frame's width of the bar, re-read only when it crosses the breakpoint.
    let is_narrow = cx.layout_with("archive-bar", |r| narrow(r[2])) == Some(true);
    // A field's placeholder is not cut at its edge, so a narrow bar's is one word.
    let hint = if is_narrow {
        "Search"
    } else {
        "Search titles and fields"
    };
    let search = text_input(&local.search, type_::BODY)
        .key("archive-search")
        .label("Search the archive")
        .w_full()
        .single_line()
        .placeholder(hint, theme::tokens(dark).quiet)
        .on_edit(|s: &mut State| &mut s.regions.archive.search);
    // Both groups wrap, so every control stays inside the window's width at any size (QA2).
    let mut sort_row = row().flex_wrap().gaps(space::within, space::between);
    let mut kind_row = row().flex_wrap().gaps(space::within, space::between);
    for k in kinds {
        let on = local.kind.as_deref() == Some(k.kind.as_str());
        let kind = k.kind.clone();
        kind_row = kind_row.child(
            toggle(k.label.clone(), format!("archive-kind-{}", k.kind), on, cx).on_press(
                move |s: &mut State| {
                    let picked = &mut s.regions.archive.kind;
                    *picked = (picked.as_deref() != Some(kind.as_str())).then(|| kind.clone());
                },
            ),
        );
    }
    for (column, name, label) in [
        (Column::Date, "date", "Date"),
        (Column::Kind, "kind", "Kind"),
        (Column::Title, "title", "Title"),
    ] {
        let on = sort.column == column;
        let arrow = match (on, sort.ascending) {
            (false, _) => "",
            (true, true) => " ↑",
            (true, false) => " ↓",
        };
        // Each sort toggle is as wide as its label with an arrow, so turning one on moves nothing (S19).
        sort_row = sort_row.child(
            toggle(
                format!("{label}{arrow}"),
                format!("archive-sort-{name}"),
                on,
                cx,
            )
            .w((label.chars().count() as f32 + ARROW_CH) * ch())
            .on_press(move |s: &mut State| {
                s.prefs.archive_sort = ArchiveSort {
                    column,
                    ascending: !on || !sort.ascending,
                };
                keep(&s.prefs);
            }),
        );
    }
    col()
        .key("archive-bar")
        .w_full()
        .gap(space::pad)
        .child(search)
        .child(group("sort", "Sort", sort_row, is_narrow, dark))
        .child(group("kinds", "Kinds", kind_row, is_narrow, dark))
}

/// A sort toggle's room for its arrow, ` ↓`, in `ch`.
const ARROW_CH: f32 = 2.0;

/// The group labels' column, in `ch`: the longer label, `Kinds`.
const GROUP_CH: f32 = 5.0;

/// The least room a group's controls take beside its label, in `ch`: about the Sort group's toggles.
const CONTROLS_CH: f32 = 20.0;

/// Whether a bar `w` wide leaves its groups' controls less than [`CONTROLS_CH`] beside their labels.
fn narrow(w: f32) -> bool {
    w < (GROUP_CH + CONTROLS_CH) * ch() + space::between
}

/// One labelled group of the bar: its caption keyed `archive-group-<name>` in a fixed column, so every
/// group's controls start at one x, and its controls wrapping beside it; in a `narrow` bar, under it, so
/// they wrap inside the centre however narrow (fix c).
fn group(name: &str, label: &str, controls: El, narrow: bool, dark: bool) -> El {
    let (out, controls) = if narrow {
        (col().gap(space::within), controls.w_full())
    } else {
        (
            row().gap(space::between),
            controls.grow(1.0).min_w(space::s0),
        )
    };
    out.w_full()
        .child(
            text(label)
                .key(format!("archive-group-{name}"))
                .font(type_::CAPTION)
                .color(theme::tokens(dark).quiet)
                .w(GROUP_CH * ch()),
        )
        .child(controls)
}

/// The region's days, with the list brought up to them; `None` while the region cannot be read or is not
/// yet loaded (every other screen's `{}`, with no `days`), when neither the bar nor the list is drawn.
fn days<'v>(v: &'v Value, local: &Local) -> Option<&'v Vec<Value>> {
    let days = v.get("days").and_then(Value::as_array)?;
    local.list.borrow_mut().update(v, local).ok()?;
    Some(days)
}

/// Whether the window's search or kind narrows what the deck is asked for.
fn narrowed(local: &Local) -> bool {
    local.kind.is_some() || !local.search.text.trim().is_empty()
}

/// The archive's bar and the rule under it, drawn above the centre's viewport so it stays put while the list
/// scrolls (S19, ADR 0217 L4); none while the list is not drawn, or holds no day with nothing narrowing it, so
/// a search that matches nothing can still be cleared.
pub fn band(v: &Value, local: &Local, sort: ArchiveSort, cx: &mut Cx<State>) -> Option<El> {
    if days(v, local)?.is_empty() && !narrowed(local) {
        return None;
    }
    let kinds = local.list.borrow().kinds.clone();
    let dark = cx.system_dark();
    // The bar is its own band, ruled off from the list it filters (S18).
    Some(
        col()
            .w_full()
            .gap(space::between)
            .child(bar(&kinds, local, sort, cx))
            .child(theme::separator(dark).key("archive-bar-rule")),
    )
}

pub fn draw(v: &serde_json::Value, local: &Local, cx: &mut Cx<State>) -> El {
    // A region the view cannot be read as draws nothing rather than taking the window down or claiming the
    // archive is empty. The deck searched, filtered and sorted the rows (L3); a frame over the same view
    // reads none of them (S17).
    let Some(days) = days(v, local) else {
        return col().key("archive");
    };
    let dark = cx.system_dark();
    // As tall as its list, so the centre's viewport scrolls it (S19); the bar is `band`'s, above it.
    let region = col().key("archive").w_full().gap(space::between);
    if days.is_empty() {
        let words = if narrowed(local) {
            "Nothing archived matches."
        } else {
            "Nothing archived yet."
        };
        return region.child(theme::empty(words, "archive-none", dark));
    }
    let (count, layouts) = {
        let list = local.list.borrow();
        (list.items.len(), list.layouts)
    };
    // Only the items near the centre's viewport are built and laid out, however many the list holds:
    // every row stays in the view (A5), and scrolling reaches each.
    let list = col()
        .key("archive-list")
        .w_full()
        .growth(GrowthSpec::default())
        .virtual_rows(
            count,
            ROW_ESTIMATE,
            |s: &State, i| {
                let list = s.regions.archive.list.borrow();
                Cow::Owned(
                    list.keys
                        .get(i)
                        .cloned()
                        .unwrap_or_else(|| format!("archive-gone-{i}")),
                )
            },
            move |s: &State, i| item(s, i, dark),
        )
        .virtual_rows_version(layouts);
    region.child(list)
}

/// An unbuilt item's height until it is measured: a row's two lines, its separator and their spacing.
const ROW_ESTIMATE: f32 = 64.0;
