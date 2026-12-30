//! The deck client's read half (Deck client seam): the daemon's view over loopback, behind the deck
//! secret (spec 9). The secret is read from its file on every request, as every client the package
//! ships does, and appears in no error, log or panic: an error names the file only.

use std::collections::BTreeMap;
use std::fmt;
use std::io::{BufRead, BufReader};
use std::ops::{Deref, DerefMut};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::held::Part;
use crate::prefs::{ArchiveSort, Column};

/// The deck's own port when `PILOT_DECK_PORT` names none (`deck/tools.mjs` `DECK_PORT`).
pub const DECK_PORT: u16 = 4321;
/// The only hosts the client talks to: the deck's loopback names (`deck/server-wait.mjs` `LOOPBACK_NAMES`).
pub const LOOPBACK: [&str; 3] = ["127.0.0.1", "localhost", "[::1]"];

#[derive(Debug)]
pub enum Error {
    NotLoopback(String),
    BadPort(String),
    NoHome,
    Secret(PathBuf, &'static str),
    Http(String),
    Status(u16),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::NotLoopback(host) => {
                write!(f, "the deck client talks to loopback only, not {host}")
            }
            Error::BadPort(port) => write!(f, "PILOT_DECK_PORT is {port:?}, which is not a port"),
            Error::NoHome => write!(
                f,
                "no home directory to find the deck store in; set PILOT_DECK_DIR"
            ),
            Error::Secret(file, why) => write!(f, "the deck secret at {} {why}", file.display()),
            Error::Http(why) => write!(f, "the deck did not answer: {why}"),
            Error::Status(code) => write!(f, "the deck answered {code}"),
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// What `GET /api/view` answers: one object per region, all of one `seq`.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct View {
    pub screen: String,
    pub seq: u64,
    pub regions: Regions,
}

/// A view's regions by name, each with the stamp of its data: a number no other data ever has, so a kept
/// side pane compares it rather than what it shows (rune-memory L7). Reads are the map's own.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(from = "Map<String, Value>")]
pub struct Regions {
    all: Map<String, Value>,
    stamps: BTreeMap<String, u64>,
}

static NEXT_STAMP: AtomicU64 = AtomicU64::new(1);

impl Regions {
    /// Puts `value` under `name`, on a new stamp unless it is what was there.
    pub fn insert(&mut self, name: String, value: Value) {
        if self.all.get(&name) != Some(&value) {
            let stamp = NEXT_STAMP.fetch_add(1, Ordering::Relaxed);
            self.stamps.insert(name.clone(), stamp);
            self.all.insert(name, value);
        }
    }

    pub fn remove(&mut self, name: &str) -> Option<Value> {
        self.stamps.remove(name);
        self.all.remove(name)
    }

    /// The stamp of `name`'s data; 0 for a region that is not there.
    pub fn stamp(&self, name: &str) -> u64 {
        self.stamps.get(name).copied().unwrap_or(0)
    }

    /// A whole view, region by region: one that says what it said keeps its stamp.
    pub fn land(&mut self, next: Regions) {
        self.all.retain(|name, _| next.all.contains_key(name));
        self.stamps.retain(|name, _| next.all.contains_key(name));
        for (name, value) in next.all {
            self.insert(name, value);
        }
    }
}

impl Deref for Regions {
    type Target = Map<String, Value>;
    fn deref(&self) -> &Map<String, Value> {
        &self.all
    }
}

/// Which region a borrow of the whole map changes is not known, so every one takes a new stamp.
impl DerefMut for Regions {
    fn deref_mut(&mut self) -> &mut Map<String, Value> {
        for stamp in self.stamps.values_mut() {
            *stamp = NEXT_STAMP.fetch_add(1, Ordering::Relaxed);
        }
        &mut self.all
    }
}

impl FromIterator<(String, Value)> for Regions {
    fn from_iter<I: IntoIterator<Item = (String, Value)>>(all: I) -> Regions {
        let mut regions = Regions::default();
        for (name, value) in all {
            regions.insert(name, value);
        }
        regions
    }
}

impl From<Map<String, Value>> for Regions {
    fn from(all: Map<String, Value>) -> Regions {
        all.into_iter().collect()
    }
}

/// Which view to ask for: `/api/view`'s query, each field as the HTML deck's URL carries it.
#[derive(Debug, Clone, PartialEq)]
pub struct Query {
    pub screen: String,
    pub run: Option<String>,
    pub all: bool,
    pub ticket: Option<String>,
    pub id: Option<String>,
    /// The archive page's ask (archive-speed spec 1): which sections the window has open and how many
    /// rows Show more has asked for in each; empty, the deck opens today's.
    pub archive: ArchiveAsk,
}

/// The archive's open sections by key, and each widened section's row count, sent as `open=k1,k2`
/// and `more=k1:200`; its search, kind and sort (archive-speed spec 2), which the deck applies over
/// every row, as `q`, `kind`, `sort` and `asc=1` (`deck/view/archive.mjs` `archiveAsk`).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ArchiveAsk {
    pub open: Vec<String>,
    pub more: BTreeMap<String, u32>,
    pub q: String,
    pub kind: Option<String>,
    pub sort: ArchiveSort,
}

impl Default for Query {
    fn default() -> Self {
        Query {
            screen: "home".into(),
            run: None,
            all: false,
            ticket: None,
            id: None,
            archive: ArchiveAsk::default(),
        }
    }
}

/// A media file as a message carries it (deck-media §4 Descriptor, S1's `ingest`): `url` is relative
/// to the deck, never a path on disk.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Descriptor {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub bytes: u64,
    pub url: String,
}

/// Why an upload was not taken: the deck's own sentence (§2a), or a stop with no sentence (E7).
#[derive(Debug, Clone, PartialEq)]
pub enum Refusal {
    Said(String),
    /// What went wrong, for the log; the chip says "Upload of <name> stopped." and offers Retry.
    Stopped(String),
}

/// An upload or a picture's fetch: longer than a view's five seconds, since a file is up to 50 MB.
const MEDIA_TIMEOUT: Duration = Duration::from_secs(120);
/// The most a picture's fetch reads: the deck's largest media file (deck-media A2) and some room.
const MEDIA_LIMIT: u64 = 64 * 1024 * 1024;

/// Whether `url` is in the media layout (deck-media L3): `/media/itm_<12 hex>/med_<12 hex>.<ext>`.
pub fn is_media_url(url: &str) -> bool {
    let hex12 = |s: &str| {
        s.len() == 12
            && s.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    };
    let Some(rest) = url.strip_prefix("/media/itm_") else {
        return false;
    };
    let Some((owner, file)) = rest.split_once("/med_") else {
        return false;
    };
    let Some((id, ext)) = file.split_once('.') else {
        return false;
    };
    hex12(owner)
        && hex12(id)
        && [
            "png", "jpg", "gif", "webp", "mp3", "wav", "m4a", "ogg", "mp4", "txt", "pdf", "zip",
            "bin",
        ]
        .contains(&ext)
}

/// The store's dir: `PILOT_DECK_DIR` (`~/.claude/pilot` unset or blank).
pub fn deck_dir() -> Result<PathBuf> {
    match std::env::var("PILOT_DECK_DIR") {
        Ok(dir) if !dir.trim().is_empty() => Ok(PathBuf::from(dir)),
        _ => Ok(std::env::home_dir()
            .ok_or(Error::NoHome)?
            .join(".claude")
            .join("pilot")),
    }
}

#[derive(Debug)]
pub struct Client {
    // The write half (`act.rs`) posts with the same base, agent and secret.
    pub(crate) base: String,
    secret: PathBuf,
    pub(crate) agent: ureq::Agent,
}

impl Client {
    /// Host `PILOT_DECK_HOST` (127.0.0.1 unset), port `PILOT_DECK_PORT` (4321 unset or blank), store
    /// `PILOT_DECK_DIR` (`~/.claude/pilot` unset). A host that is not loopback is refused here, before
    /// any client exists to make a request.
    pub fn from_env() -> Result<Client> {
        let var = |name| {
            std::env::var(name)
                .ok()
                .filter(|v: &String| !v.trim().is_empty())
        };
        let host = var("PILOT_DECK_HOST").unwrap_or_else(|| LOOPBACK[0].to_string());
        if !LOOPBACK.contains(&host.as_str()) {
            return Err(Error::NotLoopback(host));
        }
        let port = match var("PILOT_DECK_PORT") {
            None => DECK_PORT,
            Some(text) => text
                .trim()
                .parse::<u16>()
                .ok()
                .filter(|p| *p > 0)
                .ok_or(Error::BadPort(text))?,
        };
        let dir = deck_dir()?;
        // No proxy and no redirect: either could carry the secret off loopback.
        let agent = ureq::Agent::config_builder()
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(5)))
            .build()
            .new_agent();
        // `localhost` is dialled as 127.0.0.1, so no resolver can send the secret off loopback.
        let host = if host == "localhost" {
            LOOPBACK[0]
        } else {
            host.as_str()
        };
        Ok(Client {
            base: format!("http://{host}:{port}"),
            secret: dir.join("deck.secret"),
            agent,
        })
    }

    /// The store dir this client's secret is read from, where the speed log is written beside it.
    pub(crate) fn store_dir(&self) -> Option<&std::path::Path> {
        self.secret.parent()
    }

    pub fn view(&self, q: &Query) -> Result<View> {
        let mut request = self
            .agent
            .get(format!("{}/api/view", self.base))
            .query("screen", &q.screen);
        for (key, value) in [("run", &q.run), ("ticket", &q.ticket), ("id", &q.id)] {
            if let Some(value) = value {
                request = request.query(key, value);
            }
        }
        if q.all {
            request = request.query("all", "1");
        }
        if !q.archive.open.is_empty() {
            request = request.query("open", q.archive.open.join(","));
        }
        if !q.archive.more.is_empty() {
            let more: Vec<String> = q
                .archive
                .more
                .iter()
                .map(|(k, n)| format!("{k}:{n}"))
                .collect();
            request = request.query("more", more.join(","));
        }
        let ask = &q.archive;
        if !ask.q.trim().is_empty() {
            request = request.query("q", &ask.q);
        }
        if let Some(kind) = &ask.kind {
            request = request.query("kind", kind);
        }
        if ask.sort != ArchiveSort::default() {
            let column = match ask.sort.column {
                Column::Date => "date",
                Column::Kind => "kind",
                Column::Title => "title",
            };
            request = request.query("sort", column);
            if ask.sort.ascending {
                request = request.query("asc", "1");
            }
        }
        let mut response = request
            .header("Authorization", format!("Bearer {}", self.read_secret()?))
            .call()
            .map_err(|err| Error::Http(err.to_string()))?;
        if response.status() != 200 {
            return Err(Error::Status(response.status().as_u16()));
        }
        response
            .body_mut()
            .read_json::<View>()
            .map_err(|err| Error::Http(err.to_string()))
    }

    /// One part of the open threads changed since the mark `since` (rune-memory L2); a deck older than
    /// this answers 404.
    pub fn threads(&self, since: &str, from: u32) -> Result<Part> {
        let mut response = self
            .agent
            .get(format!("{}/api/view", self.base))
            .query("screen", "threads")
            .query("since", since)
            .query("from", from.to_string())
            .header("Authorization", format!("Bearer {}", self.read_secret()?))
            .call()
            .map_err(|err| Error::Http(err.to_string()))?;
        if response.status() != 200 {
            return Err(Error::Status(response.status().as_u16()));
        }
        response
            .body_mut()
            .with_config()
            .limit(MEDIA_LIMIT)
            .read_json::<Part>()
            .map_err(|err| Error::Http(err.to_string()))
    }

    /// `GET /events`, the daemon's change stream, line by line. It is quiet until something
    /// changes, so only the connect is timed; the stream ends when the daemon does.
    pub fn events(&self) -> Result<impl BufRead + Send + 'static> {
        let response = self
            .agent
            .get(format!("{}/events", self.base))
            .header("Authorization", format!("Bearer {}", self.read_secret()?))
            .config()
            .timeout_global(None)
            .timeout_connect(Some(Duration::from_secs(5)))
            .build()
            .call()
            .map_err(|err| Error::Http(err.to_string()))?;
        if response.status() != 200 {
            return Err(Error::Status(response.status().as_u16()));
        }
        Ok(BufReader::new(response.into_body().into_reader()))
    }

    /// `GET <url>` of a media file the view named, behind the secret (deck-media A10): its bytes, or the
    /// status the deck answered (404 when the file was removed). Only a URL in the media layout is
    /// asked for (L3), so text in the view never becomes a request elsewhere or a path on disk.
    pub fn get_bytes(&self, url: &str) -> Result<Vec<u8>> {
        self.get_media(url)?
            .body_mut()
            .with_config()
            .limit(MEDIA_LIMIT)
            .read_to_vec()
            .map_err(|err| Error::Http(err.to_string()))
    }

    /// `get_bytes`, streamed into `to` rather than held (deck-media S7: a clip plays from a file of the
    /// window's own, since Media Foundation sends no headers). `to` is the caller's path, never the view's.
    pub fn save_media(&self, url: &str, to: &std::path::Path) -> Result<u64> {
        let mut response = self.get_media(url)?;
        let mut file = std::fs::File::create(to).map_err(|err| Error::Http(err.to_string()))?;
        let mut body = response
            .body_mut()
            .with_config()
            .limit(MEDIA_LIMIT)
            .reader();
        std::io::copy(&mut body, &mut file).map_err(|err| Error::Http(err.to_string()))
    }

    fn get_media(&self, url: &str) -> Result<ureq::http::Response<ureq::Body>> {
        if !is_media_url(url) {
            return Err(Error::Http(format!("{url:?} is not a media address")));
        }
        let response = self
            .agent
            .get(format!("{}{url}", self.base))
            .header("Authorization", format!("Bearer {}", self.read_secret()?))
            .config()
            .timeout_global(Some(MEDIA_TIMEOUT))
            .build()
            .call()
            .map_err(|err| Error::Http(err.to_string()))?;
        if response.status() != 200 {
            return Err(Error::Status(response.status().as_u16()));
        }
        Ok(response)
    }

    /// `POST /api/media?item=&name=` with `bytes` as the body (deck-media §3): the deck's descriptor,
    /// or its refusal in its own sentence. A failure with no sentence is `Stopped` (E7), retryable.
    pub fn upload(
        &self,
        item: &str,
        name: &str,
        bytes: Vec<u8>,
    ) -> std::result::Result<Descriptor, Refusal> {
        let stopped = |why: String| Refusal::Stopped(why);
        let secret = self.read_secret().map_err(|err| stopped(err.to_string()))?;
        let mut response = self
            .agent
            .post(format!("{}/api/media", self.base))
            .query("item", item)
            .query("name", name)
            .header("Authorization", format!("Bearer {secret}"))
            // Origin == http://<Host>, as every write from the deck's own page carries it.
            .header("Origin", self.base.as_str())
            .header("Content-Type", "application/octet-stream")
            .config()
            .timeout_global(Some(MEDIA_TIMEOUT))
            .build()
            .send(&bytes[..])
            .map_err(|err| stopped(err.to_string()))?;
        let status = response.status().as_u16();
        let body: serde_json::Value = response
            .body_mut()
            .read_json()
            .map_err(|err| stopped(format!("the deck answered {status}: {err}")))?;
        if status == 201 {
            return serde_json::from_value(body).map_err(|err| stopped(err.to_string()));
        }
        match body.get("error").and_then(serde_json::Value::as_str) {
            Some(said) => Err(Refusal::Said(said.to_string())),
            None => Err(stopped(format!("the deck answered {status}"))),
        }
    }

    /// The store's secret, 64 hex characters, read now so a replaced file is taken at once.
    pub(crate) fn read_secret(&self) -> Result<String> {
        let text = std::fs::read_to_string(&self.secret)
            .map_err(|_| Error::Secret(self.secret.clone(), "could not be read"))?;
        let secret = text.trim();
        if secret.len() != 64
            || !secret
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(Error::Secret(
                self.secret.clone(),
                "does not hold a deck secret",
            ));
        }
        Ok(secret.to_string())
    }
}
