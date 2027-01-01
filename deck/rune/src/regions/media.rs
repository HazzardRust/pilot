//! Media in the window (deck-media spec 1, 3, 15; A10; ADR 0297): pictures under a thread's messages and
//! files dropped on the reply box. A picture is fetched over loopback with the deck secret, from the
//! descriptor's url alone (L3, L4), never read from a path, and decoded on Rune's image workers; the
//! fetch and the upload each run on a thread of their own, so the UI thread neither waits on the deck
//! nor decodes. `MediaCache` keeps each picture by media id across view refetches; the draw only reads
//! it, and `poll` starts and takes the work.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use rune::image::Image;
use rune::{
    Color, El, Icon, ImageCache, Player, PlayerState, Span, SurfaceFit, Waker, col, el, icon, rich,
    row, text,
};
use serde::Deserialize;

use crate::app::State;
use crate::client::{self, Client, Error};
pub use crate::client::{Descriptor, Refusal};
use crate::download;
use crate::layout;
use crate::regions::{Locals, viewer};
use crate::theme::{self, space, type_};

/// The most files one reply carries (deck-media A2, E3), as the deck counts them.
pub const MAX_FILES: usize = 4;
/// §2a E5, as the web box says it (`deck/ui/js/media.mjs`).
pub const FOLDER: &str = "Folders can't be attached; drop the files inside.";
/// §2a E3.
pub const TOO_MANY: &str = "A reply takes at most 4 files.";
/// The longest text, in bytes of UTF-8, a paste puts in the box; a longer one becomes a file (paste-files spec 3).
pub const LONG_TEXT: usize = 4096;
/// The largest file of any kind the deck takes: one over it is refused from its size, unread (paste-files spec 7).
pub const MAX_BYTES: u64 = 52_428_800;
/// A file's caption, and a sound's controls over it: fixed, so words in their place move nothing (spec 21).
const CAPTION_H: f32 = space::s6;
const CONTROLS_H: f32 = space::s7;
/// The widest a picture draws in a thread, in points; a smaller one draws at its own width.
const PICTURE_W: f32 = 480.0;
/// A video's box, before, while and after it plays: a film of another shape has black at its sides (spec 21).
const VIDEO: [f32; 2] = [16.0, 9.0];
/// How dark a picture's foot is where its controls start and at its edge, so white words read on a white picture, and
/// how light the part of a track not yet reached is on it.
const SHADE: [f32; 2] = [0.6, 0.85];
const TRACK_REST: f32 = 0.35;

/// A symbol 16 units square, `fill` and all in the colour `icon` tints it.
macro_rules! symbol_icon {
    ($name:literal, $fill:literal, $path:literal) => {
        Icon {
            name: $name,
            view: 16.0,
            body: concat!(
                r#"<path d=""#,
                $path,
                r#"" fill=""#,
                $fill,
                r#"" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>"#
            ),
        }
    };
}

/// An arrow down onto a line, and two arrows apart: the web page's own (`deck/ui/render-media.mjs`).
static DOWNLOAD: Icon = symbol_icon!(
    "deck-download",
    "none",
    "M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11"
);
static BIGGER: Icon = symbol_icon!(
    "deck-bigger",
    "none",
    "M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"
);
static FULL: Icon = symbol_icon!(
    "deck-full",
    "none",
    "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"
);
static PLAY: Icon = symbol_icon!("deck-play", "currentColor", "M5 3.5v9l7.5-4.5z");
static PAUSE: Icon = symbol_icon!(
    "deck-pause",
    "currentColor",
    "M4.5 3.5h1v9h-1zM10.5 3.5h1v9h-1z"
);
static SOUND: Icon = symbol_icon!(
    "deck-sound",
    "none",
    "M2 6.25v3.5h2.25L7.5 12.5v-9L4.25 6.25zM10 6a3 3 0 0 1 0 4M12 4a6 6 0 0 1 0 8"
);
static MUTED: Icon = symbol_icon!(
    "deck-muted",
    "none",
    "M2 6.25v3.5h2.25L7.5 12.5v-9L4.25 6.25zM10.5 6.25l3.5 3.5M14 6.25l-3.5 3.5"
);

/// Where one dropped file stands.
#[derive(Debug, Clone, PartialEq)]
pub enum ChipState {
    Uploading,
    /// The deck took it: the reply carries its id.
    Taken(Descriptor),
    /// Not taken, in the deck's sentence or the window's own (E3, E5, E18); `retry` when it stopped
    /// on the way (E7).
    Refused {
        said: String,
        retry: bool,
    },
}

/// Where a chip's bytes are, kept so Retry sends the same ones.
#[derive(Debug, Clone)]
pub enum Source {
    /// A file dropped or copied, read as it uploads.
    Path(PathBuf),
    /// A pasted picture or long text, which has no file.
    Bytes(Arc<[u8]>),
}

/// One file of a reply box or the chat's: name, size and state (§4 Chip).
#[derive(Debug, Clone)]
pub struct Chip {
    /// This chip's own number for the window's session: an upload's answer finds it by this.
    pub key: u64,
    /// The thread it is uploaded to.
    pub item: String,
    pub source: Source,
    pub name: String,
    pub size: Option<u64>,
    pub state: ChipState,
}

impl Chip {
    /// Whether the reply carries it, or will once it is up: any but a refused one.
    pub(super) fn held(&self) -> bool {
        !matches!(self.state, ChipState::Refused { .. })
    }
}

/// A picture as the window holds it.
enum Shown {
    Fetching,
    /// `seen_ready` once a poll has seen it decoded, so the view runs again at its size.
    Picture {
        image: Image,
        seen_ready: bool,
    },
    /// The deck answered 404: cleanup removed it (E9).
    Removed,
    /// It could not be fetched, or did not decode (E10).
    Broken,
}

/// A clip (S7) as the window holds it: fetched on Play to a file of the window's own, then played.
enum Clip {
    Fetching,
    Ready(Played),
    /// The deck answered 404: cleanup removed it (E9).
    Removed,
    /// It could not be fetched (E10).
    Broken,
}

/// A fetched clip's player and the window's copy it plays, deleted when the clip is dropped (N5).
struct Played {
    player: Option<Player>,
    copy: PathBuf,
    /// Since when it has played with its length read and no picture come.
    black: Option<Instant>,
    /// It stayed black too long. It is kept, paused, until nothing shows it, so its copy is free to delete.
    stuck: bool,
    /// Paused because the window went out of sight: it plays on when the window is back (`seen`).
    held: bool,
    /// Its time at the last poll, 0 while it stood still.
    time: f64,
}

/// How long a video may play without a picture before the window says it could not be shown: Rune reports no
/// failure for one whose pictures will not decode, and waits for the first for ever. A good one scrolled away before
/// its first picture reads the same until its thread is opened again.
const BLACK: Duration = Duration::from_secs(3);

/// Whether a clip has been `black` for `BLACK`, `black_now` being how it stands at `now`.
fn is_stuck(black: &mut Option<Instant>, black_now: bool, now: Instant) -> bool {
    if !black_now {
        *black = None;
        return false;
    }
    now.duration_since(*black.get_or_insert(now)) >= BLACK
}

/// Whether a clip's time went from its last half second to its first between two polls, a quarter second apart.
fn has_wrapped(before: f64, now: f64, length: Option<f64>) -> bool {
    length.is_some_and(|length| now < 0.5 && now < before && before > length - 0.5)
}

impl Played {
    fn player(&self) -> &Player {
        self.player
            .as_ref()
            .expect("a clip's player lives until it drops")
    }
}

impl Drop for Played {
    fn drop(&mut self) {
        // The player first: on Windows its open file would not delete. A clip still on screen has a clone in the
        // last frame's tree, which keeps the file open; that copy goes at the next window start (`sweep_clips`).
        drop(self.player.take());
        if let Err(err) = std::fs::remove_file(&self.copy) {
            eprintln!("pilot-deck: {} was not removed: {err}", self.copy.display());
        }
    }
}

/// How loud a clip plays: a mute keeps the volume it had.
#[derive(Clone, Copy)]
struct Sound {
    volume: f32,
    muted: bool,
}

impl Default for Sound {
    fn default() -> Sound {
        Sound {
            volume: 1.0,
            muted: false,
        }
    }
}

impl Sound {
    fn put_on(self, player: &Player) {
        player.set_volume(self.volume);
        player.set_muted(self.muted);
    }

    /// Moved to `volume`, which is heard: a muted clip is not muted any more.
    fn at(volume: f32) -> Sound {
        Sound {
            volume: volume.clamp(0.0, 1.0),
            muted: false,
        }
    }
}

/// Why a file is not shown.
#[derive(Clone, Copy, PartialEq)]
enum Gone {
    /// Cleanup removed it (E9).
    Removed,
    /// It is there, but would not load (E10).
    Broken,
}

/// Where a press on a file's download symbol stands (S18), said beside it.
#[derive(PartialEq)]
enum Download {
    Saving,
    Saved,
    /// Not saved, and why.
    Failed(String),
}

type Fetched = (String, Shown);
type Uploaded = (u64, Result<Descriptor, Refusal>);
type Saved = (String, client::Result<(PathBuf, bool)>);
type Downloaded = (String, Download);

/// Where a clip that fills the screen came from.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Behind {
    Thread,
    Viewer,
}

/// The window's pictures and players by media id, and the answers its fetches and uploads leave for `poll`.
/// A player is kept here across view refetches, so an update elsewhere never restarts it.
pub struct MediaCache {
    images: HashMap<String, Shown>,
    clips: HashMap<String, Clip>,
    /// How loud a clip plays, once someone has set it: it can be set before the first Play makes the player.
    sounds: HashMap<String, Sound>,
    downloads: HashMap<String, Download>,
    decoder: Option<Arc<ImageCache>>,
    fetched: (Sender<Fetched>, Receiver<Fetched>),
    saved: (Sender<Saved>, Receiver<Saved>),
    uploaded: (Sender<Uploaded>, Receiver<Uploaded>),
    downloaded: (Sender<Downloaded>, Receiver<Downloaded>),
    ticking: Arc<AtomicU64>,
    /// Whether no one can see the window (`seen`).
    unseen: bool,
    /// Whether a clip played at the last poll: the one that sees it stop draws its end.
    played: bool,
    /// The file in front of the window (S17), none when closed; `viewer::open` and `close` set it. Rune draws one
    /// player in one place, so the thread holds its room empty.
    pub front: Option<Descriptor>,
    /// Set while `front` fills the screen: what leaving that goes back to.
    pub full: Option<Behind>,
    /// The key of the control that opened `front`: the thread and the chat can each draw one for the same file.
    pub opener: String,
}

impl Default for MediaCache {
    fn default() -> MediaCache {
        MediaCache {
            images: HashMap::new(),
            clips: HashMap::new(),
            sounds: HashMap::new(),
            downloads: HashMap::new(),
            decoder: None,
            fetched: mpsc::channel(),
            saved: mpsc::channel(),
            uploaded: mpsc::channel(),
            downloaded: mpsc::channel(),
            ticking: Arc::default(),
            unseen: false,
            played: false,
            front: None,
            full: None,
            opener: String::new(),
        }
    }
}

impl Drop for MediaCache {
    fn drop(&mut self) {
        self.ticking.store(0, Ordering::Relaxed);
    }
}

impl std::fmt::Debug for MediaCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MediaCache")
            .field("images", &self.images.len())
            .field("clips", &self.clips.len())
            .finish_non_exhaustive()
    }
}

impl MediaCache {
    /// The player of clip `id`, once Play fetched it.
    pub fn player(&self, id: &str) -> Option<&Player> {
        match self.clips.get(id) {
            Some(Clip::Ready(played)) => Some(played.player()),
            _ => None,
        }
    }

    fn sound(&self, id: &str) -> Sound {
        self.sounds.get(id).copied().unwrap_or_default()
    }

    /// Sets how loud clip `id` plays, now or once Play makes its player.
    fn set_sound(&mut self, id: &str, sound: Sound) {
        self.sounds.insert(id.to_string(), sound);
        if let Some(player) = self.player(id) {
            sound.put_on(player);
        }
    }

    /// Whether clip `id` could not be shown (E10): its fetch failed other than 404, or it would not open.
    pub fn is_broken(&self, id: &str) -> bool {
        match self.clips.get(id) {
            Some(Clip::Broken) => true,
            Some(Clip::Ready(played)) => {
                played.stuck || matches!(played.player().state(), PlayerState::Failed(_))
            }
            _ => false,
        }
    }

    /// Whether a file asked for is still on its way: a picture, a clip or a download.
    pub fn is_waiting(&self) -> bool {
        self.images.values().any(|p| matches!(p, Shown::Fetching))
            || self.clips.values().any(|c| matches!(c, Clip::Fetching))
            || self.downloads.values().any(|d| *d == Download::Saving)
    }

    /// Why `file` is not shown, or none while it is or may yet be.
    fn gone(&self, file: &Descriptor) -> Option<Gone> {
        match (self.clips.get(&file.id), self.images.get(&file.id)) {
            (Some(Clip::Removed), _) | (_, Some(Shown::Removed)) => Some(Gone::Removed),
            (_, Some(Shown::Broken)) => Some(Gone::Broken),
            (_, Some(Shown::Picture { image, .. })) if image.error().is_some() => {
                Some(Gone::Broken)
            }
            _ => self.is_broken(&file.id).then_some(Gone::Broken),
        }
    }
}

/// Moves `player` to `frac` of its length, clamped to 0..1; nothing before its length is known.
pub fn seek_to(player: &Player, frac: f32) {
    if let Some(length) = player.duration() {
        player.seek(f64::from(frac.clamp(0.0, 1.0)) * length);
    }
}

/// The seek track's keys (E11): each step of ±1 is 5 s, each ten (PageUp, PageDown) 60 s, clamped to the clip.
pub fn step_seek(player: &Player, step: i32) {
    let Some(length) = player.duration() else {
        return;
    };
    let (tens, ones) = (step / 10, step % 10);
    let by = f64::from(tens * 60 + ones * 5);
    player.seek((player.time() + by).clamp(0.0, length));
}

/// Play on a clip (spec 3): the first press fetches it to a file of the window's own and plays it once
/// `poll` has made its player (E11: nothing loads before); later presses play and pause.
pub fn play(s: &mut State, file: &Descriptor) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let cache = &mut s.regions.media;
    match cache.clips.get(&file.id) {
        Some(Clip::Ready(played)) if played.player().is_playing() => played.player().pause(),
        Some(Clip::Ready(played)) => played.player().play(),
        Some(Clip::Fetching) => {}
        _ => save(cache, file.clone(), deck, wake),
    }
}

/// Drops every clip the window holds, from the window's close and quit hooks.
pub fn forget_clips(s: &mut State) {
    s.regions.media.clips.clear();
}

/// Makes this window's clip dir. The Unix temp folder is every user's: there the dir is new, this user's alone, and
/// of a name no one can make first.
#[cfg(unix)]
fn make_clip_dir() -> std::io::Result<PathBuf> {
    use std::hash::{BuildHasher, RandomState};
    use std::os::unix::fs::DirBuilderExt;
    let [a, b] = [(); 2].map(|()| RandomState::new().hash_one(std::process::id()));
    let dir = std::env::temp_dir().join(format!("{CLIP_DIR}{a:016x}{b:016x}"));
    std::fs::DirBuilder::new().mode(0o700).create(&dir)?;
    Ok(dir)
}

#[cfg(not(unix))]
fn make_clip_dir() -> std::io::Result<PathBuf> {
    let dir = std::env::temp_dir().join(format!("{CLIP_DIR}{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// The dir a window keeps its clips in, `pilot-deck-media-…` under the OS temp folder, with a
/// `held` file open for the window's life: on Windows nothing else can delete it while the window runs.
fn clip_dir() -> Option<&'static PathBuf> {
    static DIR: OnceLock<Option<(PathBuf, std::fs::File)>> = OnceLock::new();
    let made = DIR.get_or_init(|| {
        let mut open = std::fs::OpenOptions::new();
        open.write(true).create(true).truncate(true);
        #[cfg(windows)]
        std::os::windows::fs::OpenOptionsExt::share_mode(&mut open, 1); // FILE_SHARE_READ: no delete
        let made = make_clip_dir().and_then(|dir| {
            let held = open.open(dir.join("held"))?;
            Ok((dir, held))
        });
        match made {
            Ok(made) => Some(made),
            Err(err) => {
                eprintln!("pilot-deck: no dir for clips: {err}");
                None
            }
        }
    });
    made.as_ref().map(|(dir, _)| dir)
}

const CLIP_DIR: &str = "pilot-deck-media-";

/// At window start: removes every clip dir of a window no longer running, so a crash leaves no copies past
/// the next start. A running window's `held` file will not delete, so its dir stays. Windows only: elsewhere
/// an open file deletes, and a live window's dir would go.
pub fn sweep_clips() {
    if !cfg!(windows) {
        return;
    }
    let ours = format!("{CLIP_DIR}{}", std::process::id());
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else {
        return;
    };
    for dir in entries.flatten() {
        let name = dir.file_name().to_string_lossy().into_owned();
        if !name.starts_with(CLIP_DIR) || name == ours {
            continue;
        }
        let path = dir.path();
        let free = match std::fs::remove_file(path.join("held")) {
            Ok(()) => true,
            Err(err) => err.kind() == std::io::ErrorKind::NotFound,
        };
        if free && let Err(err) = std::fs::remove_dir_all(&path) {
            eprintln!("pilot-deck: {} was not removed: {err}", path.display());
        }
    }
}

/// Streams `file` with the deck secret into the window's clip dir on a thread of its own, and leaves the
/// path, or the deck's refusal, for `poll`.
fn save(cache: &mut MediaCache, file: Descriptor, deck: Option<Arc<Client>>, wake: Option<Waker>) {
    // The url passed `is_media_url` in `files`, so its last part is `med_<hex>.<ext>`: never a path of the view's.
    let Some(dir) = clip_dir() else {
        cache.clips.insert(file.id, Clip::Broken);
        return;
    };
    let to = dir.join(file.url.rsplit('/').next().unwrap_or_default());
    cache.clips.insert(file.id.clone(), Clip::Fetching);
    let id = file.id.clone();
    let failed = move |why| (id, Err(Error::Http(why)));
    on_thread("pilot-deck-clip", &cache.saved.0, wake, failed, move || {
        let answer = deck_of(deck).and_then(|deck| deck.save_media(&file.url, &to));
        let answer = match answer {
            Ok(_) => Ok((to, file.kind.starts_with("video/"))),
            Err(err) => {
                let _ = std::fs::remove_file(&to);
                Err(err)
            }
        };
        (file.id, answer)
    });
}

/// A press on `file`'s download symbol (spec 18): fetched and written on a thread of its own, and how it went
/// left for `poll`. A press while it is on its way does nothing.
fn download(s: &mut State, file: &Descriptor) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let cache = &mut s.regions.media;
    if cache.downloads.get(&file.id) == Some(&Download::Saving) {
        return;
    }
    cache.downloads.insert(file.id.clone(), Download::Saving);
    let (id, file) = (file.id.clone(), file.clone());
    let failed = move |why| (id, Download::Failed(why));
    on_thread(
        "pilot-deck-download",
        &cache.downloaded.0,
        wake,
        failed,
        move || {
            let went = match save_download(deck, &file) {
                Ok(()) => Download::Saved,
                Err(why) => {
                    eprintln!("pilot-deck: {} was not saved: {why}", file.url);
                    Download::Failed(why)
                }
            };
            (file.id, went)
        },
    );
}

fn save_download(deck: Option<Arc<Client>>, file: &Descriptor) -> Result<(), String> {
    let bytes = deck_of(deck)
        .and_then(|deck| deck.get_bytes(&file.url))
        .map_err(|err| match err {
            Error::Status(404) => "it was removed when its ticket closed".to_string(),
            err => err.to_string(),
        })?;
    let dir = download::folder().ok_or("no Downloads folder was found")?;
    match download::save(&dir, &file.name, &bytes) {
        Ok(_) => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

/// A clip's answer, taken in `poll`: its player is made there, never in a draw.
fn clip_of(
    answer: client::Result<(PathBuf, bool)>,
    sound: Sound,
    wake: &Option<Waker>,
    url: &str,
) -> Clip {
    match answer {
        Ok((path, video)) => {
            let player = if video {
                Player::file(path.clone())
            } else {
                Player::audio(path.clone())
            };
            sound.put_on(&player);
            if let Some(wake) = wake {
                player.set_waker(wake.clone());
            }
            player.play();
            Clip::Ready(Played {
                player: Some(player),
                copy: path,
                black: None,
                stuck: false,
                held: false,
                time: 0.0,
            })
        }
        Err(Error::Status(404)) => Clip::Removed,
        Err(err) => {
            eprintln!("pilot-deck: {url} was not fetched: {err}");
            Clip::Broken
        }
    }
}

/// `m:ss` as the web page's players say it, and `h:mm:ss` from an hour on (E11).
fn clock(seconds: f64) -> String {
    let s = seconds.max(0.0) as u64;
    match s / 3600 {
        0 => format!("{}:{:02}", s / 60, s % 60),
        h => format!("{h}:{:02}:{:02}", s / 60 % 60, s % 60),
    }
}

/// Wakes the window four times a second while a clip plays, so its time and track move. `ticking` holds
/// the running ticker's number, 0 for none: a ticker whose number is no longer there stops, so a pause
/// and a play within one sleep leave one ticker, not two.
fn tick(cache: &MediaCache, playing: bool, wake: &Option<Waker>) {
    static NEXT_TICKER: AtomicU64 = AtomicU64::new(1);
    if !playing {
        cache.ticking.store(0, Ordering::Relaxed);
        return;
    }
    let Some(wake) = wake.clone() else { return };
    if cache.ticking.load(Ordering::Relaxed) != 0 {
        return;
    }
    let mine = NEXT_TICKER.fetch_add(1, Ordering::Relaxed);
    cache.ticking.store(mine, Ordering::Relaxed);
    let ticking = cache.ticking.clone();
    let ticker = move || {
        while ticking.load(Ordering::Relaxed) == mine {
            std::thread::sleep(std::time::Duration::from_millis(250));
            wake();
        }
    };
    if std::thread::Builder::new()
        .name("pilot-deck-tick".into())
        .spawn(ticker)
        .is_err()
    {
        cache.ticking.store(0, Ordering::Relaxed);
    }
}

/// A size as the chip and the removed box say it: KB under a megabyte, else MB to one place
/// (`sizeLabel` in `deck/media-limits.mjs`).
pub fn size_label(bytes: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    if bytes as f64 >= MB {
        let mb = format!("{:.1}", bytes as f64 / MB);
        format!("{} MB", mb.strip_suffix(".0").unwrap_or(&mb))
    } else {
        format!("{} KB", ((bytes as f64 / 1024.0).round() as u64).max(1))
    }
}

/// The deck to talk to: the window's own, or the address in the environment, as `act::send` finds it.
pub(crate) fn deck_of(deck: Option<Arc<Client>>) -> client::Result<Arc<Client>> {
    match deck {
        Some(deck) => Ok(deck),
        None => Client::from_env().map(Arc::new),
    }
}

fn wake_up(wake: &Option<Waker>) {
    if let Some(wake) = wake {
        wake();
    }
}

/// Runs `work` on a thread of its own and sends what it answers to `to`, for `poll`; `failed`'s answer when the
/// thread does not start, so nothing waits for good.
fn on_thread<T: Send + 'static>(
    name: &str,
    to: &Sender<T>,
    wake: Option<Waker>,
    failed: impl FnOnce(String) -> T,
    work: impl FnOnce() -> T + Send + 'static,
) {
    let (answer, woken) = (to.clone(), wake.clone());
    let started = std::thread::Builder::new()
        .name(name.into())
        .spawn(move || {
            // A closed window has no one to tell.
            let _ = answer.send(work());
            wake_up(&woken);
        });
    if let Err(err) = started {
        eprintln!("pilot-deck: {name} did not start: {err}");
        let _ = to.send(failed(format!("it did not start: {err}")));
        wake_up(&wake);
    }
}

/// The open thread's files, then the chat's, each id once.
pub fn files(view: &client::View) -> Vec<Descriptor> {
    let mut all: Vec<Descriptor> = Vec::new();
    for region in ["thread", "chat"] {
        for file in view.regions.get(region).map(files_in).unwrap_or_default() {
            if !all.iter().any(|held| held.id == file.id) {
                all.push(file);
            }
        }
    }
    all
}

/// Every file a thread's or the chat's region lists, on the post itself and under each message: a descriptor
/// that does not parse or names no media url is passed over.
pub(super) fn files_in(thread: &serde_json::Value) -> Vec<Descriptor> {
    let messages = thread
        .get("messages")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten();
    std::iter::once(thread)
        .chain(messages)
        .filter_map(|holder| holder.get("files")?.as_array())
        .flatten()
        .filter_map(|file| Descriptor::deserialize(file).ok())
        .filter(|file| client::is_media_url(&file.url))
        .collect()
}

fn is_in_thread(s: &State, id: &str) -> bool {
    let thread = s.view.regions.get("thread").map(files_in);
    thread.is_some_and(|files| files.iter().any(|file| file.id == id))
}

/// Whether file `id` was opened in the chat: a file in both has a `chat-` key there (`file_el`).
fn is_from_chat(s: &State, id: &str) -> bool {
    !is_in_thread(s, id) || s.regions.media.opener.starts_with("chat-")
}

/// The pictures and videos the viewer steps through from file `id` (walkthrough-pictures spec 7), in order, each once:
/// the thread's, or the chat's when it was opened there. None once neither holds it.
pub fn shown_in(s: &State, id: &str) -> Vec<Descriptor> {
    let part = if is_from_chat(s, id) {
        "chat"
    } else {
        "thread"
    };
    let mut shown: Vec<Descriptor> = Vec::new();
    for file in s.view.regions.get(part).map(files_in).unwrap_or_default() {
        let seen = file.kind.starts_with("image/") || file.kind.starts_with("video/");
        if seen && !shown.iter().any(|held| held.id == file.id) {
            shown.push(file);
        }
    }
    shown
}

/// Puts `to`, a neighbour of the file in front, in its place. A clip left is paused where it is, and none is started.
pub(super) fn swap_front(s: &mut State, to: Descriptor) {
    let Some(from) = s.regions.media.front.as_ref().map(|file| file.id.clone()) else {
        return;
    };
    // Closing gives the keyboard back to what opens `to`, by the key `file_el` gives it in the thread or the chat.
    let both = is_from_chat(s, &from) && is_in_thread(s, &to.id);
    let prefix = if both { "chat-" } else { "" };
    let control = if is_clip(&to) { "bigger" } else { "open" };
    let media = &mut s.regions.media;
    if let Some(player) = media.player(&from) {
        player.pause();
    }
    media.opener = format!("{prefix}media-{}-{control}", to.id);
    media.front = Some(to);
}

fn is_clip(file: &Descriptor) -> bool {
    file.kind.starts_with("audio/") || file.kind.starts_with("video/")
}

/// Fetches `file` on a thread of its own and leaves what it made for `poll`.
fn fetch(cache: &mut MediaCache, file: Descriptor, deck: Option<Arc<Client>>, wake: Option<Waker>) {
    let decoder = cache
        .decoder
        .get_or_insert_with(|| {
            let wake = wake.clone().unwrap_or_else(|| Arc::new(|| {}));
            Arc::new(ImageCache::new(wake))
        })
        .clone();
    cache.images.insert(file.id.clone(), Shown::Fetching);
    let id = file.id.clone();
    let failed = |_| (id, Shown::Broken);
    on_thread(
        "pilot-deck-media",
        &cache.fetched.0,
        wake,
        failed,
        move || {
            let shown = match deck_of(deck).and_then(|deck| deck.get_bytes(&file.url)) {
                // Hashed here and decoded on Rune's image workers: nothing of it on the UI thread.
                Ok(bytes) => Shown::Picture {
                    image: decoder.load(bytes),
                    seen_ready: false,
                },
                Err(Error::Status(404)) => Shown::Removed,
                Err(err) => {
                    eprintln!("pilot-deck: {} was not fetched: {err}", file.url);
                    Shown::Broken
                }
            };
            (file.id, shown)
        },
    );
}

/// Uploads what `chip` holds on a thread of its own: a file's read and the post both happen there.
fn upload(to: &Sender<Uploaded>, chip: &Chip, deck: Option<Arc<Client>>, wake: Option<Waker>) {
    let (key, item, name, source) = (
        chip.key,
        chip.item.clone(),
        chip.name.clone(),
        chip.source.clone(),
    );
    let failed = |why| (key, Err(Refusal::Stopped(why)));
    on_thread("pilot-deck-upload", to, wake, failed, move || {
        let bytes = match source {
            Source::Path(path) => std::fs::read(&path)
                .map_err(|err| Refusal::Stopped(format!("{name} could not be read: {err}"))),
            Source::Bytes(bytes) => Ok(bytes.to_vec()),
        };
        let answer = bytes.and_then(|bytes| {
            deck_of(deck)
                .map_err(|err| Refusal::Stopped(err.to_string()))?
                .upload(&item, &name, bytes)
        });
        (key, answer)
    });
}

/// Numbers chips across every box of the session.
static NEXT_CHIP: AtomicU64 = AtomicU64::new(1);

/// Files dropped on `item`'s box, whose chips and note `held_in` names (spec 1): each gets a chip and uploads
/// at once. A folder (E5), a file already attached (E18) and one over `MAX_BYTES` get a red chip, and a fifth (E3)
/// the box's note; none of them is read or uploaded. Every other limit is the deck's, said on the chip in its own
/// words (E1, E10).
pub fn drop_files(
    s: &mut State,
    item: &str,
    paths: &[PathBuf],
    held_in: impl FnOnce(&mut Locals) -> (&mut Vec<Chip>, &mut Option<String>),
) {
    let files = paths.iter().map(|path| {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.display().to_string());
        (name, Source::Path(path.clone()))
    });
    attach(s, item, files.collect(), held_in);
}

/// A paste into `item`'s box (paste-files spec 1, 3): true when it was taken as chips, on the drop's own path; false
/// leaves the field to paste its text. Copied files win, since a system may put their names beside them as text;
/// then text, a chip only when longer than `LONG_TEXT`; then a picture, which copied cells carry beside their text.
pub fn paste(
    s: &mut State,
    item: &str,
    content: &rune::ClipboardContent,
    held_in: impl FnOnce(&mut Locals) -> (&mut Vec<Chip>, &mut Option<String>),
) -> bool {
    if !content.files().is_empty() {
        drop_files(s, item, content.files(), held_in);
        return true;
    }
    let (name, bytes) = match (content.text(), content.image()) {
        ("", Some(image)) => ("pasted-image-#.png", image.png()),
        (text, _) if text.len() > LONG_TEXT => ("pasted-text-#.txt", text.as_bytes()),
        _ => return false,
    };
    let file = (name.to_string(), Source::Bytes(bytes.into()));
    attach(s, item, vec![file], held_in);
    true
}

/// `files` by name and source onto `item`'s box: a chip or the box's note each, and the upload. A `#` in the name of
/// one held as bytes becomes the first number no chip of the box uses.
fn attach(
    s: &mut State,
    item: &str,
    files: Vec<(String, Source)>,
    held_in: impl FnOnce(&mut Locals) -> (&mut Vec<Chip>, &mut Option<String>),
) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let answers = s.regions.media.uploaded.0.clone();
    let (chips, note) = held_in(&mut s.regions);
    *note = None;
    for (mut name, source) in files {
        let mut is_dir = false;
        let size = match &source {
            Source::Path(path) => {
                let meta = std::fs::metadata(path).ok();
                is_dir = meta.as_ref().is_some_and(|meta| meta.is_dir());
                meta.filter(|meta| meta.is_file()).map(|meta| meta.len())
            }
            Source::Bytes(bytes) => {
                let used = |name: &String| chips_of(chips, item).any(|held| held.name == *name);
                name = (1..)
                    .map(|n: usize| name.replace('#', &n.to_string()))
                    .find(|name| !used(name))
                    .expect("a box holds fewer chips than there are numbers");
                Some(bytes.len() as u64)
            }
        };
        let is_held = |held: &Chip| match (&held.source, &source) {
            (Source::Path(held_path), Source::Path(path)) => held.held() && held_path == path,
            _ => false,
        };
        let refuse = |said: String| ChipState::Refused { said, retry: false };
        let state = if is_dir {
            refuse(FOLDER.to_string())
        } else if chips_of(chips, item).any(is_held) {
            refuse(format!("{name} is already attached."))
        } else if let Some(size) = size.filter(|size| *size > MAX_BYTES) {
            let (size, most) = (size_label(size), size_label(MAX_BYTES));
            refuse(format!("{name} is {size}. Files can be at most {most}."))
        } else if is_full(chips, item) {
            *note = Some(TOO_MANY.to_string());
            continue;
        } else {
            ChipState::Uploading
        };
        let chip = Chip {
            key: NEXT_CHIP.fetch_add(1, Ordering::Relaxed),
            item: item.to_string(),
            source,
            name,
            size,
            state,
        };
        if chip.state == ChipState::Uploading {
            upload(&answers, &chip, deck.clone(), wake.clone());
        }
        chips.push(chip);
    }
}

/// Whether `item`'s box holds all the files a reply takes (E3).
fn is_full(chips: &[Chip], item: &str) -> bool {
    chips_of(chips, item).filter(|held| held.held()).count() >= MAX_FILES
}

/// Retry on a chip that stopped (E7), in the open reply box or the chat's: it uploads again from its source, or a full
/// box's note says why not.
pub fn retry(s: &mut State, key: u64) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let answers = s.regions.media.uploaded.0.clone();
    let (reply, chat) = (&mut s.regions.reply, &mut s.regions.chat);
    let is_it = |chip: &Chip| chip.key == key;
    let (chips, at, note) = if let Some(at) = reply.chips.iter().position(is_it) {
        (&mut reply.chips, at, &mut reply.note)
    } else if let Some(at) = chat.chips.iter().position(is_it) {
        let note = chat.notes.entry(chat.chips[at].item.clone()).or_default();
        (&mut *chat.chips, at, note)
    } else {
        return;
    };
    *note = is_full(chips, &chips[at].item).then(|| TOO_MANY.to_string());
    if note.is_none() {
        chips[at].state = ChipState::Uploading;
        upload(&answers, &chips[at], deck, wake);
    }
}

/// Remove on a chip: it leaves the box, and an upload still out is answered to no one.
pub fn remove(s: &mut State, key: u64) {
    s.regions.reply.chips.retain(|chip| chip.key != key);
    s.regions.chat.chips.retain(|chip| chip.key != key);
}

/// The chip numbered `key`, in the open reply box, a kept one or the chat's.
fn chip_mut(regions: &mut Locals, key: u64) -> Option<&mut Chip> {
    std::iter::once(&mut regions.reply)
        .chain(regions.drafts.locals_mut())
        .map(|local| &mut local.chips)
        .chain(std::iter::once_with(|| &mut *regions.chat.chips))
        .flatten()
        .find(|chip| chip.key == key)
}

/// The chips dropped for thread `item`: the chat's box is one for every deck, its files each deck's own.
pub fn chips_of<'a>(chips: &'a [Chip], item: &str) -> impl Iterator<Item = &'a Chip> {
    chips.iter().filter(move |chip| chip.item == item)
}

/// The chips the deck has taken, each with its media id: what a reply sent now carries.
pub fn taken<'a>(chips: impl IntoIterator<Item = &'a Chip>) -> impl Iterator<Item = (u64, String)> {
    chips.into_iter().filter_map(|chip| match &chip.state {
        ChipState::Taken(file) => Some((chip.key, file.id.clone())),
        _ => None,
    })
}

/// How many chips are taken and how many still on the way up: Send waits on the second (E6).
pub fn uploads<'a>(chips: impl IntoIterator<Item = &'a Chip>) -> (usize, usize) {
    let mut counts = (0, 0);
    for chip in chips {
        match chip.state {
            ChipState::Taken(_) => counts.0 += 1,
            ChipState::Uploading => counts.1 += 1,
            ChipState::Refused { .. } => {}
        }
    }
    counts
}

/// The window went out of sight, minimised or covered whole, or came back (`App::on_visibility`). A video waits
/// paused while no one can see it and plays on after: Rune frees a decoded picture only once the window draws it,
/// and draws an unseen window once a second at most, so the video would run at a fifth of its speed.
pub fn seen(s: &mut State, seen: bool) {
    let cache = &mut s.regions.media;
    cache.unseen = !seen;
    for clip in cache.clips.values_mut() {
        if let Clip::Ready(played) = clip
            && seen
            && std::mem::take(&mut played.held)
        {
            played.player().play();
        }
    }
    wake_up(&s.pending.wake);
}

/// The window's media work, from `app::poll`: starts a fetch for each picture of the view not yet
/// held, takes what fetches and uploads left, and says whether the window should draw again. A picture, and a clip
/// that failed, is let go once neither the thread, the chat nor the viewer shows it: opened again, it is asked for again.
pub fn poll(s: &mut State) -> bool {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    // A chat folded, shut away or not on this page shows no one its files.
    let chat = layout::is_shown(s, "chat");
    let cache = &mut s.regions.media;
    let shown = if chat {
        files(&s.view)
    } else {
        s.view
            .regions
            .get("thread")
            .map(files_in)
            .unwrap_or_default()
    };
    let front = cache.front.as_ref().map(|file| file.id.clone());
    let listed =
        |id: &String| front.as_ref() == Some(id) || shown.iter().any(|file| &file.id == id);
    // Borrowed for writing only with something to write: each such borrow builds the kept chat again (rune-memory L7).
    if !cache.images.keys().all(listed) {
        cache.images.retain(|id, _| listed(id));
    }
    for file in &shown {
        if file.kind.starts_with("image/") && !cache.images.contains_key(&file.id) {
            fetch(cache, file.clone(), deck.clone(), wake.clone());
        }
    }
    let mut changed = false;
    while let Ok((id, shown)) = cache.fetched.1.try_recv() {
        if listed(&id) {
            cache.images.insert(id, shown);
            changed = true;
        }
    }
    let saved: Vec<Saved> = cache.saved.1.try_iter().collect();
    for (id, answer) in saved {
        let url = shown
            .iter()
            .find(|file| file.id == id)
            .map_or("a clip", |file| file.url.as_str());
        let clip = clip_of(answer, cache.sound(&id), &wake, url);
        // Stepped away from while it loaded: another file is in front, so it does not start behind it.
        if let Clip::Ready(played) = &clip
            && front.as_ref().is_some_and(|at| *at != id)
        {
            played.player().pause();
        }
        cache.clips.insert(id, clip);
        changed = true;
    }
    while let Ok((id, went)) = cache.downloaded.1.try_recv() {
        cache.downloads.insert(id, went);
        changed = true;
    }
    let now = Instant::now();
    // A clip that stands still, and did at the last poll, has nothing to write.
    let moving = cache.clips.values().any(|clip| {
        matches!(clip, Clip::Ready(played)
            if played.player().is_playing() || played.black.is_some() || played.time != 0.0)
    });
    for clip in (moving.then(|| cache.clips.values_mut()).into_iter()).flatten() {
        if let Clip::Ready(played) = clip {
            let player = played.player();
            let black = !player.is_audio()
                && player.is_playing()
                && player.duration().is_some()
                && player.surface().latest().is_none();
            if is_stuck(&mut played.black, black, now) {
                eprintln!("pilot-deck: {} plays no picture", played.copy.display());
                played.player().pause();
                played.stuck = true;
                changed = true;
            }
            // Rune misses the end of a video whose last picture is stamped past its length: its picture stands
            // still and its time starts over. Back to the start, paused, so Play plays it again.
            let player = played.player();
            let time = if player.is_playing() {
                player.time()
            } else {
                0.0
            };
            if !player.is_audio()
                && player.is_playing()
                && has_wrapped(played.time, time, player.duration())
            {
                player.pause();
                player.seek(0.0);
                changed = true;
            }
            played.time = time;
        }
    }
    let broken: Vec<String> = cache
        .clips
        .keys()
        .filter(|id| !listed(id) && cache.is_broken(id))
        .cloned()
        .collect();
    for id in broken {
        cache.clips.remove(&id);
    }
    // A clip plays while its thread is open or the chat shows it; leaving it pauses the clip, which keeps its place.
    let mut playing = false;
    let unseen = cache.unseen;
    for (id, clip) in (moving.then(|| &mut cache.clips).into_iter()).flatten() {
        if let Clip::Ready(played) = clip
            && played.player().is_playing()
        {
            let player = played.player();
            if shown.iter().any(|file| &file.id == id && is_clip(file)) {
                if unseen && !player.is_audio() {
                    player.pause();
                    played.held = true;
                    changed = true;
                    continue;
                }
                playing = true;
            } else {
                player.pause();
                changed = true;
            }
        }
    }
    tick(cache, playing, &wake);
    changed |= playing | cache.played;
    if cache.played != playing {
        cache.played = playing;
    }
    let decoded = cache.images.values().any(
        |shown| matches!(shown, Shown::Picture { image, seen_ready: false } if image.is_ready()),
    );
    for shown in (decoded.then(|| cache.images.values_mut()).into_iter()).flatten() {
        if let Shown::Picture { image, seen_ready } = shown
            && !*seen_ready
            && image.is_ready()
        {
            *seen_ready = true;
            changed = true;
        }
    }
    let answers: Vec<Uploaded> = cache.uploaded.1.try_iter().collect();
    for (key, answer) in answers {
        // A chip removed while its file was on the way: the answer is no one's.
        let Some(chip) = chip_mut(&mut s.regions, key) else {
            continue;
        };
        let stopped = format!("Upload of {} stopped.", chip.name);
        chip.state = match answer {
            Ok(file) => ChipState::Taken(file),
            Err(Refusal::Said(said)) => ChipState::Refused {
                retry: said == stopped,
                said,
            },
            Err(Refusal::Stopped(why)) => {
                eprintln!("pilot-deck: {stopped} {why}");
                ChipState::Refused {
                    said: stopped,
                    retry: true,
                }
            }
        };
        changed = true;
    }
    changed
}

/// What stands in place of a file that is not shown (E9, E10).
fn words(file: &Descriptor, gone: Gone) -> String {
    match gone {
        Gone::Removed => {
            let (name, size) = (&file.name, size_label(file.bytes));
            format!("{name} ({size}) was removed when its ticket closed.")
        }
        Gone::Broken => format!("{} could not be shown.", file.name),
    }
}

/// `words` on one line, cut in the middle where it is too long, so its end still says what happened.
fn said_line(file: &Descriptor, gone: Gone, key: &str, dark: bool) -> El {
    let words = words(file, gone);
    theme::content(
        text(words.as_str())
            .key(format!("{key}-said"))
            .font(type_::BODY)
            .color(theme::tokens(dark).quiet)
            .truncate_middle()
            .help_when_truncated(words),
        dark,
    )
}

/// `words`, and E10's way out, for the box the video had (spec 21); the caller sizes it.
fn said_box(file: &Descriptor, gone: Gone, key: &str, dark: bool) -> El {
    let k = theme::tokens(dark);
    let words = text(words(file, gone)).font(type_::BODY).color(k.quiet);
    let said = col()
        .key(format!("{key}-said"))
        .center()
        .gap(space::pad)
        .clip_soft(space::s0)
        .padding(space::pad)
        .border(1.0, k.rule)
        .radius(theme::radius::button)
        .child(theme::content(words.wrap(), dark));
    match gone {
        Gone::Broken => said.child(browser_button(file, key, dark)),
        Gone::Removed => said,
    }
}

/// The deck's page at `path` in the default browser, with no secret in the link (E10): a browser without
/// the deck's cookie gets the deck's refusal page.
fn open_page(s: &mut State, tx: &mut rune::Tx, path: &str) {
    match deck_of(s.pending.deck.clone()) {
        Ok(deck) => {
            if let Err(err) = tx.open_url(&format!("{}{path}", deck.base)) {
                eprintln!("pilot-deck: {path} did not open: {err}");
            }
        }
        Err(err) => eprintln!("pilot-deck: {path} did not open: {err}"),
    }
}

/// `button` as tall as the caption it can stand in.
fn in_caption(button: El) -> El {
    button
        .padding(space::s0)
        .px(space::pad)
        .h(CAPTION_H)
        .items_center()
}

/// E10's way out of a file that could not be shown here: its thread on the web page.
fn browser_button(file: &Descriptor, key: &str, dark: bool) -> El {
    // The url passed `is_media_url`: `/media/itm_<hex>/…`, the thread that owns it.
    let owner = file.url.split('/').nth(2).unwrap_or_default();
    let page = format!("/thread/{owner}");
    in_caption(player_button(
        format!("{key}-browser"),
        "Open in browser",
        dark,
    ))
    .on_press_tx(move |s: &mut State, tx| open_page(s, tx, &page))
}

/// A button that is `sign` alone; `label` is its name, and its tip.
fn symbol_button(key: String, label: &str, sign: &'static Icon, dark: bool) -> El {
    theme::control(row(), dark)
        .key(key)
        .role("button")
        .label(label)
        .help(label)
        .size(CAPTION_H, CAPTION_H)
        .center()
        .child(icon(sign, space::s5).color(theme::tokens(dark).text))
}

/// A track someone drags or steps (seek, volume): filled to `frac` of its width.
fn track(
    key: String,
    label: &str,
    frac: f32,
    width: Option<f32>,
    [done, rest]: [Color; 2],
    dark: bool,
) -> El {
    let frac = if frac.is_finite() {
        frac.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let line = row()
        // A fifth of the row it sits in: thin as a line, the row around it the hit area.
        .h(space::row / 5.0)
        .grow(1.0)
        .radius(2.0)
        .child(el().grow(frac).fill(done))
        .child(el().grow(1.0 - frac).fill(rest));
    let track = row()
        .key(key)
        .label(label)
        .h(space::row)
        .items_center()
        .child(line);
    theme::control(
        match width {
            Some(w) => track.w(w),
            None => track.grow(1.0),
        },
        dark,
    )
}

/// A bordered button of the player, or of the viewer around it.
pub(super) fn player_button(key: String, label: &str, dark: bool) -> El {
    let k = theme::tokens(dark);
    theme::control(
        row()
            .key(key)
            .role("button")
            .label(label)
            .padding(space::pad)
            .border(1.0, k.rule)
            .child(text(label).font(type_::CAPTION).color(k.text)),
        dark,
    )
}

/// Where a player is drawn.
#[derive(Clone, Copy, PartialEq)]
enum Place {
    Thread,
    /// While the viewer shows it, or in the chat while the thread does: the picture's room, empty.
    Held,
    /// In the viewer, in at most this room.
    Front([f32; 2]),
    /// Over the whole window, which fills the screen.
    Full,
}

/// `size` scaled by its aspect into `room`, never past `most` times its own size.
fn fitted([w, h]: [f32; 2], room: [f32; 2], most: f32) -> [f32; 2] {
    let scale = (room[0] / w.max(1.0)).min(room[1] / h.max(1.0)).min(most);
    [w * scale, h * scale]
}

/// A clip's player (spec 3, E11): Play or Pause, the time, the seek track (drag; arrows ±5 s, PageUp and PageDown
/// ±60 s), Mute and the volume track; no speed, which the user dropped at Gate 2. A video's lie on the foot of its
/// picture, as on the web page, with Full screen after them: shown while it stands still, and under the pointer or
/// the keyboard while it plays. A clip that would not load says so in the same room, a video's in its box (spec 21).
/// `narrow`, in the chat, halves the volume track. It reads `cache` only.
fn player_el(
    file: &Descriptor,
    cache: &MediaCache,
    key: String,
    place: Place,
    narrow: bool,
    dark: bool,
) -> El {
    let loading = matches!(cache.clips.get(&file.id), Some(Clip::Fetching));
    let player = cache.player(&file.id);
    let video = file.kind.starts_with("video/");
    let front = matches!(place, Place::Front(_) | Place::Full);
    let gone = cache.gone(file);
    let whole = col().key(key.clone()).gap(space::within);
    let bigger = (video && !front && gone.is_none()).then(|| {
        let (file, opener) = (file.clone(), format!("{key}-bigger"));
        symbol_button(opener.clone(), "Bigger view", &BIGGER, dark)
            .on_press(move |s: &mut State| viewer::open(s, &file, &opener))
    });
    let by_name = (!front).then(|| {
        let name = named(file, dark).truncate();
        let line = caption_row().child(name).children(bigger);
        downloads(line, file, cache, &key, dark)
    });
    // As wide as a video would be (A3), and the file's name under them, as on the web page.
    let controls = row()
        .w_full()
        .max_w(PICTURE_W)
        .h(CONTROLS_H)
        .gap(space::pad)
        .items_center();
    if let Some(gone) = gone {
        if video {
            let mut said = said_box(file, gone, &key, dark);
            if place == Place::Full {
                said = said.child(full_button(file, &key, place, dark));
            }
            return whole_video(whole, said, place).children(by_name);
        }
        let mut controls = controls.child(said_line(file, gone, &key, dark));
        if gone == Gone::Broken {
            controls = controls.child(browser_button(file, &key, dark));
        }
        return whole.child(controls).children(by_name);
    }
    // On a picture the controls are light over its darkened foot, in both modes.
    let dark = dark || video;
    let k = theme::tokens(dark);
    let inks = if video {
        [Color::WHITE, Color::WHITE.alpha(TRACK_REST)]
    } else {
        [k.accent.blue, k.rule]
    };
    let (label, sign) = match player {
        _ if loading => ("Loading…", &PLAY),
        Some(player) if player.is_playing() => ("Pause", &PAUSE),
        _ => ("Play", &PLAY),
    };
    let pressed = file.clone();
    let play = symbol_button(format!("{key}-play"), label, sign, dark)
        .on_press(move |s: &mut State| play(s, &pressed));
    // Drawn before the first Play too, so the row keeps its shape: there is nothing to seek in till then.
    let time = player.map_or(0.0, Player::time);
    let length = player.and_then(Player::duration).unwrap_or(0.0);
    let (drag, step) = (file.id.clone(), file.id.clone());
    let seek = track(
        format!("{key}-seek"),
        "Seek",
        (time / length.max(1e-9)) as f32,
        None,
        inks,
        dark,
    )
    .range_value(time, 0.0, length)
    .on_drag(move |s: &mut State, d, _| {
        if let Some(player) = s.regions.media.player(&drag) {
            seek_to(player, d.x / d.w.max(1.0));
        }
    })
    .on_step(move |s: &mut State, n, _| {
        if let Some(player) = s.regions.media.player(&step) {
            step_seek(player, n);
        }
    });
    let sound = cache.sound(&file.id);
    let silent = sound.muted || sound.volume == 0.0;
    let (label, sign) = if silent {
        ("Unmute", &MUTED)
    } else {
        ("Mute", &SOUND)
    };
    let turned = match sound {
        _ if !silent => Sound {
            muted: true,
            ..sound
        },
        Sound { volume: 0.0, .. } => Sound::default(),
        Sound { volume, .. } => Sound::at(volume),
    };
    let id = file.id.clone();
    let mute = symbol_button(format!("{key}-mute"), label, sign, dark)
        .on_press(move |s: &mut State| s.regions.media.set_sound(&id, turned));
    let (drag, step) = (file.id.clone(), file.id.clone());
    let heard = if silent { 0.0 } else { sound.volume };
    let volume = track(
        format!("{key}-volume"),
        "Volume",
        heard,
        Some(if narrow { 40.0 } else { 80.0 }),
        inks,
        dark,
    )
    .range_value(f64::from(heard), 0.0, 1.0)
    .on_drag(move |s: &mut State, d, _| {
        let cache = &mut s.regions.media;
        cache.set_sound(&drag, Sound::at(d.x / d.w.max(1.0)));
    })
    .on_step(move |s: &mut State, n, _| {
        let cache = &mut s.regions.media;
        // From what the track shows, which is 0 while muted.
        let sound = cache.sound(&step);
        let from = if sound.muted { 0.0 } else { sound.volume };
        cache.set_sound(&step, Sound::at(from + n as f32 / 10.0));
    });
    let time = if loading {
        "Loading…".to_string()
    } else {
        format!("{} / {}", clock(time), clock(length))
    };
    let time = text(time).font(type_::CAPTION);
    if !video {
        let time = time.color(k.quiet);
        return whole
            .child(controls.children([play, time, seek, mute, volume]))
            .children(by_name);
    }
    // The volume track shows beside Mute under the pointer or the keyboard, as a browser's does.
    let sound = row()
        .hover_group()
        .items_center()
        .gap(space::pad)
        .child(volume.group_opacity(0.0, 1.0))
        .child(mute);
    let line = row()
        .w_full()
        .items_center()
        .gap(space::pad)
        .child(play)
        .child(time.color(k.text).truncate())
        .child(el().grow(1.0))
        .child(sound)
        .child(full_button(file, &key, place, dark));
    let still = !player.is_some_and(Player::is_playing);
    let [start, edge] = SHADE.map(|shade| Color::BLACK.alpha(shade));
    let bar = col()
        .key(format!("{key}-bar"))
        .pin(Some(space::s0), None, Some(space::s0), Some(space::s0))
        .group_opacity(if still { 1.0 } else { 0.0 }, 1.0)
        .child(
            el().w_full()
                .h(space::s6)
                .gradient(Color::BLACK.alpha(0.0), start),
        )
        .child(
            col()
                .w_full()
                .px(space::pad)
                .pb(space::s2)
                .gradient(start, edge)
                .child(line)
                .child(row().w_full().child(seek)),
        );
    let pressed = file.clone();
    // A press on the picture plays and pauses, as in a browser; the button on it is the one Tab finds.
    let screen = el()
        .key(format!("{key}-video"))
        .hover_group()
        .fill(Color::BLACK)
        .on_background_press(move |s: &mut State| self::play(s, &pressed));
    let screen = match player.filter(|_| place != Place::Held) {
        Some(player) => screen.video(player, SurfaceFit::Fit),
        None => screen,
    };
    whole_video(whole, screen.child(bar), place).children(by_name)
}

/// `whole` with a video's `screen` in it, as large as `place` has it.
fn whole_video(whole: El, screen: El, place: Place) -> El {
    match place {
        Place::Full => whole.w_full().h_full().child(screen.w_full().grow(1.0)),
        // A low window leaves more black at the sides: the controls on it need their width.
        Place::Front(room) => {
            let [w, h] = fitted(VIDEO, room, f32::INFINITY);
            whole.child(screen.w(w.max(PICTURE_W.min(room[0]))).h(h))
        }
        // Capped by a row of its own: on the box itself, the height was kept for the pane's whole width.
        _ => whole.child(
            row()
                .w_full()
                .max_w(PICTURE_W)
                .child(screen.w_full().aspect_ratio(VIDEO[0] / VIDEO[1])),
        ),
    }
}

/// Fills the screen with `file`, or leaves that.
fn full_button(file: &Descriptor, key: &str, place: Place, dark: bool) -> El {
    let (id, opener) = (file.id.clone(), format!("{key}-full"));
    let label = if place == Place::Full {
        "Leave full screen"
    } else {
        "Full screen"
    };
    symbol_button(opener.clone(), label, &FULL, dark).on_press_tx(move |s: &mut State, tx| {
        if s.regions.media.front.is_none() {
            s.regions.media.opener = opener.clone();
        }
        viewer::full_screen(s, tx, &id);
    })
}

/// A file's name and size, on one quiet line.
fn named(file: &Descriptor, dark: bool) -> El {
    theme::content(
        text(format!("{} ({})", file.name, size_label(file.bytes)))
            .font(type_::CAPTION)
            .color(theme::tokens(dark).quiet),
        dark,
    )
}

fn caption_row() -> El {
    row().h(CAPTION_H).gap(space::s2).items_center()
}

/// A log or another file with nothing to draw, with its download symbol beside its name. A press on a text file's name
/// opens it in the default browser, off the deck's own address, which serves it as plain text and never runs it; a
/// press on any other's downloads it, as its symbol does.
fn plain_el(file: &Descriptor, cache: &MediaCache, key: &str, dark: bool) -> El {
    let ink = theme::tokens(dark).text;
    let said = format!("{} ({})", file.name, size_label(file.bytes));
    // A long name gives way, so the download symbol stays in the pane.
    let name = theme::control(row().shrink(), dark).key(format!("{key}-open"));
    let name = if file.kind.starts_with("text/") {
        let url = file.url.clone();
        name.role("link")
            .label(format!("Open {}", file.name))
            .help("Open in browser")
            .on_press_tx(move |s: &mut State, tx| open_page(s, tx, &url))
    } else {
        let pressed = file.clone();
        name.role("button")
            .label(format!("Download {}", file.name))
            .help("Save to Downloads")
            .on_press(move |s: &mut State| download(s, &pressed))
    };
    let name = name.child(
        rich(said.as_str(), vec![Span::new(0, said.len()).underline(ink)])
            .font(type_::CAPTION)
            .color(ink)
            .truncate(),
    );
    downloads(caption_row().child(name), file, cache, key, dark)
}

/// `file`'s name and size, its download symbol, and how a press on that went (spec 18). A removed file has nothing
/// to download.
pub(super) fn caption(file: &Descriptor, cache: &MediaCache, key: &str, dark: bool) -> El {
    downloads(
        caption_row().child(named(file, dark).truncate()),
        file,
        cache,
        key,
        dark,
    )
}

/// `line` with `file`'s download symbol and its word after it.
fn downloads(line: El, file: &Descriptor, cache: &MediaCache, key: &str, dark: bool) -> El {
    let k = theme::tokens(dark);
    if cache.gone(file) == Some(Gone::Removed) {
        return line;
    }
    let (label, pressed) = (format!("Download {}", file.name), file.clone());
    let symbol = symbol_button(format!("{key}-download"), &label, &DOWNLOAD, dark)
        .on_press(move |s: &mut State| download(s, &pressed));
    let line = line.child(symbol);
    let (word, ink) = match cache.downloads.get(&file.id) {
        None => return line,
        Some(Download::Saving) => ("Saving…".to_string(), k.quiet),
        Some(Download::Saved) => ("Saved to Downloads".to_string(), k.quiet),
        Some(Download::Failed(why)) => (format!("Not saved: {why}."), k.accent.red),
    };
    let word = text(word.as_str())
        .font(type_::CAPTION)
        .color(ink)
        .truncate()
        .help_when_truncated(word);
    line.child(theme::content(word, dark))
}

/// The caption of a picture that is not shown: what happened, in the caption's own room (spec 21).
fn gone_line(file: &Descriptor, cache: &MediaCache, gone: Gone, key: &str, dark: bool) -> El {
    let mut line = row().h(CAPTION_H).gap(space::pad).items_center();
    line = line.child(said_line(file, gone, key, dark));
    if gone == Gone::Broken {
        line = line.child(browser_button(file, key, dark));
    }
    downloads(line, file, cache, key, dark)
}

/// `file` as the viewer shows it, in at most `room`, or over the whole window: the thread's own player or picture,
/// drawn bigger.
pub(super) fn front_el(file: &Descriptor, cache: &MediaCache, room: [f32; 2], dark: bool) -> El {
    let key = format!("viewer-{}", file.id);
    if is_clip(file) {
        let place = match cache.full {
            Some(_) => Place::Full,
            None => Place::Front(room),
        };
        return player_el(file, cache, key, place, false, dark);
    }
    match cache.images.get(&file.id) {
        Some(Shown::Picture { image, .. }) if let Some([w, h]) = image.size() => {
            let [w, h] = fitted([w as f32, h as f32], room, 1.0);
            el().key(key)
                .role("image")
                .label(file.name.as_str())
                .w(w)
                .h(h)
                .pixels(image.pixels())
        }
        // A step can reach a picture still on its way, or one removed.
        _ => match cache.gone(file) {
            Some(gone) => gone_line(file, cache, gone, &key, dark),
            None => el().key(key).h(CAPTION_H),
        },
    }
}

/// One file under a message (spec 1, 3): a picture once fetched and decoded, the removed box when the
/// deck no longer holds it (E9), "could not be shown" when it would not decode (E10), else its name and
/// size. The draw reads `cache` only; `poll` fetches.
pub fn media_el(file: &Descriptor, cache: &MediaCache, dark: bool) -> El {
    file_el(file, cache, None, dark)
}

/// `media_el` for the chat. `in_thread` when the open thread draws `file` too: a clip's player is the thread's then,
/// and the chat holds its room empty.
pub(super) fn chat_el(file: &Descriptor, cache: &MediaCache, in_thread: bool, dark: bool) -> El {
    file_el(file, cache, Some(in_thread), dark)
}

/// `chat` is none in the thread, else `chat_el`'s `in_thread`.
fn file_el(file: &Descriptor, cache: &MediaCache, chat: Option<bool>, dark: bool) -> El {
    let in_thread = chat == Some(true);
    let key = format!("{}media-{}", if in_thread { "chat-" } else { "" }, file.id);
    let size = size_label(file.bytes);
    if !client::is_media_url(&file.url) {
        return named(file, dark).key(key);
    }
    if is_clip(file) {
        let in_front = cache.front.as_ref().is_some_and(|at| at.id == file.id);
        let place = if in_thread || in_front {
            Place::Held
        } else {
            Place::Thread
        };
        return player_el(file, cache, key, place, chat.is_some(), dark);
    }
    if !file.kind.starts_with("image/") {
        return plain_el(file, cache, &key, dark).key(key);
    }
    if let Some(gone) = cache.gone(file) {
        return gone_line(file, cache, gone, &key, dark).key(key);
    }
    let caption = caption(file, cache, &key, dark);
    match cache.images.get(&file.id) {
        Some(Shown::Picture { image, .. }) => match image.size() {
            // Its own width up to `PICTURE_W` and the pane's; the height follows its aspect. A press opens it in front.
            Some([w, h]) => {
                let (opened, opener) = (file.clone(), format!("{key}-open"));
                let picture = el()
                    .key(key.clone())
                    .role("image")
                    .label(file.name.as_str())
                    .help(format!("{} ({size})", file.name))
                    .w_full()
                    .aspect_ratio(w as f32 / h.max(1) as f32)
                    .radius(theme::radius::button)
                    .pixels(image.pixels());
                let picture = theme::control(row(), dark)
                    .key(opener.clone())
                    .w_full()
                    .max_w((w as f32).min(PICTURE_W))
                    .role("button")
                    .label(format!("Open {}", file.name))
                    .on_press(move |s: &mut State| viewer::open(s, &opened, &opener))
                    .child(picture);
                col().gap(space::within).child(picture).child(caption)
            }
            None => caption.key(key),
        },
        Some(_) | None => caption.key(key),
    }
}

/// `chips` drawn above the send row `below`, and after it in the Tab order: the first Tab from the box is
/// Send, with a file or without. Rune's Tab follows the tree, and a positive `tab_index` would
/// come before the whole window, so the chips are the later child, placed in the grid's first row.
pub fn chips_over(chips: Option<El>, below: El) -> El {
    let grid = col()
        .equal_columns(1)
        .gap(space::within)
        .child(col().min_w(space::s0).child(below));
    match chips {
        Some(chips) => grid.child(chips.min_w(space::s0).grid_cell(0)),
        None => grid,
    }
}

/// The chips under a box, and its note (E3): each a name, a size, how it stands, and Retry or
/// Remove. A refused chip says why in red; the others still send.
pub fn chips_el<'a>(
    chips: impl IntoIterator<Item = &'a Chip>,
    note: Option<&str>,
    dark: bool,
) -> El {
    let k = theme::tokens(dark);
    let mut list = col().key("chips").gap(space::within);
    for chip in chips {
        let key = chip.key;
        let mut line = row()
            .key(format!("chip-{key}"))
            // A pane too narrow for the line, as the chat's is, takes two: Remove stays in reach.
            .flex_wrap()
            .gap(space::pad)
            .items_center()
            .child(theme::content(
                text(chip.name.as_str())
                    .font(type_::BODY)
                    .color(theme::tokens(dark).text)
                    .truncate_middle()
                    .help_when_truncated(chip.name.as_str()),
                dark,
            ));
        if let Some(size) = chip.size {
            line = line.child(text(size_label(size)).font(type_::CAPTION).color(k.quiet));
        }
        let (why, ink, retries) = match &chip.state {
            ChipState::Uploading => (Some("Uploading…".to_string()), k.quiet, false),
            ChipState::Taken(_) => (None, k.quiet, false),
            ChipState::Refused { said, retry } => (Some(said.clone()), k.accent.red, *retry),
        };
        if let Some(why) = why {
            line = line.child(theme::content(
                text(why)
                    .key(format!("chip-{key}-why"))
                    .font(type_::BODY)
                    .color(ink)
                    .wrap()
                    .shrink(),
                dark,
            ));
        }
        let button = |label: &str, id: String| {
            theme::control(
                row()
                    .key(id)
                    .role("button")
                    .label(label)
                    .padding(space::pad)
                    .border(1.0, k.rule)
                    .child(
                        text(label)
                            .font(type_::CAPTION)
                            .color(theme::tokens(dark).text),
                    ),
                dark,
            )
        };
        if retries {
            line = line.child(
                button("Retry", format!("chip-{key}-retry"))
                    .on_press(move |s: &mut State| retry(s, key)),
            );
        }
        line = line.child(
            button("Remove", format!("chip-{key}-remove"))
                .on_press(move |s: &mut State| remove(s, key)),
        );
        list = list.child(line);
    }
    if let Some(note) = note {
        list = list.child(
            text(note)
                .key("chips-note")
                .font(type_::BODY)
                .color(k.quiet),
        );
    }
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_video_is_stuck_after_three_black_seconds_in_a_row() {
        let (t0, mut black) = (Instant::now(), None);
        let at = |ms| t0 + Duration::from_millis(ms);
        assert!(!is_stuck(&mut black, true, at(0)));
        assert!(!is_stuck(&mut black, true, at(2900)));
        // A pause, or a picture, starts the wait afresh.
        assert!(!is_stuck(&mut black, false, at(2950)));
        assert!(!is_stuck(&mut black, true, at(3100)));
        assert!(!is_stuck(&mut black, true, at(6000)));
        assert!(is_stuck(&mut black, true, at(6100)));
    }

    #[test]
    fn a_clip_has_wrapped_when_its_time_goes_from_its_end_to_its_start() {
        assert!(has_wrapped(2.7, 0.1, Some(2.8)));
        assert!(!has_wrapped(2.5, 2.7, Some(2.8)), "still playing");
        assert!(!has_wrapped(1.0, 0.1, Some(2.8)), "a seek to the start");
        assert!(!has_wrapped(0.0, 0.1, Some(0.4)), "a short clip's start");
        assert!(!has_wrapped(0.0, 0.1, None), "its length not read yet");
    }
}
