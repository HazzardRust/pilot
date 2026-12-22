//! Media in the window (deck-media spec 1, 3, 15; A10; ADR NNNN): pictures under a thread's messages and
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

use rune::image::Image;
use rune::{Color, El, ImageCache, Player, PlayerState, SurfaceFit, Waker, col, el, row, text};
use serde::Deserialize;

use crate::app::State;
use crate::client::{self, Client, Error};
pub use crate::client::{Descriptor, Refusal};
use crate::regions::viewer;
use crate::theme::{self, space, type_};

/// The most files one reply carries (deck-media A2, E3), as the deck counts them.
pub const MAX_FILES: usize = 4;
/// §2a E5, as the web box says it (`deck/ui/js/media.mjs`).
pub const FOLDER: &str = "Folders can't be attached; drop the files inside.";
/// §2a E3.
pub const TOO_MANY: &str = "A reply takes at most 4 files.";
/// The widest a picture draws in a thread, in points; a smaller one draws at its own width.
const PICTURE_W: f32 = 480.0;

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

/// One file of the reply box: name, size and state (§4 Chip).
#[derive(Debug, Clone)]
pub struct Chip {
    /// This chip's own number for the window's session: an upload's answer finds it by this.
    pub key: u64,
    /// The thread it is uploaded to.
    pub item: String,
    pub path: PathBuf,
    pub name: String,
    pub size: Option<u64>,
    pub state: ChipState,
}

impl Chip {
    fn held(&self) -> bool {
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

type Fetched = (String, Shown);
type Uploaded = (u64, Result<Descriptor, Refusal>);
type Saved = (String, client::Result<(PathBuf, bool)>);

/// The window's pictures and players by media id, and the answers its fetches and uploads leave for `poll`.
/// A player is kept here across view refetches, so an update elsewhere never restarts it.
pub struct MediaCache {
    images: HashMap<String, Shown>,
    clips: HashMap<String, Clip>,
    decoder: Option<Arc<ImageCache>>,
    fetched: (Sender<Fetched>, Receiver<Fetched>),
    saved: (Sender<Saved>, Receiver<Saved>),
    uploaded: (Sender<Uploaded>, Receiver<Uploaded>),
    ticking: Arc<AtomicU64>,
    /// The file `viewer` shows in front: Rune draws one player in one place, so the thread holds its room empty.
    pub(super) front: Option<String>,
}

impl Default for MediaCache {
    fn default() -> MediaCache {
        MediaCache {
            images: HashMap::new(),
            clips: HashMap::new(),
            decoder: None,
            fetched: mpsc::channel(),
            saved: mpsc::channel(),
            uploaded: mpsc::channel(),
            ticking: Arc::default(),
            front: None,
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

    /// Whether clip `id` could not be shown (E10): its fetch failed other than 404, or it would not open.
    pub fn is_broken(&self, id: &str) -> bool {
        match self.clips.get(id) {
            Some(Clip::Broken) => true,
            Some(Clip::Ready(played)) => matches!(played.player().state(), PlayerState::Failed(_)),
            _ => false,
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

/// The dir a window keeps its clips in, `pilot-deck-media-<pid>` under the OS temp folder, with a
/// `held` file open for the window's life: on Windows nothing else can delete it while the window runs.
fn clip_dir() -> Option<&'static PathBuf> {
    static DIR: OnceLock<Option<(PathBuf, std::fs::File)>> = OnceLock::new();
    let made = DIR.get_or_init(|| {
        let dir = std::env::temp_dir().join(format!("{CLIP_DIR}{}", std::process::id()));
        let mut open = std::fs::OpenOptions::new();
        open.write(true).create(true).truncate(true);
        #[cfg(windows)]
        std::os::windows::fs::OpenOptionsExt::share_mode(&mut open, 1); // FILE_SHARE_READ: no delete
        let held = std::fs::create_dir_all(&dir).and_then(|()| open.open(dir.join("held")));
        match held {
            Ok(held) => Some((dir, held)),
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
    let (saved, failed) = (cache.saved.0.clone(), cache.saved.0.clone());
    let id = file.id.clone();
    let work = move || {
        let answer = deck_of(deck).and_then(|deck| deck.save_media(&file.url, &to));
        let answer = match answer {
            Ok(_) => Ok((to, file.kind.starts_with("video/"))),
            Err(err) => {
                let _ = std::fs::remove_file(&to);
                Err(err)
            }
        };
        let _ = saved.send((file.id, answer));
        wake_up(&wake);
    };
    if let Err(err) = std::thread::Builder::new()
        .name("pilot-deck-clip".into())
        .spawn(work)
    {
        let _ = failed.send((
            id,
            Err(Error::Http(format!("the fetch did not start: {err}"))),
        ));
    }
}

/// A clip's answer, taken in `poll`: its player is made there, never in a draw.
fn clip_of(answer: client::Result<(PathBuf, bool)>, wake: &Option<Waker>, url: &str) -> Clip {
    match answer {
        Ok((path, video)) => {
            let player = if video {
                let player = Player::file(path.clone());
                player.set_muted(false);
                player
            } else {
                Player::audio(path.clone())
            };
            if let Some(wake) = wake {
                player.set_waker(wake.clone());
            }
            player.play();
            Clip::Ready(Played {
                player: Some(player),
                copy: path,
            })
        }
        Err(Error::Status(404)) => Clip::Removed,
        Err(err) => {
            eprintln!("pilot-deck: {url} was not fetched: {err}");
            Clip::Broken
        }
    }
}

/// `h:mm:ss`, as E11 says a long clip's time.
fn clock(seconds: f64) -> String {
    let s = seconds.max(0.0) as u64;
    format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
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
/// (`sizeLabel` in `deck/ui/render-media.mjs`).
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
fn deck_of(deck: Option<Arc<Client>>) -> client::Result<Arc<Client>> {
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

/// Every file the view's thread lists, on the post itself and under each message: a descriptor that
/// does not parse or names no media url is passed over.
pub fn files(view: &client::View) -> Vec<Descriptor> {
    let Some(thread) = view.regions.get("thread") else {
        return Vec::new();
    };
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
    let fetched = cache.fetched.0.clone();
    let work = move || {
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
        // A closed window has no one to tell.
        let _ = fetched.send((file.id, shown));
        wake_up(&wake);
    };
    if let Err(err) = std::thread::Builder::new()
        .name("pilot-deck-media".into())
        .spawn(work)
    {
        eprintln!("pilot-deck: a picture's fetch did not start: {err}");
    }
}

/// Uploads `chip`'s file on a thread of its own: the read and the post both happen there.
fn upload(cache: &MediaCache, chip: &Chip, deck: Option<Arc<Client>>, wake: Option<Waker>) {
    let (uploaded, key, item, name, path) = (
        cache.uploaded.0.clone(),
        chip.key,
        chip.item.clone(),
        chip.name.clone(),
        chip.path.clone(),
    );
    let failed = uploaded.clone();
    let work = move || {
        let answer = std::fs::read(&path)
            .map_err(|err| Refusal::Stopped(format!("{name} could not be read: {err}")))
            .and_then(|bytes| {
                deck_of(deck)
                    .map_err(|err| Refusal::Stopped(err.to_string()))?
                    .upload(&item, &name, bytes)
            });
        let _ = uploaded.send((key, answer));
        wake_up(&wake);
    };
    if let Err(err) = std::thread::Builder::new()
        .name("pilot-deck-upload".into())
        .spawn(work)
    {
        let _ = failed.send((
            key,
            Err(Refusal::Stopped(format!("the upload did not start: {err}"))),
        ));
    }
}

/// Numbers chips across every box of the session.
static NEXT_CHIP: AtomicU64 = AtomicU64::new(1);

/// Files dropped on `item`'s reply box (spec 1): each gets a chip and uploads at once. A folder (E5)
/// and a file already attached (E18) get a red chip, and a fifth (E3) the box's note; none of them is
/// uploaded. Every other limit is the deck's, said on the chip in its own words (E1, E10).
pub fn drop_files(s: &mut State, item: &str, paths: &[PathBuf]) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let (reply, cache) = (&mut s.regions.reply, &s.regions.media);
    reply.note = None;
    for path in paths {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.display().to_string());
        let meta = std::fs::metadata(path).ok();
        let mut chip = Chip {
            key: NEXT_CHIP.fetch_add(1, Ordering::Relaxed),
            item: item.to_string(),
            path: path.clone(),
            name: name.clone(),
            size: meta
                .as_ref()
                .filter(|meta| meta.is_file())
                .map(|meta| meta.len()),
            state: ChipState::Uploading,
        };
        let refuse = |said: String| ChipState::Refused { said, retry: false };
        if meta.as_ref().is_some_and(|meta| meta.is_dir()) {
            chip.state = refuse(FOLDER.to_string());
        } else if reply
            .chips
            .iter()
            .any(|held| held.held() && held.path == *path)
        {
            chip.state = refuse(format!("{name} is already attached."));
        } else if reply.chips.iter().filter(|held| held.held()).count() >= MAX_FILES {
            reply.note = Some(TOO_MANY.to_string());
            continue;
        } else {
            upload(cache, &chip, deck.clone(), wake.clone());
        }
        reply.chips.push(chip);
    }
}

/// Retry on a chip that stopped (E7): it uploads again from its file.
pub fn retry(s: &mut State, key: u64) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let (reply, cache) = (&mut s.regions.reply, &s.regions.media);
    if let Some(chip) = reply.chips.iter_mut().find(|chip| chip.key == key) {
        chip.state = ChipState::Uploading;
        upload(cache, chip, deck, wake);
    }
}

/// Remove on a chip: it leaves the box, and an upload still out is answered to no one.
pub fn remove(s: &mut State, key: u64) {
    s.regions.reply.chips.retain(|chip| chip.key != key);
}

/// The window's media work, from `app::poll`: starts a fetch for each picture of the view not yet
/// held, takes what fetches and uploads left, and says whether the window should draw again.
pub fn poll(s: &mut State) -> bool {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let cache = &mut s.regions.media;
    let shown = files(&s.view);
    for file in &shown {
        if file.kind.starts_with("image/") && !cache.images.contains_key(&file.id) {
            fetch(cache, file.clone(), deck.clone(), wake.clone());
        }
    }
    let mut changed = false;
    while let Ok((id, shown)) = cache.fetched.1.try_recv() {
        cache.images.insert(id, shown);
        changed = true;
    }
    let saved: Vec<Saved> = cache.saved.1.try_iter().collect();
    for (id, answer) in saved {
        let url = shown
            .iter()
            .find(|file| file.id == id)
            .map_or("a clip", |file| file.url.as_str());
        let clip = clip_of(answer, &wake, url);
        cache.clips.insert(id, clip);
        changed = true;
    }
    // A clip plays while its thread is open; leaving it pauses the clip, which keeps its place.
    let mut playing = false;
    for (id, clip) in &cache.clips {
        if let Clip::Ready(played) = clip
            && played.player().is_playing()
        {
            let player = played.player();
            if shown.iter().any(|file| &file.id == id && is_clip(file)) {
                playing = true;
            } else {
                player.pause();
                changed = true;
            }
        }
    }
    tick(cache, playing, &wake);
    changed |= playing;
    for shown in cache.images.values_mut() {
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
        let regions = &mut s.regions;
        let chip = std::iter::once(&mut regions.reply)
            .chain(regions.drafts.locals_mut())
            .flat_map(|local| local.chips.iter_mut())
            .find(|chip| chip.key == key);
        // A chip removed while its file was on the way: the answer is no one's.
        let Some(chip) = chip else { continue };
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

/// A quiet line in place of a picture: the removed box (E9) or the broken one (E10).
fn quiet_box(key: String, words: String, dark: bool) -> El {
    let k = theme::tokens(dark);
    theme::content(
        row()
            .key(key)
            .padding(space::pad)
            .border(1.0, k.rule)
            .radius(theme::radius::button)
            .child(text(words).font(type_::BODY).color(k.quiet).wrap()),
        dark,
    )
}

/// E9's box: cleanup removed the file.
fn removed_box(file: &Descriptor, key: String, dark: bool) -> El {
    let (name, size) = (&file.name, size_label(file.bytes));
    let words = format!("{name} ({size}) was removed when its ticket closed.");
    quiet_box(key, words, dark)
}

/// The thread's own page in the default browser, with no secret in the link (E10): a browser without
/// the deck's cookie gets the deck's refusal page.
fn open_thread(s: &mut State, tx: &mut rune::Tx, owner: &str) {
    match deck_of(s.pending.deck.clone()) {
        Ok(deck) => {
            if let Err(err) = tx.open_url(&format!("{}/thread/{owner}", deck.base)) {
                eprintln!("pilot-deck: the thread did not open: {err}");
            }
        }
        Err(err) => eprintln!("pilot-deck: the thread did not open: {err}"),
    }
}

/// E10's box: the file could not be shown here, and Open in browser shows its thread on the web page.
fn broken_box(file: &Descriptor, key: String, dark: bool) -> El {
    let k = theme::tokens(dark);
    // The url passed `is_media_url`: `/media/itm_<hex>/…`, the thread that owns it.
    let owner = file.url.split('/').nth(2).unwrap_or_default().to_string();
    let open = theme::control(
        row()
            .key(format!("{key}-browser"))
            .role("button")
            .label("Open in browser")
            .padding(space::pad)
            .border(1.0, k.rule)
            .child(text("Open in browser").font(type_::CAPTION).color(k.text)),
        dark,
    )
    .on_press_tx(move |s: &mut State, tx| open_thread(s, tx, &owner));
    quiet_box(key, format!("{} could not be shown.", file.name), dark).child(open)
}

/// A track someone drags or steps (seek, volume): filled to `frac` of its width.
fn track(key: String, label: &str, frac: f32, width: Option<f32>, dark: bool) -> El {
    let k = theme::tokens(dark);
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
        .child(el().grow(frac).fill(k.accent.blue))
        .child(el().grow(1.0 - frac).fill(k.rule));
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
#[derive(Clone, Copy)]
enum Place {
    Thread,
    /// In the thread while the viewer shows it: the picture's room, empty.
    Held,
    /// In the viewer, in at most this room.
    Front([f32; 2]),
}

/// `size` scaled by its aspect into `room`, never past `most` times its own size.
fn fitted([w, h]: [f32; 2], room: [f32; 2], most: f32) -> [f32; 2] {
    let scale = (room[0] / w.max(1.0)).min(room[1] / h.max(1.0)).min(most);
    [w * scale, h * scale]
}

/// A clip's player (spec 3, E11): a video's picture, then Play or Pause, the seek track (drag; arrows ±5 s,
/// PageUp and PageDown ±60 s), the time in h:mm:ss and the volume track; no speed, which the user dropped at
/// Gate 2. It reads the player only; `poll` made it.
fn player_el(
    file: &Descriptor,
    player: Option<&Player>,
    loading: bool,
    key: String,
    place: Place,
    dark: bool,
) -> El {
    let k = theme::tokens(dark);
    let mut whole = col().key(key.clone()).gap(space::within);
    let video = file.kind.starts_with("video/");
    let picture = player.filter(|_| video);
    let (w, h) = picture.and_then(Player::natural_size).unwrap_or((16, 9));
    let natural = [w as f32, h as f32];
    let [w, h] = match place {
        // A tall video, or a low window, leaves black at the sides: the controls under it need their width.
        Place::Front(room) => {
            let [w, h] = fitted(natural, room, f32::INFINITY);
            [w.max(PICTURE_W.min(room[0])), h]
        }
        _ => fitted(natural, [PICTURE_W, f32::INFINITY], 1.0),
    };
    let mut screen = el().key(format!("{key}-video")).w(w).h(h);
    match place {
        // Before Play there is no picture yet: the viewer shows its room, black.
        Place::Front(_) if video => {
            screen = screen.fill(Color::BLACK);
            if let Some(player) = picture {
                screen = screen.video(player, SurfaceFit::Fit);
            }
            whole = whole.child(screen);
        }
        Place::Held if picture.is_some() => whole = whole.child(screen),
        Place::Thread => {
            if let Some(player) = picture {
                whole = whole.child(screen.video(player, SurfaceFit::Fit));
            }
        }
        _ => {}
    }
    if !matches!(place, Place::Front(_)) {
        whole = whole.child(named(file, dark));
    }
    let label = match player {
        _ if loading => "Loading…",
        Some(player) if player.is_playing() => "Pause",
        _ => "Play",
    };
    let pressed = file.clone();
    let mut controls = row().gap(space::pad).items_center().child(
        player_button(format!("{key}-play"), label, dark)
            .on_press(move |s: &mut State| play(s, &pressed)),
    );
    if let Some(player) = player {
        let (time, length) = (player.time(), player.duration().unwrap_or(0.0));
        let id = file.id.clone();
        let (drag, step) = (id.clone(), id.clone());
        let seek = track(
            format!("{key}-seek"),
            "Seek",
            (time / length.max(1e-9)) as f32,
            None,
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
        let (drag, step) = (id.clone(), id.clone());
        let volume = track(
            format!("{key}-volume"),
            "Volume",
            player.volume(),
            Some(80.0),
            dark,
        )
        .range_value(f64::from(player.volume()), 0.0, 1.0)
        .on_drag(move |s: &mut State, d, _| {
            if let Some(player) = s.regions.media.player(&drag) {
                player.set_volume(d.x / d.w.max(1.0));
            }
        })
        .on_step(move |s: &mut State, n, _| {
            if let Some(player) = s.regions.media.player(&step) {
                player.set_volume(player.volume() + n as f32 / 10.0);
            }
        });
        controls = controls
            .child(seek)
            .child(
                text(format!("{} / {}", clock(time), clock(length)))
                    .font(type_::CAPTION)
                    .color(k.quiet),
            )
            .child(volume);
    }
    if video && !matches!(place, Place::Front(_)) {
        let file = file.clone();
        controls = controls.child(
            player_button(format!("{key}-bigger"), "Bigger view", dark)
                .on_press(move |s: &mut State| viewer::open(s, &file)),
        );
    }
    whole.child(controls)
}

/// A file's name and size, on one quiet line.
pub(super) fn named(file: &Descriptor, dark: bool) -> El {
    theme::content(
        text(format!("{} ({})", file.name, size_label(file.bytes)))
            .font(type_::CAPTION)
            .color(theme::tokens(dark).quiet),
        dark,
    )
}

/// `file` as the viewer shows it, in at most `room`: the thread's own player or picture, drawn bigger.
pub(super) fn front_el(file: &Descriptor, cache: &MediaCache, room: [f32; 2], dark: bool) -> El {
    let key = format!("viewer-{}", file.id);
    if matches!(cache.clips.get(&file.id), Some(Clip::Removed)) {
        return removed_box(file, key, dark);
    }
    if is_clip(file) && !cache.is_broken(&file.id) {
        let loading = matches!(cache.clips.get(&file.id), Some(Clip::Fetching));
        let player = cache.player(&file.id);
        return player_el(file, player, loading, key, Place::Front(room), dark);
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
        _ => broken_box(file, key, dark),
    }
}

/// One file under a message (spec 1, 3): a picture once fetched and decoded, the removed box when the
/// deck no longer holds it (E9), "could not be shown" when it would not decode (E10), else its name and
/// size. The draw reads `cache` only; `poll` fetches.
pub fn media_el(file: &Descriptor, cache: &MediaCache, dark: bool) -> El {
    let key = format!("media-{}", file.id);
    let size = size_label(file.bytes);
    let named = || named(file, dark).key(key.clone());
    if !client::is_media_url(&file.url) {
        return named();
    }
    if is_clip(file) {
        let place = if cache.front.as_ref() == Some(&file.id) {
            Place::Held
        } else {
            Place::Thread
        };
        return match cache.clips.get(&file.id) {
            Some(Clip::Removed) => removed_box(file, key, dark),
            _ if cache.is_broken(&file.id) => broken_box(file, key, dark),
            Some(Clip::Fetching) => player_el(file, None, true, key, place, dark),
            _ => player_el(file, cache.player(&file.id), false, key, place, dark),
        };
    }
    if !file.kind.starts_with("image/") {
        return named();
    }
    match cache.images.get(&file.id) {
        Some(Shown::Removed) => removed_box(file, key, dark),
        Some(Shown::Broken) => broken_box(file, key, dark),
        Some(Shown::Picture { image, .. }) if image.error().is_some() => {
            broken_box(file, key, dark)
        }
        Some(Shown::Picture { image, .. }) => match image.size() {
            // Its own width up to `PICTURE_W`; the height follows its aspect. A press opens it in front.
            Some([w, _]) => {
                let opened = file.clone();
                let picture = el()
                    .key(key.clone())
                    .role("image")
                    .label(file.name.as_str())
                    .help(format!("{} ({size})", file.name))
                    .w((w as f32).min(PICTURE_W))
                    .radius(theme::radius::button)
                    .pixels(image.pixels());
                theme::control(row(), dark)
                    .key(format!("{key}-open"))
                    .self_start()
                    .role("button")
                    .label(format!("Open {}", file.name))
                    .on_press(move |s: &mut State| viewer::open(s, &opened))
                    .child(picture)
            }
            None => named(),
        },
        Some(Shown::Fetching) | None => named(),
    }
}

/// The chips under the reply box, and its note (E3): each a name, a size, how it stands, and Retry or
/// Remove. A refused chip says why in red; the others still send.
pub fn chips_el(chips: &[Chip], note: Option<&str>, dark: bool) -> El {
    let k = theme::tokens(dark);
    let mut list = col().key("chips").gap(space::within);
    for chip in chips {
        let key = chip.key;
        let mut line = row()
            .key(format!("chip-{key}"))
            .gap(space::pad)
            .items_center()
            .child(theme::content(
                text(chip.name.as_str())
                    .font(type_::BODY)
                    .color(theme::tokens(dark).text),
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
                    .wrap(),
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
