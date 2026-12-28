//! The Rune deck (ADR 0206): a native window over the daemon's `GET /api/view`, an HTTP client of
//! loopback and never a reader of the store (L1).

pub mod act;
pub mod act_deck;
pub mod app;
pub mod client;
pub mod download;
pub mod held;
pub mod layout;
pub mod live;
#[cfg(windows)]
pub mod log;
pub mod prefs;
pub mod preview;
pub mod regions;
pub mod speed;
pub mod table;
pub mod theme;
pub mod thread_table;
