//! `pilot-deck`: opens the deck's window. `--open <route>` picks its first screen (`app::Start`);
//! Rune's own flags pick its mode (`--theme light|dark`) and render it headless (`--snap <png>`,
//! `--tree`). It has no console window: what it says on standard error goes where `log` sends it.

#![windows_subsystem = "windows"]

use pilot_deck::app::{self, Start, State};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let start = Start::from_args(args.clone());
    #[cfg(windows)]
    pilot_deck::log::keep_stderr(start.as_ref().is_ok_and(|start| {
        // Any other flag of Rune's renders headless, prints and exits, or is a mistake to report.
        match start.rune_args(args.clone()).as_slice() {
            [] => true,
            [flag, mode] => flag == "--theme" && (mode == "light" || mode == "dark"),
            _ => false,
        }
    }));
    let start = start.unwrap_or_else(|err| {
        eprintln!("pilot-deck: {err}");
        std::process::exit(2);
    });
    let rune = start.rune_args(args);
    // Clips a window that is no longer running left behind (deck-media S7), off the first frame's way.
    std::thread::spawn(pilot_deck::regions::media::sweep_clips);
    // The deck's mark on the taskbar and in Alt+Tab (A1); without it the window still opens.
    if let Err(err) = rune::set_app_icon(app::ICON) {
        eprintln!("pilot-deck: no icon: {err}");
    }
    app::app().args(rune).init(move || State::load(start)).run();
}
