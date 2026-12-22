//! One file per region (L5): each parses its part of the view, draws it, and owns a `Local` for
//! its own view state, so a region slice edits its own file and nothing of `app.rs`.

pub mod agents;
pub mod archive;
pub mod archive_detail;
pub mod chat;
pub mod graph;
pub mod handoff_rate;
pub mod history;
pub mod media;
pub mod notifications;
pub mod queue;
pub mod reply;
pub mod reports;
pub mod status;
pub mod strip;
pub mod tabs;
pub mod thread;
pub mod tickets;
pub mod usage;
pub mod viewer;

/// Every region's own view state, one field each.
#[derive(Debug, Default)]
pub struct Locals {
    pub agents: agents::Local,
    pub archive: archive::Local,
    pub chat: chat::Local,
    pub graph: graph::Local,
    pub history: history::Local,
    /// The pictures drawn under messages, by media id, kept across view refetches (deck-media A10).
    pub media: media::MediaCache,
    pub notifications: notifications::Local,
    pub queue: queue::Local,
    pub reply: reply::Local,
    /// The boxes of the threads not open (spec 14).
    pub drafts: reply::Drafts,
    pub reports: reports::Local,
    pub status: status::Local,
    pub strip: strip::Local,
    pub tabs: tabs::Local,
    pub tickets: tickets::Local,
    pub usage: usage::Local,
    /// The file in front of the window (deck-media S17), none when closed; `viewer::open` and `close` set it.
    pub viewer: Option<media::Descriptor>,
}
