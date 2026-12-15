//! The speed log (rune-polish spec 3, L2, A5): every press in the window leaves one row in the store
//! dir's `rune-speed.jsonl` saying how long its POST, the view after it and a `GET /api/health` probe
//! took, and how big the store was. Rune writes it because only Rune sees a press and the view it
//! caused. A row names the post's route and nothing of its body, id or title.
//!
//! The clock runs across threads: `pressed` on the UI thread, `answered` on the post's thread, `viewed`
//! on the live reader's, the probe and the 10 s expiry on threads of their own. A row is written once
//! its answer, its view (or the expiry) and its probe are all in, by whichever of those threads lands
//! last, so the UI thread never writes.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::client::Client;

/// The log's name in the store dir, and the name it is moved to once it reaches `BOUND`.
pub const LOG: &str = "rune-speed.jsonl";
pub const ROTATED: &str = "rune-speed.1.jsonl";
/// Past this size the log is moved aside before the next append (A5).
pub const BOUND: u64 = 1024 * 1024;
/// How long after its answer a press waits for a view before its row is written without one.
pub const VIEW_WAIT: Duration = Duration::from_secs(10);
/// Presses held at most: one whose answer never comes is dropped rather than held for ever.
const HELD: usize = 64;

/// One press, as one JSON line.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub at: String,
    pub action: String,
    pub post_ms: u64,
    /// From the press to a view its deck's live reader delivered: each view stamps the oldest press on
    /// that deck still waiting on one, answered or not, so it times the next view, not necessarily the
    /// one the press caused. None when no view came within `VIEW_WAIT` of the answer.
    pub view_ms: Option<u64>,
    pub health_ms: Option<u64>,
    pub store_bytes: Option<u64>,
    pub store_items: Option<u64>,
}

/// Which press an answer or a probe belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PressId(u64);

/// What the health probe learned: how long it took and the store's size, each none when it failed.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Health {
    ms: Option<u64>,
    bytes: Option<u64>,
    items: Option<u64>,
}

#[derive(Debug)]
struct Press {
    id: PressId,
    at: String,
    action: String,
    start: Instant,
    dir: Option<PathBuf>,
    answered: Option<Instant>,
    view_ms: Option<u64>,
    expired: bool,
    health: Option<Health>,
}

impl Press {
    fn ready(&self) -> bool {
        self.answered.is_some() && (self.view_ms.is_some() || self.expired) && self.health.is_some()
    }
}

/// The presses not yet written, oldest first.
#[derive(Debug, Default)]
struct Clock {
    next: u64,
    presses: Vec<Press>,
}

fn ms(from: Instant, to: Instant) -> u64 {
    u64::try_from(to.saturating_duration_since(from).as_millis()).unwrap_or(u64::MAX)
}

impl Clock {
    fn pressed(&mut self, action: &str, at: String, now: Instant) -> PressId {
        self.next += 1;
        let id = PressId(self.next);
        if self.presses.len() >= HELD {
            self.presses.remove(0);
        }
        self.presses.push(Press {
            id,
            at,
            action: action.to_string(),
            start: now,
            dir: None,
            answered: None,
            view_ms: None,
            expired: false,
            health: None,
        });
        id
    }

    fn press(&mut self, id: PressId) -> Option<&mut Press> {
        self.presses.iter_mut().find(|press| press.id == id)
    }

    fn located(&mut self, id: PressId, dir: PathBuf) {
        if let Some(press) = self.press(id) {
            press.dir = Some(dir);
        }
    }

    fn answered(&mut self, id: PressId, now: Instant) {
        if let Some(press) = self.press(id) {
            press.answered.get_or_insert(now);
        }
    }

    fn probed(&mut self, id: PressId, health: Health) {
        if let Some(press) = self.press(id) {
            press.health = Some(health);
        }
    }

    /// The oldest press on the deck whose store dir is `dir` still waiting on a view takes this one; a
    /// press on another deck (another window, another scratch deck) never does.
    fn viewed(&mut self, dir: &Path, now: Instant) {
        if let Some(press) = self.presses.iter_mut().find(|press| {
            press.view_ms.is_none() && !press.expired && press.dir.as_deref() == Some(dir)
        }) {
            press.view_ms = Some(ms(press.start, now));
        }
    }

    /// Marks the press as done waiting on a view, and on a probe still out: its row goes without them,
    /// so no press outlives its expiry.
    fn expire(&mut self, id: PressId) {
        if let Some(press) = self.press(id) {
            press.expired = true;
            press.health.get_or_insert_default();
        }
    }

    /// The rows now complete, each with the dir it goes to, taken off the clock. A press with no dir
    /// (its deck could not be found) is dropped: there is no store to write beside.
    fn due(&mut self) -> Vec<(PathBuf, Row)> {
        let (ready, waiting): (Vec<Press>, Vec<Press>) = std::mem::take(&mut self.presses)
            .into_iter()
            .partition(Press::ready);
        self.presses = waiting;
        ready
            .into_iter()
            .filter_map(|press| {
                let health = press.health.unwrap_or_default();
                Some((
                    press.dir?,
                    Row {
                        at: press.at,
                        action: press.action,
                        post_ms: ms(press.start, press.answered?),
                        view_ms: press.view_ms,
                        health_ms: health.ms,
                        store_bytes: health.bytes,
                        store_items: health.items,
                    },
                ))
            })
            .collect()
    }
}

static CLOCK: Mutex<Clock> = Mutex::new(Clock {
    next: 0,
    presses: Vec::new(),
});
/// One append at a time, so two threads' rows never interleave or race the rotation.
static WRITING: Mutex<()> = Mutex::new(());

fn clock() -> std::sync::MutexGuard<'static, Clock> {
    CLOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Writes what has come due, outside the clock's lock. Never on the UI thread: only the post, the
/// probe, the live reader and the expiry call it.
fn flush() {
    let due = clock().due();
    for (dir, row) in due {
        if let Err(err) = write_row(&dir, &row) {
            eprintln!("pilot-deck: the speed row was not written: {err}");
        }
    }
}

/// A press at the post: `action` is the route posted (`/reply`), never its body. Cheap: the UI thread
/// calls it, and the probe is started by `probe` from the post's own thread.
pub fn pressed(action: &str) -> PressId {
    clock().pressed(action, now_iso(), Instant::now())
}

/// Starts the press's `GET /api/health` probe on a thread of its own, on the deck `client` posts to,
/// and says which store dir the row goes beside. Called from the post's thread, before the post.
pub fn probe(id: PressId, client: Arc<Client>) {
    match client.store_dir() {
        Some(dir) => clock().located(id, dir.to_path_buf()),
        None => return,
    }
    let probing = std::thread::Builder::new()
        .name("pilot-deck-speed".into())
        .spawn(move || {
            let start = Instant::now();
            let health = match health_store(&client) {
                Some(store) => Health {
                    ms: Some(ms(start, Instant::now())),
                    bytes: store.map(|(bytes, _)| bytes),
                    items: store.map(|(_, items)| items),
                },
                None => Health::default(),
            };
            clock().probed(id, health);
            flush();
        });
    if probing.is_err() {
        clock().probed(id, Health::default());
    }
}

/// The store's size as `GET /api/health` reports it: none when the probe fails, `Some(None)` when the
/// deck answered but predates the field, so the probe's time is kept either way it answered. The
/// route is unauthenticated, so no secret is sent.
fn health_store(client: &Client) -> Option<Option<(u64, u64)>> {
    let mut response = client
        .agent
        .get(format!("{}/api/health", client.base))
        .call()
        .ok()?;
    if response.status() != 200 {
        return None;
    }
    let body: serde_json::Value = response.body_mut().read_json().ok()?;
    let store = body.get("store");
    Some(
        store
            .and_then(|store| Some((store.get("bytes")?.as_u64()?, store.get("items")?.as_u64()?))),
    )
}

/// The POST's answer: `post_ms`. The row is written once the next view lands, or `VIEW_WAIT` after
/// this with `viewMs` null.
pub fn answered(id: PressId) {
    clock().answered(id, Instant::now());
    flush();
    let expiry = std::thread::Builder::new()
        .name("pilot-deck-speed".into())
        .spawn(move || {
            std::thread::sleep(VIEW_WAIT);
            clock().expire(id);
            flush();
        });
    if expiry.is_err() {
        clock().expire(id);
        flush();
    }
}

/// A view delivered by the live reader of the deck whose store dir is `dir`: the oldest press on that
/// deck waiting on one takes its time.
pub fn viewed(dir: &Path) {
    clock().viewed(dir, Instant::now());
    flush();
}

/// An archive view's row (archive-speed spec 7): how long the archive region took to build and how big
/// the region came, and nothing of a row's title or id.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRow {
    at: String,
    action: &'static str,
    build_ms: u64,
    view_bytes: u64,
}

/// An archive view landed: appends its row beside the press rows. Called on the live reader's thread,
/// never the UI's; a failed write is named on stderr and costs nothing else.
pub fn archive_built(dir: &Path, build_ms: u64, bytes: u64) {
    let row = ArchiveRow {
        at: now_iso(),
        action: "archive-view",
        build_ms,
        view_bytes: bytes,
    };
    if let Err(err) = write_row(dir, &row) {
        eprintln!("pilot-deck: the speed row was not written: {err}");
    }
}

/// Appends `row` to `dir`'s `rune-speed.jsonl` as one line; a log already `BOUND` or more is first
/// moved to `rune-speed.1.jsonl`, replacing the one before.
pub fn write_row<T: Serialize>(dir: &Path, row: &T) -> io::Result<()> {
    let mut line = serde_json::to_string(row).map_err(io::Error::other)?;
    line.push('\n');
    let _one = WRITING.lock().unwrap_or_else(PoisonError::into_inner);
    let log = dir.join(LOG);
    match fs::metadata(&log) {
        Ok(meta) if meta.len() >= BOUND => fs::rename(&log, dir.join(ROTATED))?,
        Ok(_) => {}
        Err(err) if err.kind() == io::ErrorKind::NotFound => {}
        Err(err) => return Err(err),
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log)?
        .write_all(line.as_bytes())
}

/// Now as `Date.prototype.toISOString` spells it, in UTC.
fn now_iso() -> String {
    iso(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default())
}

fn iso(since: Duration) -> String {
    let secs = since.as_secs();
    let (days, rest) = (secs / 86_400, secs % 86_400);
    // Days to a civil date (Howard Hinnant's `civil_from_days`), for days since 1970-01-01.
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3600,
        rest % 3600 / 60,
        rest % 60,
        since.subsec_millis()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn health() -> Health {
        Health {
            ms: Some(4),
            bytes: Some(900),
            items: Some(3),
        }
    }

    #[test]
    fn a_view_that_never_comes_still_leaves_a_row() {
        let mut clock = Clock::default();
        let t0 = Instant::now();
        let id = clock.pressed("/reply", "2026-12-03T00:00:00.000Z".into(), t0);
        clock.located(id, PathBuf::from("dir"));
        clock.probed(id, health());
        clock.answered(id, t0 + Duration::from_millis(40));
        assert!(
            clock.due().is_empty(),
            "no row while the view may still come"
        );
        clock.expire(id);
        let rows = clock.due();
        assert_eq!(
            rows,
            vec![(
                PathBuf::from("dir"),
                Row {
                    at: "2026-12-03T00:00:00.000Z".into(),
                    action: "/reply".into(),
                    post_ms: 40,
                    view_ms: None,
                    health_ms: Some(4),
                    store_bytes: Some(900),
                    store_items: Some(3),
                }
            )]
        );
        clock.viewed(Path::new("dir"), t0 + Duration::from_secs(11));
        assert!(
            clock.due().is_empty(),
            "a written press takes no later view"
        );
    }

    #[test]
    fn the_oldest_waiting_press_takes_the_view() {
        let mut clock = Clock::default();
        let t0 = Instant::now();
        let first = clock.pressed("/reply", "a".into(), t0);
        let second = clock.pressed("/close", "b".into(), t0 + Duration::from_millis(5));
        for id in [first, second] {
            clock.located(id, PathBuf::from("dir"));
            clock.probed(id, health());
            clock.answered(id, t0 + Duration::from_millis(20));
        }
        clock.viewed(Path::new("dir"), t0 + Duration::from_millis(70));
        let rows = clock.due();
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].1.action.as_str(), rows[0].1.view_ms),
            ("/reply", Some(70))
        );
        clock.viewed(Path::new("dir"), t0 + Duration::from_millis(90));
        assert_eq!(
            clock.due()[0].1.view_ms,
            Some(85),
            "the second press, timed from its own start"
        );
    }

    #[test]
    fn a_view_stamps_only_its_own_decks_press() {
        let mut clock = Clock::default();
        let t0 = Instant::now();
        let other = clock.pressed("/reply", "a".into(), t0);
        let mine = clock.pressed("/close", "b".into(), t0 + Duration::from_millis(5));
        for (id, dir) in [(other, "other"), (mine, "mine")] {
            clock.located(id, PathBuf::from(dir));
            clock.probed(id, health());
            clock.answered(id, t0 + Duration::from_millis(20));
        }
        clock.viewed(Path::new("mine"), t0 + Duration::from_millis(50));
        let rows = clock.due();
        assert_eq!(
            rows.len(),
            1,
            "the other deck's older press is left waiting"
        );
        assert_eq!(rows[0].0, PathBuf::from("mine"));
        assert_eq!(rows[0].1.view_ms, Some(45));
    }

    #[test]
    fn a_probe_still_out_at_the_expiry_leaves_the_clock() {
        let mut clock = Clock::default();
        let t0 = Instant::now();
        let id = clock.pressed("/reply", "a".into(), t0);
        clock.located(id, PathBuf::from("dir"));
        clock.answered(id, t0);
        clock.expire(id);
        let rows = clock.due();
        assert_eq!(rows.len(), 1, "the row goes with its probe's fields null");
        assert_eq!(rows[0].1.health_ms, None);
        assert!(clock.presses.is_empty(), "nothing is left waiting");
    }

    #[test]
    fn a_failed_probe_leaves_its_fields_null() {
        let mut clock = Clock::default();
        let t0 = Instant::now();
        let id = clock.pressed("/reply", "a".into(), t0);
        clock.located(id, PathBuf::from("dir"));
        clock.answered(id, t0);
        clock.viewed(Path::new("dir"), t0);
        assert!(clock.due().is_empty(), "the probe is still out");
        clock.probed(id, Health::default());
        let row = &clock.due()[0].1;
        assert_eq!(
            (row.health_ms, row.store_bytes, row.store_items),
            (None, None, None)
        );
    }

    #[test]
    fn an_archive_view_leaves_a_row() {
        let dir = std::env::temp_dir().join(format!("rune-speed-archive-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        archive_built(&dir, 37, 5000);
        let text = fs::read_to_string(dir.join(LOG)).unwrap();
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(text.lines().count(), 1);
        let row: serde_json::Value = serde_json::from_str(text.trim_end()).unwrap();
        let mut keys: Vec<&str> = row
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            ["action", "at", "buildMs", "viewBytes"],
            "nothing of a title or id"
        );
        assert_eq!(row["action"], "archive-view");
        assert_eq!(
            (row["buildMs"].as_u64(), row["viewBytes"].as_u64()),
            (Some(37), Some(5000))
        );
    }

    #[test]
    fn iso_spells_the_utc_time() {
        assert_eq!(iso(Duration::from_millis(0)), "1970-01-01T00:00:00.000Z");
        // 2024-02-29T12:34:56.789Z, a leap day, from `Date.UTC(2024, 1, 29, 12, 34, 56, 789)`.
        assert_eq!(
            iso(Duration::from_millis(1_709_210_096_789)),
            "2024-02-29T12:34:56.789Z"
        );
    }
}
