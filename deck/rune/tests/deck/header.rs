//! rune-deck-ui S16: the header. The usage figures band as the page's do, a tab press asks the deck
//! for that tab's view, and a refused add deck says why and keeps the typed path. The presses run
//! against a scratch daemon, never 4321.

use crate::support;

use pilot_deck::act::Acted;
use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::regions::tabs;
use pilot_deck::regions::usage::{self, Band};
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

#[test]
fn the_bands_are_the_pages() {
    assert_eq!(usage::band(0.0), Band::Fine);
    assert_eq!(usage::band(79.0), Band::Fine);
    assert_eq!(usage::band(80.0), Band::Warm);
    assert_eq!(usage::band(89.0), Band::Warm);
    assert_eq!(usage::band(90.0), Band::High);
    assert_eq!(usage::band(95.0), Band::Critical);
    assert_eq!(usage::band(100.0), Band::Critical);
}

/// ctx's bands are the status line's three (ADR 0264): its bold red is the page's `usage-high`.
#[test]
fn the_ctx_bands_are_the_lines() {
    assert_eq!(usage::ctx_band("fine"), Some(Band::Fine));
    assert_eq!(usage::ctx_band("warm"), Some(Band::Warm));
    assert_eq!(usage::ctx_band("critical"), Some(Band::High));
    assert_eq!(usage::ctx_band("high"), None);
}

#[test]
fn the_figures_are_the_views_and_a_missing_one_is_unknown() {
    let rt = frame(State {
        view: view_with(&[(
            "usage",
            json!({ "ctx": "173k", "ctxBand": "fine", "weekly": 91, "resets": "in 2 hrs" }),
        )]),
        ..State::default()
    });

    let shown = texts(&rt);
    for want in [
        "pilot ctx",
        "173k",
        "session",
        "unknown",
        "resets in 2 hrs",
        "weekly",
        "91%",
    ] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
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
            ("usage", json!({ "session": 2, "weekly": 93 })),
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
        { "code": "D1", "name": "one", "repo": "C:/elsewhere/one", "count": 1 },
        { "code": "D2", "name": "two", "repo": repo, "count": 2, "ended": true },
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
    let shown = texts(&rt);
    assert!(
        !shown.iter().any(|t| t == "D1"),
        "the recorded tabs are gone, the scratch deck's view is drawn: {shown:?}"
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

/// The strip's tabs as the daemon's view names them: long names among short ones.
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
