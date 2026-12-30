//! The Status panel: a selector over the held lanes' tickets (when there are two or more) and the
//! chosen ticket's slice table, each as the view resolved it (`deck/view/status.mjs`). The run
//! record is the daemon's: this reads the view and nothing of the store (L1).

use crate::theme::type_;
use rune::tok;
use rune::{Cx, El, Link, Span, Tx, col, el, rich, row, text};
use serde::Deserialize;

use super::underlined;
use super::{Sections, section};
use crate::app::{State, go};
use crate::client::Query;
use crate::regions::notifications::{names, open_from};
use crate::regions::queue::{ago, this_minute};
use crate::theme::{self, space};

#[derive(Debug, Default)]
pub struct Local {
    open: Sections,
}

#[derive(Debug, Deserialize)]
struct Ticket {
    id: String,
    name: String,
    lane: String,
    #[serde(default)]
    chosen: bool,
}

#[derive(Debug, Deserialize)]
struct Slice {
    slice: String,
    state: String,
    #[serde(default)]
    href: Option<String>,
    /// The Yours thread's title and kind, as the page's link and its hover.
    #[serde(default)]
    yours: Option<String>,
    #[serde(default)]
    kind: Option<String>,
    /// The URLs in `state`, as the view found them: UTF-8 byte ranges (`deck/view/status.mjs`).
    #[serde(default)]
    links: Vec<Range>,
    /// How long ago the state changed and what the part waits for, as the view words it (run-facts S2).
    #[serde(default)]
    detail: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Range {
    start: usize,
    end: usize,
}

/// One tab's table on the overview, a fold under the tab's name, as the page's sections are.
#[derive(Debug, Deserialize)]
struct Group {
    tab: String,
    #[serde(default)]
    rows: Vec<Slice>,
    #[serde(default)]
    heading: String,
    #[serde(default)]
    started: String,
    #[serde(default)]
    held: bool,
    #[serde(default)]
    facts: Vec<String>,
}

/// What the page says for a held ticket with no record yet (`renderStrips`, `p.empty`).
const NO_TABLE: &str = "no parts table yet";

#[derive(Debug, Default, Deserialize)]
struct Status {
    #[serde(default)]
    tickets: Vec<Ticket>,
    #[serde(default)]
    rows: Vec<Slice>,
    /// The table's heading, as the page's `.run-status` opens: the feature or tab's name, and the
    /// stamp of the run's start. Empty with no table.
    #[serde(default)]
    heading: String,
    #[serde(default)]
    started: String,
    /// The overview's tables, one per tab; empty on a deck's tab, which has the one above.
    #[serde(default)]
    groups: Vec<Group>,
    /// The lines under the table: the note, each agent with no recorded stop, the last red check. Each
    /// age is the view's, so it stands still until the deck next changes.
    #[serde(default)]
    facts: Vec<String>,
    /// The chosen held ticket has no record: the view's `held` (`deck/view/status.mjs`).
    #[serde(default)]
    held: bool,
}

/// The table's Slice, State and Yours columns as shares of its width; every cell wraps in its own.
/// A table with no Yours link draws that column only as wide as its heading, as the page's does.
fn shares(rows: &[Slice]) -> [f32; 3] {
    let yours = if rows.iter().any(|row| row.href.is_some()) {
        1.5
    } else {
        0.0
    };
    [2.0, 3.0, yours]
}

/// The chosen ticket's bar, as wide as the page's `inset 2px` shadow.
const BAR: f32 = 2.0;

/// A State cell as the page's: the text as posted, each range the view sent (`links`, the page's
/// `URL_IN_TEXT`, L7) an underlined link that opens in the browser through `Tx::open_url`, which
/// refuses every scheme past http, https and mailto. A range off the text or off a char boundary is
/// dropped, never drawn.
fn state_cell(slice: &Slice, key: String, ink: rune::Color) -> El {
    let state = slice.state.as_str();
    let urls: Vec<_> = slice
        .links
        .iter()
        .filter(|l| l.start < l.end)
        .filter_map(|l| Some((l.start..l.end, state.get(l.start..l.end)?.to_string())))
        .collect();
    let spans = urls
        .iter()
        .map(|(range, _)| Span::new(range.start, range.end).underline(ink))
        .collect();
    let mut cell = rich(state, spans)
        .key(key)
        .font(type_::BODY)
        .color(ink)
        // A pull request's address is longer than its column, which would cut it.
        .wrap_anywhere();
    if urls.is_empty() {
        return cell;
    }
    for (range, url) in urls {
        cell = cell.link(Link::new(range, url));
    }
    cell.on_link(|_: &mut State, url: &str, tx: &mut Tx| {
        // A link the runtime refuses (no host, a space) opens nothing; the cell still reads as posted.
        let _ = tx.open_url(url);
    })
}

/// One recorded fact as the page's quiet text, wrapping in its column.
fn quiet_line(key: String, words: &str, tk: &theme::Tokens, dark: bool) -> El {
    theme::content(
        text(words)
            .key(key)
            .font(type_::BODY)
            .color(tk.quiet)
            .wrap_anywhere(),
        dark,
    )
}

/// Chooses a held ticket: the window's query takes its id and the live reader is asked for its
/// view off the UI thread, as an opened thread is (`notifications::open_thread`).
pub fn choose(s: &mut State, ticket: &str) {
    let query = Query {
        ticket: Some(ticket.to_string()),
        ..s.query.clone()
    };
    go(s, query);
}

/// `graphs` are the overview's, one per group in the view's order (`graph::sections`).
pub fn draw(v: &serde_json::Value, graphs: Vec<El>, local: &Local, cx: &mut Cx<State>) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let status = Status::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    let cols = space::cols;

    // The page's `.status-select`: one "<lane> · <title>" per line, the chosen one in the text's ink
    // behind a 2 px bar and indented 0.5rem (deck.css `box-shadow: inset 2px 0`), the rest quiet.
    let selector = status.tickets.iter().enumerate().fold(
        col().key("status-select"),
        |selector, (i, ticket)| {
            let ink = if ticket.chosen {
                t.text
            } else {
                t.text_secondary
            };
            let id = ticket.id.clone();
            let mut line = theme::control(row(), dark)
                .key(format!("status-ticket-{i}"))
                .role("button")
                .on_press(move |s: &mut State| {
                    if names(s, "status", &id) {
                        choose(s, &id);
                    }
                });
            let mut label = text(format!("{} · {}", ticket.lane, ticket.name))
                .key(format!("status-ticket-{i}-label"))
                .truncate()
                .shrink()
                .font(type_::BODY)
                .color(ink);
            if ticket.chosen {
                line = line.child(
                    el().key(format!("status-ticket-{i}-bar"))
                        .w(BAR)
                        .h_full()
                        .fill(ink),
                );
                label = label.pl(space::s3);
            }
            selector.child(line.child(label))
        },
    );

    // A table as the page's `.slices`: a quiet PART / STATE / YOURS head, then a row per slice, the
    // slice bold and the state in the text's ink, each cell wrapping in its column (deck.css).
    let tk = theme::tokens(dark);
    let cell = |el: El, share: f32| {
        // An empty Yours column is one fixed width in the head and every row, so the columns align.
        if share > 0.0 {
            el.grow(share).min_w(0.0)
        } else {
            el.w(space::s8)
        }
    };
    let head = |key: String, shares: [f32; 3]| {
        ["Part", "State", "Yours"].iter().zip(shares).fold(
            theme::list_row(row()).key(key).gap(cols.gap),
            |head, (name, share)| {
                let name = text(name.to_uppercase())
                    .font(type_::CAPTION)
                    .color(tk.quiet);
                head.child(cell(name, share))
            },
        )
    };
    let table_of = |key: String, row_key: &str, rows: &[Slice]| {
        if rows.is_empty() {
            return col().key(key);
        }
        let head = col()
            .key(key)
            .gap(space::within)
            .child(head(format!("{row_key}head"), shares(rows)))
            .child(theme::rule(theme::Rule::Item, dark).key(format!("{row_key}head-rule")));
        rows.iter().enumerate().fold(head, |table, (i, slice)| {
            let [slice_share, state_share, yours_share] = shares(rows);
            let state = theme::content(
                state_cell(slice, format!("{row_key}{i}-state"), t.text),
                dark,
            );
            let mut line = row()
                .key(format!("{row_key}{i}"))
                .w_full()
                .pl(space::s3)
                .pr(space::s4)
                .gap(cols.gap)
                .items_start()
                .child(cell(
                    theme::content(
                        text(&slice.slice)
                            .key(format!("{row_key}{i}-slice"))
                            .font(type_::HEADER)
                            .color(t.text)
                            .wrap(),
                        dark,
                    ),
                    slice_share,
                ))
                .child(cell(
                    match &slice.detail {
                        Some(detail) => col().child(state).child(quiet_line(
                            format!("{row_key}{i}-detail"),
                            detail,
                            &tk,
                            dark,
                        )),
                        None => state,
                    },
                    state_share,
                ));
            // A column, so a title wider than it wraps, as the page's cell does.
            let mut yours = col().items_start();
            if let Some(href) = &slice.href {
                let words = slice
                    .yours
                    .as_deref()
                    .filter(|title| !title.is_empty())
                    .unwrap_or("yours");
                let mut link = underlined(words, t.text)
                    .key(format!("{row_key}{i}-yours"))
                    .font(type_::BODY)
                    .wrap();
                if let Some(kind) = &slice.kind {
                    link = link.help(kind.as_str());
                }
                // The page's link goes to the thread; a link the view shaped otherwise opens nothing.
                if let Some(id) = href.strip_prefix("/thread/").filter(|id| !id.is_empty()) {
                    let id = id.to_string();
                    link = theme::control(link, dark)
                        .role("link")
                        .on_press(move |s: &mut State| open_from(s, "status", &id));
                }
                yours = yours.child(link);
            }
            line = line.child(cell(yours, yours_share));
            // An item's line between rows, none after the last, where a group's line may follow.
            let table = table.child(line);
            if i + 1 == rows.len() {
                return table;
            }
            table.child(theme::rule(theme::Rule::Item, dark).key(format!("{row_key}{i}-rule")))
        })
    };

    // The page's `.facts`: a quiet line each, in by the rows' own indent.
    let with_facts = |key: &str, facts: &[String], table: El| {
        if facts.is_empty() {
            return table;
        }
        let lines = facts.iter().enumerate().fold(
            col().key(key.to_string()).pl(space::s3).pr(space::s4),
            |lines, (i, fact)| lines.child(quiet_line(format!("{key}-{i}"), fact, &tk, dark)),
        );
        col().gap(space::within).child(table).child(lines)
    };

    // The page's `<span class="run">name</span> · started <time>`: the name bold, then its age.
    let heading = |key: String, name: &str, started: &str| {
        // In by the rows' own indent, so the name starts over the Slice column as on the page.
        let mut line = row().key(key.clone()).pl(space::s3).child(theme::content(
            text(name)
                .key(format!("{key}-name"))
                .truncate()
                .shrink()
                .font(type_::HEADER)
                .color(t.text),
            dark,
        ));
        if !started.is_empty() {
            line = line.child(theme::content(
                text(format!(" · started {}", ago(started, this_minute())))
                    .key(format!("{key}-started"))
                    .font(type_::BODY)
                    .color(t.text),
                dark,
            ));
        }
        line
    };
    let titled = |key: String, name: &str, started: &str, table: El| {
        if name.is_empty() {
            return table;
        }
        col()
            .gap(space::within)
            .child(heading(key, name, started))
            .child(table)
    };

    let table = titled(
        "status-heading".into(),
        &status.heading,
        &status.started,
        with_facts(
            "status-facts",
            &status.facts,
            table_of("status-table".into(), "status-row-", &status.rows),
        ),
    );
    let mut graphs = graphs.into_iter();
    let groups = status.groups.iter().enumerate().fold(
        col().key("status-groups").gap(space::within),
        |groups, (g, group)| {
            let graph = graphs.next();
            let key = format!("status-group-{g}-heading");
            let name = section(key, &group.tab, &local.open, |r| &mut r.status.open, dark);
            let mut named = col()
                .key(format!("status-group-{g}"))
                .gap(space::within)
                .child(name);
            if !local.open.contains(&group.tab) {
                return groups.child(named);
            }
            if group.held {
                named = named.child(theme::empty(
                    NO_TABLE,
                    &format!("status-group-{g}-held"),
                    dark,
                ));
            }
            groups.child(
                named
                    .child(titled(
                        format!("status-heading-{g}"),
                        &group.heading,
                        &group.started,
                        with_facts(
                            &format!("status-facts-{g}"),
                            &group.facts,
                            table_of(
                                format!("status-table-{g}"),
                                &format!("status-row-{g}-"),
                                &group.rows,
                            ),
                        ),
                    ))
                    // deck.css `.run-status`: a hairline under each tab's table, its graph below that.
                    .child(
                        theme::rule(theme::Rule::Group, dark).key(format!("status-group-{g}-rule")),
                    )
                    .children(graph),
            )
        },
    );

    if !status.held
        && status.tickets.is_empty()
        && status.rows.is_empty()
        && status.groups.is_empty()
    {
        // Blank, as the HTML deck (rune-panes A2).
        return col().key("status");
    }
    // The Overview has its sections alone: an empty selector over them would still take its gap.
    if !status.groups.is_empty() {
        return col().key("status").child(groups);
    }
    // The page's order: the selector, the held sentence, then the table.
    let mut pane = col().key("status").gap(space::between).child(selector);
    if status.held {
        pane = pane.child(theme::empty(NO_TABLE, "status-held", dark));
    }
    pane.child(table)
}
