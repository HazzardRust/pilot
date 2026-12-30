//! rune-deck-ui S16: the header. The usage line is drawn as the view's segments say, a tab press asks the deck
//! for that tab's view, and a refused add deck says why and keeps the typed path. The presses run
//! against a scratch daemon, never 4321.

use crate::support;

use pilot_deck::act::Acted;
use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::regions::tabs;
use rune::{Env, Runtime, TextEdit};
use serde_json::{Value, json};

fn view_with(regions: &[(&str, Value)]) -> View {
    View {
        screen: "home".into(),
        seq: 99,
        regions: regions
            .iter()
            .map(|(name, region)| (name.to_string(), region.clone()))
            .collect(),
    }
}

fn frame(state: State) -> Runtime<State> {
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter(|element| !element.exiting)
        .filter_map(|element| element.text)
        .collect()
}

fn press(rt: &mut Runtime<State>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("{key} is drawn"));
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
}

const HOUR_MS: i64 = 60 * 60 * 1000;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("after 1970")
        .as_millis() as i64
}

/// One segment as `usageLine` answers it (`hooks/lib/usage-line.js`).
fn segment(key: &str, pct: &str, band: &str, detail: Option<&str>, until: Option<i64>) -> Value {
    json!({ "key": key, "pct": pct, "band": band, "detail": detail, "until": until })
}

fn unknown(key: &str) -> Value {
    json!({ "key": key, "pct": null, "band": null, "detail": null, "until": null })
}

/// The readings of the ticket's line, as `deck/test/usage.test.mjs` pins them.
fn the_tickets() -> [Value; 3] {
    let left = |hours: i64| Some(now_ms() + hours * HOUR_MS);
    [
        segment("ctx", "94%", "warm", Some("245k tok"), left(12)),
        segment("ses", "5%", "fine", Some("4h 13m"), left(4)),
        segment("wk", "13%", "fine", Some("2d 19h"), left(67)),
    ]
}

fn line_view(line: &[Value]) -> View {
    view_with(&[("usage", json!({ "line": line }))])
}

/// The readout alone, in the window, over `line`.
fn readout(line: &[Value], dark: bool) -> Runtime<State> {
    let mut rt = Runtime::new(
        State {
            view: line_view(line),
            ..State::default()
        },
        app::view,
        (1280.0, 800.0),
        Env::new(dark, 1.0),
    );
    rt.frame(0.0);
    rt
}

/// Each text under the element `key`, in order, with the ink it is drawn in.
fn inks(rt: &Runtime<State>, key: &str) -> Vec<(String, rune::Color)> {
    let all = rt.elements();
    let root = all
        .iter()
        .position(|element| element.key.as_deref() == Some(key) && !element.exiting)
        .unwrap_or_else(|| panic!("no {key} drawn"));
    let under = |mut at: usize| loop {
        match all[at].parent {
            Some(parent) if parent == root => return true,
            Some(parent) => at = parent,
            None => return false,
        }
    };
    (0..all.len())
        .filter(|&at| !all[at].exiting && under(at))
        .filter_map(|at| Some((all[at].text.clone()?, all[at].text_color?)))
        .collect()
}

fn line_of(rt: &Runtime<State>) -> String {
    let words: Vec<String> = inks(rt, "usage")
        .into_iter()
        .map(|(said, _)| said)
        .collect();
    words.join(" ")
}

/// The ink `said` is drawn in under the segment `key`.
fn ink_of(rt: &Runtime<State>, key: &str, said: &str) -> rune::Color {
    inks(rt, key)
        .into_iter()
        .find(|(text, _)| text == said)
        .unwrap_or_else(|| panic!("no {said:?} under {key}"))
        .1
}

/// status-line-tabs spec 1: the title bar says the line the terminal and the page say.
#[test]
fn the_tickets_line() {
    let rt = readout(&the_tickets(), true);
    assert_eq!(
        line_of(&rt),
        "ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h"
    );
}

/// status-line-tabs spec 4: what is drawn when a figure is missing, over or out of date.
#[test]
fn every_state_is_drawn() {
    let [ctx, ses, wk] = the_tickets();
    let past = Some(now_ms() - 1);
    for (what, line, want) in [
        (
            "a session with no reading",
            vec![unknown("ctx"), ses.clone(), wk.clone()],
            "ctx unknown - ses 5% 4h 13m - wk 13% 2d 19h",
        ),
        (
            "the overview",
            vec![ses.clone(), wk.clone()],
            "ses 5% 4h 13m - wk 13% 2d 19h",
        ),
        (
            "a missing limit",
            vec![ctx.clone(), unknown("ses"), wk.clone()],
            "ctx 94% 245k tok - ses unknown - wk 13% 2d 19h",
        ),
        (
            "a limit with no reset time",
            vec![segment("ses", "47%", "fine", None, None), wk.clone()],
            "ses 47% - wk 13% 2d 19h",
        ),
        (
            "a segment past its until",
            vec![
                segment("ctx", "94%", "warm", Some("245k tok"), past),
                segment("ses", "5%", "fine", Some("4h 13m"), past),
                wk.clone(),
            ],
            "ctx unknown - ses unknown - wk 13% 2d 19h",
        ),
    ] {
        let rt = readout(&line, true);
        assert_eq!(line_of(&rt), want, "{what}");
        let quiet = pilot_deck::theme::tokens(true).quiet;
        for (said, ink) in inks(&rt, "usage") {
            assert!(said != "unknown" || ink == quiet, "{what}: unknown is grey");
        }
    }
}

/// An older deck's view has no `line`, and a region can be missing: the window stays up.
#[test]
fn a_view_this_build_cannot_read_is_unknown() {
    let older = json!({ "ctx": "173k", "ctxBand": "fine", "session": 2, "weekly": 91 });
    for regions in [vec![("usage", older)], vec![]] {
        let rt = frame(State {
            view: view_with(&regions),
            ..State::default()
        });
        assert_eq!(line_of(&rt), "ses unknown - wk unknown", "{regions:?}");
    }
}

/// ADR 0264's bands as the view names them: ctx past the mark is the plain red, a limit from 95%
/// the red-backed one, and a name this build does not know is grey.
#[test]
fn a_percentage_is_drawn_in_its_band() {
    for dark in [true, false] {
        let k = pilot_deck::theme::tokens(dark);
        let rt = readout(
            &[
                segment("ctx", "115%", "high", Some("300k tok"), None),
                segment("ses", "82%", "warm", None, None),
                segment("wk", "95%", "critical", None, None),
            ],
            dark,
        );
        assert_eq!(ink_of(&rt, "usage-ctx", "115%"), k.usage.high);
        assert_eq!(ink_of(&rt, "usage-ses", "82%"), k.usage.warm);
        assert_eq!(ink_of(&rt, "usage-wk", "95%"), k.usage.critical);
        let backed = |key: &str| {
            let r = rect(&rt, key);
            rt.elements().into_iter().any(|element| {
                element.fill == k.usage.critical_bg
                    && element.rect[0] >= r[0]
                    && element.rect[0] + element.rect[2] <= r[0] + r[2]
            })
        };
        assert!(backed("usage-wk"), "dark {dark}: no red behind 95%");
        assert!(!backed("usage-ctx"), "dark {dark}: red behind 115%");

        let rt = readout(&[segment("ses", "5%", "violet", None, None)], dark);
        assert_eq!(ink_of(&rt, "usage-ses", "5%"), k.quiet, "an unknown band");
    }
}

/// status-line-tabs spec 2: one grey but for the percentages.
#[test]
fn only_percentages_are_coloured() {
    for dark in [true, false] {
        let k = pilot_deck::theme::tokens(dark);
        for (said, ink) in inks(&readout(&the_tickets(), dark), "usage") {
            assert_eq!(
                ink != k.quiet,
                said.ends_with('%'),
                "dark {dark}: {said:?} in {ink:?}"
            );
        }
    }
}

/// The deck stops answering: the last line stays under the banner, and the 30 s poll draws the
/// window again, so a segment whose until has passed since reads unknown.
#[test]
fn a_silent_deck_keeps_the_line_until_it_ends() {
    let [ctx, _, wk] = the_tickets();
    let ends = now_ms() + 1500;
    let ses = segment("ses", "5%", "fine", Some("4h 13m"), Some(ends));
    let mut rt = readout(&[ctx, ses, wk], true);
    let poll = |rt: &mut Runtime<State>, clock: f64| {
        let drawn = rt.update_if(move |s, tx| app::poll(s, clock, tx));
        rt.frame(clock);
        drawn
    };
    rt.update(|s, _| s.down = true);
    poll(&mut rt, 0.0);
    assert_eq!(
        line_of(&rt),
        "ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h"
    );

    while now_ms() <= ends {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    assert!(!poll(&mut rt, 29.0), "drawn again before the 30 s are up");
    assert!(poll(&mut rt, 30.0), "not drawn again at 30 s");
    assert_eq!(
        line_of(&rt),
        "ctx 94% 245k tok - ses unknown - wk 13% 2d 19h"
    );
}

/// Two repositories with one name: the view answers by folder, and each view's own ctx is drawn.
#[test]
fn a_new_view_brings_its_own_ctx() {
    let [ctx, ses, wk] = the_tickets();
    let mut rt = readout(&[ctx, ses.clone(), wk.clone()], true);
    let other = segment("ctx", "35%", "fine", Some("91k tok"), None);
    rt.update(move |s, _| s.view = line_view(&[other, ses, wk]));
    rt.frame(1.0);
    assert_eq!(
        line_of(&rt),
        "ctx 35% 91k tok - ses 5% 4h 13m - wk 13% 2d 19h"
    );
}

/// At 800 wide the longest line is whole, on one line in the title bar, between the wordmark and
/// the window's own buttons.
#[test]
fn it_fits_at_800() {
    let line = [
        segment("ctx", "115%", "high", Some("300k tok"), None),
        segment("ses", "100%", "critical", Some("4h 13m"), None),
        segment("wk", "100%", "critical", Some("6d 23h"), None),
    ];
    let mut rt = app::app().headless_runtime((800.0, 600.0), Env::new(true, 1.0));
    rt.update(move |s, _| s.view = line_view(&line));
    rt.frame(0.0);
    rt.frame(1.0);

    let (brand, usage) = (rect(&rt, "brand"), rect(&rt, "usage"));
    let buttons = 800.0 - rt.chrome_insets().trailing;
    if cfg!(target_os = "windows") {
        assert!(buttons < 800.0, "no window buttons to stay clear of");
    }
    assert!(brand[0] + brand[2] <= usage[0], "over the wordmark");
    let right = |r: [f32; 4]| r[0] + r[2];
    assert!(right(usage) <= buttons, "{usage:?} under the buttons");
    let mut end = usage[0];
    for key in ["usage-ctx", "usage-ses", "usage-wk"] {
        let r = rect(&rt, key);
        assert!(r[0] >= end, "{key} overlaps the segment before it");
        end = right(r);
    }
    assert!(end <= right(usage) + 0.5, "the last segment runs out");
    // One line: no text is taller than the wordmark's row of the bar, and none is cut.
    let one = rect(&rt, "usage-ses")[3];
    assert!(
        one < 2.0 * pilot_deck::theme::type_::BODY.line_height,
        "wrapped: {one} high"
    );
    for element in rt.elements() {
        if element
            .key
            .as_deref()
            .is_some_and(|k| k.starts_with("usage"))
        {
            assert_eq!(element.visible, element.rect, "cut: {:?}", element.key);
        }
    }
}

fn rect(rt: &Runtime<State>, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key) && !element.exiting)
        .map(|element| element.rect)
        .unwrap_or_else(|| panic!("no {key} drawn"))
}

/// The walkthrough of 2026-11-21: the header sits at the page's top inset (deck.css `--top`,
/// 40 px) under the title bar's rule; the user, 2026-11-21: the readout moves "in the black area at
/// the top that is blank, along side a little brand of PILOT DECK", so the tabs lead the header.
#[test]
fn the_header_starts_at_the_pages_top_inset() {
    use pilot_deck::theme::size;
    let rt = frame(State {
        view: view_with(&[
            ("usage", json!({ "line": the_tickets() })),
            ("tabs", two_decks("C:/elsewhere/two")),
        ]),
        ..State::default()
    });
    let rule = size::titlebar + 1.0;
    let tabs = rect(&rt, "tabs");
    assert!(
        (tabs[1] - rule - 40.0).abs() < 0.5,
        "the tabs start {} under the rule, not 40",
        tabs[1] - rule
    );
    for key in ["usage", "brand"] {
        let r = rect(&rt, key);
        assert!(
            r[1] >= 0.0 && r[1] + r[3] <= size::titlebar,
            "{key} is not inside the title bar: {r:?}"
        );
    }
    assert!(texts(&rt).iter().any(|t| t == "PILOT DECK"), "the wordmark");
    let brand = rect(&rt, "brand");
    assert!(
        brand[0] + brand[2] <= rect(&rt, "usage")[0],
        "the wordmark leads the readout"
    );
}

fn two_decks(repo: &str) -> Value {
    json!({ "tabs": [
        { "code": "Overview", "name": "Overview", "count": 0, "selected": true },
        { "code": "one", "name": "one", "repo": "C:/elsewhere/one", "count": 1 },
        { "code": "two", "name": "two", "repo": repo, "count": 2, "ended": true },
    ] })
}

/// rune-polish S8: the tabs read as VS Code's, drawn in both themes.
fn tabs_in(dark: bool) -> Runtime<State> {
    let mut rt = Runtime::new(
        State {
            view: view_with(&[("tabs", two_decks("C:/elsewhere/two"))]),
            ..State::default()
        },
        app::view,
        (1280.0, 800.0),
        Env::new(dark, 1.0),
    );
    rt.frame(0.0);
    rt
}

fn fill(rt: &Runtime<State>, key: &str) -> rune::Color {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key) && !element.exiting)
        .map(|element| element.fill)
        .unwrap_or_else(|| panic!("no {key} drawn"))
}

/// Spec 9: the selected tab is the page under it, risen from a band of its own colour.
#[test]
fn the_selected_tab_is_the_page() {
    for dark in [true, false] {
        let rt = tabs_in(dark);
        let (page, band) = (rune::tok::theme(dark).bg, fill(&rt, "tabs"));
        assert_eq!(fill(&rt, "tab-0"), page, "dark {dark}: the selected tab");
        // Lighter than the page in dark, darker in light, as VS Code's band is.
        let light = |c: rune::Color| c.r + c.g + c.b;
        assert_eq!(
            light(band) > light(page),
            dark,
            "dark {dark}: the band {band:?} against the page {page:?}"
        );
        assert_eq!(
            band,
            pilot_deck::theme::roles(dark).tab_band,
            "dark {dark}: the band"
        );
    }
}

/// Spec 9: the selected tab is marked by its fill alone. A stroke is not in the element tree, so
/// the strip's source is read: it draws no border on a tab.
#[test]
fn no_underline() {
    let source = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/regions/tabs.rs"),
    )
    .expect("tabs.rs");
    for stroke in [".border(", ".border_sides("] {
        assert!(!source.contains(stroke), "tabs.rs draws {stroke}");
    }
}

/// Spec 9, QA-L2: the selected tab runs on into the body: no gap and no rule under the band.
#[test]
fn the_selected_tab_joins_the_body() {
    let rt = tabs_in(true);
    let (tab, header) = (rect(&rt, "tab-0"), rect(&rt, "tabs-header"));
    assert!(
        (tab[1] + tab[3] - (header[1] + header[3])).abs() < 0.5,
        "the header {header:?} runs on under the selected tab {tab:?}"
    );
}

/// Spec 9: the other tabs sit on the band with no fill of their own.
#[test]
fn unselected_tabs_blend() {
    for dark in [true, false] {
        let rt = tabs_in(dark);
        for key in ["tab-1", "tab-2"] {
            assert_eq!(fill(&rt, key).a, 0.0, "dark {dark}: {key} is filled");
        }
    }
}

#[test]
fn a_tab_press_selects_its_deck() {
    let deck = support::Scratch::start();
    let repo = deck.dir.join("two").to_string_lossy().into_owned();
    let mut rt = support::live_window(&deck);
    rt.update(|s, _| s.view = view_with(&[("tabs", two_decks(&repo))]));
    rt.frame(0.0);
    let recorded = |rt: &Runtime<State>| texts(rt).iter().any(|t| t == "ONE");
    assert!(
        recorded(&rt),
        "the recorded tabs are drawn before the press"
    );

    press(&mut rt, "tab-2");

    assert_eq!(
        rt.state.query.run.as_deref(),
        Some(repo.as_str()),
        "the press set the query"
    );
    support::frame_until(&mut rt, "the live read for the deck", |rt| {
        rt.state.view.seq != 99
    });
    rt.frame(0.0);
    assert!(
        !recorded(&rt),
        "the recorded tabs are gone, the scratch deck's view is drawn: {:?}",
        texts(&rt)
    );
}

#[test]
fn the_overview_press_names_an_empty_run_so_the_deck_does_not_land_on_a_tab() {
    let mut rt = frame(State {
        view: view_with(&[("tabs", two_decks("C:/elsewhere/two"))]),
        query: pilot_deck::client::Query {
            run: Some("C:/elsewhere/one".into()),
            ..Default::default()
        },
        ..State::default()
    });

    press(&mut rt, "tab-0");

    // `?screen=home` alone lands on the one live deck; the page's `/?run=` is the overview.
    assert_eq!(rt.state.query.run.as_deref(), Some(""));
}

#[test]
fn a_refused_add_deck_says_why_and_keeps_the_path() {
    let mut local = tabs::Local {
        adding: Some(TextEdit::new("C:/no/such/dir")),
        ..tabs::Local::default()
    };

    local.acted(Acted::Refused {
        reason: "no directory at C:/no/such/dir".into(),
    });

    assert_eq!(
        local.refused.as_deref(),
        Some("no directory at C:/no/such/dir")
    );
    let typed = local.adding.as_ref().map(|edit| edit.text.as_str());
    assert_eq!(typed, Some("C:/no/such/dir"), "the typed path stays");
}

#[test]
fn the_daemons_refusal_of_a_typed_path_reaches_the_box() {
    let deck = support::Scratch::start();
    let missing = deck.dir.join("no such dir").to_string_lossy().into_owned();
    let mut state = State::default();
    state.pending.deck = Some(std::sync::Arc::new(support::client_for(&deck)));
    state.regions.tabs.adding = Some(TextEdit::new(format!("  {missing}  ")));

    tabs::add(&mut state);
    assert!(state.pending.is_sent("add-deck-add"), "Add is out");
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while state.pending.is_sent("add-deck-add") {
        assert!(
            std::time::Instant::now() < deadline,
            "the add never answered"
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
        for (key, acted) in state.pending.settle() {
            tabs::answered(&mut state, &key, &acted);
        }
    }

    let local = &state.regions.tabs;
    let reason = local.refused.as_deref().expect("the deck's reason is kept");
    assert!(
        !reason.is_empty() && !reason.contains("refused="),
        "{reason:?}"
    );
    let typed = local.adding.as_ref().map(|edit| edit.text.trim());
    assert_eq!(typed, Some(missing.as_str()), "the typed path stays");
    assert_eq!(state.query.run, None, "no deck is selected");
}

/// The strip's tabs, long names among short ones, as a deck from before the names sends them: its
/// `code` is still a number, which today's window never draws.
fn crowded() -> Value {
    json!({ "tabs": [
        { "code": "Overview", "name": "Overview", "count": 0, "selected": true },
        { "code": "D1", "name": "one", "repo": "C:/elsewhere/one", "count": 1 },
        // Longer than a whole line of the strip at 800 px, so even wrapped onto a line of its own it is cut.
        { "code": "D2", "name": "A second deck whose name is far too long for any single line of the tab strip at a window eight hundred pixels wide", "repo": "C:/elsewhere/two", "count": 2 },
        { "code": "D3", "name": "Fundamentalist", "repo": "C:/elsewhere/three", "count": 3, "ended": true },
        { "code": "D4", "name": "Extensibility of the whole deck", "repo": "C:/elsewhere/four", "count": 4 },
    ] })
}

fn crowded_at(width: f32) -> Runtime<State> {
    let state = State {
        view: view_with(&[("tabs", crowded())]),
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (width, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

#[test]
fn no_tab_covers_the_next() {
    for width in [1280.0, 800.0] {
        let rt = crowded_at(width);
        let keys = ["tab-0", "tab-1", "tab-2", "tab-3", "tab-4", "tab-add"];
        // A tab may wrap to the strip's next line, so two tabs overlap only if both axes do.
        let apart = |a: [f32; 4], b: [f32; 4]| {
            a[0] + a[2] <= b[0] + 0.5
                || b[0] + b[2] <= a[0] + 0.5
                || a[1] + a[3] <= b[1] + 0.5
                || b[1] + b[3] <= a[1] + 0.5
        };
        for (i, one) in keys.iter().enumerate() {
            for other in &keys[i + 1..] {
                let (a, b) = (rect(&rt, one), rect(&rt, other));
                assert!(apart(a, b), "{one} covers {other} at {width}: {a:?} {b:?}");
            }
        }
        // QA at 800 px, 2026-11-30: the tab's own box fit, but its name ran on over the next tab.
        let strip = rect(&rt, "tabs");
        for i in 1..5 {
            let (tab, name) = (
                rect(&rt, &format!("tab-{i}")),
                rect(&rt, &format!("tab-{i}-name")),
            );
            assert!(
                name[0] + name[2] <= tab[0] + tab[2] + 0.5,
                "tab-{i}'s name runs past its tab at {width}: {name:?} {tab:?}"
            );
            assert!(
                tab[0] + tab[2] <= strip[0] + strip[2] + 0.5,
                "tab-{i} runs past the strip at {width}: {tab:?} {strip:?}"
            );
        }
    }
}

#[test]
fn a_tab_draws_its_name_and_never_its_code() {
    let shown = texts(&crowded_at(1280.0));
    assert!(shown.iter().any(|t| t == "FUNDAMENTALIST"), "{shown:?}");
    for code in ["D1", "D2", "D3", "D4"] {
        assert!(
            !shown.iter().any(|t| t == code),
            "{code} is drawn: {shown:?}"
        );
    }
}

#[test]
fn a_short_tab_name_takes_only_its_own_room() {
    let tabs = json!({ "tabs": [{ "code": "ill", "name": "ill", "repo": "C:/elsewhere/ill", "count": 1 }] });
    let state = State {
        view: view_with(&[("tabs", tabs)]),
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let name = rect(&rt, "tab-0-name");
    let own = rune::text::lend(&mut rune::text::TextSystem::default(), || {
        rune::text::measure("ILL", &[], pilot_deck::theme::type_::BODY.mono(), None).0
    });
    assert!((name[2] - own).abs() < 0.5, "{name:?} for {own} of letters");
}

#[test]
fn a_cut_tab_name_is_shorter_than_its_text_and_a_whole_one_is_not() {
    let whole = crowded_at(4000.0);
    let narrow = crowded_at(800.0);
    let (long_whole, long_cut) = (rect(&whole, "tab-2-name"), rect(&narrow, "tab-2-name"));
    assert!(
        long_cut[2] < long_whole[2] - 1.0,
        "the long name is cut at 800 px: {long_cut:?} against its whole {long_whole:?}"
    );
    let (overview_whole, overview_cut) = (rect(&whole, "tab-0"), rect(&narrow, "tab-0"));
    assert!(
        (overview_cut[2] - overview_whole[2]).abs() < 0.5,
        "the overview has no name to cut, so it keeps its width: {overview_cut:?} {overview_whole:?}"
    );
    let (short_whole, short_cut) = (rect(&whole, "tab-1-name"), rect(&narrow, "tab-1-name"));
    assert!(
        (short_cut[2] - short_whole[2]).abs() < 0.5,
        "a short name keeps its room: {short_cut:?} {short_whole:?}"
    );
}
