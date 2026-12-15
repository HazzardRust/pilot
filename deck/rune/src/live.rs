//! The window following the deck (spec 4, 6a, 10): one thread reads the daemon's `GET /events`
//! and, on every `changed` and every (re)connect, marks the one whole `View` owed; one fetcher
//! reads it, once per burst, so every region moves together from one `seq`. A stream that ends or never opens is said as `Feed::Down` and
//! tried again after `BACKOFF`; nothing polls the view on a timer.

use std::io::BufRead;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, PoisonError, Weak};
use std::time::Duration;

use rune::Waker;

use crate::client::{Client, Query, View};

/// The wait before each reconnect, 250 ms doubling to 2 s, which it then stays at.
pub const BACKOFF: [Duration; 4] = [
    Duration::from_millis(250),
    Duration::from_millis(500),
    Duration::from_millis(1000),
    Duration::from_millis(2000),
];

/// What the reader last learned: a fresh view, or that the daemon cannot be read.
#[derive(Debug)]
pub enum Feed {
    View(View),
    Down,
}

/// The reader's view of what the window is asking for, so a region that changes the query (a chosen
/// ticket) is followed rather than undone by the next `changed`.
type Asked = Arc<Mutex<Query>>;

/// The newest `Feed` the reader left for the window; an older one it replaces is never drawn.
#[derive(Debug, Clone, Default)]
pub struct Inbox(Slotted, Asked, Arc<Dirty>, Arc<Dirty>);

/// Something is owed: one flag and a condvar. However many marks land before a `take`, that take
/// answers them all (archive-speed spec 3, A2): a burst of changes and asks is one fetch in
/// flight and at most one queued, never one per change, and no timer delays a lone one. The same
/// flag is the Retry control's word to a reader waiting out its backoff: try now.
#[derive(Debug, Default)]
pub struct Dirty {
    marked: Mutex<bool>,
    wake: Condvar,
}

impl Dirty {
    /// A change, an ask or a Retry: wakes whoever waits in `take`.
    pub fn mark(&self) {
        *self.marked.lock().unwrap_or_else(PoisonError::into_inner) = true;
        self.wake.notify_all();
    }

    /// Waits out `wait`, or less if marked; `true` once for one or more marks since the last.
    pub fn take(&self, wait: Duration) -> bool {
        let marked = self.marked.lock().unwrap_or_else(PoisonError::into_inner);
        let (mut marked, _) = self
            .wake
            .wait_timeout_while(marked, wait, |marked| !*marked)
            .unwrap_or_else(PoisonError::into_inner);
        std::mem::take(&mut *marked)
    }
}

/// A feed with the query it was read for (a `Down` is for none), so one read for a query the
/// window has since left is never drawn, however late it lands.
type Slotted = Arc<Mutex<Option<(Option<Query>, Feed)>>>;

/// How long the fetcher waits for a mark before it looks whether the window has gone.
const IDLE: Duration = Duration::from_secs(1);

impl Inbox {
    /// The query every later refetch is made for. A feed already left was read for the old one, so
    /// it is dropped: the window never draws a view that is not for what it last asked. The new
    /// query is read at once by the fetcher (the reader is waiting on the stream), not on the
    /// deck's next change; asks made while a read is in flight are one more read, for the last.
    pub fn ask(&self, query: &Query) {
        *self.1.lock().unwrap_or_else(PoisonError::into_inner) = query.clone();
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take();
        self.2.mark();
    }

    /// Reconnects at once: a reader sleeping out its backoff tries now (spec 10 still holds, the
    /// backoff stays for every failure nobody pressed Retry on).
    pub fn retry(&self) {
        self.3.mark();
    }

    /// The newest feed, unless it was read for a query other than the one now asked.
    pub fn take(&self) -> Option<Feed> {
        let (read_for, feed) = self
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take()?;
        let asked = self.1.lock().unwrap_or_else(PoisonError::into_inner);
        read_for
            .is_none_or(|read_for| read_for == *asked)
            .then_some(feed)
    }
}

/// Starts the reader on its own thread. It ends once the window has dropped its `Inbox`; a
/// thread that cannot start leaves the window on the view it opened with, and says so.
pub fn start(client: Client, query: Query, wake: Waker) -> Inbox {
    let inbox = Inbox::default();
    inbox.ask(&query);
    let client = Arc::new(client);
    let viewed = Arc::new(AtomicBool::new(false));
    let fetching = {
        let (client, asked, dirty) = (client.clone(), inbox.1.clone(), inbox.2.clone());
        let (slot, viewed, wake) = (Arc::downgrade(&inbox.0), viewed.clone(), wake.clone());
        std::thread::Builder::new()
            .name("pilot-deck-fetch".into())
            .spawn(move || fetch(&client, &asked, &slot, &dirty, &viewed, &*wake))
    };
    if let Err(err) = fetching {
        eprintln!("pilot-deck: the live fetcher did not start: {err}");
        return inbox;
    }
    let (asked, slot) = (inbox.1.clone(), Arc::downgrade(&inbox.0));
    let (dirty, nudge) = (inbox.2.clone(), inbox.3.clone());
    let spawned = std::thread::Builder::new()
        .name("pilot-deck-live".into())
        .spawn(move || follow(&client, &asked, &slot, (&dirty, &nudge), &viewed, &*wake));
    if let Err(err) = spawned {
        eprintln!("pilot-deck: the live reader did not start: {err}");
    }
    inbox
}

/// The one fetcher: each `take` reads the latest query once, however many changes and asks
/// marked it since the last. Ends once the window has dropped its `Inbox`.
fn fetch(
    client: &Client,
    asked: &Asked,
    slot: &Slot,
    dirty: &Dirty,
    viewed: &AtomicBool,
    wake: &(dyn Fn() + Send + Sync),
) -> Option<()> {
    loop {
        if dirty.take(IDLE) {
            if refetch(client, asked, slot, wake)? {
                viewed.store(true, Ordering::Relaxed);
            }
        } else if slot.strong_count() == 0 {
            return None;
        }
    }
}

type Slot = Weak<Mutex<Option<(Option<Query>, Feed)>>>;

/// Leaves `feed` for the window and wakes it; `None` once the window has gone.
fn put(
    slot: &Slot,
    asked: &Asked,
    read_for: Option<Query>,
    feed: Feed,
    wake: &(dyn Fn() + Send + Sync),
) -> Option<()> {
    let slot = slot.upgrade()?;
    let mut held = slot.lock().unwrap_or_else(PoisonError::into_inner);
    // A read for a query since left must not replace the feed for the one asked now.
    let current = read_for
        .as_ref()
        .is_none_or(|q| *q == *asked.lock().unwrap_or_else(PoisonError::into_inner));
    if current {
        *held = Some((read_for, feed));
        drop(held);
        wake();
    }
    Some(())
}

/// One whole view, or `Down` when it cannot be read; `Some(true)` when the view came.
fn refetch(
    client: &Client,
    asked: &Asked,
    slot: &Slot,
    wake: &(dyn Fn() + Send + Sync),
) -> Option<bool> {
    let query = asked.lock().unwrap_or_else(PoisonError::into_inner).clone();
    match client.view(&query) {
        Ok(view) => {
            let archive = view.regions.get("archive").and_then(archive_build);
            let delivered = put(slot, asked, Some(query), Feed::View(view), wake);
            // The speed row's view: stamped on this reader's thread, never the UI's (rune-polish spec 3).
            if let (Some(()), Some(dir)) = (delivered, client.store_dir()) {
                crate::speed::viewed(dir);
                if let Some((build_ms, bytes)) = archive {
                    crate::speed::archive_built(dir, build_ms, bytes);
                }
            }
            delivered.map(|()| true)
        }
        Err(err) => {
            eprintln!("pilot-deck: {err}");
            put(slot, asked, None, Feed::Down, wake).map(|()| false)
        }
    }
}

/// An archive region that carries its `buildMs` (the list was built, not `{}`): that time and the
/// region's size in bytes.
fn archive_build(region: &serde_json::Value) -> Option<(u64, u64)> {
    let build_ms = region.get("buildMs")?.as_u64()?;
    Some((build_ms, region.to_string().len() as u64))
}

/// The stream reader: marks `dirty` on connect and per `changed`, and never fetches itself, so a
/// burst buffered in the stream is read off at once and costs the fetcher one read, not one each.
fn follow(
    client: &Client,
    asked: &Asked,
    slot: &Slot,
    lanes: (&Dirty, &Dirty),
    viewed: &AtomicBool,
    wake: &(dyn Fn() + Send + Sync),
) -> Option<()> {
    let (dirty, nudge) = lanes;
    let mut failures = 0;
    loop {
        if let Ok(events) = client.events() {
            // Connected: what changed while the stream was away is read now, then once per burst.
            dirty.mark();
            for line in events.lines() {
                match line {
                    Ok(line) if line.trim_end() == "event: changed" => {
                        slot.upgrade()?;
                        dirty.mark();
                    }
                    Ok(_) => {}
                    Err(_) => break,
                }
            }
        }
        // A view read since the last connect means the daemon answered: back to the shortest wait.
        if viewed.swap(false, Ordering::Relaxed) {
            failures = 0;
        }
        // The stream ended or never opened: the daemon is gone until a reconnect says otherwise.
        put(slot, asked, None, Feed::Down, wake)?;
        if nudge.take(BACKOFF[failures]) {
            // Retry was pressed: try again from the shortest wait.
            failures = 0;
        } else {
            failures = (failures + 1).min(BACKOFF.len() - 1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(id: &str) -> Query {
        Query {
            ticket: Some(id.into()),
            ..Query::default()
        }
    }

    #[test]
    fn a_retry_ends_the_wait_it_finds_the_reader_in() {
        let nudge = Arc::new(Dirty::default());
        let ringer = nudge.clone();
        let start = std::time::Instant::now();
        let ringing = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            ringer.mark();
        });

        assert!(nudge.take(Duration::from_secs(30)), "rung, not timed out");
        assert!(start.elapsed() < Duration::from_secs(5));
        ringing.join().unwrap();
        assert!(
            !nudge.take(Duration::from_millis(10)),
            "a ring answers one wait"
        );
    }

    #[test]
    fn asking_drops_a_feed_read_for_the_old_query() {
        let inbox = Inbox::default();
        *inbox.0.lock().unwrap() = Some((None, Feed::Down));

        inbox.ask(&asked("itm_g"));

        assert!(inbox.take().is_none());
        assert_eq!(
            inbox.1.lock().unwrap().ticket.as_deref(),
            Some("itm_g"),
            "later refetches are for the new query"
        );
    }

    #[test]
    fn a_late_view_read_for_the_query_left_draws_nothing() {
        let inbox = Inbox::default();
        let (old, new) = (asked("itm_old"), asked("itm_new"));
        inbox.ask(&old);
        inbox.ask(&new);
        let slot = Arc::downgrade(&inbox.0);

        // The refetch that was in flight for `old` lands after the move to `new`.
        put(
            &slot,
            &inbox.1,
            Some(old),
            Feed::View(View::default()),
            &|| {},
        )
        .unwrap();
        assert!(inbox.take().is_none(), "a stale view is not drawn");

        put(
            &slot,
            &inbox.1,
            Some(new),
            Feed::View(View::default()),
            &|| {},
        )
        .unwrap();
        assert!(matches!(inbox.take(), Some(Feed::View(_))));
    }

    #[test]
    fn a_stale_read_landing_after_the_current_one_does_not_replace_it() {
        let inbox = Inbox::default();
        let (old, new) = (asked("itm_old"), asked("itm_new"));
        inbox.ask(&old);
        inbox.ask(&new);
        let slot = Arc::downgrade(&inbox.0);

        put(
            &slot,
            &inbox.1,
            Some(new),
            Feed::View(View::default()),
            &|| {},
        )
        .unwrap();
        put(
            &slot,
            &inbox.1,
            Some(old),
            Feed::View(View::default()),
            &|| {},
        )
        .unwrap();

        assert!(
            matches!(inbox.take(), Some(Feed::View(_))),
            "the current view survives"
        );
    }
}
